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
