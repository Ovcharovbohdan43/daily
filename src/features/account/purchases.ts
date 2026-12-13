import { Platform } from 'react-native';
import Purchases, {
  INTRO_ELIGIBILITY_STATUS,
  PRODUCT_CATEGORY,
  type PurchasesPackage,
  type PurchasesStoreProduct,
} from 'react-native-purchases';

import { tr } from '@/i18n';

import { getAccount } from './session';

/**
 * App Store purchases through RevenueCat (react-native-purchases).
 *   - Pro: the «default» offering's monthly and annual packages, entitlement «daily_pro»;
 *   - AI packs: consumables PACKS (credits are added on our server, see supabase/functions/_shared/wallet.ts).
 * The user is identified in RevenueCat by the Supabase user id, so the server can read their purchases
 * with its secret key; the app itself never grants anything, it only asks the server to sync
 * (wallet.ts, which also keeps the RevenueCat user in step with sign-in).
 * Public SDK keys: EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY. In Expo Go the
 * SDK runs in preview mode and needs a Test Store key; real purchases need a development build.
 */
/**
 * EXPO_PUBLIC_REVENUECAT_TEST_KEY (test_...): RevenueCat's Test Store, purchases are simulated. Used
 * in development only; a release build always takes the store key (the server also ignores Test Store
 * purchases once AI_PAYWALL is on).
 */
const TEST_KEY = __DEV__ ? (process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY ?? '') : '';
const KEY =
  TEST_KEY ||
  (Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  }) ??
    '');

/** Consumable product id → credits. Same table as PACKS on the server. */
export const PACKS = { daily_ai_pack_500: 500, daily_ai_pack_1500: 1500 } as const;
export type PackId = keyof typeof PACKS;
const PACK_IDS = Object.keys(PACKS) as PackId[];

export function purchasesAvailable(): boolean {
  return !!KEY && Platform.OS !== 'web';
}

let configured = false;
let currentUser: string | null = null;

/** Called on every sign-in change: the RevenueCat user follows the Supabase user. Never throws. */
/** Identity changes run one after another (sign-out then sign-in in quick succession). */
let identifying: Promise<void> = Promise.resolve();

export function identifyPurchases(userId: string | null): Promise<void> {
  identifying = identifying.then(() => identify(userId));
  return identifying;
}

async function identify(userId: string | null): Promise<void> {
  if (!purchasesAvailable()) return;
  try {
    if (!configured) {
      Purchases.configure(userId ? { apiKey: KEY, appUserID: userId } : { apiKey: KEY });
      configured = true;
      currentUser = userId;
      return;
    }
    if (userId === currentUser) return;
    if (userId) await Purchases.logIn(userId);
    else if (!(await Purchases.isAnonymous())) await Purchases.logOut();
    currentUser = userId;
  } catch (e) {
    console.warn('[purchases] identify', e);
  }
}

export interface Plan {
  pkg: PurchasesPackage;
  /** Free trial length, when this user can still get one, e.g. { n: 7, unit: 'DAY' }. */
  trial: { n: number; unit: string } | null;
}

export interface Offer {
  monthly: Plan | null;
  annual: Plan | null;
  packs: { id: PackId; credits: number; product: PurchasesStoreProduct }[];
}

/** What the paywall shows. Throws when the store can't be reached. */
export async function loadOffer(): Promise<Offer> {
  if (!purchasesAvailable()) throw new Error('purchases_not_configured');
  const [offerings, products] = await Promise.all([
    Purchases.getOfferings(),
    Purchases.getProducts([...PACK_IDS], PRODUCT_CATEGORY.NON_SUBSCRIPTION).catch(() => [] as PurchasesStoreProduct[]),
  ]);
  const current = offerings.current;
  const subs = [current?.monthly, current?.annual].filter((p): p is PurchasesPackage => !!p);
  // Apple gives a trial once per subscription group: ask before promising one.
  const eligibility = subs.length
    ? await Purchases.checkTrialOrIntroductoryPriceEligibility(subs.map((p) => p.product.identifier)).catch(() => ({}) as Record<string, never>)
    : {};
  const plan = (pkg: PurchasesPackage | null | undefined): Plan | null => {
    if (!pkg) return null;
    const intro = pkg.product.introPrice;
    const eligible = (eligibility as Record<string, { status: INTRO_ELIGIBILITY_STATUS }>)[pkg.product.identifier]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
    return { pkg, trial: intro && intro.price === 0 && eligible ? { n: intro.periodNumberOfUnits, unit: intro.periodUnit } : null };
  };
  return {
    monthly: plan(current?.monthly),
    annual: plan(current?.annual),
    packs: PACK_IDS.flatMap((id) => {
      const product = products.find((p) => p.identifier === id);
      return product ? [{ id, credits: PACKS[id], product }] : [];
    }),
  };
}

export type BuyResult = 'ok' | 'cancelled';

function cancelled(e: unknown): boolean {
  return !!(e as { userCancelled?: boolean | null })?.userCancelled;
}

/** Buys Pro (a package) or a pack (a product). The caller then has the server pick it up (wallet.syncPurchases). */
export async function buy(item: { pkg: PurchasesPackage } | { product: PurchasesStoreProduct }): Promise<BuyResult> {
  // The purchase must land on the account that is signed in now, never on the previous one.
  const userId = getAccount().userId;
  if (!userId) throw new Error(tr().paywall.signInFirst);
  await identifyPurchases(userId);
  if ((await Purchases.getAppUserID()) !== userId) throw new Error(tr().paywall.failed);
  try {
    if ('pkg' in item) await Purchases.purchasePackage(item.pkg);
    else await Purchases.purchaseStoreProduct(item.product);
  } catch (e) {
    if (cancelled(e)) return 'cancelled';
    throw e;
  }
  return 'ok';
}

/**
 * RevenueCat's Customer Center: manage or cancel the subscription, ask for a refund, restore. The
 * server picks up any change on the next sync (the app syncs when it comes back to the foreground).
 */
export async function openCustomerCenter(): Promise<void> {
  const { default: RevenueCatUI } = await import('react-native-purchases-ui');
  await RevenueCatUI.presentCustomerCenter();
}

/** «Restore purchases»: only from a button, it may show the App Store sign-in. */
export async function restore(): Promise<void> {
  await Purchases.restorePurchases();
}
