-- =====================================================================
-- POPT Master v3.0 — Clean Up Department Names, Remove Dots & Duplicates
-- Safely merges legacy duplicate rows & re-links po_items/inventory FKs.
-- Keeps Sarees division type = 'Textile' (counted as Qty/pcs in app).
-- =====================================================================

-- 1. Merge duplicate legacy rows into canonical rows before deleting
--    id 1  (GIRLS | MIDI | CHOLI)         -> id 56  (Girls | Midi | Choli)
--    id 2  (GIRLS | FROCK | LONG FROCK)   -> id 48  (Girls | Frock | Long Frock)
--    id 3  (GIRLS | FROCK | SHORT FROCK)  -> id 49  (Girls | Frock | Short Frock)
--    id 13 (Mens | Textile | Shirt bit)   -> id 117 (Mens | Mens Tex | Shirting Bit)
UPDATE public.po_items SET hierarchy_id = 56, division = 'Girls', section = 'Midi', department = 'Choli'
WHERE hierarchy_id = 1 OR (lower(trim(department)) = 'choli' AND lower(trim(division)) = 'girls');

UPDATE public.inventory SET hierarchy_id = 56, division = 'Girls', section = 'Midi', department = 'Choli'
WHERE hierarchy_id = 1;

UPDATE public.po_items SET hierarchy_id = 48, division = 'Girls', section = 'Frock', department = 'Long Frock'
WHERE hierarchy_id = 2 OR lower(trim(department)) IN ('long frock', 'long.frock');

UPDATE public.inventory SET hierarchy_id = 48, division = 'Girls', section = 'Frock', department = 'Long Frock'
WHERE hierarchy_id = 2;

UPDATE public.po_items SET hierarchy_id = 49, division = 'Girls', section = 'Frock', department = 'Short Frock'
WHERE hierarchy_id = 3 OR lower(trim(department)) IN ('short frock', 's.frock');

UPDATE public.inventory SET hierarchy_id = 49, division = 'Girls', section = 'Frock', department = 'Short Frock'
WHERE hierarchy_id = 3;

UPDATE public.po_items SET hierarchy_id = 117, division = 'Mens', section = 'Mens Tex', department = 'Shirting Bit'
WHERE hierarchy_id = 13 OR lower(trim(department)) IN ('shirt bit', 'shirting bit');

UPDATE public.inventory SET hierarchy_id = 117, division = 'Mens', section = 'Mens Tex', department = 'Shirting Bit'
WHERE hierarchy_id = 13;

-- Delete the merged duplicate rows
DELETE FROM public.store_hierarchy WHERE id IN (1, 2, 3, 13);

-- Remove unused legacy rows (only if no PO items or inventory reference them)
DELETE FROM public.store_hierarchy sh
WHERE sh.id IN (5, 15, 18)
  AND NOT EXISTS (SELECT 1 FROM public.po_items pi WHERE pi.hierarchy_id = sh.id)
  AND NOT EXISTS (SELECT 1 FROM public.inventory inv WHERE inv.hierarchy_id = sh.id);

-- If any of id 5, 15, 18 ARE referenced, normalize their casing cleanly
UPDATE public.store_hierarchy SET division = 'Mens', section = 'Formal Shirts', department = 'Formal Shirt' WHERE id = 5;

-- 2. Normalize sections with dots/apostrophes/caps
UPDATE public.store_hierarchy SET section = 'Boys T-Shirt' WHERE section = 'Boys T.Shirt';
UPDATE public.store_hierarchy SET section = 'Mens Tex'     WHERE section = 'Men''S Tex';
UPDATE public.store_hierarchy SET section = 'T-Shirt'      WHERE section = 'T.Shirt';

