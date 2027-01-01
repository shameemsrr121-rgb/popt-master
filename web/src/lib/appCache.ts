import {
  CompanyProfile,
  InventoryItem,
  PurchaseOrder,
  Supplier,
} from '../types';
import { parsePhotoList, serializePhotoList } from './photoList';

export interface AppDataSnapshot {
  companyProfile: CompanyProfile | null;
  orders: PurchaseOrder[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  updatedAt: number;
}

const CACHE_PREFIX = 'popt_app_cache_v1_';
const MAX_CACHED_ORDERS = 60;

const memorySnapshots = new Map<number, AppDataSnapshot>();
const writeTimers = new Map<number, number>();

function stripInlinePhoto(uri?: string | null): string | null | undefined {
  if (!uri) return uri;
  // Fast path: storage URLs need no JSON parsing
  if (!uri.includes('data:')) return uri;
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
  const inMem = memorySnapshots.get(userId);
  if (inMem) return inMem;

  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDataSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    const snap: AppDataSnapshot = {
      companyProfile: parsed.companyProfile ?? null,
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
    memorySnapshots.set(userId, snap);
    return snap;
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
      inventory:
        partial.inventory !== undefined
          ? partial.inventory.map((item) => ({
              ...item,
              photo_uri: stripInlinePhoto(item.photo_uri),
            }))
          : existing?.inventory ?? [],
      updatedAt: Date.now(),
    };
    memorySnapshots.set(userId, next);

    // Coalesce rapid parallel startup writes into one non-blocking storage flush
    const existingTimer = writeTimers.get(userId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timerId = window.setTimeout(() => {
      writeTimers.delete(userId);
      const latest = memorySnapshots.get(userId);
      if (!latest) return;
      try {
        localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(latest));
      } catch {
        // Ignore storage quota or serialization errors so caching never breaks the app
      }
    }, 100);
    writeTimers.set(userId, timerId);
  } catch {
    // Ignore storage errors
  }
}

export function clearAppCache(userId?: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      memorySnapshots.delete(userId);
      const pending = writeTimers.get(userId);
      if (pending !== undefined) {
        window.clearTimeout(pending);
        writeTimers.delete(userId);
      }
      localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
      return;
    }
    memorySnapshots.clear();
    writeTimers.forEach((t) => window.clearTimeout(t));
    writeTimers.clear();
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
