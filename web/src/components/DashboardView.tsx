import React from 'react';
import { 
  FileText, 
  Truck, 
  IndianRupee, 
  PlusCircle, 
  ArrowUpRight
} from 'lucide-react';
import { PurchaseOrder } from '../types';

interface DashboardViewProps {
  orders: PurchaseOrder[];
  isLoading?: boolean;
  onOpenCreatePO: () => void;
  onNavigateToTab: (tab: string) => void;
  onViewPO: (po: PurchaseOrder) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  orders,
  isLoading = false,
  onOpenCreatePO,
  onNavigateToTab,
  onViewPO
}) => {
  const totalSpend = orders
    .filter(o => o.status !== 'CANCELLED')
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

  const openOrders = orders.filter(o => o.status === 'ISSUED' || o.status === 'PARTIALLY_RECEIVED');
  const pendingDeliveries = orders.filter(o => o.status === 'ISSUED' || o.status === 'PARTIALLY_RECEIVED');

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ISSUED':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">ISSUED</span>;
      case 'PARTIALLY_RECEIVED':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">PARTIAL RECEIPT</span>;
      case 'RECEIVED':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">RECEIVED</span>;
      case 'CANCELLED':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">CANCELLED</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">DRAFT</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Welcome & Quick Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Executive Procurement Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">
            Real-time overview of purchase orders and warehouse deliveries
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={onOpenCreatePO}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold text-sm shadow-sm transition-all hover:scale-[1.02]"
          >
            <PlusCircle className="w-4 h-4" />
            Create Purchase Order
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Total Spend */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total PO Value</span>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold text-slate-900">
              ₹{totalSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              <span className="text-emerald-600 font-semibold">{orders.length}</span> total orders created
            </p>
          </div>
        </div>

        {/* Open Orders */}
        <button
          type="button"
          onClick={() => onNavigateToTab('orders')}
          className="text-left w-full bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80 relative overflow-hidden cursor-pointer hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Orders</span>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold text-slate-900 group-hover:text-indigo-600 transition-colors">
              {openOrders.length}
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              Issued or awaiting full delivery
            </p>
          </div>
        </button>

        {/* Pending Deliveries */}
        <button
          type="button"
          onClick={() => onNavigateToTab('deliveries')}
          className="text-left w-full bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80 relative overflow-hidden cursor-pointer hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Pending Deliveries</span>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Truck className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold text-slate-900 group-hover:text-indigo-600 transition-colors">
              {pendingDeliveries.length}
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              Shipments to be received in warehouse
            </p>
          </div>
        </button>

      </div>

      {/* Recent Purchase Orders (Full Width) */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Recent Purchase Orders</h2>
            <p className="text-xs text-slate-500">Latest orders submitted via Web or Mobile App</p>
          </div>
          <button
            onClick={() => onNavigateToTab('orders')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            View all orders <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {isLoading && orders.length === 0 ? (
          <div className="space-y-3 py-4 animate-pulse" aria-busy="true" aria-label="Loading purchase orders">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded-xl w-full" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="py-12 text-center text-slate-400">
            <FileText className="w-10 h-10 mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-medium">No purchase orders found</p>
            <button
              onClick={onOpenCreatePO}
              className="mt-3 text-xs text-indigo-600 font-semibold hover:underline"
            >
              Create your first PO
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase font-bold text-slate-400">
                  <th className="pb-3 pr-4 font-semibold">PO Number</th>
                  <th className="pb-3 pr-4 font-semibold">Supplier</th>
                  <th className="pb-3 pr-4 font-semibold">Status</th>
                  <th className="pb-3 pr-4 font-semibold text-right">Amount</th>
                  <th className="pb-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.slice(0, 8).map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 pr-4 font-semibold text-indigo-600">
                      {order.po_number}
                    </td>
                    <td className="py-3 pr-4 text-slate-700 font-medium">
                      {order.supplier_name}
                    </td>
                    <td className="py-3 pr-4">
                      {getStatusBadge(order.status)}
                    </td>
                    <td className="py-3 pr-4 text-right font-bold text-slate-900">
                      ₹{Number(order.total_amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => onViewPO(order)}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
