-- =====================================================================
-- POPT Master v3.0 — Remove Branches & Set Head Office Delivery Location
-- Idempotent & safe to run multiple times in Supabase SQL Editor.
-- =====================================================================

-- 1. Drop branch sync trigger & function FIRST so future PO updates never fail
DROP TRIGGER IF EXISTS trg_po_sync_branches ON public.purchase_orders;
DROP FUNCTION IF EXISTS public.trg_sync_po_branches_after();

-- 2. Drop unused branch junction table (and dependent view cleanly)
DROP TABLE IF EXISTS public.po_branches CASCADE;

-- 3. Set default delivery location columns to Head Office
ALTER TABLE public.purchase_orders
  ALTER COLUMN location SET DEFAULT 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007';

ALTER TABLE public.po_items
  ALTER COLUMN location SET DEFAULT 'Head Office, 10/2, Menod street, Purasawalkam, Chennai - 600007';

-- 4. Update existing POs and items to Head Office delivery location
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

-- 5. Replace branches/warehouses in locations table with single Head Office entry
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

-- 6. Update company profile address to Head Office
UPDATE public.company_profile
SET address = '10/2, Menod street, Purasawalkam, Chennai - 600007'
WHERE id = 1;

-- 7. Recreate normalized PO view cleanly without po_branches
CREATE OR REPLACE VIEW public.v_purchase_orders_normalized AS
SELECT
    po.id,
    po.po_number,
    po.status,
    po.order_date_millis,
    po.total_amount,
    s.id AS supplier_id,
    coalesce(s.name, po.supplier_name) AS supplier_name,
    s.code AS supplier_code,
    coalesce(u.full_name, po.created_by) AS created_by_name,
    po.location AS delivery_location,
    count(DISTINCT pi.id) AS line_item_count,
    count(DISTINCT pip.id) AS photo_count
FROM public.purchase_orders po
LEFT JOIN public.suppliers s ON s.id = po.supplier_id
LEFT JOIN public.users u ON u.id = po.created_by_user_id
LEFT JOIN public.po_items pi ON pi.po_id = po.id
LEFT JOIN public.po_item_photos pip ON pip.po_item_id = pi.id
GROUP BY po.id, s.id, u.id;

-- 8. Refresh query planner statistics
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.locations;
