-- =====================================================================
-- POPT Master — Database Normalization Script (1NF / 2NF / 3NF)
-- Non-breaking & idempotent: safe to run multiple times in Supabase SQL Editor.
-- Keeps existing columns intact so current Web & Mobile apps keep working,
-- while normalizing FKs, junction tables, multi-photo rows, and triggers.
-- =====================================================================

-- 0. REMOVE DEPRECATED TAX TABLES & ZERO OBSOLETE TAX VALUES
DROP TABLE IF EXISTS public.po_tax_breakdowns CASCADE;
DROP TABLE IF EXISTS public.category_tax_rules CASCADE;

UPDATE public.po_items
SET
    tax_percent = 0,
    tax_amount = 0,
    taxable_amount = coalesce(quantity_ordered, 0) * coalesce(unit_price, 0),
    total_price = coalesce(quantity_ordered, 0) * coalesce(unit_price, 0)
WHERE coalesce(tax_percent, 0) <> 0
   OR coalesce(tax_amount, 0) <> 0;

UPDATE public.purchase_orders po
SET
    subtotal = coalesce((SELECT sum(coalesce(quantity_ordered, 0) * coalesce(unit_price, 0)) FROM public.po_items WHERE po_id = po.id), po.subtotal),
    tax_amount = 0,
    total_amount = coalesce((SELECT sum(coalesce(quantity_ordered, 0) * coalesce(unit_price, 0)) FROM public.po_items WHERE po_id = po.id), po.subtotal)
WHERE coalesce(po.tax_amount, 0) <> 0;

-- 1. CLEAN MASTER TEXT DATA (Remove stray whitespace for accurate joins)
UPDATE public.suppliers
SET
    code = trim(code),
    name = trim(name),
    address = trim(coalesce(address, '')),
    gst_number = trim(coalesce(gst_number, ''))
WHERE code <> trim(code)
   OR name <> trim(name)
   OR coalesce(address, '') <> trim(coalesce(address, ''))
   OR coalesce(gst_number, '') <> trim(coalesce(gst_number, ''));

UPDATE public.locations
SET
    code = trim(code),
    name = trim(name)
WHERE code <> trim(code)
   OR name <> trim(name);

UPDATE public.store_hierarchy
SET
    division = trim(division),
    section = trim(section),
    department = trim(department)
WHERE division <> trim(division)
   OR section <> trim(section)
   OR department <> trim(department);

-- Nullify any dangling references before adding strict Foreign Keys
UPDATE public.inventory i
SET default_supplier_id = NULL
WHERE i.default_supplier_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = i.default_supplier_id);

UPDATE public.purchase_orders po
SET supplier_id = NULL
WHERE po.supplier_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = po.supplier_id);

UPDATE public.po_items pi
SET inventory_item_id = NULL
WHERE pi.inventory_item_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.inventory inv WHERE inv.id = pi.inventory_item_id);

-- 2. NORMALIZE FOREIGN KEYS ON EXISTING TABLES (2NF / 3NF)
ALTER TABLE public.inventory
    ADD COLUMN IF NOT EXISTS hierarchy_id BIGINT REFERENCES public.store_hierarchy(id) ON DELETE SET NULL;

