/* Moved from gebeya/src/app/api/marketplace/items/[id]/images/[index]/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type {
  ItemImage,
  ItemImageWidth,
} from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import { ITEM_IMAGE_WIDTHS } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import { itemImagesScript } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/marketplace/items/:id/images/:index — an item photo, resized and cacheable. */
export function itemImageRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { getItemImage } = itemImagesScript(deps);
  /**
   * GET /api/marketplace/items/:id/images/:index?w=400&v=<updatedAt>
   *
   * One product photo of an active item, resized to an allowed width. Public on
   * purpose: these are the same catalog photos /api/shop already returns, and
   * <img> tags cannot send the Mini App's auth header. With `v` the response is
   * cached for a year — the version changes whenever the item does.
   */
  async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string; index: string }> },
  ) {
    try {
      const { id, index } = await params;
      const position = Number(index);
      if (!Number.isInteger(position) || position < 0 || position > 50) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      const { searchParams } = new URL(req.url);
      const requested = Number(searchParams.get('w'));
      const width = (ITEM_IMAGE_WIDTHS as readonly number[]).includes(requested)
        ? (requested as ItemImageWidth)
        : 400;

      return imageResponse(req, await getItemImage(id, position, width));
    } catch (error) {
      console.error('[api/marketplace/items/images]', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

/** A catalogue image (or 404): with `v` in the URL, cached for a year. */
export function imageResponse(req: NextRequest, image: ItemImage | null) {
  const cacheControl = new URL(req.url).searchParams.get('v')
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=300';

  if (!image) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (image.kind === 'redirect') {
    return NextResponse.redirect(image.url, { status: 302 });
  }

  if (req.headers.get('if-none-match') === image.etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: image.etag, 'Cache-Control': cacheControl },
    });
  }

  return new NextResponse(new Uint8Array(image.body), {
    headers: {
      'Content-Type': image.contentType,
      'Content-Length': String(image.body.length),
      'Cache-Control': cacheControl,
      ETag: image.etag,
    },
  });
}

export type ItemImageRoute = ReturnType<typeof itemImageRoute>;
