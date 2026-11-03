import { Injectable } from '@nestjs/common';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import type { ScriptConsole } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { catalogScript } from '#modules/marketplace/infrastructure/scripts/catalog.script.js';
import { itemImagesScript } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import { takeRateLimit } from '#modules/telegram/infrastructure/rate-limit.js';
import {
  TELEGRAM_ORDERABLE_SELLING_OPTIONS,
  TelegramOrderError,
  telegramOrdersScript,
  WEB_CHANNEL,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramPaymentsScript } from '#modules/telegram/infrastructure/scripts/payments.script.js';
import type {
  CatalogFilters,
  ClientDetails,
  Storefront,
  StorefrontCart,
  StorefrontCatalogResult,
  StorefrontItemDetail,
  StorefrontOrder,
  StorefrontQuote,
} from '../application/storefront.ports.js';
import { webNotificationsScript } from './scripts/web-notifications.script.js';

const ORDERS_PER_WINDOW = 5;
const PROMPTS_PER_WINDOW = 5;
const WINDOW_MS = 10 * 60 * 1000;

/** The Telegram order rules' refusals, as Gebeya errors with the same status and message. */
async function refusals<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TelegramOrderError) throw gebeyaError(error.status, error.message);
    throw error;
  }
}

/**
 * The web shop on the moved marketplace scripts: the Telegram Mini App's
 * catalogue and order rules under the WEB channel, so web orders are priced,
 * stocked, paid (NIB USSD push or on YagoutPay's page, on delivery) and managed
 * by merchants exactly like Telegram orders.
 */
@Injectable()
export class ScriptStorefront implements Storefront {
  private readonly console: ScriptConsole;
  private readonly catalogs: ReturnType<typeof catalogScript>;
  private readonly images: ReturnType<typeof itemImagesScript>;
  private readonly orders: ReturnType<typeof telegramOrdersScript>;
  private readonly payments: ReturnType<typeof telegramPaymentsScript>;
  private readonly notifications: ReturnType<typeof webNotificationsScript>;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Storefront');
    this.console = deps.console;
    this.catalogs = catalogScript(deps);
    this.images = itemImagesScript(deps);
    this.orders = telegramOrdersScript(deps, WEB_CHANNEL);
    this.payments = telegramPaymentsScript(deps, WEB_CHANNEL);
    this.notifications = webNotificationsScript(deps);
  }

  async catalog(filters: CatalogFilters): Promise<StorefrontCatalogResult> {
    const sellingOptions = TELEGRAM_ORDERABLE_SELLING_OPTIONS;
    const [items, categories, merchants] = await Promise.all([
      this.catalogs.listCatalogItemsLean({
        search: filters.search?.slice(0, 100) || '',
        categoryId: filters.categoryId || '',
        merchantId: filters.merchantId || '',
        sellingOptions,
      }),
      this.catalogs.listActiveCategories({ sellingOptions }),
      this.catalogs.listActiveMerchantsLean({ sellingOptions }),
    ]);
    return {
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        currency: item.currency,
        discountedPrice: item.discountedPrice,
        bestDiscount: item.bestDiscount,
        image: this.images.itemImageUrl(item.id, 0, item.updatedAt, 400),
        merchant: item.merchant,
        category: item.category,
        inStock: item.inStock,
        hasOptions: item._count.optionGroups > 0,
        createdAt: item.createdAt.toISOString(),
      })),
      categories: categories.map((c) => ({ id: c.id, name: c.name })),
      merchants: merchants.map((m) => ({
        id: m.id,
        name: m.name,
        logo: m.hasLogo ? this.images.merchantLogoUrl(m.id, m.updatedAt) : null,
      })),
    };
  }

  async item(id: string): Promise<StorefrontItemDetail | null> {
    const item = await this.catalogs.getCatalogItem(id);
    if (item?.merchant.status !== 'ACTIVE' || !this.orders.isTelegramOrderable(item)) return null;
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      price: item.price,
      currency: item.currency,
      images: this.catalogs.parseItemImages(item.imageUrl).map((_, index) => ({
        large: this.images.itemImageUrl(item.id, index, item.updatedAt, 960),
        thumb: this.images.itemImageUrl(item.id, index, item.updatedAt, 200),
      })),
      merchant: { id: item.merchant.id, name: item.merchant.name },
      category: item.category,
      bestDiscount: item.bestDiscount,
      offers: item.offers,
      optionGroups: item.optionGroups
        .filter((g) => g.values.length > 0)
        .map((g) => ({
          id: g.id,
          name: g.name,
          values: g.values.map((v) => ({ id: v.id, label: v.label, priceDelta: v.priceDelta })),
        })),
      requiresMerchantConfirmation: item.requiresMerchantAvailabilityConfirmation,
      stock: item.stock,
      inStock: item.inStock,
    };
  }

  quote(cart: StorefrontCart): Promise<StorefrontQuote> {
    return refusals(() => this.orders.quoteTelegramOrder(cart));
  }

  listOrders(phone: string): Promise<StorefrontOrder[]> {
    return this.orders.listTelegramOrders(phone);
  }

  async placeOrder(phone: string, cart: StorefrontCart): Promise<{ id: string; status: string }> {
    if (!takeRateLimit(`web-order:${phone}`, ORDERS_PER_WINDOW, WINDOW_MS)) {
      throw gebeyaError(429, 'Too many orders in a short time. Please try again in a few minutes.');
    }
    const order = await refusals(() =>
      this.orders.createTelegramOrder({ borrowerId: phone }, cart),
    );
    void this.notifications.notifyWebOrderUpdate(order.id, 'CREATED');
    return { id: order.id, status: order.status };
  }

  order(phone: string, orderId: string): Promise<StorefrontOrder | null> {
    return this.orders.getTelegramOrder(phone, orderId);
  }

  cancelOrder(phone: string, orderId: string, reason: string): Promise<void> {
    return refusals(() => this.orders.cancelTelegramOrder({ borrowerId: phone }, orderId, reason));
  }

  paymentStatus(phone: string, orderId: string): Promise<StorefrontOrder | null> {
    // The bank is asked after answering, so a slow bank never holds up the
    // page; the next poll shows what it settled.
    void this.settlePayments(phone, orderId).catch((error: unknown) =>
      this.console.error('[web-shop-pay] background status check failed', {
        orderId,
        error: String(error),
      }),
    );
    return this.orders.getTelegramOrder(phone, orderId);
  }

  async pay(
    phone: string,
    orderId: string,
    client: ClientDetails,
    method?: string,
  ): Promise<StorefrontOrder | null> {
    if (!takeRateLimit(`web-pay:${phone}`, PROMPTS_PER_WINDOW, WINDOW_MS)) {
      throw gebeyaError(429, 'Too many payment attempts. Please try again in a few minutes.');
    }
    // Settle what the bank already knows before sending another prompt.
    await this.settlePayments(phone, orderId);
    await refusals(() =>
      this.payments.payTelegramOrder({ borrowerId: phone }, orderId, client, { method }),
    );
    return this.orders.getTelegramOrder(phone, orderId);
  }

  private async settlePayments(phone: string, orderId: string): Promise<void> {
    for (const transition of await this.payments.refreshTelegramOrderPayment(phone, orderId)) {
      void this.notifications.notifyWebPaymentUpdate(transition);
    }
  }
}
