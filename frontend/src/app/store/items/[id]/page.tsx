import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { ItemPage } from '@/features/storefront/components/item-page';
import type { ItemDetail } from '@/features/storefront/types';
import { backend } from '@/infrastructure/api/backend';
import { resolveLocale } from '@/infrastructure/i18n/request';
import { localizeItem } from '@/shared/i18n/bilingual';

type Params = { params: Promise<{ id: string }> };

/** Shared item links get the item's name, description and photo as their preview. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  try {
    const { data } = await backend().get<ItemDetail>(
      `/storefront/catalog/${encodeURIComponent(id)}`,
      { timeoutMs: 4_000, retries: 0 },
    );
    // The name and description in the reader's language (Amharic when entered).
    const item = localizeItem(data, await resolveLocale());
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host');
    const origin = host ? `${h.get('x-forwarded-proto') ?? 'https'}://${host}` : null;
    const description = item.description?.replace(/\s+/g, ' ').slice(0, 160) || undefined;
    const image = item.images[0]?.large;
    return {
      title: item.name,
      description,
      ...(origin ? { metadataBase: new URL(origin) } : {}),
      openGraph: {
        title: item.name,
        description,
        ...(image ? { images: [{ url: image, width: 960, height: 960, alt: item.name }] } : {}),
      },
    };
  } catch {
    // An unknown item: the page itself says so.
    return {};
  }
}

export default async function StoreItemPage({ params }: Readonly<Params>) {
  const { id } = await params;
  return <ItemPage itemId={id} />;
}
