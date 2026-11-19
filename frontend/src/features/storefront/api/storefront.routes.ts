import { cookies } from 'next/headers';
import { z } from 'zod';
import {
  bffRoute,
  parseWith,
  publicApiRoute,
  readJson,
  type RouteHandler,
} from '@/features/auth/api/api-route';
import {
  forward,
  inZone,
  notAuthenticated,
  type ForwardSpec,
} from '@/features/gebeya-core/api/forward';
import { backend } from '@/infrastructure/api/backend';
import { env } from '@/infrastructure/config/env';
import { logger } from '@/infrastructure/logging/logger';
import {
  SHOPPER_COOKIE,
  encodeShopperSession,
  getShopperSession,
  shopperCookieOptions,
  shopperSessionMaxAge,
  toShopperSession,
  type ShopperConnection,
} from './shopper-session';

/**
 * Route handlers for the web shop (/store) — re-exported by the thin files
 * under app/api/store. Browsing and pricing need no session; orders need the
 * shopper session, which a one-time code sent to the customer's phone starts.
 */

type IdParams = { id: string };
const id = (params: IdParams) => encodeURIComponent(params.id);

/** A web shop call that needs no session (catalogue, prices). */
export function storeForward<P = Record<string, string>>(spec: ForwardSpec<P>): RouteHandler<P> {
  return inZone(
    bffRoute<unknown, P>((base) => forward(backend(), base, spec, {})),
    'shopper',
  );
}

/** A web shop call with the shopper session; 401 without one (the shop then asks for the code). */
export function shopperForward<P = Record<string, string>>(spec: ForwardSpec<P>): RouteHandler<P> {
  return inZone(
    bffRoute<unknown, P>(async (base) => {
      const shopper = await getShopperSession();
      if (!shopper) throw notAuthenticated();
      return forward(backend().as(shopper.accessToken), base, spec, {});
    }),
    'shopper',
  );
}

/** /api/store/catalog */
export const catalog = storeForward('/storefront/catalog');

/** /api/store/catalog/[id] */
export const catalogItem = storeForward<IdParams>(
  ({ params }) => `/storefront/catalog/${id(params)}`,
);

/** /api/store/quote — prices one merchant's items as the order would be placed. */
export const quote = storeForward('/storefront/orders/quote');

/** /api/store/orders (GET mine, POST place one merchant's items) */
export const orders = shopperForward('/storefront/orders');

/** /api/store/orders/[id] */
export const order = shopperForward<IdParams>(({ params }) => `/storefront/orders/${id(params)}`);

/** /api/store/orders/[id]/cancel */
export const cancelOrder = shopperForward<IdParams>(
  ({ params }) => `/storefront/orders/${id(params)}/cancel`,
);

/** /api/store/orders/[id]/pay (GET status, POST send the USSD payment prompt) */
export const pay = shopperForward<IdParams>(({ params }) => `/storefront/orders/${id(params)}/pay`);

/** /api/store/customer-quote — the signed-in shopper's price with their loyalty points. */
export const customerQuote = shopperForward('/storefront/orders/customer-quote');

/** /api/store/orders/[id]/delivery-code — an order paid entirely with points: text the code. */
export const deliveryCode = shopperForward<IdParams>(
  ({ params }) => `/storefront/orders/${id(params)}/delivery-code`,
);

/** /api/store/orders/[id]/confirm-delivery — an order paid entirely with points: { code }. */
export const confirmDelivery = shopperForward<IdParams>(
  ({ params }) => `/storefront/orders/${id(params)}/confirm-delivery`,
);

/** /api/store/earn — the shopper's points and referral code. */
export const earn = shopperForward('/storefront/earn');

/** /api/store/earn/program — whether the program is running (anyone: shows the Earn links). */
export const earnProgram = storeForward('/storefront/earn/program');

/** /api/store/earn/points — the points history (?page=). */
export const earnPoints = shopperForward('/storefront/earn/points');

/** /api/store/earn/orders — orders placed with the shopper's code (?page=). */
export const earnOrders = shopperForward('/storefront/earn/orders');

/** /api/store/earn/register — get a referral code. */
export const earnRegister = shopperForward('/storefront/earn/register');

/** /api/store/earn/validate-code — check a referral code before ordering. */
export const earnValidateCode = shopperForward('/storefront/earn/validate-code');

const codeBody = z.object({ phone: z.string().trim().min(9).max(20) });
const verifyBody = codeBody.extend({ code: z.string().trim().min(1).max(12) });

/** POST /api/store/auth/code — texts a one-time code to the phone. */
export const requestCode = inZone(
  publicApiRoute(async ({ req, api }) => {
    const body = await readJson(req, parseWith(codeBody));
    const { data } = await api.post<unknown>('/shopper-auth/otp', body);
    return { data };
  }),
  'shopper',
);

/**
 * POST /api/store/auth/verify — checks the code; the backend starts a shopper
 * session, which the BFF keeps in its encrypted cookie.
 */
export const verifyCode = inZone(
  publicApiRoute<{ phone: string }>(async ({ req, api }) => {
    const body = await readJson(req, parseWith(verifyBody));
    const { data } = await api.post<ShopperConnection>('/shopper-auth/verify', body);
    const session = toShopperSession(data.phone, data.tokens);
    (await cookies()).set(
      SHOPPER_COOKIE,
      await encodeShopperSession(session, env().AUTH_SECRET),
      shopperCookieOptions(shopperSessionMaxAge(session)),
    );
    return { data: { phone: data.phone } };
  }),
  'shopper',
);

/** GET /api/store/auth/session — who is shopping (the phone), or null. */
export const session = inZone(
  bffRoute<{ phone: string | null }, Record<string, string>>(async () => {
    const shopper = await getShopperSession();
    return { data: { phone: shopper?.phone ?? null } };
  }),
  'shopper',
);

/** DELETE /api/store/auth/session — signs out (the backend session ends, the cookie goes). */
export const signOut = inZone(
  bffRoute<null, Record<string, string>>(async ({ correlationId }) => {
    const shopper = await getShopperSession();
    if (shopper) {
      await backend()
        .as(shopper.accessToken)
        .post('/shopper-auth/logout', undefined)
        .catch((error: unknown) =>
          logger.warn({ correlationId, err: String(error) }, 'Shopper logout failed'),
        );
    }
    (await cookies()).delete(SHOPPER_COOKIE);
    return { data: null };
  }),
  'shopper',
);
