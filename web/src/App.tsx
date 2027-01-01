import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { WifiOff, RefreshCw, CloudUpload, CheckCircle2, X, Plus } from 'lucide-react';
import { supabase } from './lib/supabase';
import { readAppCache, writeAppCache, clearAppCache } from './lib/appCache';
import {
  listPendingOfflinePOs,
  pendingToPurchaseOrder,
  syncPendingOfflinePOs,
  type PendingOfflinePO,
} from './lib/offlinePoQueue';
import { 
  User, 
  CompanyProfile, 
  Supplier, 
  InventoryItem, 
  PurchaseOrder
} from './types';
import { Navbar } from './components/Navbar';
import { DashboardView } from './components/DashboardView';
import { LoginScreen } from './components/LoginScreen';

const PurchaseOrdersView = lazy(() =>
  import('./components/PurchaseOrdersView').then((m) => ({ default: m.PurchaseOrdersView }))
);
const DeliveriesView = lazy(() =>
  import('./components/DeliveriesView').then((m) => ({ default: m.DeliveriesView }))
);
const InventorySuppliersView = lazy(() =>
  import('./components/InventorySuppliersView').then((m) => ({ default: m.InventorySuppliersView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);

function getSavedUser(): User | null {
  try {
    const saved =
      localStorage.getItem('popt_user_session') ||
      sessionStorage.getItem('popt_user_session');
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(getSavedUser);
  const initialCache = useMemo(() => readAppCache(currentUser?.id), []);

  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    () => initialCache?.companyProfile ?? null
  );
  const [orders, setOrders] = useState<PurchaseOrder[]>(() => initialCache?.orders ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => initialCache?.suppliers ?? []);
  const [inventory, setInventory] = useState<InventoryItem[]>(() => initialCache?.inventory ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !(initialCache && initialCache.updatedAt > 0)
  );
  const INITIAL_PO_LIMIT = 80;
  const [hasMoreOrders, setHasMoreOrders] = useState<boolean>(true);
  const [isLoadingMoreOrders, setIsLoadingMoreOrders] = useState<boolean>(false);

  // Modal / Deep navigation states
  const [isCreatePOOpen, setIsCreatePOOpen] = useState(false);
  const [selectedPOForView, setSelectedPOForView] = useState<PurchaseOrder | null>(null);

  // Offline status & outbox queue state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [pendingOfflinePOs, setPendingOfflinePOs] = useState<PendingOfflinePO[]>([]);
  const [isSyncingOfflinePOs, setIsSyncingOfflinePOs] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const userIdRef = useRef<number | undefined>(currentUser?.id);
  userIdRef.current = currentUser?.id;
  const hydratedUserIdRef = useRef<number | undefined>(
    initialCache && initialCache.updatedAt > 0 ? currentUser?.id : undefined
  );

  const fetchOrdersOnly = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsLoading(false);
      return;
    }
    const { data: ordersData } = await supabase
      .from('purchase_orders')
      .select('id, po_number, supplier_id, supplier_name, order_date_millis, expected_delivery_date_millis, payment_terms, status, subtotal, tax_amount, total_amount, notes, photo_uri, location, created_by, created_at, items:po_items(id, po_id, inventory_item_id, item_sku, item_name, quantity_ordered, quantity_received, unit_price, tax_percent, taxable_amount, tax_amount, total_price, photo_uri, location, division, section, department, c1_brand, c2_size, c3_design, c4_colour)')
      .order('id', { ascending: false })
      .limit(INITIAL_PO_LIMIT);
    if (ordersData) {
      setOrders(ordersData);
      setHasMoreOrders(ordersData.length >= INITIAL_PO_LIMIT);
      writeAppCache(userIdRef.current, { orders: ordersData });
    }
    setIsLoading(false);
  }, []);

  const loadOlderOrders = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (isLoadingMoreOrders || !hasMoreOrders) return;
    const minId = orders.reduce((min, o) => (o.id > 0 && o.id < min ? o.id : min), Number.MAX_SAFE_INTEGER);
    if (!Number.isFinite(minId) || minId === Number.MAX_SAFE_INTEGER) return;

    setIsLoadingMoreOrders(true);
    try {
      const { data: olderData } = await supabase
        .from('purchase_orders')
        .select('id, po_number, supplier_id, supplier_name, order_date_millis, expected_delivery_date_millis, payment_terms, status, subtotal, tax_amount, total_amount, notes, photo_uri, location, created_by, created_at, items:po_items(id, po_id, inventory_item_id, item_sku, item_name, quantity_ordered, quantity_received, unit_price, tax_percent, taxable_amount, tax_amount, total_price, photo_uri, location, division, section, department, c1_brand, c2_size, c3_design, c4_colour)')
        .lt('id', minId)
        .order('id', { ascending: false })
        .limit(INITIAL_PO_LIMIT);
      if (olderData) {
        setHasMoreOrders(olderData.length >= INITIAL_PO_LIMIT);
        if (olderData.length > 0) {
          setOrders((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const uniqueOlder = olderData.filter((p) => !seen.has(p.id));
            return [...prev, ...uniqueOlder];
          });
        }
      }
    } finally {
      setIsLoadingMoreOrders(false);
    }
  }, [orders, isLoadingMoreOrders, hasMoreOrders]);

  const refreshPendingQueue = useCallback(async () => {
    const items = await listPendingOfflinePOs(userIdRef.current);
    setPendingOfflinePOs(items);
    return items;
  }, []);

  const runOfflineSync = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const before = await listPendingOfflinePOs(userIdRef.current);
    setPendingOfflinePOs(before);
    if (before.length === 0) return;

    setIsSyncingOfflinePOs(true);
    try {
      const result = await syncPendingOfflinePOs(userIdRef.current);
      await refreshPendingQueue();
      if (result.syncedCount > 0) {
        await fetchOrdersOnly();
        setSyncNotice({
          type: 'success',
          text: `Published ${result.syncedCount} offline PO${result.syncedCount > 1 ? 's' : ''} (${result.assignedNumbers.join(', ')})`,
        });
      } else if (result.failedCount > 0 && result.lastError) {
        setSyncNotice({
          type: 'error',
          text: `Could not sync offline PO: ${result.lastError}`,
        });
      }
    } finally {
      setIsSyncingOfflinePOs(false);
    }
  }, [fetchOrdersOnly, refreshPendingQueue]);

  const fetchInventoryOnly = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const { data: inventoryData } = await supabase
      .from('inventory')
      .select('id, sku, name, category, unit, unit_cost, standard_selling_price, current_stock, min_reorder_level, default_supplier_id, division, section, department, category1, category2, category3, category4, category5, category6')
      .order('name')
      .limit(1000);
    if (inventoryData) {
      setInventory(inventoryData);
      writeAppCache(userIdRef.current, { inventory: inventoryData });
    }
  }, []);

  const handleSupplierCreated = useCallback((newSupplier: Supplier) => {
    setSuppliers((prev) => {
      if (prev.some((s) => Number(s.id) === Number(newSupplier.id))) {
        return prev;
      }
      const next = [...prev, newSupplier].sort((a, b) => a.name.localeCompare(b.name));
      writeAppCache(userIdRef.current, { suppliers: next });
      return next;
    });
  }, []);

  // Fetch all initial data without blocking Dashboard skeleton on secondary tables
  const fetchData = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsLoading(false);
      return;
    }
    const uid = userIdRef.current;
    try {
      const profilePromise = supabase.from('company_profile').select('*').single().then(({ data }) => {
        if (data) {
          setCompanyProfile(data);
          writeAppCache(uid, { companyProfile: data });
        }
      });

      const ordersPromise = supabase
        .from('purchase_orders')
        .select('id, po_number, supplier_id, supplier_name, order_date_millis, expected_delivery_date_millis, payment_terms, status, subtotal, tax_amount, total_amount, notes, photo_uri, location, created_by, created_at, items:po_items(id, po_id, inventory_item_id, item_sku, item_name, quantity_ordered, quantity_received, unit_price, tax_percent, taxable_amount, tax_amount, total_price, photo_uri, location, division, section, department, c1_brand, c2_size, c3_design, c4_colour)')
        .order('id', { ascending: false })
        .limit(INITIAL_PO_LIMIT)
        .then(({ data }) => {
          if (data) {
            setOrders(data);
            setHasMoreOrders(data.length >= INITIAL_PO_LIMIT);
            writeAppCache(uid, { orders: data });
          }
          setIsLoading(false);
        });

      const suppliersPromise = supabase
        .from('suppliers')
        .select('id, code, name, contact_person, phone, email, address, payment_terms, rating, category, default_margin_percent, gst_number, is_active')
        .order('name')
        .then(({ data }) => {
          if (data) {
            setSuppliers(data);
            writeAppCache(uid, { suppliers: data });
          }
        });

      await Promise.all([
        profilePromise,
        ordersPromise,
        suppliersPromise,
      ]);
    } catch (err) {
      console.error('Error fetching Supabase data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshTimersRef = useRef<{ po?: number; inv?: number; tax?: number }>({});
  const currentUserId = currentUser?.id;

  const handleLogout = useCallback(() => {
    clearAppCache(userIdRef.current);
    setCurrentUser(null);
    setCurrentTab('dashboard');
    setIsCreatePOOpen(false);
    setSelectedPOForView(null);
    setCompanyProfile(null);
    setOrders([]);
    setSuppliers([]);
    setInventory([]);
    setIsLoading(true);
    localStorage.removeItem('popt_user_session');
    sessionStorage.removeItem('popt_user_session');
  }, []);

  useEffect(() => {
    if (!currentUserId) return;

    // Hydrate cached data immediately if logging in during this session
    if (hydratedUserIdRef.current !== currentUserId) {
      hydratedUserIdRef.current = currentUserId;
      const cached = readAppCache(currentUserId);
      if (cached && cached.updatedAt > 0) {
        if (cached.companyProfile) setCompanyProfile(cached.companyProfile);
        if (cached.orders.length > 0) setOrders(cached.orders);
        if (cached.suppliers.length > 0) setSuppliers(cached.suppliers);
        if (cached.inventory.length > 0) setInventory(cached.inventory);
        setIsLoading(false);
      }
    }

    // Re-sync currentUser role & permissions from Supabase on startup/user change
    supabase
      .from('users')
      .select('id, username, full_name, role, is_admin, can_delete_po, show_procurement, show_inventory, show_supplier, show_report, show_margin, show_google_sheets, show_admin_panel')
      .eq('id', currentUserId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error && data === null) {
          handleLogout();
        } else if (!error && data) {
          const fresh = data as User;
          setCurrentUser((prev) => {
            if (prev && JSON.stringify(fresh) === JSON.stringify(prev)) return prev;
            if (localStorage.getItem('popt_user_session')) {
              localStorage.setItem('popt_user_session', JSON.stringify(fresh));
            } else {
              sessionStorage.setItem('popt_user_session', JSON.stringify(fresh));
            }
            return fresh;
          });
        }
      });

    fetchData();
    refreshPendingQueue().then((items) => {
      if (items.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
        void runOfflineSync();
      }
    });

    const handleOnline = () => {
      setIsOnline(true);
      void runOfflineSync().then(() => fetchData());
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void runOfflineSync();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Warm up the most-used lazy tab chunk during browser idle time
    const idleWin = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const hasIdleCallback =
      typeof idleWin.requestIdleCallback === 'function' &&
      typeof idleWin.cancelIdleCallback === 'function';
    const prefetchPO = () => {
      import('./components/PurchaseOrdersView').catch(() => {});
    };
    const idleId = hasIdleCallback
      ? idleWin.requestIdleCallback!(prefetchPO, { timeout: 2000 })
      : window.setTimeout(prefetchPO, 800);

    const scheduleTargetedRefresh = (key: 'po' | 'inv' | 'tax', runner: () => Promise<void>) => {
      const existing = refreshTimersRef.current[key];
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      refreshTimersRef.current[key] = window.setTimeout(() => {
        runner().catch((err) => console.error('Realtime refresh failed:', err));
      }, 300);
    };

    // Targeted Realtime subscription for Purchase Orders (reduces unnecessary background DB traffic)
    const channel = supabase
      .channel('schema-db-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'purchase_orders' },
        () => scheduleTargetedRefresh('po', fetchOrdersOnly)
      )
      .subscribe();

    return () => {
      if (hasIdleCallback) {
        idleWin.cancelIdleCallback!(idleId);
      } else {
        window.clearTimeout(idleId);
      }
      Object.values(refreshTimersRef.current).forEach((timerId) => {
        if (timerId !== undefined) window.clearTimeout(timerId);
      });
      refreshTimersRef.current = {};
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchData, fetchOrdersOnly, fetchInventoryOnly, handleLogout, refreshPendingQueue, runOfflineSync]);

  const handleLoginSuccess = (user: User, rememberMe = true) => {
    setCurrentUser(user);
    if (rememberMe) {
      localStorage.setItem('popt_user_session', JSON.stringify(user));
      sessionStorage.removeItem('popt_user_session');
    } else {
      sessionStorage.setItem('popt_user_session', JSON.stringify(user));
      localStorage.removeItem('popt_user_session');
    }
  };

  // Tab permission guard — redirect to dashboard if user lacks access
  const isAdmin = currentUser?.is_admin === true;
  const tabPermissions: Record<string, boolean> = {
    dashboard: true,
    orders: isAdmin || !!currentUser?.show_procurement,
    deliveries: isAdmin || !!currentUser?.show_procurement,
    inventory: isAdmin || !!currentUser?.show_inventory,
    reports: isAdmin || !!currentUser?.show_report,
    settings: isAdmin || !!currentUser?.show_admin_panel,
  };

  useEffect(() => {
    if (currentUser && currentTab && tabPermissions[currentTab] === false) {
      setCurrentTab('dashboard');
    }
    if (currentUser && currentTab === 'inventory' && inventory.length === 0) {
      void fetchInventoryOnly();
    }
  }, [currentTab, currentUser, inventory.length, fetchInventoryOnly]);

  const offlineAsPurchaseOrders = useMemo(
    () => pendingOfflinePOs.map(pendingToPurchaseOrder),
    [pendingOfflinePOs]
  );

  const mergedOrders = useMemo(
    () => [...offlineAsPurchaseOrders, ...orders],
    [offlineAsPurchaseOrders, orders]
  );

  const openPOCount = useMemo(
    () => orders.filter((o) => o.status === 'ISSUED' || o.status === 'PARTIALLY_RECEIVED').length,
    [orders]
  );

  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  const pendingDeliveriesCount = openPOCount;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans w-full max-w-full overflow-x-hidden">
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        currentUser={currentUser}
        companyProfile={companyProfile}
        onLogout={handleLogout}
        openPOCount={openPOCount}
        pendingDeliveriesCount={pendingDeliveriesCount}
      />

      {(!isOnline || pendingOfflinePOs.length > 0 || isSyncingOfflinePOs || syncNotice) && (
        <div className="w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 pt-3">
          {!isOnline && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              <div className="flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Offline Mode — You can still create POs. They are saved locally
                  {pendingOfflinePOs.length > 0 ? ` (${pendingOfflinePOs.length} pending)` : ''} and will auto-publish when connected.
                </span>
              </div>
            </div>
          )}

          {isOnline && (pendingOfflinePOs.length > 0 || isSyncingOfflinePOs) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-semibold">
              <div className="flex items-center gap-2">
                {isSyncingOfflinePOs ? (
                  <RefreshCw className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
                ) : (
                  <CloudUpload className="w-4 h-4 text-indigo-600 shrink-0" />
                )}
                <span>
                  {isSyncingOfflinePOs
                    ? `Publishing ${pendingOfflinePOs.length} offline PO(s) with unique server PO numbers...`
                    : `${pendingOfflinePOs.length} offline PO(s) waiting to publish to server`}
                </span>
              </div>
              {!isSyncingOfflinePOs && (
                <button
                  type="button"
                  onClick={() => void runOfflineSync()}
                  className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-2xs"
                >
                  Publish Now
                </button>
              )}
            </div>
          )}

          {syncNotice && (
            <div
              className={`mt-2 flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                syncNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{syncNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="p-1 rounded hover:bg-black/5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 py-5 sm:py-6 overflow-x-hidden">
        {currentTab === 'dashboard' && (
          <DashboardView
            orders={mergedOrders}
            isLoading={isLoading}
            onOpenCreatePO={() => {
              setCurrentTab('orders');
              setIsCreatePOOpen(true);
            }}
            onNavigateToTab={(tab) => setCurrentTab(tab)}
            onViewPO={(po) => {
              setSelectedPOForView(po);
              setCurrentTab('orders');
            }}
          />
        )}

        <Suspense
          fallback={
            <div className="flex items-center justify-center py-16 text-sm font-medium text-slate-500">
              Loading...
            </div>
          }
        >
        {currentTab === 'orders' && (
          <PurchaseOrdersView
            orders={mergedOrders}
            suppliers={suppliers}
            inventory={inventory}
            companyProfile={companyProfile}
            currentUser={currentUser}
            onRefresh={fetchData}
            onOrdersChanged={fetchOrdersOnly}
            selectedPOForView={selectedPOForView}
            setSelectedPOForView={setSelectedPOForView}
            isCreateOpen={isCreatePOOpen}
            setIsCreateOpen={setIsCreatePOOpen}
            onPendingQueueChanged={refreshPendingQueue}
            onSupplierCreated={handleSupplierCreated}
            hasMoreOrders={hasMoreOrders}
            isLoadingMoreOrders={isLoadingMoreOrders}
            onLoadOlderOrders={loadOlderOrders}
          />
        )}

        {currentTab === 'deliveries' && (
          <DeliveriesView
            orders={orders}
            currentUser={currentUser}
            onRefresh={fetchOrdersOnly}
          />
        )}

        {currentTab === 'inventory' && (
          <InventorySuppliersView
            inventory={inventory}
            suppliers={suppliers}
            onRefresh={() => {
              void fetchInventoryOnly();
              void fetchData();
            }}
            currentUser={currentUser}
          />
        )}

        {currentTab === 'reports' && (
          <ReportsView
            orders={orders}
            suppliers={suppliers}
          />
        )}

        {currentTab === 'settings' && (
          <SettingsView
            companyProfile={companyProfile}
            currentUser={currentUser}
            onRefresh={fetchData}
          />
        )}
        </Suspense>
      </main>

      {/* Persistent Mobile Quick "+ New PO" Floating Button */}
      {(isAdmin || currentUser?.show_procurement) && !isCreatePOOpen && !selectedPOForView && (
        <button
          type="button"
          onClick={() => {
            setCurrentTab('orders');
            setIsCreatePOOpen(true);
          }}
          className="md:hidden fixed right-4 bottom-5 z-40 inline-flex items-center gap-1.5 px-4 py-3 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold shadow-xl shadow-indigo-950/50 active:scale-95 transition-transform"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <Plus className="w-4 h-4" />
          <span>New PO</span>
        </button>
      )}
    </div>
  );
}

export default App;
