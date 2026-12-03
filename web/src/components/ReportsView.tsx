import React, { useState } from 'react';
import { 
  Download, 
  Printer, 
  Building,
  Search,
  Calendar,
  Layers,
  X
} from 'lucide-react';
import { PurchaseOrder, Supplier } from '../types';

interface ReportsViewProps {
  orders: PurchaseOrder[];
  suppliers: Supplier[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({ orders }) => {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState('ALL');
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState('ALL');
  const [selectedDateFilter, setSelectedDateFilter] = useState('');

  // Extract unique filter options for Report slicers
  const poSupplierOptions = Array.from(new Set(orders.map(o => o.supplier_name).filter(Boolean))).sort();
  const poDepartmentOptions = Array.from(new Set(
    orders
      .flatMap(o => (o.items || []).map(i => i.department).concat([o.department || '']))
      .filter((d): d is string => Boolean(d) && (d ?? '').trim().toLowerCase() !== 'general')
  )).sort();

  // Filtered orders with Slicers
  const filteredOrders = orders.filter(po => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = !q ||
      po.po_number.toLowerCase().includes(q) ||
      po.supplier_name.toLowerCase().includes(q) ||
      (po.notes && po.notes.toLowerCase().includes(q)) ||
      (po.items || []).some(i => i.item_name.toLowerCase().includes(q));

    const matchesStatus = statusFilter === 'ALL' || po.status === statusFilter;
    const matchesSupplier = selectedSupplierFilter === 'ALL' || po.supplier_name === selectedSupplierFilter;
    const matchesDept = selectedDepartmentFilter === 'ALL' ||
      (po.department || '').toLowerCase() === selectedDepartmentFilter.toLowerCase() ||
      (po.items || []).some(i => (i.department || '').toLowerCase() === selectedDepartmentFilter.toLowerCase());

    let matchesDate = true;
    if (selectedDateFilter) {
      const orderDateIso = new Date(Number(po.order_date_millis)).toISOString().split('T')[0];
      const createdDateIso = po.created_at ? new Date(po.created_at).toISOString().split('T')[0] : '';
      matchesDate = orderDateIso === selectedDateFilter || createdDateIso === selectedDateFilter;
    }

    return matchesSearch && matchesStatus && matchesSupplier && matchesDept && matchesDate;
  });

  const clearReportFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSelectedSupplierFilter('ALL');
    setSelectedDepartmentFilter('ALL');
    setSelectedDateFilter('');
  };

  const hasActiveFilters = Boolean(
    searchQuery || statusFilter !== 'ALL' || selectedSupplierFilter !== 'ALL' || selectedDepartmentFilter !== 'ALL' || selectedDateFilter
  );

