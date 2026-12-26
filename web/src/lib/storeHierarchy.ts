import { InventoryItem, StoreHierarchyItem } from '../types';
import { supabase } from './supabase';

const HIERARCHY_STORAGE_KEY = 'popt_store_hierarchy';

/**
 * Returns true if the given department/division represents a Textile category
 * (measured in MTR instead of QTY/pcs).
 */
export function isTextileDepartment(
  department?: string | null,
  division?: string | null,
  hierarchyList?: StoreHierarchyItem[],
  inventory?: InventoryItem[]
): boolean {
  const dept = (department || '').trim().toLowerCase();
  const div = (division || '').trim().toLowerCase();

  // Sarees are always counted as Qty (pcs), never MTR
  if (div === 'sarees' || div === 'saree' || dept.includes('saree')) {
    return false;
  }

  if (dept === 'textile' || dept === 'textiles' || div === 'textile' || div === 'textiles') {
    return true;
  }

  if (dept && hierarchyList && hierarchyList.length > 0) {
    const match = hierarchyList.find((h) => h.department.trim().toLowerCase() === dept);
    if (match) {
      const matchDiv = (match.division || '').trim().toLowerCase();
      if (matchDiv === 'sarees' || matchDiv === 'saree') return false;
      if (match.type === 'Textile') return true;
      if (matchDiv.includes('textile')) return true;
      return false;
    }
  }

  if (dept && inventory && inventory.length > 0) {
    const invMatch = inventory.find((i) => (i.department || '').trim().toLowerCase() === dept);
    if (invMatch) {
      const invDiv = (invMatch.division || '').trim().toLowerCase();
      if (invDiv === 'sarees' || invDiv === 'saree') return false;
      if (invMatch.type === 'Textile' || invMatch.category === 'Textile') return true;
      if (invDiv.includes('textile')) return true;
      return false;
    }
  }

  if (dept.includes('textile') || div.includes('textile')) {
    return true;
  }

  return false;
}

export function formatQtyValue(qty: number): string {
  const num = Number(qty) || 0;
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

/**
 * Empty default hierarchy: Users configure their own hierarchy from scratch.
 * NO HARDCODED OR SEED DIVISIONS/SECTIONS/DEPARTMENTS!
 */
export const DEFAULT_STORE_HIERARCHY: StoreHierarchyItem[] = [];

/**
 * Clean legacy seed entries from localStorage if present
 */
function cleanLegacySeeds(items: StoreHierarchyItem[]): StoreHierarchyItem[] {
  return items.filter(item => {
    if (!item) return false;
    // Filter out seed ids or default seeds
    if (item.id && item.id.startsWith('seed-')) return false;
    const div = (item.division || '').trim().toLowerCase();
    const sec = (item.section || '').trim().toLowerCase();
    const dept = (item.department || '').trim().toLowerCase();
    if (!dept || dept === 'general') return false;
    // Also remove default seeds if they match the old hardcoded list
    const legacySeedCombos = [
      'men|formals|shirts',
      'men|formals|trousers',
      'men|formals|blazers',
      'men|casuals|t-shirts',
      'men|traditional|kurtas & dhotis',
      'women|ethnic wear|sarees',
      'women|ethnic wear|salwar kameez',
      'women|western|kurtis',
      'fabrics|cotton|shirting fabric',
      'fabrics|silk|pure silk material',
      'kids|boys|sets & rompers',
      'kids|girls|frocks & dresses',
    ];
    if (legacySeedCombos.includes(`${div}|${sec}|${dept}`)) {
      return false;
    }
    return true;
  });
}

/**
 * Synchronously return cached store hierarchy from localStorage for instant UI startup.
 */
export function getCachedStoreHierarchy(): StoreHierarchyItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const cached = localStorage.getItem(HIERARCHY_STORAGE_KEY);
    if (!cached) return [];
    const parsed = JSON.parse(cached);
    return Array.isArray(parsed) ? cleanLegacySeeds(parsed) : [];
  } catch {
    return [];
  }
}

/**
 * Fetch hierarchy records.
 * Hierarchy priority:
 * 1. Supabase `store_hierarchy` table (if present)
 * 2. `localStorage` key `'popt_store_hierarchy'`
 * 3. Sync and extract distinct division, section, department from existing `inventory` records in Supabase!
 *
 * All user-created items persist and are immediately returned.
 */
