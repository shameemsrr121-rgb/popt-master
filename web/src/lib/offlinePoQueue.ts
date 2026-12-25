import type { PurchaseOrder, PurchaseOrderItem } from '../types';
import { supabase, uploadPoAttachment } from './supabase';
import { parsePhotoList, serializePhotoList } from './photoList';

export interface OfflinePurchaseOrderItemDraft {
  inventory_item_id: number | null;
  item_sku: string;
  item_name: string;
  quantity_ordered: number;
  unit_price: number;
  taxable_amount: number;
  photo_uri: string | null;
  location: string;
  division: string;
  section: string;
  department: string;
  c1_brand: string;
  c2_size: string;
  c3_design: string | null;
  c4_colour: string;
}

export interface OfflinePurchaseOrderDraft {
  userId?: number;
  supplier_id: number;
  supplier_name: string;
  order_date_millis: number;
  expected_delivery_date_millis: number;
  subtotal: number;
  total_amount: number;
  notes: string;
  location: string;
  department: string;
  division: string;
  section: string;
  created_by: string;
  items: OfflinePurchaseOrderItemDraft[];
}

export interface PendingOfflinePO {
  localId: string;
  localTempNumber: string;
  createdAt: number;
  draft: OfflinePurchaseOrderDraft;
  serverPoId?: number;
  serverPoNumber?: string;
  lastError?: string | null;
}

export interface PublishOrQueueResult {
  mode: 'synced' | 'queued';
  poNumber: string;
  pendingEntry?: PendingOfflinePO;
}

export interface SyncPendingResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  assignedNumbers: string[];
  lastError?: string;
}

const DB_NAME = 'popt_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_pos';
const FALLBACK_LS_KEY = 'popt_offline_queue_fallback_v1';

let activeSyncPromise: Promise<SyncPendingResult> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'localId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

function readFallbackList(): PendingOfflinePO[] {
  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackList(list: PendingOfflinePO[]): void {
  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

export async function listPendingOfflinePOs(userId?: number): Promise<PendingOfflinePO[]> {
  let items: PendingOfflinePO[] = [];
  if (isIndexedDbAvailable()) {
    try {
      const db = await openOfflineDb();
      items = await new Promise<PendingOfflinePO[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('Failed to read offline queue'));
        tx.oncomplete = () => db.close();
      });
    } catch {
      items = readFallbackList();
    }
  } else {
    items = readFallbackList();
  }

  return items
    .filter((entry) => !userId || !entry.draft?.userId || entry.draft.userId === userId)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function savePendingOfflinePO(entry: PendingOfflinePO): Promise<void> {
  if (isIndexedDbAvailable()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('Failed to save offline PO'));
        };
      });
      return;
    } catch {
      // Fallback to localStorage below
    }
  }

  const list = readFallbackList().filter((item) => item.localId !== entry.localId);
  list.push(entry);
  writeFallbackList(list);
}

export async function deletePendingOfflinePO(localId: string): Promise<void> {
  if (isIndexedDbAvailable()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(localId);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('Failed to delete offline PO'));
        };
      });
      return;
    } catch {
      // Fallback to localStorage below
    }
  }

  writeFallbackList(readFallbackList().filter((item) => item.localId !== localId));
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  const details = String((err as { details?: string })?.details || '').toLowerCase();
  const combined = `${msg} ${details}`;
  return /failed to fetch|networkerror|network request failed|load failed|err_internet_disconnected|offline|timed out|timeout|aborted|enotfound|econnrefused|fetch/.test(
    combined
  );
}

function stableNegativeId(localId: string): number {
  let hash = 0;
  for (let i = 0; i < localId.length; i++) {
    hash = (hash * 31 + localId.charCodeAt(i)) | 0;
  }
  return -Math.max(1, Math.abs(hash));
}

export function pendingToPurchaseOrder(entry: PendingOfflinePO): PurchaseOrder {
  const { draft } = entry;
  const negId = stableNegativeId(entry.localId);
  const mappedItems: PurchaseOrderItem[] = draft.items.map((item, idx) => ({
    id: negId * 100 - (idx + 1),
    po_id: negId,
    inventory_item_id: item.inventory_item_id,
    item_sku: item.item_sku,
    item_name: item.item_name,
    quantity_ordered: item.quantity_ordered,
    quantity_received: 0,
    unit_price: item.unit_price,
    tax_percent: 0,
    taxable_amount: item.taxable_amount,
    tax_amount: 0,
    total_price: item.taxable_amount,
    photo_uri: item.photo_uri,
    location: item.location,
    division: item.division,
    section: item.section,
    department: item.department,
    c1_brand: item.c1_brand,
    c2_size: item.c2_size,
    c3_design: item.c3_design || undefined,
    c4_colour: item.c4_colour,
  }));

  return {
    id: negId,
    po_number: entry.serverPoNumber || entry.localTempNumber,
    supplier_id: draft.supplier_id,
    supplier_name: draft.supplier_name,
    order_date_millis: draft.order_date_millis,
    expected_delivery_date_millis: draft.expected_delivery_date_millis,
    payment_terms: '',
    status: 'ISSUED',
    subtotal: draft.subtotal,
    tax_amount: 0,
    total_amount: draft.total_amount,
    notes: draft.notes,
    photo_uri: null,
    location: draft.location,
    department: draft.department,
    division: draft.division,
    section: draft.section,
    created_by: draft.created_by,
    created_at: new Date(entry.createdAt).toISOString(),
    items: mappedItems,
    is_offline_pending: true,
    offline_local_id: entry.localId,
    offline_sync_error: entry.lastError ?? null,
  };
}

