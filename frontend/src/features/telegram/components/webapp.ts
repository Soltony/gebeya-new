/* Moved from gebeya/src/components/telegram/webapp.ts; imports adapted to AppCore. */
/**
 * The parts of window.Telegram.WebApp (telegram-web-app.js) the Mini App uses.
 * https://core.telegram.org/bots/webapps#initializing-mini-apps
 */

type ButtonParams = {
  text?: string;
  color?: string;
  text_color?: string;
  is_active?: boolean;
  is_visible?: boolean;
  /** Bot API 7.10+: a light sweeping across the button (ignored by older clients). */
  has_shine_effect?: boolean;
};

/** A button in showPopup (Bot API 6.2+); `text` is required for default and destructive. */
export type PopupButton = {
  id?: string;
  type?: 'default' | 'ok' | 'close' | 'cancel' | 'destructive';
  text?: string;
};

/** The theme keys the header, background and bottom bar colours accept. */
type ThemeColorKey = 'bg_color' | 'secondary_bg_color' | 'bottom_bar_bg_color';

export type TelegramWebApp = {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: { id: number; first_name: string } };
  version: string;
  platform: string;
  colorScheme: 'light' | 'dark';
  isVersionAtLeast(version: string): boolean;
  ready(): void;
  expand(): void;
  close(): void;
  MainButton: {
    setParams(params: ButtonParams): void;
    showProgress(leaveActive?: boolean): void;
    hideProgress(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  BackButton: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  HapticFeedback?: {
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    impactOccurred?(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    selectionChanged(): void;
  };
  showAlert(message: string, callback?: () => void): void;
  showConfirm(message: string, callback?: (confirmed: boolean) => void): void;
  /** Bot API 6.2+: title up to 64 characters, message up to 256, 1–3 buttons. */
  showPopup?(
    params: { title?: string; message: string; buttons?: PopupButton[] },
    callback?: (buttonId: string) => void,
  ): void;
  requestContact?(callback?: (shared: boolean) => void): void;
  openTelegramLink(url: string): void;
  /** Opens a browser outside Telegram; the Mini App stays open. Needs a user's tap. */
  openLink(url: string): void;
  /** Bot API 6.1+ (a hex colour from 6.9). */
  setHeaderColor?(color: ThemeColorKey | string): void;
  /** Bot API 6.1+. */
  setBackgroundColor?(color: ThemeColorKey | string): void;
  /** Bot API 7.10+. */
  setBottomBarColor?(color: ThemeColorKey | string): void;
  onEvent?(event: 'themeChanged', callback: () => void): void;
  offEvent?(event: 'themeChanged', callback: () => void): void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function getWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  const webApp = window.Telegram?.WebApp;
  // The SDK also defines WebApp in a normal browser; it is only real inside Telegram.
  return webApp && webApp.platform !== 'unknown' ? webApp : null;
}

// Telegram refuses a popup past these lengths (WebAppPopupParamInvalid), and
// the tap that asked for it then does nothing.
const POPUP_TITLE_MAX = 64;
const POPUP_MESSAGE_MAX = 256;
const POPUP_BUTTON_MAX = 64;

function fit(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

/** showPopup's parameters, shortened to what Telegram accepts. */
export function popupParams(
  message: string,
  title: string | undefined,
  buttons: PopupButton[],
): { title?: string; message: string; buttons: PopupButton[] } {
  return {
    ...(title?.trim() ? { title: fit(title, POPUP_TITLE_MAX) } : {}),
    message: fit(message, POPUP_MESSAGE_MAX),
    buttons: buttons.map((b) => (b.text ? { ...b, text: fit(b.text, POPUP_BUTTON_MAX) } : b)),
  };
}

/** Gebeya gold with dark text, matching the web shop and super-app buttons. */
export const BRAND_BUTTON = { color: '#fdb913', text_color: '#1c1917' };
