'use client';

/* Moved from gebeya/src/components/telegram/telegram-provider.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Script from 'next/script';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import {
  getWebApp,
  popupParams,
  type PopupButton,
  type TelegramWebApp,
} from '@/features/telegram/components/webapp';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export type TelegramMe = {
  firstName: string | null;
  phoneLinked: boolean;
  phoneMasked: string | null;
  canMessage: boolean;
  startPath: string;
  /** The link that opens the shop in Telegram (null until the bot is configured). */
  shareLink?: string | null;
};

export class TgApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Wording for a confirmation popup; the message itself stays the first argument. */
export type ConfirmOptions = {
  /** Bold first line (up to 64 characters). */
  title?: string;
  /** The confirming button, e.g. "Place order" (OK when not given). */
  okText?: string;
  /** Shows the confirming button in red (cancelling, deleting). */
  destructive?: boolean;
};

type ColorScheme = 'light' | 'dark';

type TelegramContextValue = {
  webApp: TelegramWebApp | null;
  me: TelegramMe | null;
  scheme: ColorScheme;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
  refreshMe: () => Promise<TelegramMe>;
  /** Asks Telegram for the user's contact, then waits for the bot to link it. */
  linkPhone: () => Promise<boolean>;
  alert: (message: string, title?: string) => Promise<void>;
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  haptic: (type: 'error' | 'success' | 'warning') => void;
  /** A light tap, for choices such as an option or a tab. */
  tap: () => void;
};

const TelegramContext = createContext<TelegramContextValue | null>(null);

export function useTelegram() {
  const t = useTranslations('telegram.telegramProvider');
  const ctx = useContext(TelegramContext);
  if (!ctx) throw new Error(t('usetelegramMustBeUsed'));
  return ctx;
}

const START_HANDLED_KEY = 'tg-start-param-handled';
const LAUNCH_INIT_DATA_KEY = 'tg-launch-init-data';
const LINK_POLL_ATTEMPTS = 15;
// Stop waiting for telegram-web-app.js after this; the app still works without it.
const SDK_WAIT_MS = 5000;
/**
 * Telegram's Mini App SDK, served from our own origin (public/) because
 * telegram.org is not reliably reachable from customers' networks. Refresh it
 * with: curl -o public/telegram-web-app.js https://telegram.org/js/telegram-web-app.js
 */
const SDK_SRC = '/telegram-web-app.js';
// Where telegram-web-app.js caches its launch parameters (see sessionStorageGet in the SDK).
const SDK_INIT_PARAMS_KEY = '__telegram__initParams';

/**
 * Telegram passes the signed launch data in the URL hash (#tgWebAppData=...).
 * Read it as soon as this module loads, so signing in does not depend on the
 * SDK script, and keep it for in-app reloads, which drop the hash. The full
 * hash is also seeded into the SDK's own cache: the SDK reads location.hash
 * when it runs, and by then client-side navigation may have replaced the URL.
 */
function captureLaunchInitData(): string {
  if (typeof window === 'undefined') return '';
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  const fromHash = hashParams.get('tgWebAppData') || '';
  try {
    if (fromHash) {
      sessionStorage.setItem(LAUNCH_INIT_DATA_KEY, fromHash);
      sessionStorage.setItem(SDK_INIT_PARAMS_KEY, JSON.stringify(Object.fromEntries(hashParams)));
    }
    return fromHash || sessionStorage.getItem(LAUNCH_INIT_DATA_KEY) || '';
  } catch {
    return fromHash;
  }
}

const launchInitData = captureLaunchInitData();

/** The theme Telegram launched the app with (also in the hash), for before the SDK runs. */
function launchThemeParams(): Record<string, string> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppThemeParams') ||
      JSON.parse(sessionStorage.getItem(SDK_INIT_PARAMS_KEY) || '{}').tgWebAppThemeParams;
    return raw ? (JSON.parse(raw) as Record<string, string>) : null;
  } catch {
    return null;
  }
}