function buildLocalPendingEntry(draft: OfflinePurchaseOrderDraft): PendingOfflinePO {
  const d = new Date(draft.order_date_millis || Date.now());
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const localId = `offline_${Date.now()}_${rand}`;
  return {
    localId,
    localTempNumber: `OFFLINE-${dd}${mm}-${rand}`,
    createdAt: Date.now(),
    draft,
    lastError: null,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  const err = error as { code?: string; message?: string };
  const msg = String(err?.message || '').toLowerCase();
  return err?.code === '23505' || msg.includes('duplicate') || msg.includes('unique');
}

async function resolveDataUriToStorageUrl(
  photoUri: string | null,
  prefix: string
): Promise<string | null> {
  if (!photoUri) return null;
  const photos = parsePhotoList(photoUri);
  if (photos.length === 0) return null;

  const resolved = await Promise.all(
    photos.map(async (single, idx) => {
      if (!single.startsWith('data:image/')) return single;
      try {
        const res = await fetch(single);
        const blob = await res.blob();
        const file = new File([blob], `${prefix}_${idx + 1}_${Date.now()}.jpg`, {
          type: blob.type || 'image/jpeg',
        });
        const uploaded = await uploadPoAttachment(file, `${prefix}_${idx + 1}`);
        return uploaded || single;
      } catch {
        return single;
      }
    })
  );

  return serializePhotoList(resolved);
}

async function fetchMaxSequenceForPrefix(prefix: string): Promise<number> {
  const { data: existingPOs, error } = await supabase
    .from('purchase_orders')
    .select('po_number')
    .like('po_number', `${prefix}%`);

  if (error) {
    throw error;
  }

  if (!existingPOs || existingPOs.length === 0) {
    return 0;
  }

  const numbers = existingPOs.map((p) => {
    const parts = (p.po_number || '').split('-');
    const seqStr = parts[parts.length - 1];
    const parsed = parseInt(seqStr, 10);
    return isNaN(parsed) ? 0 : parsed;
  });

  return Math.max(...numbers, 0);
}

/**
 * Allocates a unique PO-DDMMYY-XXX sequence on the server with atomic DB UNIQUE retry
 * + randomized backoff so simultaneous online/offline users never collide.
 */
async function allocateAndInsertHeader(
  draft: OfflinePurchaseOrderDraft
): Promise<{ id: number; po_number: string }> {
  const d = new Date(draft.order_date_millis || Date.now());
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const prefix = `PO-${dd}${mm}${yy}-`;

  let minSeq = 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 12; attempt++) {
    const serverMax = await fetchMaxSequenceForPrefix(prefix);
    const candidateSeq = Math.max(serverMax + 1, minSeq);
    const poNumber = `${prefix}${String(candidateSeq).padStart(3, '0')}`;

    const poPayload: Record<string, unknown> = {
      po_number: poNumber,
      supplier_id: Number(draft.supplier_id),
      supplier_name: draft.supplier_name,
      order_date_millis: draft.order_date_millis,
      expected_delivery_date_millis: draft.expected_delivery_date_millis,
      payment_terms: '',
      status: 'ISSUED',
      subtotal: draft.subtotal,
      tax_amount: 0,
      total_amount: draft.total_amount,
      notes: draft.notes,
      photo_uri: null,
      location: draft.location,
      created_by: draft.created_by,
    };

    const { data, error } = await supabase
      .from('purchase_orders')
      .insert(poPayload)
      .select('id, po_number')
      .single();

    if (!error && data) {
      return data as { id: number; po_number: string };
    }

    lastError = error;
    if (!isUniqueConstraintError(error)) {
      throw error;
    }

    minSeq = candidateSeq + 1;
    // Short randomized delay avoids lockstep collisions between two devices reconnecting together
    await new Promise((r) => setTimeout(r, 50 + Math.floor(Math.random() * 140)));
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to allocate a unique PO number after retries');
}

async function publishDraftOrResume(
  draft: OfflinePurchaseOrderDraft,
  existingPending?: PendingOfflinePO
): Promise<{ id: number; po_number: string }> {
  // 1. Upgrade any offline data-URI photos to Supabase Storage URLs while online
  const resolvedPhotos = await Promise.all(
    draft.items.map((item, idx) =>
      resolveDataUriToStorageUrl(item.photo_uri, `dress_${idx + 1}`)
    )
  );

  // 2. Allocate PO number & insert header unless already created on an interrupted sync
  let poId = existingPending?.serverPoId;
  let poNumber = existingPending?.serverPoNumber;

  if (!poId || !poNumber) {
    const created = await allocateAndInsertHeader(draft);
    poId = created.id;
    poNumber = created.po_number;

    if (existingPending) {
      await savePendingOfflinePO({
        ...existingPending,
        serverPoId: poId,
        serverPoNumber: poNumber,
        draft: {
          ...draft,
          items: draft.items.map((item, idx) => ({
            ...item,
            photo_uri: resolvedPhotos[idx] ?? item.photo_uri,
          })),
        },
        lastError: null,
      });
    }
  } else {
    // Verify header still exists & whether items were already inserted
    const { data: existingItems, error: checkErr } = await supabase
      .from('po_items')
      .select('id')
      .eq('po_id', poId)
      .limit(1);

    if (!checkErr && existingItems && existingItems.length > 0) {
      return { id: poId, po_number: poNumber };
    }
  }

  // 3. Insert line items linked to poId
  const itemsToInsert = draft.items.map((item, idx) => ({
    po_id: poId,
    inventory_item_id: item.inventory_item_id || null,
    item_sku: item.item_sku || `ITEM-${idx + 1}`,
    item_name: item.item_name || '',
    quantity_ordered: item.quantity_ordered,
    quantity_received: 0,
    unit_price: item.unit_price,
    tax_percent: 0,
    taxable_amount: item.taxable_amount,
    tax_amount: 0,
    total_price: item.taxable_amount,
    photo_uri: resolvedPhotos[idx] ?? item.photo_uri ?? null,
    location: item.location,
    division: item.division,
    section: item.section,
    department: item.department,
    c1_brand: item.c1_brand,
    c2_size: item.c2_size,
    c3_design: item.c3_design,
    c4_colour: item.c4_colour,
  }));

  const { error: itemsError } = await supabase.from('po_items').insert(itemsToInsert);
  if (itemsError) {
    // If online validation failed before header tracking, clean up or keep serverPoId in queue
    if (!existingPending && !isNetworkError(itemsError)) {
      await supabase.from('purchase_orders').delete().eq('id', poId);
    }
    throw itemsError;
  }

  return { id: poId, po_number: poNumber };
}

/**
 * Publishes a Purchase Order directly to Supabase when online, or automatically
 * saves it to the local IndexedDB queue when offline or when a network error occurs.
 */
export async function publishOrQueuePurchaseOrder(
  draft: OfflinePurchaseOrderDraft
): Promise<PublishOrQueueResult> {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (!online) {
    const entry = buildLocalPendingEntry(draft);
    await savePendingOfflinePO(entry);
    return {
      mode: 'queued',
      poNumber: entry.localTempNumber,
      pendingEntry: entry,
    };
  }

  try {
    const created = await publishDraftOrResume(draft);
    return {
      mode: 'synced',
      poNumber: created.po_number,
    };
  } catch (err) {
    if (isNetworkError(err)) {
      const entry = buildLocalPendingEntry(draft);
      await savePendingOfflinePO(entry);
      return {
        mode: 'queued',
        poNumber: entry.localTempNumber,
        pendingEntry: entry,
      };
    }
    throw err;
  }
}

/**
 * Publishes all queued offline POs sequentially (FIFO) when connected.
 * Guarded by an in-flight singleton lock so rapid reconnect events cannot double-publish.
 */
export async function syncPendingOfflinePOs(userId?: number): Promise<SyncPendingResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const queue = await listPendingOfflinePOs(userId);
    if (!online || queue.length === 0) {
      return {
        syncedCount: 0,
        failedCount: 0,
        remainingCount: queue.length,
        assignedNumbers: [],
      };
    }

    let syncedCount = 0;
    let failedCount = 0;
    const assignedNumbers: string[] = [];
    let lastError: string | undefined;

    for (const entry of queue) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        break;
      }

      try {
        const result = await publishDraftOrResume(entry.draft, entry);
        await deletePendingOfflinePO(entry.localId);
        syncedCount += 1;
        assignedNumbers.push(result.po_number);
      } catch (err: unknown) {
        const errMsg = String((err as { message?: string })?.message || err || 'Sync failed');
        lastError = errMsg;
        if (isNetworkError(err)) {
          // Stop cleanly on connectivity drop; retry when network returns
          break;
        }
        failedCount += 1;
        await savePendingOfflinePO({
          ...entry,
          lastError: errMsg,
        });
      }
    }

    const remaining = await listPendingOfflinePOs(userId);
    return {
      syncedCount,
      failedCount,
      remainingCount: remaining.length,
      assignedNumbers,
      lastError,
    };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}
