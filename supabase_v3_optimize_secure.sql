-- =====================================================================
-- POPT Master v3.0 — Normalize DB, Maximize Speed & Peak Security Hardening
-- Idempotent & non-breaking for Web + Mobile APK.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. NORMALIZATION (1NF / 2NF / 3NF) & DATA HYGIENE
-- ---------------------------------------------------------------------

-- Trim stray whitespace for clean joins & index lookups
UPDATE public.suppliers
SET
    name = trim(name),
    code = trim(code),
    address = trim(coalesce(address, '')),
    phone = trim(coalesce(phone, '')),
    gst_number = trim(coalesce(gst_number, ''))
WHERE name <> trim(name)
   OR code <> trim(code)
   OR address IS DISTINCT FROM trim(coalesce(address, ''))
   OR phone IS DISTINCT FROM trim(coalesce(phone, ''))
   OR gst_number IS DISTINCT FROM trim(coalesce(gst_number, ''));

UPDATE public.store_hierarchy
SET
    division = trim(division),
    section = trim(section),
    department = trim(department)
WHERE division <> trim(division)
   OR section <> trim(section)
   OR department <> trim(department);

UPDATE public.po_items
SET
    division = trim(coalesce(division, '')),
    section = trim(coalesce(section, '')),
    department = trim(coalesce(department, ''))
WHERE division IS DISTINCT FROM trim(coalesce(division, ''))
   OR section IS DISTINCT FROM trim(coalesce(section, ''))
   OR department IS DISTINCT FROM trim(coalesce(department, ''));

-- Ensure every department referenced by existing po_items/inventory exists in store_hierarchy
INSERT INTO public.store_hierarchy (division, section, department, type)
SELECT DISTINCT
    coalesce(nullif(trim(division), ''), CASE WHEN lower(trim(department)) LIKE '%textile%' THEN 'Textile' ELSE 'Readymade' END),
    trim(coalesce(section, '')),
    trim(department),
    CASE WHEN lower(trim(division)) LIKE '%textile%' OR lower(trim(department)) LIKE '%textile%' THEN 'Textile' ELSE 'Readymade' END
FROM public.po_items
WHERE trim(coalesce(department, '')) <> ''
  AND lower(trim(department)) <> 'general'
ON CONFLICT (division, section, department) DO NOTHING;

INSERT INTO public.store_hierarchy (division, section, department, type)
SELECT DISTINCT
    coalesce(nullif(trim(division), ''), CASE WHEN lower(trim(department)) LIKE '%textile%' THEN 'Textile' ELSE 'Readymade' END),
    trim(coalesce(section, '')),
    trim(department),
    CASE WHEN lower(trim(division)) LIKE '%textile%' OR lower(trim(department)) LIKE '%textile%' THEN 'Textile' ELSE 'Readymade' END
FROM public.inventory
WHERE trim(coalesce(department, '')) <> ''
  AND lower(trim(department)) <> 'general'
ON CONFLICT (division, section, department) DO NOTHING;

-- Backfill missing hierarchy_id foreign keys (fixes unlinked 2NF/3NF rows)
UPDATE public.po_items pi
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE pi.hierarchy_id IS NULL
  AND trim(coalesce(pi.department, '')) <> ''
  AND lower(trim(sh.department)) = lower(trim(pi.department))
  AND (lower(trim(sh.division)) = lower(trim(coalesce(pi.division, ''))) OR trim(coalesce(pi.division, '')) = '');

-- Second-pass backfill matching on department name alone if division differed
UPDATE public.po_items pi
SET hierarchy_id = sh.id
FROM (
    SELECT DISTINCT ON (lower(trim(department))) id, department
    FROM public.store_hierarchy
    ORDER BY lower(trim(department)), id ASC
) sh
WHERE pi.hierarchy_id IS NULL
  AND trim(coalesce(pi.department, '')) <> ''
  AND lower(trim(sh.department)) = lower(trim(pi.department));

UPDATE public.inventory inv
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE inv.hierarchy_id IS NULL
  AND trim(coalesce(inv.department, '')) <> ''
  AND lower(trim(sh.department)) = lower(trim(inv.department));

-- Clean up legacy function name (branches were removed in v3.0)
CREATE OR REPLACE FUNCTION public.trg_sync_po_creator()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.created_by_user_id IS NULL AND trim(coalesce(NEW.created_by, '')) <> '' THEN
        SELECT u.id INTO NEW.created_by_user_id
        FROM public.users u
        WHERE lower(trim(u.full_name)) = lower(trim(NEW.created_by))
           OR lower(trim(u.username)) = lower(trim(NEW.created_by))
        LIMIT 1;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_sync_creator ON public.purchase_orders;
CREATE TRIGGER trg_po_sync_creator
    BEFORE INSERT OR UPDATE OF created_by ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_po_creator();

DROP FUNCTION IF EXISTS public.trg_sync_po_creator_and_branches();

