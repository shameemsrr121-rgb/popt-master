-- =====================================================================
-- POPT Master — Database Indexes, Integrity & Storage Cleanup Migration
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- =====================================================================

-- 1. PERFORMANCE INDEXES (Speed up PO lookup, prefix matching, joins & filters)
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON public.purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_order_date ON public.purchase_orders(order_date_millis DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_created_at ON public.purchase_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id ON public.purchase_orders(supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_po_number_pattern ON public.purchase_orders(po_number text_pattern_ops);

CREATE INDEX IF NOT EXISTS idx_po_items_po_id ON public.po_items(po_id);
CREATE INDEX IF NOT EXISTS idx_po_items_po_id_id ON public.po_items(po_id, id);
CREATE INDEX IF NOT EXISTS idx_po_items_department ON public.po_items(department);
CREATE INDEX IF NOT EXISTS idx_po_items_inventory_item_id ON public.po_items(inventory_item_id);

CREATE INDEX IF NOT EXISTS idx_inventory_name ON public.inventory(name);
CREATE INDEX IF NOT EXISTS idx_inventory_supplier_id ON public.inventory(default_supplier_id);
CREATE INDEX IF NOT EXISTS idx_inventory_hierarchy ON public.inventory(division, section, department);

CREATE INDEX IF NOT EXISTS idx_suppliers_name ON public.suppliers(name);
CREATE INDEX IF NOT EXISTS idx_suppliers_name_lower ON public.suppliers(lower(trim(name)));
CREATE INDEX IF NOT EXISTS idx_suppliers_address ON public.suppliers(address);
CREATE INDEX IF NOT EXISTS idx_suppliers_active ON public.suppliers(is_active);

CREATE INDEX IF NOT EXISTS idx_locations_name ON public.locations(name);
CREATE INDEX IF NOT EXISTS idx_store_hierarchy_dept_lower ON public.store_hierarchy(lower(trim(department)));

-- 2. DATA ACCURACY & SAFETY CHECK CONSTRAINTS
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_purchase_orders_status') THEN
        ALTER TABLE public.purchase_orders
            ADD CONSTRAINT chk_purchase_orders_status
            CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_purchase_orders_totals_nonneg') THEN
        ALTER TABLE public.purchase_orders
            ADD CONSTRAINT chk_purchase_orders_totals_nonneg
            CHECK (subtotal >= 0 AND total_amount >= 0) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_po_items_qty_price_nonneg') THEN
        ALTER TABLE public.po_items
            ADD CONSTRAINT chk_po_items_qty_price_nonneg
            CHECK (quantity_ordered >= 0 AND quantity_received >= 0 AND unit_price >= 0) NOT VALID;
    END IF;
END $$;

-- 3. AUTOMATIC updated_at TIMESTAMPS
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['users', 'company_profile', 'inventory', 'purchase_orders']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
        EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_timestamp();', t, t);
    END LOOP;
END $$;

-- 4. STORAGE BUCKET & ATTACHMENT POLICIES (Store compressed photos in Storage instead of DB base64)
INSERT INTO storage.buckets (id, name, public)
VALUES ('po-attachments', 'po-attachments', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Public Read po-attachments'
    ) THEN
        CREATE POLICY "Public Read po-attachments" ON storage.objects
        FOR SELECT USING (bucket_id = 'po-attachments');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Public Upload po-attachments'
    ) THEN
        CREATE POLICY "Public Upload po-attachments" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id = 'po-attachments');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Public Delete po-attachments'
    ) THEN
        CREATE POLICY "Public Delete po-attachments" ON storage.objects
        FOR DELETE USING (bucket_id = 'po-attachments');
    END IF;
END $$;

-- 5. DROP LEGACY TAX TABLES IF STILL PRESENT
DROP TABLE IF EXISTS public.po_tax_breakdowns CASCADE;
DROP TABLE IF EXISTS public.category_tax_rules CASCADE;

-- 6. REFRESH QUERY PLANNER STATISTICS
ANALYZE public.purchase_orders;
ANALYZE public.po_items;
ANALYZE public.suppliers;
ANALYZE public.inventory;
ANALYZE public.locations;
ANALYZE public.store_hierarchy;
