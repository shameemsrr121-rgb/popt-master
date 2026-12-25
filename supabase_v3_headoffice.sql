-- =====================================================================
-- POPT Master v3.0 — Remove Branches & Set Head Office Delivery Location
-- Idempotent & safe to run multiple times in Supabase SQL Editor.
-- =====================================================================

-- 1. Drop unused branch junction table
DROP TABLE IF EXISTS public.po_branches CASCADE;

-- 2. Set default delivery location columns to Head Office
ALTER TABLE public.purchase_orders
  ALTER COLUMN location SET DEFAULT 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007';

ALTER TABLE public.po_items
  ALTER COLUMN location SET DEFAULT 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007';

-- 3. Update existing POs and items to Head Office delivery location
UPDATE public.purchase_orders
SET location = 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007'
WHERE location IS NULL
   OR trim(location) = ''
   OR lower(location) LIKE '%warehouse%'
   OR lower(location) <> lower('Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007');

UPDATE public.po_items
SET location = 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007'
WHERE location IS NULL
   OR trim(location) = ''
   OR lower(location) LIKE '%warehouse%'
   OR lower(location) <> lower('Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007');

-- 4. Replace branches/warehouses in locations table with single Head Office entry
DELETE FROM public.locations WHERE code <> 'HO01';

INSERT INTO public.locations (code, name, address, type, is_active)
VALUES (
  'HO01',
  'Head Office',
  '10/2, Menod street, Purasawalkam, Chennai - 600007',
  'Head Office',
  true
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  address = EXCLUDED.address,
  type = EXCLUDED.type,
  is_active = true;

-- 5. Update company profile address to Head Office
UPDATE public.company_profile
SET address = '10/2, Menod street, Purasawalkam, Chennai - 600007'
WHERE id = 1;

-- 6. Refresh query planner statistics
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.locations;
