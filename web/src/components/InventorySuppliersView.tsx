import React, { useState, useEffect, useRef } from 'react';
import { 
  Package, 
  Building, 
  Plus, 
  Search, 
  Check, 
  X,
  Phone, 
  Mail,
  Network,
  FolderTree,
  Trash2,
  Tag,
  Layers,
  Sparkles,
  ChevronRight,
  Info,
  MapPin,
  Upload,
  FileSpreadsheet,
  Download
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { InventoryItem, Supplier, User, StoreHierarchyItem } from '../types';
import { supabase, uploadPoAttachment, fileToOptimizedDataUrl } from '../lib/supabase';
import type { SupplierImportPreview } from '../lib/excelImport';
import { 
  getStoreHierarchy, 
  saveStoreHierarchyItem, 
  deleteStoreHierarchyItem 
} from '../lib/storeHierarchy';

interface InventorySuppliersViewProps {
  inventory: InventoryItem[];
  suppliers: Supplier[];
  onRefresh: () => void;
  currentUser?: User | null;
}

export const InventorySuppliersView: React.FC<InventorySuppliersViewProps> = ({
  inventory,
  suppliers,
  onRefresh,
  currentUser
}) => {
  const isAdmin = currentUser?.is_admin === true;
  const isWebAppOnly = typeof window !== 'undefined' && !Capacitor.isNativePlatform();
  const [subTab, setSubTab] = useState<'hierarchy' | 'suppliers'>('hierarchy');
  const [searchQuery, setSearchQuery] = useState('');

  // Store Hierarchy State
  const [hierarchyList, setHierarchyList] = useState<StoreHierarchyItem[]>([]);
  const [loadingHierarchy, setLoadingHierarchy] = useState(false);

  // Modals
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [isAddSupplierOpen, setIsAddSupplierOpen] = useState(false);
  const [isAddHierarchyOpen, setIsAddHierarchyOpen] = useState(false);
  const [deletingSupplierId, setDeletingSupplierId] = useState<number | null>(null);

  // Web-only Excel Supplier Import Modal state
  const [isImportSupplierOpen, setIsImportSupplierOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState<SupplierImportPreview | null>(null);
  const [importParseError, setImportParseError] = useState<string | null>(null);
  const [updateExistingOnMatch, setUpdateExistingOnMatch] = useState(false);
  const [isImportingSuppliers, setIsImportingSuppliers] = useState(false);
  const [importResultMessage, setImportResultMessage] = useState<string | null>(null);

  // Add Supplier Form
  const [suppCode, setSuppCode] = useState('');
  const [suppName, setSuppName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [suppLocation, setSuppLocation] = useState('');

  // Quick Add Store Hierarchy Modal Form
  const [newHDivision, setNewHDivision] = useState('');
  const [newHSection, setNewHSection] = useState('');
  const [newHDepartment, setNewHDepartment] = useState('');
  const [newHType, setNewHType] = useState<'Textile' | 'Readymade'>('Readymade');

  // Load Hierarchy on Mount
  const loadHierarchy = async () => {
    setLoadingHierarchy(true);
    try {
      const data = await getStoreHierarchy();
      setHierarchyList(data);
    } catch (err) {
      console.error('Failed to load store hierarchy', err);
    } finally {
      setLoadingHierarchy(false);
    }
  };

  useEffect(() => {
    loadHierarchy();
  }, []);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suppName.trim()) {
      alert('Please enter Supplier Name');
      return;
    }

    try {
      const autoCode = suppCode.trim().toUpperCase() || `SUP-${Date.now().toString().slice(-4)}`;
      const { error } = await supabase.from('suppliers').insert({
        code: autoCode,
        name: suppName.trim(),
        contact_person: contactPerson.trim(),
        phone: phone.trim(),
        email: email.trim(),
        gst_number: gstNumber.trim(),
        address: suppLocation.trim(),
        payment_terms: '',
        rating: 4.5,
        is_active: true
      });

      if (error) throw error;
      setIsAddSupplierOpen(false);
      setSuppCode('');
      setSuppName('');
      setSuppLocation('');
      onRefresh();
    } catch (err: any) {
      alert(`Error creating supplier: ${err.message}`);
    }
  };

  const handleCreateHierarchyItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHDivision.trim() || !newHSection.trim() || !newHDepartment.trim()) {
      alert('Please enter Division, Section, and Department');
      return;
    }

    try {
      await saveStoreHierarchyItem({
        division: newHDivision.trim(),
        section: newHSection.trim(),
        department: newHDepartment.trim(),
        type: newHType
      });
      await loadHierarchy();
      setIsAddHierarchyOpen(false);
      setNewHDivision('');
      setNewHSection('');
      setNewHDepartment('');
    } catch (err: any) {
      alert(`Error adding hierarchy level: ${err.message}`);
    }
  };

  const handleDeleteHierarchyItem = async (item: StoreHierarchyItem) => {
    if (!confirm(`Remove hierarchy: ${item.division} > ${item.section} > ${item.department}?`)) {
      return;
    }
    await deleteStoreHierarchyItem(item);
    await loadHierarchy();
  };

  const handleDeleteSupplier = async (supplier: Supplier) => {
    if (!isAdmin) {
      alert('Only administrators can delete suppliers.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Please connect to the internet to delete a supplier.');
      return;
    }
    if (!confirm(`Delete supplier "${supplier.name}" (${supplier.code})? Existing Purchase Orders will keep their recorded supplier name.`)) {
      return;
    }

    setDeletingSupplierId(supplier.id);
    try {
      const { error } = await supabase.from('suppliers').delete().eq('id', supplier.id);
      if (error) throw error;
      onRefresh();
    } catch (err: any) {
      alert(`Error deleting supplier: ${err.message}`);
    } finally {
      setDeletingSupplierId(null);
    }
  };

  const resetSupplierImportState = () => {
    setImportFileName('');
    setImportPreview(null);
    setImportParseError(null);
    setImportResultMessage(null);
  };

  const handleSupplierExcelSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportFileName(file.name);
    setImportParseError(null);
    setImportResultMessage(null);
    setImportPreview(null);

    try {
      const { parseSuppliersSpreadsheet } = await import('../lib/excelImport');
      const preview = await parseSuppliersSpreadsheet(file, suppliers);
      setImportPreview(preview);
    } catch (err: any) {
      setImportParseError(err?.message || 'Could not parse spreadsheet file.');
    }
  };

  const handleConfirmSupplierImport = async () => {
    if (!importPreview || importPreview.validRows.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Please connect to the internet before importing suppliers.');
      return;
    }

    setIsImportingSuppliers(true);
    try {
      const byCode = new Map(suppliers.map((s) => [s.code.trim().toUpperCase(), s]));
      const byName = new Map(suppliers.map((s) => [s.name.trim().toLowerCase(), s]));

      const toInsert: Array<Record<string, any>> = [];
      const toUpdate: Array<{ id: number; fields: Record<string, any> }> = [];
      let skippedExisting = 0;

      for (const row of importPreview.validRows) {
        const match =
          byCode.get(row.code.trim().toUpperCase()) ||
          byName.get(row.name.trim().toLowerCase());

        if (match) {
          if (updateExistingOnMatch) {
            toUpdate.push({
              id: match.id,
              fields: {
                contact_person: row.contact_person || match.contact_person || '',
                phone: row.phone || match.phone || '',
                email: row.email || match.email || '',
                address: row.address || match.address || '',
                gst_number: row.gst_number || match.gst_number || '',
                ...(row.payment_terms ? { payment_terms: row.payment_terms } : {}),
                ...(row.category ? { category: row.category } : {}),
              },
            });
          } else {
            skippedExisting++;
          }
          continue;
        }

        toInsert.push({
          code: row.code,
          name: row.name,
          contact_person: row.contact_person,
          phone: row.phone,
          email: row.email,
          address: row.address,
          gst_number: row.gst_number,
          payment_terms: row.payment_terms || '',
          category: row.category || 'Readymade',
          rating: 4.5,
          is_active: true,
        });
      }

      // Insert in clean batches of 100 for reliable Postgres round-trips
      for (let i = 0; i < toInsert.length; i += 100) {
        const batch = toInsert.slice(i, i + 100);
        const { error } = await supabase.from('suppliers').insert(batch);
        if (error) throw error;
      }

      for (const upd of toUpdate) {
        const { error } = await supabase.from('suppliers').update(upd.fields).eq('id', upd.id);
        if (error) throw error;
      }

      const parts = [
        `${toInsert.length} added`,
        toUpdate.length > 0 ? `${toUpdate.length} updated` : '',
        skippedExisting > 0 ? `${skippedExisting} existing skipped` : '',
      ].filter(Boolean);
      setImportResultMessage(`Import complete: ${parts.join(', ')}.`);
      setImportPreview(null);
      onRefresh();
    } catch (err: any) {
      setImportParseError(`Database import failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsImportingSuppliers(false);
    }
  };

  const filteredSuppliers = suppliers
    .filter(s =>
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.address && s.address.toLowerCase().includes(searchQuery.toLowerCase()))
    )
    .sort((a, b) => {
      const locCompare = (a.address || '').localeCompare(b.address || '');
      return locCompare !== 0 ? locCompare : a.name.localeCompare(b.name);
    });

  const filteredHierarchy = hierarchyList.filter(h => 
    h.division.toLowerCase().includes(searchQuery.toLowerCase()) ||
    h.section.toLowerCase().includes(searchQuery.toLowerCase()) ||
    h.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
    h.type.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Sub Tabs & Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSubTab('hierarchy')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
              subTab === 'hierarchy'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FolderTree className="w-4 h-4" /> Store Hierarchy (3-Level)
          </button>
          <button
            onClick={() => setSubTab('suppliers')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
              subTab === 'suppliers'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Building className="w-4 h-4" /> Supplier Directory
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={`Search ${subTab === 'hierarchy' ? 'hierarchy...' : subTab + '...'}`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {!isAdmin && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold">
              <Check className="w-3.5 h-3.5" /> View Only
            </span>
          )}

          {isAdmin && subTab === 'hierarchy' && (
            <button
              onClick={() => setIsAddHierarchyOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-sm transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Add Hierarchy Level
            </button>
          )}
          {isAdmin && subTab === 'suppliers' && (
            <div className="flex items-center gap-2 flex-wrap">
              {isWebAppOnly && (
                <button
                  type="button"
                  onClick={() => {
                    resetSupplierImportState();
                    setIsImportSupplierOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm transition-all whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Import Excel
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsAddSupplierOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-sm transition-all whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Add Supplier
              </button>
            </div>
          )}
        </div>
      </div>

      {/* SUBTAB 1: STORE HIERARCHY MANAGER */}
      {subTab === 'hierarchy' && (
        <div className="space-y-6">
          {/* Header Info Box */}
          <div className="bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 p-5 rounded-2xl border border-indigo-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm mt-0.5">
                <Network className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Store Classification Architecture</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Strict 3-Level Cascading Hierarchy: <strong className="text-indigo-900">Division</strong> &rarr; <strong className="text-indigo-900">Section</strong> &rarr; <strong className="text-indigo-900">Department</strong> + <strong className="text-indigo-900">Category Type</strong>.
                </p>
              </div>
            </div>

            {isAdmin && (
              <button
                onClick={() => setIsAddHierarchyOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all whitespace-nowrap self-start md:self-auto"
              >
                <Plus className="w-4 h-4" /> Define New Hierarchy
              </button>
            )}
          </div>

          {/* Hierarchy Table View */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-bold text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Level 1: Division</th>
                    <th className="py-3 px-4">Level 2: Section</th>
                    <th className="py-3 px-4">Level 3: Department</th>
                    <th className="py-3 px-4">Category Type</th>
                    {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHierarchy.map((item, idx) => (
                    <tr key={item.id || idx} className="hover:bg-slate-50/50">
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 font-bold">
                          {item.division}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 font-semibold">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                          {item.section}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-900 font-bold">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-100">
                          {item.department}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {item.type === 'Textile' ? (
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-200">
                            🧵 Textile
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-900 border border-blue-200">
                            👔 Readymade
                          </div>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleDeleteHierarchyItem(item)}
                            title="Delete Hierarchy Entry"
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredHierarchy.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 5 : 4} className="py-16 text-center">
                        <div className="flex flex-col items-center justify-center max-w-md mx-auto space-y-3">
                          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                            <FolderTree className="w-6 h-6" />
                          </div>
                          <div>
                            <h4 className="font-bold text-slate-800 text-sm">No Store Hierarchy Defined Yet</h4>
                            <p className="text-xs text-slate-500 mt-1">
                              Start by adding your first Division (e.g. MENS, WOMENS, FABRICS), then organize by Section &gt; Department.
                            </p>
                          </div>
                          {isAdmin && (
                            <button
                              onClick={() => setIsAddHierarchyOpen(true)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-sm transition-all"
                            >
                              <Plus className="w-4 h-4" /> + Add Division / Hierarchy
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SUPPLIERS */}
      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSuppliers.map(s => (
            <div key={s.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border">
                    {s.code}
                  </span>
                  {s.address && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                      <MapPin className="w-3 h-3" /> {s.address}
                    </span>
                  )}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSupplier(s)}
                    disabled={deletingSupplierId === s.id}
                    title={`Delete ${s.name}`}
                    aria-label={`Delete supplier ${s.name}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div>
                <h3 className="font-bold text-slate-900 text-base">{s.name}</h3>
                {s.contact_person && (
                  <p className="text-xs text-slate-500">Contact: {s.contact_person}</p>
                )}
              </div>

              <div className="space-y-1 text-xs text-slate-600 pt-1">
                {s.phone && (
                  <p className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-slate-400" /> {s.phone}</p>
                )}
                {s.email && (
                  <p className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-slate-400" /> {s.email}</p>
                )}
                {s.gst_number && (
                  <p className="font-semibold text-indigo-600 mt-1">GSTIN: {s.gst_number}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL 1: ADD HIERARCHY LEVEL */}
      
      {isAddHierarchyOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
          <div className="min-h-full flex items-center justify-center py-6 sm:py-8">
            <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-100 my-auto">
              <div className="flex items-center justify-between pb-3 border-b">
                <div>
                  <h3 className="font-bold text-slate-900">Define Store Hierarchy</h3>
                  <p className="text-xs text-slate-500">Create Division &gt; Section &gt; Department</p>
                </div>
                <button onClick={() => setIsAddHierarchyOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
              </div>

            <form onSubmit={handleCreateHierarchyItem} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">1. Division *</label>
                <input
                  type="text"
                  placeholder="e.g. Men, Women, Kids, Furnishing"
                  value={newHDivision}
                  onChange={(e) => setNewHDivision(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl text-sm mt-1"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">2. Section *</label>
                <input
                  type="text"
                  placeholder="e.g. Formals, Casuals, Ethnic Wear"
                  value={newHSection}
                  onChange={(e) => setNewHSection(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl text-sm mt-1"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">3. Department *</label>
                <input
                  type="text"
                  placeholder="e.g. Shirts, Sarees, Trousers, Kurtis"
                  value={newHDepartment}
                  onChange={(e) => setNewHDepartment(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl text-sm mt-1"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Category Type *</label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs font-semibold ${
                    newHType === 'Textile' ? 'bg-amber-50 border-amber-400 text-amber-900' : 'bg-white border-slate-200'
                  }`}>
                    <input
                      type="radio"
                      name="newHType"
                      checked={newHType === 'Textile'}
                      onChange={() => setNewHType('Textile')}
                    />
                    🧵 Textile
                  </label>
                  <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs font-semibold ${
                    newHType === 'Readymade' ? 'bg-blue-50 border-blue-400 text-blue-900' : 'bg-white border-slate-200'
                  }`}>
                    <input
                      type="radio"
                      name="newHType"
                      checked={newHType === 'Readymade'}
                      onChange={() => setNewHType('Readymade')}
                    />
                    👔 Readymade
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="button" onClick={() => setIsAddHierarchyOpen(false)} className="px-3 py-1.5 text-xs font-semibold text-slate-600">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold">
                  Save Hierarchy Level
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
      )}

      {/* MODAL 3: ADD SUPPLIER */}
      {isAddSupplierOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
          <div className="min-h-full flex items-center justify-center py-6 sm:py-8">
            <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-100 my-auto">
              <div className="flex items-center justify-between pb-3 border-b">
                <h3 className="font-bold text-slate-900">Add New Supplier</h3>
                <button onClick={() => setIsAddSupplierOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
              </div>
            <form onSubmit={handleCreateSupplier} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">Supplier Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Surat Silk Weavers Ltd"
                  value={suppName}
                  onChange={(e) => setSuppName(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-xl text-sm"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Code (Optional)</label>
                <input
                  type="text"
                  placeholder="SUP-01"
                  value={suppCode}
                  onChange={(e) => setSuppCode(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-xl text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Phone</label>
                  <input
                    type="text"
                    placeholder="+91 98..."
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-1.5 border rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Contact Person</label>
                  <input
                    type="text"
                    placeholder="Manager"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full px-3 py-1.5 border rounded-xl text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Location / City</label>
                <input
                  type="text"
                  placeholder="e.g. Surat, Mumbai, Tirupur"
                  value={suppLocation}
                  onChange={(e) => setSuppLocation(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">GSTIN Number</label>
                <input
                  type="text"
                  placeholder="33AAAAA0000A1Z5"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-xl text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="button" onClick={() => setIsAddSupplierOpen(false)} className="px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">Save Supplier</button>
              </div>
            </form>
          </div>
        </div>
      </div>
      )}

      {/* MODAL 4: WEB-ONLY IMPORT SUPPLIERS FROM EXCEL / CSV */}
      {isWebAppOnly && isImportSupplierOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
          <div className="min-h-full flex items-center justify-center py-6 sm:py-8">
            <div className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 my-auto space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">Import Suppliers from Excel</h3>
                    <p className="text-xs text-slate-500">Web App Only — Supports `.xlsx` and `.csv` spreadsheets</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsImportSupplierOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800 block">Supported columns:</span>
                  Supplier Name *, Code, Contact Person, Phone, Email, Address / City, GSTIN
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const { downloadSupplierImportTemplate } = await import('../lib/excelImport');
                    downloadSupplierImportTemplate();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-600" />
                  Sample Template
                </button>
              </div>

              <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-slate-300 hover:border-emerald-400 bg-slate-50/50 hover:bg-emerald-50/30 rounded-2xl cursor-pointer transition-colors">
                <Upload className="w-7 h-7 text-emerald-600" />
                <div className="text-sm font-bold text-slate-800">
                  {importFileName ? `Selected: ${importFileName}` : 'Choose Excel (.xlsx) or CSV (.csv) file'}
                </div>
                <div className="text-xs text-slate-400">Duplicates inside file or already in Supplier Directory are automatically checked</div>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleSupplierExcelSelected}
                  className="hidden"
                />
              </label>

              {importParseError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {importParseError}
                </div>
              )}

              {importResultMessage && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                  {importResultMessage}
                </div>
              )}

              {importPreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Valid rows: {importPreview.validRows.length}
                    </span>
                    {importPreview.matchedExistingCount > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                        Already in DB: {importPreview.matchedExistingCount}
                      </span>
                    )}
                    {importPreview.invalidRows.length > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200">
                        Skipped invalid/duplicate: {importPreview.invalidRows.length}
                      </span>
                    )}
                  </div>

                  {importPreview.matchedExistingCount > 0 && (
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 bg-amber-50/60 px-3 py-2 rounded-xl border border-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateExistingOnMatch}
                        onChange={(e) => setUpdateExistingOnMatch(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Update existing suppliers when Name or Code matches (leave unchecked to skip duplicates)</span>
                    </label>
                  )}

                  {importPreview.validRows.length > 0 && (
                    <div className="max-h-56 overflow-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 sticky top-0">
                          <tr>
                            <th className="py-2 px-3">Code</th>
                            <th className="py-2 px-3">Name</th>
                            <th className="py-2 px-3">Phone</th>
                            <th className="py-2 px-3">Location</th>
                            <th className="py-2 px-3">GSTIN</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.validRows.slice(0, 25).map((row) => (
                            <tr key={`${row.rowNumber}-${row.code}`}>
                              <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600">{row.code}</td>
                              <td className="py-1.5 px-3 font-semibold text-slate-900">{row.name}</td>
                              <td className="py-1.5 px-3 text-slate-600">{row.phone || '—'}</td>
                              <td className="py-1.5 px-3 text-slate-600">{row.address || '—'}</td>
                              <td className="py-1.5 px-3 text-slate-600">{row.gst_number || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {importPreview.validRows.length > 25 && (
                        <div className="px-3 py-1.5 bg-slate-50 border-t text-[11px] text-slate-500">
                          Showing first 25 of {importPreview.validRows.length} rows
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsImportSupplierOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Close
                </button>
                {importPreview && importPreview.validRows.length > 0 && (
                  <button
                    type="button"
                    disabled={isImportingSuppliers}
                    onClick={handleConfirmSupplierImport}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs"
                  >
                    {isImportingSuppliers
                      ? 'Importing...'
                      : `Import ${importPreview.validRows.length} Supplier${importPreview.validRows.length === 1 ? '' : 's'}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      </div>
  );
};