export async function getStoreHierarchy(): Promise<StoreHierarchyItem[]> {
  let list: StoreHierarchyItem[] = [];
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  // 1. Try Supabase store_hierarchy table if online
  if (!isOffline) {
    try {
      const { data, error } = await supabase
        .from('store_hierarchy')
        .select('id, division, section, department, type');
      if (!error && Array.isArray(data) && data.length > 0) {
        list = cleanLegacySeeds(
          data.map((d: any) => ({
            id: String(d.id || `${d.division}-${d.section}-${d.department}`),
            division: d.division || '',
            section: d.section || '',
            department: d.department || '',
            type: (d.type === 'Textile' || d.type === 'Readymade') ? d.type : 'Readymade',
          }))
        );
        // Cache cleaned to localStorage
        try {
          localStorage.setItem(HIERARCHY_STORAGE_KEY, JSON.stringify(list));
        } catch {}
        return list;
      }
    } catch (err) {
      // Graceful fallback if table does not exist
    }
  }

  // 2. Read from localStorage
  try {
    const cached = localStorage.getItem(HIERARCHY_STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        list = cleanLegacySeeds(parsed);
      }
    }
  } catch {}

  if (isOffline) {
    return list;
  }

  // 3. Query existing inventory to discover any custom divisions/sections/departments created by users
  try {
    const { data: invData } = await supabase
      .from('inventory')
      .select('division, section, department, category')
      .limit(1000);
    if (invData && Array.isArray(invData)) {
      let updated = false;
      const existingKeys = new Set(
        list.map(item => `${item.division.toLowerCase()}|${item.section.toLowerCase()}|${item.department.toLowerCase()}`)
      );

      for (const inv of invData) {
        if (inv.division && inv.section && inv.department) {
          const div = String(inv.division).trim();
          const sec = String(inv.section).trim();
          const dept = String(inv.department).trim();
          if (dept.toLowerCase() === 'general') continue;
          const key = `${div.toLowerCase()}|${sec.toLowerCase()}|${dept.toLowerCase()}`;

          if (!existingKeys.has(key)) {
            const taxType = (inv.category === 'Textile' || div.toLowerCase().includes('textile') || dept.toLowerCase().includes('fabric'))
              ? 'Textile'
              : 'Readymade';

            list.push({
              id: `inv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              division: div,
              section: sec,
              department: dept,
              type: taxType,
            });
            existingKeys.add(key);
            updated = true;
          }
        }
      }
    }
  } catch {}

  // Store clean state back to localStorage
  try {
    localStorage.setItem(HIERARCHY_STORAGE_KEY, JSON.stringify(list));
  } catch {}

  return list;
}

/**
 * Save / Add a new hierarchy entry
 */
export async function saveStoreHierarchyItem(item: Omit<StoreHierarchyItem, 'id'>): Promise<StoreHierarchyItem> {
  const newItem: StoreHierarchyItem = {
    id: `hier-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    division: item.division.trim(),
    section: item.section.trim(),
    department: item.department.trim(),
    type: item.type === 'Textile' ? 'Textile' : 'Readymade',
  };

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  // Try saving to Supabase if online and store_hierarchy table exists
  if (!isOffline) {
    try {
      const { data, error } = await supabase.from('store_hierarchy').insert({
        division: newItem.division,
        section: newItem.section,
        department: newItem.department,
        type: newItem.type,
      }).select().single();

      if (!error && data) {
        newItem.id = String(data.id);
      }
    } catch {}
  }

  // Update localStorage directly (avoids an extra Supabase round-trip)
  try {
    const current = getCachedStoreHierarchy();
    const exists = current.some(
      c => c.division.toLowerCase() === newItem.division.toLowerCase() &&
           c.section.toLowerCase() === newItem.section.toLowerCase() &&
           c.department.toLowerCase() === newItem.department.toLowerCase()
    );
    if (!exists) {
      current.push(newItem);
      localStorage.setItem(HIERARCHY_STORAGE_KEY, JSON.stringify(current));
    }
  } catch {}

  return newItem;
}

/**
 * Delete a hierarchy entry
 */
export async function deleteStoreHierarchyItem(item: StoreHierarchyItem): Promise<void> {
  // Try Supabase delete
  if (item.id && !item.id.startsWith('seed-') && !item.id.startsWith('hier-') && !item.id.startsWith('inv-')) {
    try {
      await supabase.from('store_hierarchy').delete().eq('id', item.id);
    } catch {}
  }

  // Remove from localStorage
  try {
    const current = await getStoreHierarchy();
    const filtered = current.filter(
      c => !(c.division.toLowerCase() === item.division.toLowerCase() &&
             c.section.toLowerCase() === item.section.toLowerCase() &&
             c.department.toLowerCase() === item.department.toLowerCase())
    );
    localStorage.setItem(HIERARCHY_STORAGE_KEY, JSON.stringify(filtered));
  } catch {}
}
