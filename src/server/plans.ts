import { addDaysToDateStr, getGdlNow } from './slots.js';
import {
  LAUNCH_PRO_PROMO_END,
  LAUNCH_PRO_PROMO_END_DATE,
  isLaunchProPromoActive
} from '../shared/promo.js';

export { LAUNCH_PRO_PROMO_END, LAUNCH_PRO_PROMO_END_DATE, isLaunchProPromoActive };

export type PlanTier = 'FREE' | 'BASIC' | 'PRO';
export type CashPeriod = 'today' | 'week' | 'month' | 'year';

export const GRACE_DAYS = 3;

export interface PlanCapabilities {
  maxStaff: number;
  maxProducts: number;
  allowInventory: boolean;
  allowPromotions: boolean;
  cashPeriods: CashPeriod[];
  allowStaffCommissions: boolean;
  allowCsvExport: boolean;
  allowNoShowDetector: boolean;
  showAds: boolean;
}

export interface EffectivePlanInfo {
  storedTier: PlanTier;
  effectiveTier: PlanTier;
  planExpiresAt: string | null;
  graceEndsAt: string | null;
  inGracePeriod: boolean;
  isExpiredDowngrade: boolean;
  isLaunchPromo: boolean;
  capabilities: PlanCapabilities;
}

export function normalizePlanTier(raw?: string | null): PlanTier {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'PRO') return 'PRO';
  if (upper === 'BASIC') return 'BASIC';
  return 'FREE';
}

export function getCapabilitiesForTier(tier: PlanTier): PlanCapabilities {
  if (tier === 'PRO') {
    return {
      maxStaff: 999,
      maxProducts: 999,
      allowInventory: true,
      allowPromotions: true,
      cashPeriods: ['today', 'week', 'month', 'year'],
      allowStaffCommissions: true,
      allowCsvExport: true,
      allowNoShowDetector: true,
      showAds: false
    };
  }
  if (tier === 'BASIC') {
    return {
      maxStaff: 2,
      maxProducts: 5,
      allowInventory: false,
      allowPromotions: false,
      cashPeriods: ['today', 'week'],
      allowStaffCommissions: false,
      allowCsvExport: false,
      allowNoShowDetector: false,
      showAds: false
    };
  }
  return {
    maxStaff: 1,
    maxProducts: 0,
    allowInventory: false,
    allowPromotions: false,
    cashPeriods: ['today'],
    allowStaffCommissions: false,
    allowCsvExport: false,
    allowNoShowDetector: false,
    showAds: true
  };
}

export function resolveEffectivePlan(
  shop: { plan_tier?: string | null; plan_expires_at?: string | null },
  todayGdl: string = getGdlNow().date
): EffectivePlanInfo {
  const storedTier = normalizePlanTier(shop.plan_tier);
  const rawExp = shop.plan_expires_at?.trim() || null;
  const expDate = rawExp ? rawExp.slice(0, 10) : null;
  const todayDate = todayGdl.slice(0, 10);
  const hasTodayTime = todayGdl.length > 10;
  const isLaunchPromoRecord = storedTier === 'PRO' && rawExp === LAUNCH_PRO_PROMO_END;

  let effectiveTier: PlanTier = storedTier;
  let graceEndsAt: string | null = null;
  let inGracePeriod = false;
  let isExpiredDowngrade = false;
  let isLaunchPromo = false;

  if (isLaunchPromoRecord) {
    const isPromoExpired =
      (hasTodayTime && todayGdl > LAUNCH_PRO_PROMO_END) ||
      todayDate > LAUNCH_PRO_PROMO_END_DATE;
    if (isPromoExpired) {
      effectiveTier = 'FREE';
      isExpiredDowngrade = true;
    } else {
      effectiveTier = 'PRO';
      isLaunchPromo = true;
    }
  } else if (storedTier !== 'FREE' && expDate) {
    graceEndsAt = addDaysToDateStr(expDate, GRACE_DAYS);
    if (todayDate > graceEndsAt) {
      effectiveTier = 'FREE';
      isExpiredDowngrade = true;
    } else if (todayDate > expDate) {
      inGracePeriod = true;
    }
  }

  return {
    storedTier,
    effectiveTier,
    planExpiresAt: expDate,
    graceEndsAt,
    inGracePeriod,
    isExpiredDowngrade,
    isLaunchPromo,
    capabilities: getCapabilitiesForTier(effectiveTier)
  };
}
