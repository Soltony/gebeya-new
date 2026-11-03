import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { imageResponse } from '#modules/marketplace/infrastructure/scripts/item-image.route.js';
import { itemImagesScript } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/marketplace/merchants/:id/logo — a merchant's logo, resized and cacheable. */
export function merchantLogoRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { getMerchantLogo } = itemImagesScript(deps);
  /**
   * GET /api/marketplace/merchants/:id/logo?v=<updatedAt>
   *
   * The logo of an active merchant, public like item photos: the web shop shows
   * it next to the shop's name, and <img> tags carry no session. With `v` the
   * response is cached for a year — the version changes whenever the merchant does.
   */
  async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { id } = await params;
      if (!id || id.length > 64) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      return imageResponse(req, await getMerchantLogo(id));
    } catch (error) {
      console.error('[api/marketplace/merchants/logo]', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}
