import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { supabase } from './lib/supabase';
import { readAppCache, writeAppCache, clearAppCache } from './lib/appCache';
import { 
  User, 
  CompanyProfile, 
  Supplier, 
  Location, 
  InventoryItem, 
  PurchaseOrder, 
  TaxRule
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
  const [locations, setLocations] = useState<Location[]>(() => initialCache?.locations ?? []);
  const [inventory, setInventory] = useState<InventoryItem[]>(() => initialCache?.inventory ?? []);
  const [taxRules, setTaxRules] = useState<TaxRule[]>(() => initialCache?.taxRules ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !(initialCache && initialCache.updatedAt > 0)
  );

  // Modal / Deep navigation states
  const [isCreatePOOpen, setIsCreatePOOpen] = useState(false);
  const [selectedPOForView, setSelectedPOForView] = useState<PurchaseOrder | null>(null);

  const userIdRef = useRef<number | undefined>(currentUser?.id);
  userIdRef.current = currentUser?.id;
  const hydratedUserIdRef = useRef<number | undefined>(
    initialCache && initialCache.updatedAt > 0 ? currentUser?.id : undefined
  );

  const fetchOrdersOnly = useCallback(async () => {
    const { data: ordersData } = await supabase
      .from('purchase_orders')
      .select('*, items:po_items(*)')
      .order('id', { ascending: false });
    if (ordersData) {
      setOrders(ordersData);
      writeAppCache(userIdRef.current, { orders: ordersData });
    }
    setIsLoading(false);
  }, []);

  const fetchInventoryOnly = useCallback(async () => {
    const { data: inventoryData } = await supabase.from('inventory').select('*').order('name');
    if (inventoryData) {
      setInventory(inventoryData);
      writeAppCache(userIdRef.current, { inventory: inventoryData });
    }
  }, []);

  const fetchTaxRulesOnly = useCallback(async () => {
    const { data: taxRulesData } = await supabase
      .from('category_tax_rules')
      .select('*')
      .order('id', { ascending: true });
    if (taxRulesData) {
      setTaxRules(taxRulesData);
      writeAppCache(userIdRef.current, { taxRules: taxRulesData });
    }
  }, []);

  // Fetch all initial data without blocking Dashboard skeleton on secondary tables
  const fetchData = useCallback(async () => {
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
        .select('*, items:po_items(*)')
        .order('id', { ascending: false })
        .then(({ data }) => {
          if (data) {
            setOrders(data);
            writeAppCache(uid, { orders: data });
          }
          setIsLoading(false);
        });

      const suppliersPromise = supabase.from('suppliers').select('*').order('name').then(({ data }) => {
        if (data) {
          setSuppliers(data);
          writeAppCache(uid, { suppliers: data });
        }
      });

      const locationsPromise = supabase.from('locations').select('*').order('name').then(({ data }) => {
        if (data) {
          setLocations(data);
          writeAppCache(uid, { locations: data });
        }
      });

      const inventoryPromise = supabase.from('inventory').select('*').order('name').then(({ data }) => {
        if (data) {
          setInventory(data);
          writeAppCache(uid, { inventory: data });
        }
      });

      const taxRulesPromise = supabase
        .from('category_tax_rules')
        .select('*')
        .order('id', { ascending: true })
        .then(({ data }) => {
          if (data) {
            setTaxRules(data);
            writeAppCache(uid, { taxRules: data });
          }
        });

      await Promise.all([
        profilePromise,
        ordersPromise,
        suppliersPromise,
        locationsPromise,
        inventoryPromise,
        taxRulesPromise,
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
    setLocations([]);
    setInventory([]);
    setTaxRules([]);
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
        if (cached.locations.length > 0) setLocations(cached.locations);
        if (cached.inventory.length > 0) setInventory(cached.inventory);
        if (cached.taxRules.length > 0) setTaxRules(cached.taxRules);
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

    // Setup targeted Realtime subscriptions for immediate sync without re-fetching all 6 tables
    const channel = supabase
      .channel('schema-db-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'purchase_orders' },
        () => scheduleTargetedRefresh('po', fetchOrdersOnly)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'inventory' },
        () => scheduleTargetedRefresh('inv', fetchInventoryOnly)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'category_tax_rules' },
        () => scheduleTargetedRefresh('tax', fetchTaxRulesOnly)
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
      supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchData, fetchOrdersOnly, fetchInventoryOnly, fetchTaxRulesOnly, handleLogout]);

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
  }, [currentTab, currentUser]);

  const openPOCount = useMemo(
    () => orders.filter((o) => o.status === 'ISSUED' || o.status === 'PARTIALLY_RECEIVED').length,
    [orders]
  );

  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  const pendingDeliveriesCount = openPOCount;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans w-full max-w-full overflow-x-hidden">
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        currentUser={currentUser}
        companyProfile={companyProfile}
        onLogout={handleLogout}
        openPOCount={openPOCount}
        pendingDeliveriesCount={pendingDeliveriesCount}
      />

      <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 py-5 sm:py-6 overflow-x-hidden">
        {currentTab === 'dashboard' && (
          <DashboardView
            orders={orders}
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
            orders={orders}
            suppliers={suppliers}
            locations={locations}
            inventory={inventory}
            taxRules={taxRules}
            companyProfile={companyProfile}
            currentUser={currentUser}
            onRefresh={fetchData}
            selectedPOForView={selectedPOForView}
            setSelectedPOForView={setSelectedPOForView}
            isCreateOpen={isCreatePOOpen}
            setIsCreateOpen={setIsCreatePOOpen}
          />
        )}

        {currentTab === 'deliveries' && (
          <DeliveriesView
            orders={orders}
            currentUser={currentUser}
            onRefresh={fetchData}
          />
        )}

        {currentTab === 'inventory' && (
          <InventorySuppliersView
            inventory={inventory}
            suppliers={suppliers}
            onRefresh={fetchData}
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
            taxRules={taxRules}
            onRefresh={fetchData}
          />
        )}
        </Suspense>
      </main>
    </div>
  );
}

export default App;