function isDarkColor(hex: string | undefined): boolean {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!match) return false;
  const n = parseInt(match[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45;
}

type Status = 'loading' | 'ready' | 'outside-telegram' | 'error';

type Diagnostics = {
  sdk: 'pending' | 'loaded' | 'failed' | 'timeout';
  initDataSource: 'sdk' | 'url' | 'none';
  platform: string;
  rejection?: { code?: string; message: string };
};

export function TelegramProvider({
  nonce,
  botUsername,
  children,
}: {
  nonce?: string;
  botUsername: string | null;
  children: React.ReactNode;
}) {
  const t = useTranslations('telegram.telegramProvider');
  const router = useRouter();
  const pathname = usePathname();
  // True once we know which initData to send (from the launch URL, or from the SDK).
  const [credentialsReady, setCredentialsReady] = useState(false);
  const [webApp, setWebApp] = useState<TelegramWebApp | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<TelegramMe | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [scheme, setScheme] = useState<ColorScheme>('light');
  const initDataRef = useRef('');
  const settledRef = useRef(false);

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      // A dedicated header rather than Authorization, which reverse proxies
      // (e.g. IIS with an auth module enabled) may consume or strip.
      if (initDataRef.current) headers.set('X-Telegram-Init-Data', initDataRef.current);
      if (init.body && !headers.has('Content-Type'))
        headers.set('Content-Type', 'application/json');
      const res = await bffFetch(path, { ...init, headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new TgApiError(
          res.status,
          body?.error || t('requestFailed', { status: res.status }),
          body?.code,
        );
      return body as T;
    },
    [t],
  );

  const refreshMe = useCallback(async () => {
    const latest = await api<TelegramMe>('/api/tg/me');
    setMe(latest);
    return latest;
  }, [api]);

  // The launch URL already carries the signed initData, so sign in straight
  // away instead of waiting for the SDK script; it only adds native buttons.
  useEffect(() => {
    if (!launchInitData) return;
    initDataRef.current = launchInitData;
    setDiagnostics({
      sdk: 'pending',
      initDataSource: 'url',
      platform:
        new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppPlatform') || 'unknown',
    });
    setCredentialsReady(true);
  }, []);

  // Telegram's colours from the launch URL, so the app is themed even if the
  // SDK is slow or blocked (the SDK sets the same variables when it runs).
  useEffect(() => {
    const theme = launchThemeParams();
    if (!theme) return;
    const root = document.documentElement.style;
    for (const [key, value] of Object.entries(theme)) {
      const name = `--tg-theme-${key.replace(/_/g, '-')}`;
      if (typeof value === 'string' && !root.getPropertyValue(name)) root.setProperty(name, value);
    }
    setScheme(isDarkColor(theme.bg_color) ? 'dark' : 'light');
  }, []);

  const settleSdk = useCallback((sdk: Diagnostics['sdk']) => {
    const wa = getWebApp();
    if (wa) {
      wa.ready();
      wa.expand();
      setWebApp(wa);
    }
    if (settledRef.current) return;
    settledRef.current = true;

    setDiagnostics((d) => ({
      sdk,
      initDataSource: d?.initDataSource === 'url' ? 'url' : wa?.initData ? 'sdk' : 'none',
      platform: wa?.platform || d?.platform || 'unknown',
      rejection: d?.rejection,
    }));
    // Only matters when the launch URL had no initData (e.g. local dev bypass).
    if (!initDataRef.current) {
      initDataRef.current = wa?.initData || '';
      setCredentialsReady(true);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => settleSdk('timeout'), SDK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [settleSdk]);

  // Inside Telegram: follow its colour scheme, and paint its header, the page
  // behind the app and the bottom bar in our page colour, so they blend in.
  useEffect(() => {
    if (!webApp) return;
    const sync = () => {
      setScheme(webApp.colorScheme === 'dark' ? 'dark' : 'light');
      for (const paint of [
        () => webApp.setHeaderColor?.('secondary_bg_color'),
        () => webApp.setBackgroundColor?.('secondary_bg_color'),
        () => webApp.isVersionAtLeast('7.10') && webApp.setBottomBarColor?.('secondary_bg_color'),
      ]) {
        try {
          paint();
        } catch {
          /* an older Telegram: keeps its own colours */
        }
      }
    };
    sync();
    webApp.onEvent?.('themeChanged', sync);
    return () => webApp.offEvent?.('themeChanged', sync);
  }, [webApp]);

  const load = useCallback(() => {
    setStatus('loading');
    refreshMe()
      .then(() => setStatus('ready'))
      .catch((e: unknown) => {
        if (e instanceof TgApiError && e.status === 401) {
          setDiagnostics((d) =>
            d ? { ...d, rejection: { code: e.code, message: e.message } } : d,
          );
          setStatus('outside-telegram');
        } else {
          setError(e instanceof Error ? e.message : t('somethingWentWrong2'));
          setStatus('error');
        }
      });
  }, [refreshMe, t]);

  // Without initData the server only accepts the request under the local dev
  // bypass, so this also runs when the SDK fails to load.
  useEffect(() => {
    if (credentialsReady) load();
  }, [credentialsReady, load]);

  // A start_param deep link (t.me/<bot>/<app>?startapp=item_<id>) opens at /tg; send it on once
  // per launch. Each launch has its own initData hash, so the next deep link is not skipped.
  useEffect(() => {
    if (status !== 'ready' || !me?.startPath || pathname !== '/tg') return;
    const launchId = new URLSearchParams(initDataRef.current).get('hash') || 'dev';
    try {
      if (sessionStorage.getItem(START_HANDLED_KEY) === launchId) return;
      sessionStorage.setItem(START_HANDLED_KEY, launchId);
    } catch {
      /* storage unavailable: navigating once per load is acceptable */
    }
    router.replace(`/tg${me.startPath}`);
  }, [status, me?.startPath, pathname, router]);

  /**
   * Telegram's own popup (title, our button wording), kept within its limits:
   * a longer text would make Telegram refuse it and the tap would do nothing.
   * Resolves with the button's id, or null where Telegram has no popups (a
   * browser, or Telegram before 6.2).
   */
  const popup = useCallback(
    (message: string, title: string | undefined, buttons: PopupButton[]) =>
      new Promise<string | null>((resolve) => {
        if (!webApp?.showPopup || !webApp.isVersionAtLeast('6.2')) {
          resolve(null);
          return;
        }
        try {
          webApp.showPopup(popupParams(message, title, buttons), (id) => resolve(id));
        } catch {
          // Another popup is still open: this one counts as dismissed.
          resolve('');
        }
      }),
    [webApp],
  );

  const alert = useCallback(
    async (message: string, title?: string) => {
      const shown = await popup(message, title, [{ type: 'close' }]);
      if (shown === null) window.alert(title ? `${title}\n\n${message}` : message);
    },
    [popup],
  );

  const confirm = useCallback(
    async (message: string, options: ConfirmOptions = {}) => {
      const ok: PopupButton = options.okText
        ? {
            id: 'ok',
            type: options.destructive ? 'destructive' : 'default',
            text: options.okText,
          }
        : { id: 'ok', type: 'ok' };
      const answer = await popup(message, options.title, [ok, { type: 'cancel' }]);
      if (answer === null) {
        return window.confirm(options.title ? `${options.title}\n\n${message}` : message);
      }
      return answer === 'ok';
    },
    [popup],
  );

  const haptic = useCallback(
    (type: 'error' | 'success' | 'warning') => webApp?.HapticFeedback?.notificationOccurred(type),
    [webApp],
  );

  const tap = useCallback(() => webApp?.HapticFeedback?.selectionChanged(), [webApp]);

  const linkPhone = useCallback(async () => {
    if (!webApp?.requestContact || !webApp.isVersionAtLeast('6.9')) {
      await alert(t('sendPhoneToThe'), t('linkYourPhoneNumber'));
      return false;
    }

    const shared = await new Promise<boolean>((resolve) =>
      webApp.requestContact!((ok) => resolve(Boolean(ok))),
    );
    if (!shared) return false;

    // The contact reaches the bot as a chat message; wait for it to be processed.
    for (let attempt = 0; attempt < LINK_POLL_ATTEMPTS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const latest = await refreshMe().catch(() => null);
      if (latest?.phoneLinked) return true;
    }
    await alert(t('weCouldnTLink'));
    return false;
  }, [webApp, alert, refreshMe, t]);

  const value = useMemo<TelegramContextValue>(
    () => ({ webApp, me, scheme, api, refreshMe, linkPhone, alert, confirm, haptic, tap }),
    [webApp, me, scheme, api, refreshMe, linkPhone, alert, confirm, haptic, tap],
  );

  return (
    <div className="tg-app" data-scheme={scheme}>
      <Script
        src={SDK_SRC}
        strategy="afterInteractive"
        nonce={nonce}
        onReady={() => settleSdk('loaded')}
        onError={() => settleSdk('failed')}
      />
      {status === 'ready' ? (
        <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>
      ) : status === 'loading' ? (
        <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4">
          <BrandMark />
          <Loader2 className="tg-hint h-5 w-5 animate-spin" aria-label={t('loading')} />
        </div>
      ) : status === 'outside-telegram' ? (
        <div className="tg-rise mx-auto flex min-h-[80vh] max-w-sm flex-col items-center justify-center px-6 text-center">
          {diagnostics?.initDataSource === 'none' ? (
            <>
              <BrandMark />
              <h1 className="mt-5 text-xl font-bold">{t('openGebeyaInTelegram')}</h1>
              <p className="tg-hint mt-2 text-[15px] leading-relaxed">{t('thisShopRunsInside')}</p>
            </>
          ) : (
            <>
              <span
                data-tone="amber"
                className="tg-tone tg-tone-soft tg-tone-text flex h-16 w-16 items-center justify-center rounded-full"
                aria-hidden
              >
                <ShieldAlert className="h-7 w-7" />
              </span>
              <h1 className="mt-5 text-xl font-bold">{t('weCouldnTVerify')}</h1>
              <p className="tg-hint mt-2 text-[15px] leading-relaxed">{t('closeThisWindowAnd')}</p>
            </>
          )}
          {botUsername && (
            <a
              className="tg-primary-button tg-pressable mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold"
              href={`https://t.me/${botUsername}`}
            >
              <Send className="h-4 w-4" />
              {t('open', { botUsername })}
            </a>
          )}
          {diagnostics && (
            // Shown so support can tell a blocked SDK, a stripped header and a token mismatch apart.
            <p className="tg-hint mt-10 break-words text-[11px] opacity-80">
              {t('sdkLaunchData', {
                code: diagnostics.rejection?.code ?? 'UNKNOWN',
                message: diagnostics.rejection?.message ?? '',
                sdk: diagnostics.sdk,
                value:
                  diagnostics.initDataSource === 'none'
                    ? 'missing'
                    : `from ${diagnostics.initDataSource}`,
                platform: diagnostics.platform,
              })}
            </p>
          )}
        </div>
      ) : (
        <div className="tg-rise mx-auto flex min-h-[80vh] max-w-sm flex-col items-center justify-center px-6 text-center">
          <span
            data-tone="red"
            className="tg-tone tg-tone-soft tg-tone-text flex h-16 w-16 items-center justify-center rounded-full"
            aria-hidden
          >
            <RefreshCw className="h-7 w-7" />
          </span>
          <h1 className="mt-5 text-xl font-bold">{t('somethingWentWrong')}</h1>
          <p className="tg-hint mt-2 text-[15px] leading-relaxed">{error}</p>
          <button
            type="button"
            className="tg-primary-button tg-pressable mt-6 h-12 w-full rounded-xl text-[15px] font-semibold"
            onClick={load}
          >
            {t('tryAgain')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Gebeya's mark: NIB's logo with the shop's name. */
export function BrandMark({ size = 56 }: { size?: number }) {
  const t = useTranslations('telegram.telegramProvider');
  return (
    <span className="flex flex-col items-center gap-2">
      {}
      <img src="/brand/nib-logo.png" alt="" width={size} height={size} className="drop-shadow-sm" />
      <span className="text-lg font-extrabold tracking-tight">{t('gebeya')}</span>
    </span>
  );
}