ALTER TABLE public.po_items
    ADD COLUMN IF NOT EXISTS hierarchy_id BIGINT REFERENCES public.store_hierarchy(id) ON DELETE SET NULL;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_po_items_inventory_item') THEN
        ALTER TABLE public.po_items
            ADD CONSTRAINT fk_po_items_inventory_item
            FOREIGN KEY (inventory_item_id) REFERENCES public.inventory(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_inventory_hierarchy_id ON public.inventory(hierarchy_id);
CREATE INDEX IF NOT EXISTS idx_po_items_hierarchy_id ON public.po_items(hierarchy_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_created_by_user_id ON public.purchase_orders(created_by_user_id);

-- Auto-populate missing store_hierarchy entries referenced by existing PO items or inventory
INSERT INTO public.store_hierarchy (division, section, department, type)
SELECT DISTINCT
    coalesce(nullif(trim(division), ''), 'Readymade'),
    coalesce(nullif(trim(section), ''), 'Main Store'),
    trim(department),
    'Readymade'
FROM public.po_items
WHERE trim(coalesce(department, '')) <> ''
  AND lower(trim(department)) <> 'general'
ON CONFLICT (division, section, department) DO NOTHING;

INSERT INTO public.store_hierarchy (division, section, department, type)
SELECT DISTINCT
    coalesce(nullif(trim(division), ''), 'Readymade'),
    coalesce(nullif(trim(section), ''), 'Main Store'),
    trim(department),
    'Readymade'
FROM public.inventory
WHERE trim(coalesce(department, '')) <> ''
  AND lower(trim(department)) <> 'general'
ON CONFLICT (division, section, department) DO NOTHING;

-- Backfill hierarchy_id on inventory and po_items
UPDATE public.inventory inv
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE inv.hierarchy_id IS NULL
  AND lower(trim(coalesce(inv.department, ''))) = lower(trim(sh.department))
  AND lower(trim(coalesce(inv.division, ''))) = lower(trim(sh.division));

UPDATE public.po_items pi
SET hierarchy_id = sh.id
FROM public.store_hierarchy sh
WHERE pi.hierarchy_id IS NULL
  AND lower(trim(coalesce(pi.department, ''))) = lower(trim(sh.department))
  AND lower(trim(coalesce(pi.division, ''))) = lower(trim(sh.division));

-- Backfill created_by_user_id on purchase_orders
UPDATE public.purchase_orders po
SET created_by_user_id = u.id
FROM public.users u
WHERE po.created_by_user_id IS NULL
  AND (
      lower(trim(coalesce(po.created_by, ''))) = lower(trim(u.full_name))
      OR lower(trim(coalesce(po.created_by, ''))) = lower(trim(u.username))
  );

-- 3. NORMALIZE COMMA-SEPARATED BRANCHES INTO JUNCTION TABLE `po_branches` (1NF)
CREATE TABLE IF NOT EXISTS public.po_branches (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    po_id BIGINT NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
    location_id BIGINT NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (po_id, location_id)
);

CREATE INDEX IF NOT EXISTS idx_po_branches_location_po ON public.po_branches(location_id, po_id);

-- Backfill existing purchase_orders.location comma-separated names into po_branches
INSERT INTO public.po_branches (po_id, location_id)
SELECT DISTINCT po.id, loc.id
FROM public.purchase_orders po
CROSS JOIN LATERAL regexp_split_to_table(coalesce(po.location, ''), ',') AS raw_branch
JOIN public.locations loc
  ON lower(trim(raw_branch)) = lower(trim(loc.name))
WHERE trim(raw_branch) <> ''
ON CONFLICT (po_id, location_id) DO NOTHING;

-- 4. NORMALIZE MULTI-PHOTO `po_items.photo_uri` INTO `po_item_photos` (1NF)
CREATE TABLE IF NOT EXISTS public.po_item_photos (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    po_item_id BIGINT NOT NULL REFERENCES public.po_items(id) ON DELETE CASCADE,
    photo_url TEXT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (po_item_id, sort_order)
);

CREATE INDEX IF NOT EXISTS idx_po_item_photos_item ON public.po_item_photos(po_item_id, sort_order);

-- Backfill single URLs and legacy JSON array photo_uri values into po_item_photos
DO $$
DECLARE
    rec RECORD;
BEGIN
    FOR rec IN
        SELECT id, trim(photo_uri) AS raw_uri
        FROM public.po_items
        WHERE trim(coalesce(photo_uri, '')) <> ''
    LOOP
        IF rec.raw_uri LIKE '[%' THEN
            BEGIN
                INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
                SELECT rec.id, elem.val, (elem.ord - 1)::INT
                FROM jsonb_array_elements_text(rec.raw_uri::jsonb) WITH ORDINALITY AS elem(val, ord)
                WHERE trim(elem.val) <> ''
                ON CONFLICT (po_item_id, sort_order) DO NOTHING;
            EXCEPTION WHEN others THEN
                INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
                VALUES (rec.id, rec.raw_uri, 0)
                ON CONFLICT (po_item_id, sort_order) DO NOTHING;
            END;
        ELSE
            INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
            VALUES (rec.id, rec.raw_uri, 0)
            ON CONFLICT (po_item_id, sort_order) DO NOTHING;
        END IF;
    END LOOP;
END $$;

-- 5. AUTO-SYNC TRIGGERS SO APP WRITES STAY AUTOMATICALLY NORMALIZED
CREATE OR REPLACE FUNCTION public.trg_sync_hierarchy_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    matched_id BIGINT;
BEGIN
    IF NEW.hierarchy_id IS NULL AND trim(coalesce(NEW.department, '')) <> '' AND lower(trim(NEW.department)) <> 'general' THEN
        SELECT sh.id INTO matched_id
        FROM public.store_hierarchy sh
        WHERE lower(trim(sh.department)) = lower(trim(NEW.department))
          AND (trim(coalesce(NEW.division, '')) = '' OR lower(trim(sh.division)) = lower(trim(NEW.division)))
        LIMIT 1;
        NEW.hierarchy_id := matched_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_items_sync_hierarchy ON public.po_items;
CREATE TRIGGER trg_po_items_sync_hierarchy
    BEFORE INSERT OR UPDATE OF division, department, hierarchy_id
    ON public.po_items
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_hierarchy_id();

DROP TRIGGER IF EXISTS trg_inventory_sync_hierarchy ON public.inventory;
CREATE TRIGGER trg_inventory_sync_hierarchy
    BEFORE INSERT OR UPDATE OF division, department, hierarchy_id
    ON public.inventory
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_hierarchy_id();

CREATE OR REPLACE FUNCTION public.trg_sync_po_creator_and_branches()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    uid BIGINT;
BEGIN
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.created_by_user_id IS NULL AND trim(coalesce(NEW.created_by, '')) <> '' THEN
        SELECT u.id INTO uid
        FROM public.users u
        WHERE lower(trim(u.full_name)) = lower(trim(NEW.created_by))
           OR lower(trim(u.username)) = lower(trim(NEW.created_by))
        LIMIT 1;
        NEW.created_by_user_id := uid;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_sync_creator ON public.purchase_orders;
CREATE TRIGGER trg_po_sync_creator
    BEFORE INSERT OR UPDATE OF created_by, created_by_user_id
    ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_po_creator_and_branches();

CREATE OR REPLACE FUNCTION public.trg_sync_po_branches_after()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM public.po_branches WHERE po_id = NEW.id;
    INSERT INTO public.po_branches (po_id, location_id)
    SELECT DISTINCT NEW.id, loc.id
    FROM regexp_split_to_table(coalesce(NEW.location, ''), ',') AS raw_branch
    JOIN public.locations loc
      ON lower(trim(raw_branch)) = lower(trim(loc.name))
    WHERE trim(raw_branch) <> ''
    ON CONFLICT (po_id, location_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_sync_branches ON public.purchase_orders;
CREATE TRIGGER trg_po_sync_branches
    AFTER INSERT OR UPDATE OF location
    ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_po_branches_after();

CREATE OR REPLACE FUNCTION public.trg_sync_po_item_photos_after()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM public.po_item_photos WHERE po_item_id = NEW.id;
    IF trim(coalesce(NEW.photo_uri, '')) LIKE '[%' THEN
        BEGIN
            INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
            SELECT NEW.id, elem.val, (elem.ord - 1)::INT
            FROM jsonb_array_elements_text(NEW.photo_uri::jsonb) WITH ORDINALITY AS elem(val, ord)
            WHERE trim(elem.val) <> ''
            ON CONFLICT (po_item_id, sort_order) DO NOTHING;
        EXCEPTION WHEN others THEN
            INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
            VALUES (NEW.id, trim(NEW.photo_uri), 0)
            ON CONFLICT (po_item_id, sort_order) DO NOTHING;
        END;
    ELSIF trim(coalesce(NEW.photo_uri, '')) <> '' THEN
        INSERT INTO public.po_item_photos (po_item_id, photo_url, sort_order)
        VALUES (NEW.id, trim(NEW.photo_uri), 0)
        ON CONFLICT (po_item_id, sort_order) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_items_sync_photos ON public.po_items;
CREATE TRIGGER trg_po_items_sync_photos
    AFTER INSERT OR UPDATE OF photo_uri
    ON public.po_items
    FOR EACH ROW EXECUTE FUNCTION public.trg_sync_po_item_photos_after();

-- 6. READ-ONLY NORMALIZED REPORTING VIEW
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
    coalesce(
        array_agg(DISTINCT loc.name) FILTER (WHERE loc.name IS NOT NULL),
        ARRAY[]::TEXT[]
    ) AS branch_names,
    count(DISTINCT pi.id) AS line_item_count,
    count(DISTINCT pip.id) AS photo_count
FROM public.purchase_orders po
LEFT JOIN public.suppliers s ON s.id = po.supplier_id
LEFT JOIN public.users u ON u.id = po.created_by_user_id
LEFT JOIN public.po_branches pb ON pb.po_id = po.id
LEFT JOIN public.locations loc ON loc.id = pb.location_id
LEFT JOIN public.po_items pi ON pi.po_id = po.id
LEFT JOIN public.po_item_photos pip ON pip.po_item_id = pi.id
GROUP BY po.id, s.id, u.id;

-- Refresh Postgres planner stats after schema & data normalization
ANALYZE public.users;
ANALYZE public.suppliers;
ANALYZE public.locations;
ANALYZE public.store_hierarchy;
ANALYZE public.inventory;
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.po_branches;
ANALYZE public.po_item_photos;
