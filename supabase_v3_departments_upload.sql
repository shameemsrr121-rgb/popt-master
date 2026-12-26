-- =====================================================================
-- POPT Master v3.0 — Upload Store Hierarchy Departments (138 rows)
-- Rule: ONLY Division 'Sarees' = 'Textile'; all others = 'Readymade'.
-- Idempotent: safe to run multiple times in Supabase SQL Editor.
-- =====================================================================

INSERT INTO public.store_hierarchy (division, section, department, type)
VALUES
  -- Boys (25 — Readymade)
  ('Boys', 'Baba Suit', 'B.Suit', 'Readymade'),
  ('Boys', 'Baba Suit', 'Baniyan Set', 'Readymade'),
  ('Boys', 'Baba Suit', 'B 3/4Th B.Suit', 'Readymade'),
  ('Boys', 'Babla', 'Babla Full', 'Readymade'),
  ('Boys', 'Babla', 'Babla Half', 'Readymade'),
  ('Boys', 'Babla', 'Boys.Blazer', 'Readymade'),
  ('Boys', 'Babla', 'Funky Babla', 'Readymade'),
  ('Boys', 'Boys T.Shirt', 'Corols', 'Readymade'),
  ('Boys', 'Boys T.Shirt', 'T.Shirt Full', 'Readymade'),
  ('Boys', 'Boys T.Shirt', 'T.Shirt Half', 'Readymade'),
  ('Boys', 'Full Pant', 'B 3/4Th Track', 'Readymade'),
  ('Boys', 'Full Pant', 'B.Cotton Pant', 'Readymade'),
  ('Boys', 'Full Pant', 'B.Jeans Pant', 'Readymade'),
  ('Boys', 'Full Pant', 'B.Shorts', 'Readymade'),
  ('Boys', 'Full Pant', 'Full Track', 'Readymade'),
  ('Boys', 'Full Suit', 'B.N.Suit', 'Readymade'),
  ('Boys', 'Full Suit', 'Coat Suit', 'Readymade'),
  ('Boys', 'Full Suit', 'Dhothi Set', 'Readymade'),
  ('Boys', 'Full Suit', 'Full Suit', 'Readymade'),
  ('Boys', 'Full Suit', 'Kurtha Set', 'Readymade'),
  ('Boys', 'Full Suit', 'Sherwani', 'Readymade'),
  ('Boys', 'Full Suit', 'Spider Man Set', 'Readymade'),
  ('Boys', 'Full Suit', 'Super Man Set', 'Readymade'),
  ('Boys', 'Full Suit', 'Vesti Set', 'Readymade'),
  ('Boys', 'Full Suit', 'Police Set', 'Readymade'),

  -- Girls (29 — Readymade)
  ('Girls', 'Frock', 'Cotton Frock', 'Readymade'),
  ('Girls', 'Frock', 'G.N.Suit', 'Readymade'),
  ('Girls', 'Frock', 'H.Frock', 'Readymade'),
  ('Girls', 'Frock', 'Long.Frock', 'Readymade'),
  ('Girls', 'Frock', 'S.Frock', 'Readymade'),
  ('Girls', 'Frock', 'W.L.Frock', 'Readymade'),
  ('Girls', 'Frock', 'W.S.Frock', 'Readymade'),
  ('Girls', 'Frock', 'Western Frock', 'Readymade'),
  ('Girls', 'Frock', 'Combo Frock', 'Readymade'),
  ('Girls', 'Girls Chudi', 'G.Chudi', 'Readymade'),
  ('Girls', 'Girls Chudi', 'Plazo Set', 'Readymade'),
  ('Girls', 'Midi', 'Choli', 'Readymade'),
  ('Girls', 'Midi', 'G.Lehanga', 'Readymade'),
  ('Girls', 'Midi', 'Pavadai Set', 'Readymade'),
  ('Girls', 'Midi', 'Saree Set', 'Readymade'),
  ('Girls', 'Midi', 'Half Saree', 'Readymade'),
  ('Girls', 'Skirt & Top', 'G 3/4 Th Pant', 'Readymade'),
  ('Girls', 'Skirt & Top', 'G Jeans', 'Readymade'),
  ('Girls', 'Skirt & Top', 'G Leggins', 'Readymade'),
  ('Girls', 'Skirt & Top', 'G.Fullpant', 'Readymade'),
  ('Girls', 'Skirt & Top', 'G.T.Shirt', 'Readymade'),
  ('Girls', 'Skirt & Top', 'Girls Kurthi Top', 'Readymade'),
  ('Girls', 'Skirt & Top', 'Palazo', 'Readymade'),
  ('Girls', 'Skirt & Top', 'Skirt', 'Readymade'),
  ('Girls', 'Skirt & Top', 'Top', 'Readymade'),
  ('Girls', 'Skirt & Top', 'Western Gown', 'Readymade'),
  ('Girls', 'Western', 'G 3/4 Th Set', 'Readymade'),
  ('Girls', 'Western', 'M.Midi.Set', 'Readymade'),
  ('Girls', 'Nighty', 'G.Nighty', 'Readymade'),

  -- Teenage (15 — Readymade)
  ('Teenage', 'Teenage', 'Duppatta', 'Readymade'),
  ('Teenage', 'Teenage', 'Fancy Top', 'Readymade'),
  ('Teenage', 'Teenage', 'Gathering Pant', 'Readymade'),
  ('Teenage', 'Teenage', 'Jeggins', 'Readymade'),
  ('Teenage', 'Teenage', 'Kurthi Top', 'Readymade'),
  ('Teenage', 'Teenage', 'L.Fu.Track', 'Readymade'),
  ('Teenage', 'Teenage', 'L.Jeans', 'Readymade'),
  ('Teenage', 'Teenage', 'L.T.Shirt', 'Readymade'),
  ('Teenage', 'Teenage', 'Ladies 3/4Th', 'Readymade'),
  ('Teenage', 'Teenage', 'Leggins', 'Readymade'),
  ('Teenage', 'Teenage', 'Long.Gown', 'Readymade'),
  ('Teenage', 'Teenage', 'Longskirt', 'Readymade'),
  ('Teenage', 'Teenage', 'Patiyala Pant', 'Readymade'),
  ('Teenage', 'Teenage', 'Plazopant', 'Readymade'),
  ('Teenage', 'Teenage', 'Combo', 'Readymade'),

  -- Mens (32 — Readymade)
  ('Mens', 'Casual Shirts', 'Casual Shirt F/S', 'Readymade'),
  ('Mens', 'Casual Shirts', 'Casual Shirt H/S', 'Readymade'),
  ('Mens', 'Casual Shirts', 'Semi Casual Shirt Full', 'Readymade'),
  ('Mens', 'Ethnic Wear', 'Kurtha', 'Readymade'),
  ('Mens', 'Ethnic Wear', 'M.Kurtha Set', 'Readymade'),
  ('Mens', 'Ethnic Wear', 'Mens Blazer', 'Readymade'),
  ('Mens', 'Ethnic Wear', 'M.Wedding Suit', 'Readymade'),
  ('Mens', 'Ethnic Wear', 'Sherwani', 'Readymade'),
  ('Mens', 'Formal Shirts', 'Club Wear', 'Readymade'),
  ('Mens', 'Formal Shirts', 'Formal Shirt F/S', 'Readymade'),
  ('Mens', 'Formal Shirts', 'Formal Shirt H/S', 'Readymade'),
  ('Mens', 'Formal Shirts', 'Westy Set', 'Readymade'),
  ('Mens', 'Formal Shirts', 'White F/S', 'Readymade'),
  ('Mens', 'Formal Shirts', 'White H/S', 'Readymade'),
  ('Mens', 'Inner Garments', 'M Briefs', 'Readymade'),
  ('Mens', 'Inner Garments', 'Vests', 'Readymade'),
  ('Mens', 'Sportswear', 'M 3/4 Pant', 'Readymade'),
  ('Mens', 'Sportswear', 'M Shorts', 'Readymade'),
  ('Mens', 'Sportswear', 'Track Pant', 'Readymade'),
  ('Mens', 'T.Shirt', 'M T.Shirt H/S', 'Readymade'),
  ('Mens', 'T.Shirt', 'M.Casual T.Shirt Full', 'Readymade'),
  ('Mens', 'T.Shirt', 'M.Casual T.Shirt Half', 'Readymade'),
  ('Mens', 'T.Shirt', 'M.Formal T.Shirt Half', 'Readymade'),
  ('Mens', 'Trousers', 'Casual Pant', 'Readymade'),
  ('Mens', 'Trousers', 'Denim Pant', 'Readymade'),
  ('Mens', 'Trousers', 'Formal Pant', 'Readymade'),
  ('Mens', 'Trousers', 'Westy', 'Readymade'),
  ('Mens', 'Shirts', 'Combo', 'Readymade'),
  ('Mens', 'Men''S Tex', 'Shirting Bit', 'Readymade'),
  ('Mens', 'Men''S Tex', 'Shirting Material', 'Readymade'),
  ('Mens', 'Men''S Tex', 'Suiting Bit', 'Readymade'),
  ('Mens', 'Men''S Tex', 'Suiting Material', 'Readymade'),

  -- Sarees (37 — Textile ONLY)
  ('Sarees', 'Sarees - 1', 'Banaras', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Group Sarees', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Synthetic', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Work Sarees', 'Textile'),
  ('Sarees', 'Sarees - 1', 'Linen', 'Textile'),
  ('Sarees', 'Sarees - 10', 'Art Silk', 'Textile'),
  ('Sarees', 'Sarees - 11', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 12', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 12', 'Art Silk', 'Textile'),
  ('Sarees', 'Sarees - 12', 'Pattu', 'Textile'),
  ('Sarees', 'Sarees - 13', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 14', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 2', 'Banaras', 'Textile'),
  ('Sarees', 'Sarees - 2', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 3', 'Banaras', 'Textile'),
  ('Sarees', 'Sarees - 3', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 4', 'Art Silk', 'Textile'),
  ('Sarees', 'Sarees - 4', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 4', 'Semi Silk', 'Textile'),
  ('Sarees', 'Sarees - 4', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 5', 'Art Silk', 'Textile'),
  ('Sarees', 'Sarees - 5', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 5', 'Semi Silk', 'Textile'),
  ('Sarees', 'Sarees - 5', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Art Silk', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Banaras', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Cotton', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Softy', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Synthetic', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Work Sarees', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Group Sarees', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Nine Kanjam', 'Textile'),
  ('Sarees', 'Sarees - 7', 'Semi Silk', 'Textile'),
  ('Sarees', 'Sarees - 8', 'Work Sarees', 'Textile'),
  ('Sarees', 'Sarees - 9', 'Cotton', 'Textile')
ON CONFLICT (division, section, department) DO UPDATE
SET type = EXCLUDED.type;

-- Enforce rule: ONLY Sarees division rows are marked 'Textile'
UPDATE public.store_hierarchy
SET type = 'Readymade'
WHERE type = 'Textile'
  AND lower(division) <> 'sarees';

-- Re-link any existing po_items & inventory rows to matching store_hierarchy records
UPDATE public.po_items pi
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE pi.hierarchy_id IS NULL
  AND trim(coalesce(pi.department, '')) <> ''
  AND lower(trim(sh.department)) = lower(trim(pi.department));

UPDATE public.inventory inv
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE inv.hierarchy_id IS NULL
  AND trim(coalesce(inv.department, '')) <> ''
  AND lower(trim(sh.department)) = lower(trim(inv.department));

ANALYZE public.store_hierarchy;