  // Calculations (exclude CANCELLED from spend totals unless CANCELLED is explicitly selected)
  const validOrders = statusFilter === 'CANCELLED'
    ? filteredOrders
    : filteredOrders.filter(o => o.status !== 'CANCELLED');
  const totalSpend = validOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const totalTax = validOrders.reduce((sum, o) => sum + Number(o.tax_amount || 0), 0);
  const totalTaxable = validOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0);

  // Group by Supplier
  const spendBySupplier: { [name: string]: { count: number; total: number } } = {};
  validOrders.forEach(o => {
    const sName = o.supplier_name || 'Unknown Supplier';
    if (!spendBySupplier[sName]) {
      spendBySupplier[sName] = { count: 0, total: 0 };
    }
    spendBySupplier[sName].count += 1;
    spendBySupplier[sName].total += Number(o.total_amount || 0);
  });

  const supplierRows = Object.entries(spendBySupplier).sort((a, b) => b[1].total - a[1].total);

  // Export to CSV function (exports currently filtered orders)
  const handleExportCSV = () => {
    const headers = ['PO Number', 'Supplier', 'Order Date', 'Expected Delivery', 'Status', 'Taxable Amount', 'Tax Amount', 'Total Amount', 'Location'];
    const rows = filteredOrders.map(o => [
      o.po_number,
      `"${o.supplier_name.replace(/"/g, '""')}"`,
      new Date(Number(o.order_date_millis)).toLocaleDateString('en-IN'),
      new Date(Number(o.expected_delivery_date_millis)).toLocaleDateString('en-IN'),
      o.status,
      o.subtotal,
      o.tax_amount,
      o.total_amount,
      `"${o.location}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `PO_Procurement_Report_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Spend &amp; Procurement Reports</h1>
          <p className="text-sm text-slate-500 mt-1">
            Analyze purchasing spend, vendor allocation, and tax liability breakdowns
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition-all hover:scale-[1.02]"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Export Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm shadow-sm transition-all"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Print Report
          </button>
        </div>
      </div>

      {/* Filter Tabs, Slicers & Search Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200/80 space-y-3 print:hidden">
        {/* Status Pills & Reset */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 pb-2 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto" role="group" aria-label="Filter report by PO status">
            {['ALL', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'DRAFT', 'CANCELLED'].map(status => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                  statusFilter === status
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/80'
                }`}
              >
                {status === 'ALL' ? 'All Orders' : status.replace('_', ' ')}
              </button>
            ))}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearReportFilters}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 whitespace-nowrap self-end md:self-auto"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" /> Reset Slicers
            </button>
          )}
        </div>

        {/* 4 Interactive Slicers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {/* Slicer 1: Search Keywords */}
          <div>
            <label htmlFor="report-search" className="block text-[11px] font-bold text-slate-600 mb-1">
              Search Keywords
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                id="report-search"
                type="text"
                placeholder="PO#, supplier, items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Slicer 2: Order Date */}
          <div>
            <label htmlFor="report-date" className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-600" aria-hidden="true" /> Order Date
            </label>
            <input
              id="report-date"
              type="date"
              value={selectedDateFilter}
              onChange={(e) => setSelectedDateFilter(e.target.value)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            />
          </div>

          {/* Slicer 3: Supplier Slicer */}
          <div>
            <label htmlFor="report-supplier" className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Building className="w-3 h-3 text-indigo-600" aria-hidden="true" /> Supplier Slicer
            </label>
            <select
              id="report-supplier"
              value={selectedSupplierFilter}
              onChange={(e) => setSelectedSupplierFilter(e.target.value)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            >
              <option value="ALL">All Suppliers ({poSupplierOptions.length})</option>
              {poSupplierOptions.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Slicer 4: Department Slicer */}
          <div>
            <label htmlFor="report-department" className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Layers className="w-3 h-3 text-indigo-600" aria-hidden="true" /> Department Slicer
            </label>
            <select
              id="report-department"
              value={selectedDepartmentFilter}
              onChange={(e) => setSelectedDepartmentFilter(e.target.value)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            >
              <option value="ALL">All Departments ({poDepartmentOptions.length})</option>
              {poDepartmentOptions.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold uppercase text-slate-400">Total Purchase Spend</span>
          <div className="text-2xl font-extrabold text-slate-900 mt-2">
            ₹{totalSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Across {validOrders.length} {statusFilter === 'ALL' ? 'confirmed' : statusFilter.toLowerCase().replace('_', ' ')} orders
          </p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold uppercase text-slate-400">Taxable Purchase Value</span>
          <div className="text-2xl font-extrabold text-slate-900 mt-2">
            ₹{totalTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <p className="text-xs text-slate-500 mt-1">Base cost before taxes</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold uppercase text-slate-400">Input GST Tax Paid</span>
          <div className="text-2xl font-extrabold text-indigo-600 mt-2">
            ₹{totalTax.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <p className="text-xs text-slate-500 mt-1">Eligible Input Tax Credit (ITC)</p>
        </div>
      </div>

      {/* Vendor Spend Breakdown Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5">
        <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
          <Building className="w-5 h-5 text-indigo-600" />
          Spend Distribution by Supplier
        </h2>

        {supplierRows.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">No spend data recorded</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-bold text-slate-500">
                <tr>
                  <th className="py-3 px-4">Supplier Name</th>
                  <th className="py-3 px-4 text-center">Orders Placed</th>
                  <th className="py-3 px-4 text-right">Total Purchasing Value</th>
                  <th className="py-3 px-4 text-right">% of Total Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplierRows.map(([name, data]) => {
                  const percent = totalSpend > 0 ? ((data.total / totalSpend) * 100).toFixed(1) : '0';
                  return (
                    <tr key={name} className="hover:bg-slate-50/50">
                      <td className="py-3 px-4 font-bold text-slate-800">{name}</td>
                      <td className="py-3 px-4 text-center font-semibold text-slate-600">{data.count}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                        ₹{data.total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
                          {percent}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
