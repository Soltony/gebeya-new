'use client';

/* Moved from gebeya/src/components/telegram/back-bar.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';

/**
 * In-page back navigation for sub-screens, shown when Telegram's native back
 * button is unavailable (SDK not loaded). With the SDK, Telegram's header
 * arrow does the same job and this renders nothing.
 */
export function BackBar({
  onBack,
  title,
  hidden,
}: {
  onBack: () => void;
  title?: string;
  hidden: boolean;
}) {
  const t = useTranslations('telegram.backBar');
  if (hidden) return null;
  return (
    <div className="tg-sticky-top sticky top-0 z-20 flex h-12 items-center gap-1 px-1.5">
      <button
        type="button"
        onClick={onBack}
        className="tg-link tg-pressable flex h-10 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[15px] font-medium"
      >
        <ChevronLeft className="h-5 w-5" />
        {t('back')}
      </button>
      {title && <span className="min-w-0 truncate text-[15px] font-semibold">{title}</span>}
    </div>
  );
}