-- Validate existing CHECK constraints and enforce strict non-empty names
ALTER TABLE public.purchase_orders VALIDATE CONSTRAINT chk_purchase_orders_status;
ALTER TABLE public.purchase_orders VALIDATE CONSTRAINT chk_purchase_orders_totals_nonneg;
ALTER TABLE public.po_items VALIDATE CONSTRAINT chk_po_items_qty_price_nonneg;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_suppliers_name_nonempty') THEN
        ALTER TABLE public.suppliers
            ADD CONSTRAINT chk_suppliers_name_nonempty CHECK (length(trim(name)) > 0) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_store_hierarchy_dept_nonempty') THEN
        ALTER TABLE public.store_hierarchy
            ADD CONSTRAINT chk_store_hierarchy_dept_nonempty CHECK (length(trim(department)) > 0) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_locations_name_nonempty') THEN
        ALTER TABLE public.locations
            ADD CONSTRAINT chk_locations_name_nonempty CHECK (length(trim(name)) > 0) NOT VALID;
    END IF;
END $$;

ALTER TABLE public.suppliers VALIDATE CONSTRAINT chk_suppliers_name_nonempty;
ALTER TABLE public.store_hierarchy VALIDATE CONSTRAINT chk_store_hierarchy_dept_nonempty;
ALTER TABLE public.locations VALIDATE CONSTRAINT chk_locations_name_nonempty;

-- ---------------------------------------------------------------------
-- 2. SPEED & INDEX OPTIMIZATION
-- ---------------------------------------------------------------------

-- Drop redundant duplicate indexes (already covered by wider composite/unique indexes)
DROP INDEX IF EXISTS public.idx_po_items_po_id;
DROP INDEX IF EXISTS public.idx_po_item_photos_item;

-- Add targeted composite, functional & partial indexes for instant filtering
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status_id_desc
    ON public.purchase_orders (status, id DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id_desc
    ON public.purchase_orders (supplier_id, id DESC);

CREATE INDEX IF NOT EXISTS idx_po_items_dept_lower
    ON public.po_items (lower(trim(department)));

CREATE INDEX IF NOT EXISTS idx_po_items_pending_qty
    ON public.po_items (po_id)
    WHERE quantity_received < quantity_ordered;

CREATE INDEX IF NOT EXISTS idx_suppliers_active_name
    ON public.suppliers (name)
    WHERE is_active = true;

-- ---------------------------------------------------------------------
-- 3. PEAK SECURITY HARDENING
-- ---------------------------------------------------------------------

-- Pin immutable search_path on all trigger functions (eliminates search_path hijack risk)
ALTER FUNCTION public.set_updated_at_timestamp() SET search_path = public;
ALTER FUNCTION public.trg_sync_hierarchy_id() SET search_path = public;
ALTER FUNCTION public.trg_sync_po_item_photos_after() SET search_path = public;

-- Enable RLS on po_item_photos (was disabled!) with matching app policy
ALTER TABLE public.po_item_photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "App client access" ON public.po_item_photos;
CREATE POLICY "App client access" ON public.po_item_photos
    FOR ALL TO anon, authenticated
    USING (true)
    WITH CHECK (true);

-- Column-level lock on public.users: password_hash can NEVER be read by anon/authenticated clients!
-- Login verification runs exclusively inside SECURITY DEFINER RPC verify_user_login_v2.
REVOKE ALL ON public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id, username, full_name, role, is_admin, can_delete_po,
    show_procurement, show_inventory, show_supplier, show_report,
    show_margin, show_google_sheets, show_admin_panel,
    created_at, updated_at
) ON public.users TO anon, authenticated;
GRANT INSERT (
    username, password_hash, full_name, role, is_admin, can_delete_po,
    show_procurement, show_inventory, show_supplier, show_report,
    show_margin, show_google_sheets, show_admin_panel
) ON public.users TO anon, authenticated;
GRANT UPDATE (
    username, password_hash, full_name, role, is_admin, can_delete_po,
    show_procurement, show_inventory, show_supplier, show_report,
    show_margin, show_google_sheets, show_admin_panel, updated_at
) ON public.users TO anon, authenticated;
GRANT DELETE ON public.users TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.users_id_seq TO anon, authenticated;

-- Restrict execute permissions on RPC login functions explicitly
REVOKE ALL ON FUNCTION public.verify_user_login(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_user_login(TEXT, TEXT) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_user_login_v2(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_user_login_v2(TEXT, TEXT) TO anon, authenticated;

-- Harden po-attachments Storage bucket (5 MB max, image MIME types only)
UPDATE storage.buckets
SET
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'po-attachments';

-- Refresh PostgreSQL query planner statistics across all tables
ANALYZE public.users;
ANALYZE public.company_profile;
ANALYZE public.suppliers;
ANALYZE public.locations;
ANALYZE public.store_hierarchy;
ANALYZE public.inventory;
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.po_item_photos;
