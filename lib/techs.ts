import { PRICING_TIER_KEYS } from '@/constants/nailTechOptions';
import type { NailTechProfile, PricingTier, PricingTierKey } from '@/contexts/AuthContext';
import { db } from '@/firebase/config';
import { buildFullName } from '@/lib/utils';
import { type DocumentData, doc, getDocFromServer } from 'firebase/firestore';

/** A nail tech as shown to customers. */
export type Tech = {
  id: string;
  name: string;
  location: string;
  isTech: boolean;
  /** Made up, for Apple's reviewers. */
  isSample: boolean;
  profile: NailTechProfile;
};

export function toTech(id: string, data: DocumentData): Tech {
  const profile: NailTechProfile = data.nailTechProfile ?? {};
  return {
    id,
    name: buildFullName(data.firstName, data.lastName, 'Unnamed Tech'),
    location: profile.location || data.location || '',
    isTech: Array.isArray(data.roles) && data.roles.includes('nailTech'),
    isSample: data.sample === true,
    profile,
  };
}

/** Loads one tech, skipping the local cache so recent edits show up. Null if the user doesn't exist. */
export async function fetchTech(id: string): Promise<Tech | null> {
  const snap = await getDocFromServer(doc(db, 'users', id));
  return snap.exists() ? toTech(snap.id, snap.data()) : null;
}

/** Older profiles have no `usePricingTiers` flag: they use tiers if any tier is turned on. */
export function usesPricingTiers(profile: NailTechProfile | undefined): boolean {
  return profile?.usePricingTiers ?? PRICING_TIER_KEYS.some((k) => profile?.pricingTiers?.[k]?.enabled);
}

/** The tiers a customer can pick, with their keys (tier1–3). Empty if the artist uses a starting price. */
export function enabledTiers(profile: NailTechProfile | undefined): { key: PricingTierKey; tier: PricingTier }[] {
  if (!usesPricingTiers(profile)) return [];
  return PRICING_TIER_KEYS.flatMap((key) => {
    const tier = profile?.pricingTiers?.[key];
    return tier?.enabled && tier.price > 0 ? [{ key, tier }] : [];
  });
}

/** The lowest price, for "From $35". Null if they haven't set one. */
export function priceFrom(profile: NailTechProfile | undefined): number | null {
  if (!usesPricingTiers(profile)) return profile?.startingPrice || null;
  const prices = enabledTiers(profile).map(({ tier }) => tier.price);
  return prices.length ? Math.min(...prices) : null;
}
