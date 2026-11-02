import type { RewardType } from './lib/config';
import type { EarningState, PaymentState, SelfJoinCheck } from './lib/earn-rules';

/**
 * What /api/earn and /api/referral-code answer (backend
 * affiliates/infrastructure/scripts/{earn,transfers,withdrawals,referrals}.script.ts).
 */

export type ReferralStatus = {
  referred: boolean;
  affiliateName: string | null;
  canEnterCode: boolean;
};

/** Whether to show the Earn link, the money available (its dot), and points for the shop. */
export type EarnEntry = {
  visible: boolean;
  available: number;
  points: number;
  /** ETB a point buys in the shop; null when paying with points is off. */
  shopPointValue: number | null;
};

export type WithdrawalOffer = {
  gross: number;
  tax: number;
  net: number;
  /** Masked, e.g. ••••6789, or "your accounts". */
  account: string | null;
  needsReview: boolean;
  /** Why nothing can be withdrawn now, in customer words. */
  reason: string | null;
};

export type TransferPurpose = 'SHOP' | 'REPAYMENT' | 'WITHDRAWAL';

export type TransferSummary = {
  id: string;
  reference: string;
  purpose: TransferPurpose;
  status: string;
  points: number;
  amount: number;
  account: string;
  createdAt: string;
  completedAt: string | null;
};

export type PointsUseOption = {
  enabled: boolean;
  /** ETB one point buys for this use. */
  rate: number;
  minPoints: number;
  leftToday: number | null;
  leftThisMonth: number | null;
};

export type PointsUseOptions = {
  shop: PointsUseOption;
  repayment: PointsUseOption & { loans: Array<{ id: string; label: string; due: number }> };
  withdrawal: PointsUseOption & { account: string | null; autoApproveUpTo: number };
  transfers: TransferSummary[];
};

export type FriendProgress = 'JOINED' | 'ORDERED' | 'BORROWED' | 'REPAID' | 'NOT_COUNTED';

export type EarnOverview = {
  affiliate: {
    code: string;
    name: string;
    isCustomer: boolean;
    typeLabel: string;
    suspended: boolean;
    canChangeCode: boolean;
    joinedAt: string;
  } | null;
  program: {
    name: string;
    paused: boolean;
    rewardType: RewardType;
    headline: string | null;
    friendOffer: string | null;
    payoutNote: string;
    howItWorks: string[];
    monthlyCap: number | null;
    pointsPerBirr: number;
  } | null;
  join: SelfJoinCheck | null;
  showMoney: boolean;
  balances: {
    available: number;
    onHold: number;
    beingPaid: number;
    paidOut: number;
    nextReleaseAt: string | null;
  };
  withdraw: WithdrawalOffer | null;
  points: {
    balance: number;
    onHold: number;
    nextReleaseAt: string | null;
    pointValue: number;
    note: string;
  } | null;
  pointsUse: PointsUseOptions | null;
  thisMonth: { earned: number; earnedPoints: number; friendsJoined: number };
  friends: {
    total: number;
    items: Array<{
      id: string;
      phone: string;
      joinedAt: string;
      progress: FriendProgress;
      earned: number;
      earnedPoints: number;
    }>;
  };
  earnings: Array<{
    id: string;
    date: string;
    title: string;
    reason: string | null;
    availableFrom: string | null;
    amount: number;
    points: number | null;
    state: EarningState;
  }>;
  payments: Array<{
    id: string;
    date: string;
    amount: number;
    tax: number;
    state: PaymentState;
    withdrawal: boolean;
  }>;
};

export type EarnEarning = EarnOverview['earnings'][number];
export type EarnPayment = EarnOverview['payments'][number];

export type WithdrawResult = { net: number; account: string | null; inReview: boolean };

/** POST /api/earn bodies. */
export type EarnAction =
  | { action: 'JOIN' }
  | { action: 'CHANGE_CODE'; code: string }
  | { action: 'WITHDRAW' }
  | { action: 'WITHDRAW_POINTS'; points: number; requestId: string }
  | { action: 'REPAY_WITH_POINTS'; loanId: string; amount: number; requestId: string }
  | {
      action: 'SHOP_ORDER';
      merchantId: string;
      items: Array<{
        itemId: string;
        quantity: number;
        optionSelections: Array<{ optionValueId: string }>;
      }>;
      requestId: string;
    }
  | { action: 'CONFIRM_POINTS_DELIVERY'; orderId: string; code: string };