-- 3. Clean all dotted/abbreviated department names
UPDATE public.store_hierarchy SET department = CASE department
  -- Boys
  WHEN 'B.Suit'                  THEN 'Baba Suit'
  WHEN 'B 3/4Th B.Suit'          THEN 'Boys 3/4th Baba Suit'
  WHEN 'B 3/4Th Track'           THEN 'Boys 3/4th Track'
  WHEN 'B.Cotton Pant'           THEN 'Boys Cotton Pant'
  WHEN 'B.Jeans Pant'            THEN 'Boys Jeans Pant'
  WHEN 'B.Shorts'                THEN 'Boys Shorts'
  WHEN 'B.N.Suit'                THEN 'Boys Night Suit'
  WHEN 'Boys.Blazer'             THEN 'Boys Blazer'
  WHEN 'T.Shirt Full'            THEN 'T-Shirt Full'
  WHEN 'T.Shirt Half'            THEN 'T-Shirt Half'
  -- Girls
  WHEN 'S.Frock'                 THEN 'Short Frock'
  WHEN 'Long.Frock'              THEN 'Long Frock'
  WHEN 'H.Frock'                 THEN 'Half Frock'
  WHEN 'W.L.Frock'               THEN 'Western Long Frock'
  WHEN 'W.S.Frock'               THEN 'Western Short Frock'
  WHEN 'G.N.Suit'                THEN 'Girls Night Suit'
  WHEN 'G.Chudi'                 THEN 'Girls Chudi'
  WHEN 'G.Fullpant'              THEN 'Girls Full Pant'
  WHEN 'G.Lehanga'               THEN 'Girls Lehanga'
  WHEN 'G.Nighty'                THEN 'Girls Nighty'
  WHEN 'G.T.Shirt'               THEN 'Girls T-Shirt'
  WHEN 'G 3/4 Th Pant'           THEN 'Girls 3/4th Pant'
  WHEN 'G 3/4 Th Set'            THEN 'Girls 3/4th Set'
  WHEN 'G Jeans'                 THEN 'Girls Jeans'
  WHEN 'G Leggins'               THEN 'Girls Leggins'
  WHEN 'M.Midi.Set'              THEN 'Mini Midi Set'
  -- Teenage
  WHEN 'L.Fu.Track'              THEN 'Ladies Full Track'
  WHEN 'L.Jeans'                 THEN 'Ladies Jeans'
  WHEN 'L.T.Shirt'               THEN 'Ladies T-Shirt'
  WHEN 'Ladies 3/4Th'            THEN 'Ladies 3/4th'
  WHEN 'Long.Gown'               THEN 'Long Gown'
  WHEN 'Longskirt'               THEN 'Long Skirt'
  WHEN 'Plazopant'               THEN 'Plazo Pant'
  -- Mens
  WHEN 'M 3/4 Pant'              THEN 'Mens 3/4th Pant'
  WHEN 'M Briefs'                THEN 'Mens Briefs'
  WHEN 'M Shorts'                THEN 'Mens Shorts'
  WHEN 'M T.Shirt H/S'           THEN 'Mens T-Shirt Half Sleeve'
  WHEN 'M.Casual T.Shirt Full'   THEN 'Mens Casual T-Shirt Full'
  WHEN 'M.Casual T.Shirt Half'   THEN 'Mens Casual T-Shirt Half'
  WHEN 'M.Formal T.Shirt Half'   THEN 'Mens Formal T-Shirt Half'
  WHEN 'M.Kurtha Set'            THEN 'Mens Kurtha Set'
  WHEN 'M.Wedding Suit'          THEN 'Mens Wedding Suit'
  WHEN 'Casual Shirt F/S'        THEN 'Casual Shirt Full Sleeve'
  WHEN 'Casual Shirt H/S'        THEN 'Casual Shirt Half Sleeve'
  WHEN 'Formal Shirt F/S'        THEN 'Formal Shirt Full Sleeve'
  WHEN 'Formal Shirt H/S'        THEN 'Formal Shirt Half Sleeve'
  WHEN 'White F/S'               THEN 'White Full Sleeve'
  WHEN 'White H/S'               THEN 'White Half Sleeve'
  ELSE department
END;

-- 4. Keep existing po_items text labels synced with their linked store_hierarchy rows
UPDATE public.po_items pi
SET
    division = sh.division,
    section = sh.section,
    department = sh.department
FROM public.store_hierarchy sh
WHERE pi.hierarchy_id = sh.id
  AND (
    pi.division IS DISTINCT FROM sh.division
    OR pi.section IS DISTINCT FROM sh.section
    OR pi.department IS DISTINCT FROM sh.department
  );

-- 5. Keep existing inventory text labels synced with their linked store_hierarchy rows
UPDATE public.inventory inv
SET
    division = sh.division,
    section = sh.section,
    department = sh.department
FROM public.store_hierarchy sh
WHERE inv.hierarchy_id = sh.id
  AND (
    inv.division IS DISTINCT FROM sh.division
    OR inv.section IS DISTINCT FROM sh.section
    OR inv.department IS DISTINCT FROM sh.department
  );

-- 6. Guarantee ONLY Sarees rows have type = 'Textile'
UPDATE public.store_hierarchy
SET type = CASE WHEN lower(division) = 'sarees' THEN 'Textile' ELSE 'Readymade' END
WHERE type IS DISTINCT FROM CASE WHEN lower(division) = 'sarees' THEN 'Textile' ELSE 'Readymade' END;

ANALYZE public.store_hierarchy;
ANALYZE public.po_items;
ANALYZE public.inventory;
