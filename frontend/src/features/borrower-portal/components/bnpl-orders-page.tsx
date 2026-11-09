'use client';

/* Moved from gebeya/src/app/bnpl/orders/page.tsx; imports adapted to AppCore. */
import { useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  CreditCard,
  Loader2,
  Mail,
  MapPin,
  Package,
  PackageCheck,
  Phone,
  ShoppingBag,
  Truck,
  XCircle,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { Textarea } from '@/shared/shadcn/textarea';
import { Checkbox } from '@/shared/shadcn/checkbox';
import {
  MiniHeader,
  MiniTabBar,
  ORDERS_SEEN_EVENT,
  tabHref,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  firstImage,
  ItemPhoto,
  MiniSheet,
  Money,
  Pill,
  shortDate,
  shortRef,
  Skeleton,
  type Tone,
} from '@/features/borrower-portal/components/mini/ui';

declare global {
  interface Window {
    myJsChannel?: { postMessage: (msg: string) => void };
  }
}

const MERCHANT_RESPONDED_STATUSES = ['PENDING_DELIVERY', 'ON_DELIVERY', 'CANCELLED'];

const getSeenOrderResponsesKey = (borrowerId: string) => `bnpl_seen_order_responses:${borrowerId}`;

const orderStatusTabs = [
  {
    value: 'active',
    label: 'Active',
    statuses: [
      'PENDING',
      'PENDING_MERCHANT_CONFIRMATION',
      'CONFIRMED',
      'SHIPPED',
      'PENDING_DELIVERY',
      'ON_DELIVERY',
    ],
    empty: 'No active orders.',
  },
  {
    value: 'delivered',
    label: 'Delivered',
    statuses: ['DELIVERED'],
    empty: 'No delivered orders.',
  },
  {
    value: 'cancelled',
    label: 'Cancelled',
    statuses: ['CANCELLED'],
    empty: 'No cancelled orders.',
  },
] as const;

/** Each status in the customer's words (never the raw code). */
const STATUS: Record<string, { label: string; tone: Tone; icon: typeof Clock }> = {
  PENDING: { label: 'Pending', tone: 'amber', icon: Clock },
  PENDING_MERCHANT_CONFIRMATION: { label: 'Waiting for the shop', tone: 'amber', icon: Clock },
  CONFIRMED: { label: 'Confirmed', tone: 'blue', icon: CheckCircle2 },
  SHIPPED: { label: 'Shipped', tone: 'blue', icon: Truck },
  PENDING_DELIVERY: { label: 'Preparing delivery', tone: 'blue', icon: Package },
  ON_DELIVERY: { label: 'On the way', tone: 'blue', icon: Truck },
  DELIVERED: { label: 'Delivered', tone: 'green', icon: PackageCheck },
  CANCELLED: { label: 'Cancelled', tone: 'red', icon: XCircle },
};
const statusOf = (status: string) =>
  STATUS[status] ?? {
    label: status.replace(/_/g, ' ').toLowerCase(),
    tone: 'neutral',
    icon: Package,
  };

/** Placed → confirmed → delivered, for the order's progress line. */
const PROGRESS: Array<{ label: string; reached: string[] }> = [
  { label: 'Placed', reached: Object.keys(STATUS).filter((s) => s !== 'CANCELLED') },
  {
    label: 'Confirmed',
    reached: ['CONFIRMED', 'SHIPPED', 'PENDING_DELIVERY', 'ON_DELIVERY', 'DELIVERED'],
  },
  { label: 'Delivered', reached: ['DELIVERED'] },
];

import { Suspense } from 'react';

import { bffFetch } from '@/infrastructure/api/bff-fetch';

/** Loyalty points used on an order (its LOYALTY_POINTS discounts): points and ETB, or null. */
function loyaltyPointsOf(order: any): { points: number; amount: number } | null {
  let points = 0;
  let cents = 0;
  for (const it of order?.orderItems ?? []) {
    for (const d of it?.discounts ?? []) {
      if (d?.type !== 'LOYALTY_POINTS') continue;
      points += Number(d.value) || 0;
      cents += Math.round((Number(d.amount) || 0) * 100);
    }
  }
  return points > 0 ? { points, amount: cents / 100 } : null;
}
function BnplOrdersPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const borrowerId = searchParams?.get('borrowerId') || searchParams?.get('borrowerid') || '';
  const { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [activeTab, setActiveTab] = useState<(typeof orderStatusTabs)[number]['value']>('active');
  const [seenOrderResponses, setSeenOrderResponses] = useState<Set<string>>(new Set());

  // Delivery confirmation flow state
  const [deliveryOrderId, setDeliveryOrderId] = useState<string | null>(null);
  const [deliveryStep, setDeliveryStep] = useState<'agreement' | 'otp' | 'idle'>('idle');
  const [agreementContent, setAgreementContent] = useState('');
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [loadingAgreement, setLoadingAgreement] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  // Development SMS bypass (backend ALLOW_SMS_BYPASS): the code, since no SMS went out.
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Merchant replies that were new when the page opened: marked "New" for this visit,
  // although opening their tab records them as seen straight away.
  const [arrivedUnseen, setArrivedUnseen] = useState<Set<string> | null>(null);

  const load = () => {
    if (!borrowerId) return;
    bffFetch(`/api/bnpl/orders?borrowerId=${encodeURIComponent(borrowerId)}`)
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setOrders(list);
        setArrivedUnseen((prev) => {
          if (prev) return prev;
          let seen = new Set<string>();
          try {
            const stored = window.localStorage.getItem(getSeenOrderResponsesKey(borrowerId));
            seen = new Set<string>(stored ? JSON.parse(stored) : []);
          } catch {
            /* storage unavailable: nothing counts as seen */
          }
          return new Set(
            list
              .filter((o: any) => MERCHANT_RESPONDED_STATUSES.includes(o.status))
              .map((o: any) => `${o.id}:${o.status}`)
              .filter((signature: string) => !seen.has(signature)),
          );
        });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  };

  useEffect(() => {
    load();
  }, [borrowerId]);

  useEffect(() => {
    if (!borrowerId) return;
    const stored = window.localStorage.getItem(getSeenOrderResponsesKey(borrowerId));
    setSeenOrderResponses(new Set<string>(stored ? JSON.parse(stored) : []));
  }, [borrowerId]);

  useEffect(() => {
    if (!borrowerId) return;
    const tab = orderStatusTabs.find((entry) => entry.value === activeTab);
    if (!tab) return;

    const nextSeen = new Set(seenOrderResponses);
    let changed = false;

    for (const order of orders) {
      if (!(tab.statuses as readonly string[]).includes(order.status)) continue;
      if (!MERCHANT_RESPONDED_STATUSES.includes(order.status)) continue;
      const signature = `${order.id}:${order.status}`;
      if (!nextSeen.has(signature)) {
        nextSeen.add(signature);
        changed = true;
      }
    }

    if (!changed) return;
    const serialized = JSON.stringify(Array.from(nextSeen));
    window.localStorage.setItem(getSeenOrderResponsesKey(borrowerId), serialized);
    setSeenOrderResponses(nextSeen);
    window.dispatchEvent(new Event(ORDERS_SEEN_EVENT));
  }, [activeTab, borrowerId, orders, seenOrderResponses]);

  // Auto-expand first order
  useEffect(() => {
    if (orders.length > 0 && Object.keys(expanded).length === 0) {
      setExpanded({ [orders[0].id]: true });
    }
  }, [orders]);

  const toggle = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const fmtCurr = (v: number) =>
    new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      v,
    );

  const confirmDelivered = async (orderId: string) => {
    setConfirming(orderId);
    try {
      const res = await bffFetch('/api/bnpl/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: orderId, status: 'DELIVERED' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to confirm delivery');
      }
      const order = orders.find((o) => o.id === orderId);
      const isDirectPayment = order?.paymentType === 'DIRECT';
      toast({
        title: 'Delivery confirmed',
        description: isDirectPayment
          ? 'Your order has been marked as delivered.'
          : 'Your order has been marked as delivered and the loan has been disbursed.',
      });
      load();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setConfirming(null);
    }
  };

  // Step 1: User clicks "Confirm delivered" → fetch agreement and show it
  const startDeliveryConfirmation = async (orderId: string) => {
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;

    setDeliveryOrderId(orderId);
    setAgreementAccepted(false);
    setOtpCode('');

    // Points orders have no loan, so no agreement: straight to the delivery code.
    if (order.paymentType === 'POINTS') {
      await sendDeliveryOtp(orderId);
      return;
    }

    setLoadingAgreement(true);
    setDeliveryStep('agreement');

    try {
      // Get the provider ID from the order's loan application product
      const providerId = order.loanApplication?.product?.providerId;
      if (providerId) {
        const res = await bffFetch(
          `/api/bnpl/delivery-agreement?providerId=${encodeURIComponent(providerId)}`,
        );
        const data = await res.json();
        setAgreementContent(data?.content || '');
      } else {
        setAgreementContent('');
      }
    } catch {
      setAgreementContent('');
    } finally {
      setLoadingAgreement(false);
    }
  };

  // Step 2: Agreement accepted → handle based on payment type
  const handleAgreementAccepted = async () => {
    if (!deliveryOrderId) return;
    const order = orders.find((o) => o.id === deliveryOrderId);
    if (!order) return;

    if (order.paymentType === 'DIRECT') {
      // Direct payment: initiate mini app payment, then confirm delivery
      await handleDirectPayment(order);
    } else {
      // BNPL: send OTP, then verify, then confirm delivery
      await sendDeliveryOtp(deliveryOrderId);
    }
  };

  // BNPL flow: send OTP
  const sendDeliveryOtp = async (orderId: string) => {
    setOtpSending(true);
    try {
      const res = await bffFetch('/api/delivery-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to send OTP');
      }
      const sent: { devCode?: string } = await res.json().catch(() => ({}));
      const devCode = typeof sent.devCode === 'string' ? sent.devCode : null;
      setDevOtp(devCode);
      if (devCode) setOtpCode(devCode);
      toast({
        title: 'OTP Sent',
        description: devCode
          ? 'Test mode: no SMS was sent. The code is filled in for you.'
          : 'A verification code has been sent to your phone.',
      });
      setDeliveryStep('otp');
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setOtpSending(false);
    }
  };

  // BNPL flow: verify OTP then confirm delivery
  const verifyOtpAndConfirm = async () => {
    if (!deliveryOrderId || !otpCode) return;
    setOtpVerifying(true);
    try {
      const pointsOrder = orders.find((o) => o.id === deliveryOrderId);
      // Paid entirely with loyalty points: the code and the delivery are
      // confirmed together, for the logged-in customer only.
      if (pointsOrder?.paymentType === 'POINTS' && loyaltyPointsOf(pointsOrder)) {
        const res = await bffFetch('/api/bnpl/orders', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: deliveryOrderId, status: 'DELIVERED', deliveryCode: otpCode }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Invalid or expired code');
        }
        toast({
          title: 'Delivery confirmed',
          description: 'Your order is delivered and paid with your points.',
        });
        closeDeliveryDialog();
        load();
        return;
      }
      // A points order of the retired affiliate program (test data only) can't be confirmed.
      if (pointsOrder?.paymentType === 'POINTS') {
        throw new Error('This order can’t be confirmed. Please cancel it and order again.');
      }
      const verifyRes = await bffFetch('/api/delivery-otp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: deliveryOrderId, code: otpCode }),
      });
      if (!verifyRes.ok) {
        const err = await verifyRes.json().catch(() => ({}));
        throw new Error(err.error || 'Invalid or expired OTP');
      }
      // OTP verified, confirm delivery
      await confirmDelivered(deliveryOrderId);
      closeDeliveryDialog();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setOtpVerifying(false);
    }
  };

  // Direct payment flow: initiate payment through the NIB payment gateway (mini app)
  const handleDirectPayment = async (order: any) => {
    setPaymentProcessing(true);
    try {
      // Call the dedicated direct-payment initiation API
      const res = await bffFetch('/api/direct-payment/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          amount: order.totalAmount,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to initiate payment.');
      }

      const { paymentToken, transactionId } = await res.json();

      // Post payment token to Super App mini app channel
      if (typeof window !== 'undefined' && window.myJsChannel?.postMessage) {
        window.myJsChannel.postMessage(
          JSON.stringify({
            action: 'pay',
            paymentToken,
            transactionId,
            orderId: order.id,
            amount: order.totalAmount,
            currency: order.currency || 'ETB',
            merchantName: order.merchant?.name || '',
          }),
        );

        closeDeliveryDialog();
        toast({
          title: 'Processing Payment',
          description:
            'Your payment request has been sent. You will be notified once it is confirmed.',
        });
      } else {
        throw new Error(
          'Could not communicate with the payment app. Please open this page inside the Super App.',
        );
      }
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setPaymentProcessing(false);
    }
  };

  const closeDeliveryDialog = () => {
    setDeliveryOrderId(null);
    setDeliveryStep('idle');
    setAgreementContent('');
    setAgreementAccepted(false);
    setOtpCode('');
    setDevOtp(null);
  };

  const openCancelDialog = (orderId: string) => {
    setCancelOrderId(orderId);
    setCancelReason('');
    setCancelDialogOpen(true);
  };

  const cancelOrder = async () => {
    if (!cancelOrderId) return;
    setCancelling(true);
    try {
      const res = await bffFetch('/api/bnpl/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: cancelOrderId,
          status: 'CANCELLED',
          cancelReason: cancelReason || 'Cancelled by borrower',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to cancel order');
      }
      toast({
        title: 'Order cancelled',
        description: 'Your order has been cancelled successfully.',
      });
      setCancelDialogOpen(false);
      load();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setCancelling(false);
    }
  };

  // Get first item for summary display
  const getFirstItem = (o: any) => {
    const first = o.orderItems?.[0];
    if (!first) return { name: 'Order', imageUrl: null };
    const raw = first.item?.imageUrl;
    let imageUrl = raw || null;
    // imageUrl may be a JSON array like '["url1","url2"]'
    if (imageUrl && imageUrl.trim().startsWith('[')) {
      try {
        const arr = JSON.parse(imageUrl);
        imageUrl = Array.isArray(arr) && arr.length > 0 ? arr[0] : null;
      } catch {
        /* use raw */
      }
    }
    return { name: first.item?.name || 'Item', imageUrl };
  };

  const getOrdersForTab = (tabValue: (typeof orderStatusTabs)[number]['value']) => {
    const tab = orderStatusTabs.find((entry) => entry.value === tabValue);
    if (!tab) return orders;
    return orders.filter((order) => (tab.statuses as readonly string[]).includes(order.status));
  };

  const getTabNotificationCount = (tabValue: (typeof orderStatusTabs)[number]['value']) => {
    const tab = orderStatusTabs.find((entry) => entry.value === tabValue);
    if (!tab) return 0;

    return orders.filter((order) => {
      if (!(tab.statuses as readonly string[]).includes(order.status)) return false;
      if (!MERCHANT_RESPONDED_STATUSES.includes(order.status)) return false;
      return !seenOrderResponses.has(`${order.id}:${order.status}`);
    }).length;
  };

  const totalUnseen = orderStatusTabs.reduce(
    (sum, tab) => sum + getTabNotificationCount(tab.value),
    0,
  );

  const renderOrders = (tabValue: (typeof orderStatusTabs)[number]['value']) => {
    const tabOrders = getOrdersForTab(tabValue);

    if (!loaded) {
      return (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(card, 'flex items-center gap-3 p-4')}>
              <Skeleton className="h-14 w-14 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-4 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (tabOrders.length === 0) {
      return tabValue === 'active' ? (
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" />}
          title="No active orders"
          text="Orders you place show here until they are delivered."
          action={
            <Link href={tabHref.shop(borrowerId)} className={cn(btn.primary, 'w-full')}>
              Go to the shop
            </Link>
          }
        />
      ) : tabValue === 'delivered' ? (
        <EmptyState
          tone="green"
          icon={<PackageCheck className="h-8 w-8" />}
          title="No delivered orders yet"
          text="Orders you have received show here."
        />
      ) : (
        <EmptyState
          tone="neutral"
          icon={<XCircle className="h-8 w-8" />}
          title="No cancelled orders"
          text="Orders cancelled by you or the shop show here."
        />
      );
    }

    return (
      <div className="space-y-3">
        {tabOrders.map((o) => {
          const isOpen = expanded[o.id] || false;
          const firstItem = getFirstItem(o);
          const more = (o.orderItems?.length ?? 0) - 1;
          const st = statusOf(o.status);
          const direct = o.paymentType === 'DIRECT';
          const points = o.paymentType === 'POINTS';
          const unseen = Boolean(arrivedUnseen?.has(`${o.id}:${o.status}`));
          const imageUrl = firstImage(o.orderItems?.[0]?.item?.imageUrl);
          const cancellable = o.status !== 'DELIVERED' && o.status !== 'CANCELLED';
          const loyalty = loyaltyPointsOf(o);
          return (
            <div key={o.id} className={cn(card, 'overflow-hidden')}>
              <button
                type="button"
                onClick={() => toggle(o.id)}
                aria-expanded={isOpen}
                className="mini-pressable flex w-full items-start gap-3 p-4 text-left"
              >
                <ItemPhoto
                  src={imageUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-2xl bg-white ring-1 ring-stone-200"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-semibold text-stone-900">
                      {firstItem.name}
                      {more > 0 ? (
                        <span className="font-normal text-stone-500"> +{more} more</span>
                      ) : null}
                    </span>
                    <Money
                      amount={o.totalAmount}
                      className="shrink-0 text-[15px] font-bold text-stone-900"
                    />
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-stone-500">
                    {o.merchant?.name ?? 'Shop'} · {shortDate(o.createdAt)}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Pill tone={st.tone}>{st.label}</Pill>
                    <Pill tone={direct ? 'green' : points ? 'amber' : 'brand'}>
                      {direct ? (
                        <>
                          <Truck className="h-3 w-3" />
                          Pay on delivery
                        </>
                      ) : points ? (
                        <>
                          <Coins className="h-3 w-3" />
                          Paid with points
                        </>
                      ) : (
                        <>
                          <CreditCard className="h-3 w-3" />
                          Pay later
                        </>
                      )}
                    </Pill>
                    {unseen ? (
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-red-600">
                        <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden />
                        New
                      </span>
                    ) : null}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    'mt-1 h-5 w-5 shrink-0 text-stone-400 transition-transform',
                    isOpen && 'rotate-180',
                  )}
                />
              </button>

              {isOpen && (
                <div className="space-y-4 border-t border-stone-100 px-4 pb-4 pt-4">
                  {o.status !== 'CANCELLED' && <OrderProgress status={o.status} />}

                  {o.status === 'ON_DELIVERY' && (
                    <p className="rounded-2xl bg-sky-50 p-3.5 text-[13px] leading-snug text-sky-900">
                      {direct
                        ? `Got your items? Confirm the delivery, then pay ${fmtCurr(o.totalAmount)} ETB in the NIB app.`
                        : points
                          ? 'Got your items? Confirm the delivery with the code we send you.'
                          : 'Got your items? Confirm the delivery to start your loan and pay the shop.'}
                    </p>
                  )}

                  {o.status === 'CANCELLED' && o.cancelReason && (
                    <div className="flex items-start gap-2.5 rounded-2xl bg-red-50 p-3.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      <div>
                        <p className="text-sm font-semibold text-red-800">
                          Cancelled by {o.cancelledBy === 'MERCHANT' ? 'the shop' : 'you'}
                        </p>
                        <p className="mt-0.5 text-[13px] text-red-700">{o.cancelReason}</p>
                      </div>
                    </div>
                  )}

                  <dl className="space-y-2.5 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-stone-500">Order</dt>
                      <dd className="font-medium tabular-nums text-stone-900">{shortRef(o.id)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-stone-500">Placed</dt>
                      <dd className="text-stone-900">{fmtDate(o.createdAt)}</dd>
                    </div>
                    {loyalty ? (
                      <div className="flex justify-between gap-4">
                        <dt className="text-stone-500">Loyalty points</dt>
                        <dd className="text-right tabular-nums text-stone-900">
                          −{fmtCurr(loyalty.amount)} ETB
                          <span className="block text-[12px] text-stone-500">
                            {loyalty.points.toLocaleString('en-US')} points
                          </span>
                        </dd>
                      </div>
                    ) : null}
                    <div className="flex justify-between gap-4">
                      <dt className="text-stone-500">Items</dt>
                      <dd className="text-right text-stone-900">
                        {o.orderItems?.map((it: any) => (
                          <span key={it.id} className="block">
                            {it.quantity} × {it.item?.name}
                          </span>
                        ))}
                      </dd>
                    </div>
                  </dl>

                  {o.merchant && (
                    <div className="rounded-2xl bg-stone-50 p-3.5">
                      <p className="text-sm font-semibold text-stone-900">{o.merchant.name}</p>
                      {o.merchant.contactPersonName && (
                        <p className="text-[13px] text-stone-600">{o.merchant.contactPersonName}</p>
                      )}
                      {o.merchant.additionalContactInfo && (
                        <p className="mt-1 flex items-start gap-1.5 text-[13px] text-stone-600">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {o.merchant.additionalContactInfo}
                        </p>
                      )}
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {o.merchant.contactPersonPhone && (
                          <a
                            href={`tel:${o.merchant.contactPersonPhone}`}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-stone-800 ring-1 ring-inset ring-stone-200"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            {o.merchant.contactPersonPhone}
                          </a>
                        )}
                        {o.merchant.contactPersonEmail && (
                          <a
                            href={`mailto:${o.merchant.contactPersonEmail}`}
                            className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-stone-800 ring-1 ring-inset ring-stone-200"
                          >
                            <Mail className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{o.merchant.contactPersonEmail}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {(o.status === 'ON_DELIVERY' || cancellable) && (
                    <div className="space-y-2">
                      {o.status === 'ON_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() => startDeliveryConfirmation(o.id)}
                          disabled={confirming === o.id || (otpSending && deliveryOrderId === o.id)}
                          className={cn(btn.primary, 'w-full')}
                        >
                          {confirming === o.id || (otpSending && deliveryOrderId === o.id) ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : direct ? (
                            'Confirm delivery and pay'
                          ) : (
                            'Confirm delivery'
                          )}
                        </button>
                      )}
                      {cancellable && (
                        <button
                          type="button"
                          onClick={() => openCancelDialog(o.id)}
                          className={cn(btn.danger, 'h-11 w-full')}
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader title="My orders" subtitle="Follow your orders and confirm deliveries" />

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 pb-6 pt-4">
        <div className="grid grid-cols-3 rounded-full bg-stone-200/70 p-1" role="tablist">
          {orderStatusTabs.map((tab) => {
            const count = getOrdersForTab(tab.value).length;
            const notificationCount = getTabNotificationCount(tab.value);
            const active = activeTab === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.value)}
                className={cn(
                  'relative flex h-10 items-center justify-center gap-1 rounded-full text-[13px] font-semibold transition',
                  active ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600',
                )}
              >
                {tab.label}
                <span className="tabular-nums opacity-60">{loaded ? count : ''}</span>
                {notificationCount > 0 && (
                  <span
                    className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-red-600"
                    aria-label={`${notificationCount} new`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {renderOrders(activeTab)}
      </main>

      <MiniTabBar active="orders" borrowerId={borrowerId} ordersBadge={totalUnseen} />

      {/* Cancel confirmation */}
      <MiniSheet
        open={cancelDialogOpen}
        onOpenChange={(open) => !cancelling && setCancelDialogOpen(open)}
        title="Cancel this order?"
        description="The shop is told right away. This can't be undone."
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={btn.outline}
              onClick={() => setCancelDialogOpen(false)}
              disabled={cancelling}
            >
              Keep order
            </button>
            <button
              type="button"
              className={cn(btn.primary, 'bg-red-600 text-white hover:bg-red-700')}
              onClick={cancelOrder}
              disabled={cancelling}
            >
              {cancelling ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Cancel order'}
            </button>
          </div>
        }
      >
        <label htmlFor="cancel-reason" className="text-sm font-medium text-stone-700">
          Reason (optional)
        </label>
        <Textarea
          id="cancel-reason"
          placeholder="Why are you cancelling this order?"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          rows={3}
          className="mt-1.5 rounded-2xl"
        />
      </MiniSheet>

      {/* Delivery agreement */}
      <MiniSheet
        open={deliveryStep === 'agreement'}
        onOpenChange={(open) => {
          if (!open) closeDeliveryDialog();
        }}
        title="Confirm the delivery"
        description="Please read and accept the delivery agreement to continue."
        footer={
          <div className="space-y-3">
            <label
              htmlFor="accept-delivery-agreement"
              className="flex items-start gap-3 text-sm text-stone-800"
            >
              <Checkbox
                id="accept-delivery-agreement"
                checked={agreementAccepted}
                onCheckedChange={(v) => setAgreementAccepted(v === true)}
                className="mt-0.5"
              />
              I received my items and accept the delivery agreement
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={btn.outline} onClick={closeDeliveryDialog}>
                Not now
              </button>
              <button
                type="button"
                className={btn.primary}
                onClick={handleAgreementAccepted}
                disabled={!agreementAccepted || otpSending || paymentProcessing}
              >
                {otpSending || paymentProcessing ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  'Continue'
                )}
              </button>
            </div>
          </div>
        }
      >
        {loadingAgreement ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
          </div>
        ) : agreementContent ? (
          <div className="whitespace-pre-wrap rounded-2xl bg-stone-50 p-4 text-sm leading-relaxed text-stone-700">
            {agreementContent}
          </div>
        ) : (
          <p className="rounded-2xl bg-stone-50 p-4 text-center text-sm text-stone-500">
            There are no extra terms for this delivery.
          </p>
        )}
      </MiniSheet>

      {/* One-time code (pay later and points) */}
      <MiniSheet
        open={deliveryStep === 'otp'}
        onOpenChange={(open) => {
          if (!open) closeDeliveryDialog();
        }}
        title="Enter the code"
        description="We sent a 6-digit code to your phone. Enter it to confirm the delivery."
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btn.outline} onClick={closeDeliveryDialog}>
              Cancel
            </button>
            <button
              type="button"
              className={btn.primary}
              onClick={verifyOtpAndConfirm}
              disabled={otpCode.length !== 6 || otpVerifying || confirming !== null}
            >
              {otpVerifying || confirming !== null ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                'Confirm delivery'
              )}
            </button>
          </div>
        }
      >
        {devOtp && (
          <p
            role="note"
            className="mb-3 rounded-2xl border border-dashed border-amber-400 bg-amber-50 p-3 text-xs text-amber-900"
          >
            Test mode: no SMS was sent. Your code is{' '}
            <span className="font-mono font-bold tracking-widest">{devOtp}</span>
          </p>
        )}
        <input
          value={otpCode}
          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="6-digit code"
          placeholder="••••••"
          className="h-16 w-full rounded-2xl border border-stone-200 bg-stone-50 text-center font-mono text-3xl font-bold tracking-[0.5em] text-stone-900 outline-none focus:border-shop-deep focus:bg-white focus:ring-2 focus:ring-shop/30"
          autoFocus
        />
        <button
          type="button"
          className="mt-3 text-sm font-semibold text-shop-deeper disabled:opacity-50"
          onClick={() => deliveryOrderId && sendDeliveryOtp(deliveryOrderId)}
          disabled={otpSending}
        >
          {otpSending ? 'Sending…' : "Didn't get it? Send a new code"}
        </button>
      </MiniSheet>
    </div>
  );
}

/** Placed → confirmed → delivered. */
function OrderProgress({ status }: { status: string }) {
  return (
    <ol className="grid grid-cols-3" aria-label="Order progress">
      {PROGRESS.map((step, i) => {
        const done = step.reached.includes(status);
        return (
          <li key={step.label} className="relative flex flex-col items-center gap-1.5 text-center">
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  'absolute right-1/2 top-[11px] h-[3px] w-full -translate-x-3 rounded-full',
                  done ? 'bg-emerald-600' : 'bg-stone-200',
                )}
              />
            )}
            <span
              className={cn(
                'relative z-[1] flex h-6 w-6 items-center justify-center rounded-full',
                done ? 'bg-emerald-600 text-white' : 'bg-stone-200',
              )}
            >
              {done ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-stone-400" />
              )}
            </span>
            <span
              className={cn('text-xs', done ? 'font-semibold text-stone-900' : 'text-stone-500')}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function BnplOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl space-y-3 px-4 pt-20">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-3xl" />
          ))}
        </div>
      }
    >
      <BnplOrdersPageInner />
    </Suspense>
  );
}
