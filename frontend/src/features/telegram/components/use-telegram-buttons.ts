'use client';

/* Moved from gebeya/src/components/telegram/use-telegram-buttons.ts; imports adapted to AppCore. */
import { useEffect } from 'react';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { BRAND_BUTTON } from '@/features/telegram/components/webapp';

/**
 * Shows Telegram's native back button (the header arrow, also triggered by
 * Android's back key) while `onBack` is set. Returns false when the native
 * button is unavailable, in which case the screen renders <BackBar>.
 */
export function useBackButton(onBack: (() => void) | null): boolean {
  const { webApp } = useTelegram();
  useEffect(() => {
    const button = webApp?.BackButton;
    if (!button) return;
    if (!onBack) {
      button.hide();
      return;
    }
    button.onClick(onBack);
    button.show();
    return () => {
      button.offClick(onBack);
      button.hide();
    };
  }, [webApp, onBack]);
  return Boolean(webApp);
}

/**
 * Drives Telegram's native bottom button. Returns false outside Telegram
 * (local dev), where the screen should render its own button instead.
 * `shine` sweeps a light across it (Telegram 7.10+) to draw the eye to the
 * one thing to do next.
 */
export function useMainButton({
  text,
  visible,
  enabled = true,
  progress = false,
  shine = false,
  onClick,
}: {
  text: string;
  visible: boolean;
  enabled?: boolean;
  progress?: boolean;
  shine?: boolean;
  onClick: () => void;
}): boolean {
  const { webApp } = useTelegram();

  useEffect(() => {
    const button = webApp?.MainButton;
    if (!button) return;
    button.onClick(onClick);
    return () => button.offClick(onClick);
  }, [webApp, onClick]);

  useEffect(() => {
    const button = webApp?.MainButton;
    if (!button) return;
    button.setParams({
      ...BRAND_BUTTON,
      text,
      is_visible: visible,
      is_active: enabled && !progress,
      has_shine_effect: shine && enabled && !progress,
    });
    if (progress) button.showProgress(false);
    else button.hideProgress();
  }, [webApp, text, visible, enabled, progress, shine]);

  useEffect(() => () => webApp?.MainButton.hide(), [webApp]);

  return Boolean(webApp);
}
