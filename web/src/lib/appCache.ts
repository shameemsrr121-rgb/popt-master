import {
  CompanyProfile,
  InventoryItem,
  Location,
  PurchaseOrder,
  Supplier,
  TaxRule,
} from '../types';
import { parsePhotoList, serializePhotoList } from './photoList';

export interface AppDataSnapshot {
  companyProfile: CompanyProfile | null;
  orders: PurchaseOrder[];
  suppliers: Supplier[];
  locations: Location[];
  inventory: InventoryItem[];
  taxRules: TaxRule[];
  updatedAt: number;
}

const CACHE_PREFIX = 'popt_app_cache_v1_';
const MAX_CACHED_ORDERS = 120;

function stripInlinePhoto(uri?: string | null): string | null | undefined {
  if (!uri) return uri;
  // Keep lightweight storage URLs; skip multi-KB inline data URIs in localStorage cache
  const clean = parsePhotoList(uri).filter((u) => !u.startsWith('data:'));
  return serializePhotoList(clean);
}

function sanitizeOrdersForCache(orders: PurchaseOrder[]): PurchaseOrder[] {
  return orders.slice(0, MAX_CACHED_ORDERS).map((order) => ({
    ...order,
    photo_uri: stripInlinePhoto(order.photo_uri),
    items: order.items?.map((item) => ({
      ...item,
      photo_uri: stripInlinePhoto(item.photo_uri),
    })),
  }));
}

export function readAppCache(userId?: number | null): AppDataSnapshot | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDataSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      companyProfile: parsed.companyProfile ?? null,
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      taxRules: Array.isArray(parsed.taxRules) ? parsed.taxRules : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writeAppCache(userId: number | undefined | null, partial: Partial<AppDataSnapshot>): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const existing = readAppCache(userId);
    const next: AppDataSnapshot = {
      companyProfile:
        partial.companyProfile !== undefined
          ? partial.companyProfile
            ? { ...partial.companyProfile, logo_uri: stripInlinePhoto(partial.companyProfile.logo_uri) }
            : null
          : existing?.companyProfile ?? null,
      orders:
        partial.orders !== undefined
          ? sanitizeOrdersForCache(partial.orders)
          : existing?.orders ?? [],
      suppliers:
        partial.suppliers !== undefined ? partial.suppliers : existing?.suppliers ?? [],
      locations:
        partial.locations !== undefined ? partial.locations : existing?.locations ?? [],
      inventory:
        partial.inventory !== undefined
          ? partial.inventory.map((item) => ({
              ...item,
              photo_uri: stripInlinePhoto(item.photo_uri),
            }))
          : existing?.inventory ?? [],
      taxRules:
        partial.taxRules !== undefined ? partial.taxRules : existing?.taxRules ?? [],
      updatedAt: Date.now(),
    };
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota or serialization errors so caching never breaks the app
  }
}

export function clearAppCache(userId?: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors
  }
}
