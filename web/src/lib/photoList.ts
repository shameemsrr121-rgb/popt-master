import type { PurchaseOrder, PurchaseOrderItem } from '../types';
import { computeAutoQuantity, parseSizeRange } from './sizeChart';

/**
 * Parse a po_items.photo_uri field that may hold either a single URL/data URI
 * or a JSON-encoded array of multiple photo URLs/data URIs for the same item.
 */
export function parsePhotoList(photoUri?: string | null): string[] {
  if (!photoUri) return [];
  const trimmed = photoUri.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
      }
    } catch {
      // Fall through to single-string handling
    }
  }

  return [trimmed];
}

/**
 * Serialize 0, 1, or multiple photos back into a single TEXT column value.
 * Preserves a plain string for 1 photo for full backward compatibility.
 */
export function serializePhotoList(urls: string[]): string | null {
  const clean = urls.map((u) => u.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}

export function getPrimaryPhoto(photoUri?: string | null): string | null {
  return parsePhotoList(photoUri)[0] ?? null;
}

export interface ExpandedPoPhotoRow {
  item: PurchaseOrderItem;
  photoUrl: string | null;
  colour: string;
  setOption: string;
  qty: number;
  unitPrice: number;
  total: number;
}

function splitCommaValues(raw?: string | null): string[] {
  return (raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolvePerPhotoField(parts: string[], photoIndex: number): string {
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return parts[photoIndex] ?? '';
}

function splitQuantityEvenly(totalQty: number, count: number): number[] {
  const base = Math.floor(totalQty / count);
  const rem = totalQty % count;
  return Array.from({ length: count }, (_, idx) => base + (idx < rem ? 1 : 0));
}

/**
 * Expand each Purchase Order item into one row per photo, resolving per-photo
 * Colour, Set, Quantity, and Approx. Total when an item stores multiple photos
 * alongside comma-separated per-photo entries.
 */
export function expandPoItemsPerPic(po: PurchaseOrder): ExpandedPoPhotoRow[] {
  const items = po.items || [];

  return items.flatMap((item) => {
    const photos = parsePhotoList(
      item.photo_uri || (items.length === 1 ? po.photo_uri : null)
    );
    const totalQty = Number(item.quantity_ordered) || 0;
    const unitPrice = Number(item.unit_price) || 0;

    if (photos.length <= 1) {
      return [
        {
          item,
          photoUrl: photos[0] ?? null,
          colour: (item.c4_colour || '').trim(),
          setOption: (item.c1_brand || '').trim(),
          qty: totalQty,
          unitPrice,
          total: totalQty * unitPrice,
        },
      ];
    }

    const colourParts = splitCommaValues(item.c4_colour);
    const setParts = splitCommaValues(item.c1_brand);
    const perPhotoColours = photos.map((_, idx) => resolvePerPhotoField(colourParts, idx));
    const perPhotoSets = photos.map((_, idx) => resolvePerPhotoField(setParts, idx));

    const [startSize, endSize] = parseSizeRange(item.c2_size);
    const hasPerPhotoSpec = colourParts.length > 1 || setParts.length > 1;
    let perPhotoQtys: number[];

    if ((startSize || endSize) && hasPerPhotoSpec) {
      const autoQtys = photos.map((_, idx) => {
        const c = perPhotoColours[idx];
        const s = perPhotoSets[idx];
        // Only compute when this photo has its own colour/set entry (or within list bounds)
        if (!c && !s && idx >= Math.max(colourParts.length, setParts.length)) {
          return 0;
        }
        return computeAutoQuantity(startSize, endSize, c, s)?.totalQty ?? 0;
      });
      const autoSum = autoQtys.reduce((sum, q) => sum + q, 0);

      if (autoSum > 0 && (autoSum === totalQty || totalQty === 0)) {
        perPhotoQtys = autoQtys;
      } else {
        perPhotoQtys = splitQuantityEvenly(totalQty, photos.length);
      }
    } else {
      perPhotoQtys = splitQuantityEvenly(totalQty, photos.length);
    }

    return photos.map((photoUrl, idx) => {
      const qty = perPhotoQtys[idx] ?? 0;
      return {
        item,
        photoUrl,
        colour: perPhotoColours[idx] || '',
        setOption: perPhotoSets[idx] || '',
        qty,
        unitPrice,
        total: qty * unitPrice,
      };
    });
  });
}
