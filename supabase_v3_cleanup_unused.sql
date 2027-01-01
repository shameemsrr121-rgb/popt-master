-- =====================================================================
-- POPT Master — Database Cleanup for 5 Core Modules
-- Active modules: PO, Deliveries, Store, Reports, Settings
-- Keeps: users, company_profile, suppliers, store_hierarchy,
--        purchase_orders, po_items, po_item_photos
-- Drops unused tables/views/triggers/constraints cleanly & safely.
-- =====================================================================

-- 1. Drop unused legacy tables & dependent objects
DROP TRIGGER IF EXISTS trg_po_sync_branches ON public.purchase_orders;
DROP FUNCTION IF EXISTS public.trg_sync_po_branches_after();

DROP TABLE IF EXISTS public.po_branches CASCADE;
DROP TABLE IF EXISTS public.po_tax_breakdowns CASCADE;
DROP TABLE IF EXISTS public.category_tax_rules CASCADE;
DROP TABLE IF EXISTS public.purchase_plans CASCADE;

-- Drop inventory FKs/triggers before removing unused inventory & locations tables
ALTER TABLE public.po_items DROP CONSTRAINT IF EXISTS fk_po_items_inventory_item;
DROP TRIGGER IF EXISTS trg_inventory_sync_hierarchy ON public.inventory;
DROP TABLE IF EXISTS public.inventory CASCADE;
DROP TABLE IF EXISTS public.locations CASCADE;

-- Drop unused inventory_item_id and tax columns (app uses net unit_price & total only)
ALTER TABLE public.po_items
    DROP COLUMN IF EXISTS inventory_item_id,
    DROP COLUMN IF EXISTS tax_percent,
    DROP COLUMN IF EXISTS tax_amount;

ALTER TABLE public.purchase_orders
    DROP COLUMN IF EXISTS tax_amount;

-- Make legacy delivery date column optional with safe default 0
ALTER TABLE public.purchase_orders
    ALTER COLUMN expected_delivery_date_millis SET DEFAULT 0;
ALTER TABLE public.purchase_orders
    ALTER COLUMN expected_delivery_date_millis DROP NOT NULL;

-- Recreate normalized PO view cleanly using only active tables
DROP VIEW IF EXISTS public.v_purchase_orders_normalized;
CREATE VIEW public.v_purchase_orders_normalized AS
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

-- Reclaim planner stats on active core tables
ANALYZE public.users;
ANALYZE public.company_profile;
ANALYZE public.suppliers;
ANALYZE public.store_hierarchy;
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.po_item_photos;
