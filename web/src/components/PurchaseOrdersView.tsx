import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Plus, 
  Search, 
  Printer, 
  Trash2, 
  Eye, 
  Upload, 
  FileText, 
  X, 
  Check, 
  AlertCircle,
  Calendar,
  Building,
  Image as ImageIcon,
  Camera,
  Loader2,
  ZoomIn,
  Download,
  Share2,
  MessageCircle,
  Sparkles,
  Layers,
  RefreshCw
} from 'lucide-react';
import { PurchaseOrder, PurchaseOrderItem, Supplier, Location, InventoryItem, CompanyProfile, User, StoreHierarchyItem } from '../types';
import { supabase, uploadPoAttachment, fileToOptimizedDataUrl, deletePoAttachmentsFromStorage } from '../lib/supabase';
import { sharePurchaseOrderOnWhatsApp } from '../lib/whatsappShare';
import { getStoreHierarchy, getCachedStoreHierarchy, saveStoreHierarchyItem, isTextileDepartment, formatQtyValue } from '../lib/storeHierarchy';
import { ALL_SIZE_CHART_OPTIONS, calculateSizeCount, computeAutoQuantity, parseSizeRange, formatSizeRange } from '../lib/sizeChart';
import { parsePhotoList, serializePhotoList } from '../lib/photoList';
import { HEAD_OFFICE_NAME, HEAD_OFFICE_ADDRESS, HEAD_OFFICE_FULL_LOCATION } from '../lib/headOffice';
import { CameraCaptureDialog, type CapturedPhotoEntry } from './CameraCaptureDialog';
import { SearchableSupplierSelect, SearchableDepartmentInput } from './SearchableDropdowns';
import { VoiceAssistantBar, VoiceMicButton, type VoiceUiFeedback } from './VoiceCommandControls';
import {
  captureVoiceCommand,
  checkVoiceSupport,
  cancelActiveVoiceCapture,
  openAndroidVoiceSettings,
  requestMicrophonePermission,
  stopActiveVoiceCapture,
  type VoiceAvailabilityInfo,
} from '../lib/voiceRecognition';
import {
  parsePoVoiceCommand,
  type VoiceCandidate,
  type VoiceTargetMode,
} from '../lib/voiceCommandParser';
import {
  deletePendingOfflinePO,
  OfflinePurchaseOrderDraft,
  publishOrQueuePurchaseOrder,
} from '../lib/offlinePoQueue';
import { APP_VERSION } from '../lib/appVersion';

interface PurchaseOrdersViewProps {
  orders: PurchaseOrder[];
  suppliers: Supplier[];
  // Unused props kept optional for compatibility
  locations?: Location[];
  inventory: InventoryItem[];
  companyProfile: CompanyProfile | null;
  currentUser: User | null;
  onRefresh: () => void;
  selectedPOForView: PurchaseOrder | null;
  setSelectedPOForView: (po: PurchaseOrder | null) => void;
  isCreateOpen: boolean;
  setIsCreateOpen: (open: boolean) => void;
  onOrdersChanged?: () => Promise<unknown> | void;
  onPendingQueueChanged?: () => Promise<unknown> | void;
  onSupplierCreated?: (supplier: Supplier) => void;
}

export const PurchaseOrdersView: React.FC<PurchaseOrdersViewProps> = ({
  orders,
  suppliers,
  locations: _locations,
  inventory,
  companyProfile,
  currentUser,
  onRefresh,
  selectedPOForView,
  setSelectedPOForView,
  isCreateOpen,
  setIsCreateOpen,
  onOrdersChanged,
  onPendingQueueChanged,
  onSupplierCreated
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [poFeedback, setPoFeedback] = useState<{ type: 'synced' | 'queued'; message: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState('ALL');
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState('ALL');
  const [selectedDateFilter, setSelectedDateFilter] = useState('');

  // Form states for Create PO (supplier defaults to blank)
  const [supplierId, setSupplierId] = useState<number>(0);
  const [localAddedSuppliers, setLocalAddedSuppliers] = useState<Supplier[]>([]);

  const mergedSuppliers = useMemo(() => {
    const map = new Map<number, Supplier>();
    suppliers.forEach((s) => map.set(Number(s.id), s));
    localAddedSuppliers.forEach((s) => {
      if (!map.has(Number(s.id))) {
        map.set(Number(s.id), s);
      }
    });
    return Array.from(map.values());
  }, [suppliers, localAddedSuppliers]);

  // Store Hierarchy State & Department auto-lookup
  const [hierarchyList, setHierarchyList] = useState<StoreHierarchyItem[]>(getCachedStoreHierarchy);
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [autoDivision, setAutoDivision] = useState('');
  const [autoSection, setAutoSection] = useState('');

  const isPoTextile = useMemo(
    () => isTextileDepartment(selectedDepartment, autoDivision, hierarchyList, inventory),
    [selectedDepartment, autoDivision, hierarchyList, inventory]
  );

  // Quick Add Department states
  const [showQuickAddDept, setShowQuickAddDept] = useState(false);
  const [quickDeptName, setQuickDeptName] = useState('');
  const [quickDeptDivision, setQuickDeptDivision] = useState('');
  const [quickDeptSection, setQuickDeptSection] = useState('');
  const [quickDeptType, setQuickDeptType] = useState<'Textile' | 'Readymade'>('Readymade');
  const [isSavingDept, setIsSavingDept] = useState(false);

  // Offline & Online Voice Command state
  const [voiceAvailability, setVoiceAvailability] = useState<VoiceAvailabilityInfo | null>(null);
  const [isOfflineVoiceEnv, setIsOfflineVoiceEnv] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [voiceListeningTarget, setVoiceListeningTarget] = useState<string | null>(null);
  const [voicePartialTranscript, setVoicePartialTranscript] = useState('');
  const [voiceFeedback, setVoiceFeedback] = useState<VoiceUiFeedback | null>(null);

  const mergedSuppliersRef = useRef<Supplier[]>(mergedSuppliers);
  mergedSuppliersRef.current = mergedSuppliers;
  const supplierIdRef = useRef<number>(supplierId);
  supplierIdRef.current = supplierId;
  const selectedDepartmentRef = useRef<string>(selectedDepartment);
  selectedDepartmentRef.current = selectedDepartment;
  const voiceFlowSeqRef = useRef<number>(0);

  const departmentOptions = useMemo(
    () =>
      Array.from(
        new Set(
          hierarchyList
            .map((h) => h.department)
            .filter((d) => Boolean(d) && d.trim().toLowerCase() !== 'general')
        )
      ).sort((a, b) => a.localeCompare(b)),
    [hierarchyList]
  );

  const departmentOptionsRef = useRef<string[]>(departmentOptions);
  departmentOptionsRef.current = departmentOptions;

  const itemDepartmentOptions = useMemo(
    () =>
      Array.from(
        new Set(
          hierarchyList
            .map((h) => h.department)
            .filter((d) => Boolean(d) && d.trim().toLowerCase() !== 'general')
        )
      ).sort((a, b) => a.localeCompare(b)),
    [hierarchyList]
  );
  
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingSuppliers, setIsRefreshingSuppliers] = useState(false);
  const [showQuickAddSupplier, setShowQuickAddSupplier] = useState(false);
  const [quickSuppName, setQuickSuppName] = useState('');
  const [quickSuppPhone, setQuickSuppPhone] = useState('');
  const [quickSuppGst, setQuickSuppGst] = useState('');
  const [quickSuppLocation, setQuickSuppLocation] = useState('');
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);

  // Clear local fallback entries once parent suppliers list includes them
  useEffect(() => {
    if (localAddedSuppliers.length === 0) return;
    const parentIds = new Set(suppliers.map((s) => Number(s.id)));
    setLocalAddedSuppliers((prev) => {
      const remaining = prev.filter((s) => !parentIds.has(Number(s.id)));
      return remaining.length === prev.length ? prev : remaining;
    });
  }, [suppliers, localAddedSuppliers.length]);

  const handleQuickAddSupplier = async () => {
    const cleanName = quickSuppName.trim();
    if (!cleanName || isSavingSupplier) return;

    // Avoid creating duplicate supplier with the same name
    const existing = mergedSuppliers.find(
      (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) {
      setSupplierId(Number(existing.id));
      setQuickSuppName('');
      setQuickSuppPhone('');
      setQuickSuppGst('');
      setQuickSuppLocation('');
      setShowQuickAddSupplier(false);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Please connect to the internet to add a new supplier.');
      return;
    }

    setIsSavingSupplier(true);
    try {
      const code = `SUP-${cleanName.slice(0, 3).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}-${Math.floor(100 + Math.random() * 900)}`;
      const { data, error } = await supabase.from('suppliers').insert({
        name: cleanName,
        code: code,
        phone: quickSuppPhone.trim(),
        gst_number: quickSuppGst.trim(),
        address: quickSuppLocation.trim()
      }).select().single();

      if (error) throw error;
      if (data) {
        const createdSupplier: Supplier = {
          ...(data as Supplier),
          id: Number(data.id),
        };
        setLocalAddedSuppliers((prev) => {
          if (prev.some((s) => Number(s.id) === createdSupplier.id)) return prev;
          return [...prev, createdSupplier];
        });
        onSupplierCreated?.(createdSupplier);
        setSupplierId(createdSupplier.id);
      }
      setQuickSuppName('');
      setQuickSuppPhone('');
      setQuickSuppGst('');
      setQuickSuppLocation('');
      setShowQuickAddSupplier(false);
      if (!onSupplierCreated) {
        onRefresh();
      }
    } catch (err: any) {
      alert(`Error adding supplier: ${err.message}`);
    } finally {
      setIsSavingSupplier(false);
    }
  };

  const handleQuickAddDepartment = async () => {
    const deptName = quickDeptName.trim();
    if (!deptName || isSavingDept) return;
    setIsSavingDept(true);
    try {
      const resolvedType: 'Textile' | 'Readymade' =
        quickDeptType === 'Textile' || deptName.toLowerCase().includes('textile')
          ? 'Textile'
          : 'Readymade';
      const resolvedDivision =
        quickDeptDivision.trim() || (resolvedType === 'Textile' ? 'Textile' : 'Readymade');
      const resolvedSection = quickDeptSection.trim();

      const existing = hierarchyList.find(
        (h) =>
          h.department.trim().toLowerCase() === deptName.toLowerCase() &&
          h.division.trim().toLowerCase() === resolvedDivision.toLowerCase() &&
          h.section.trim().toLowerCase() === resolvedSection.toLowerCase()
      );

      const saved = existing
        ? existing
        : await saveStoreHierarchyItem({
            division: resolvedDivision,
            section: resolvedSection,
            department: deptName,
            type: resolvedType,
          });

      if (!existing) {
        setHierarchyList((prev) => {
          const exists = prev.some(
            (h) =>
              h.division.toLowerCase() === saved.division.toLowerCase() &&
              h.section.toLowerCase() === saved.section.toLowerCase() &&
              h.department.toLowerCase() === saved.department.toLowerCase()
          );
          return exists ? prev : [...prev, saved];
        });
      }

      setSelectedDepartment(saved.department);
      setAutoDivision(saved.division);
      setAutoSection(saved.section);
      setLineItemsSynced((prevItems) =>
        prevItems.map((item) => {
          const taxable = Number(item.quantity_ordered || 0) * Number(item.unit_price || 0);
          return {
            ...item,
            department: saved.department,
            division: saved.division,
            section: saved.section,
            tax_percent: 0,
            taxable_amount: taxable,
            tax_amount: 0,
            total_price: taxable,
          };
        })
      );

      setQuickDeptName('');
      setQuickDeptDivision('');
      setQuickDeptSection('');
      setQuickDeptType('Readymade');
      setShowQuickAddDept(false);
    } catch (err: any) {
      alert(`Error adding department: ${err.message}`);
    } finally {
      setIsSavingDept(false);
    }
  };

  const handleManualRefreshSuppliers = async () => {
    setIsRefreshingSuppliers(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshingSuppliers(false);
    }
  };

  // Load hierarchy list & refresh cached entries whenever Create PO opens
  useEffect(() => {
    getStoreHierarchy().then(data => {
      if (Array.isArray(data)) {
        setHierarchyList(data);
      }
    });
  }, []);

  useEffect(() => {
    if (isCreateOpen) {
      const cached = getCachedStoreHierarchy();
      if (cached.length > 0) {
        setHierarchyList(cached);
      }
      checkVoiceSupport().then(setVoiceAvailability).catch(() => {});
    } else {
      voiceFlowSeqRef.current += 1;
      cancelActiveVoiceCapture().catch(() => {});
      setVoiceListeningTarget(null);
      setVoicePartialTranscript('');
      setVoiceFeedback(null);
    }
  }, [isCreateOpen]);

  useEffect(() => {
    const syncNetworkStatus = () => {
      setIsOfflineVoiceEnv(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    };
    window.addEventListener('online', syncNetworkStatus);
    window.addEventListener('offline', syncNetworkStatus);
    return () => {
      window.removeEventListener('online', syncNetworkStatus);
      window.removeEventListener('offline', syncNetworkStatus);
      cancelActiveVoiceCapture().catch(() => {});
    };
  }, []);

  // Handle department change & auto-populate division, section, tax type
  const handleDepartmentChange = (deptName: string) => {
    setSelectedDepartment(deptName);
    const trimmedDept = deptName.trim().toLowerCase();
    
    // Look up in hierarchy
    let match = hierarchyList.find(h => h.department.trim().toLowerCase() === trimmedDept);
    
    // Fallback: look up in inventory
    if (!match) {
      const invMatch = inventory.find(i => (i.department || '').trim().toLowerCase() === trimmedDept);
      if (invMatch) {
        match = {
          department: invMatch.department,
          division: invMatch.division || 'Readymade',
          section: invMatch.section || '',
          type: invMatch.type || (invMatch.category === 'Textile' ? 'Textile' : 'Readymade')
        };
      }
    }

    if (match) {
      setAutoDivision(match.division);
      setAutoSection(match.section);

      // Update all line items with this department & auto-looked up hierarchy
      setLineItemsSynced(prevItems =>
        prevItems.map((item) => {
          const taxable = Number(item.quantity_ordered || 0) * Number(item.unit_price || 0);
          return {
            ...item,
            department: match!.department,
            division: match!.division,
            section: match!.section,
            tax_percent: 0,
            taxable_amount: taxable,
            tax_amount: 0,
            total_price: taxable
          };
        })
      );
    } else {
      // If user typed a brand new department not in hierarchy yet
      if (deptName) {
        const looksTextile = trimmedDept.includes('textile');
        const fallbackDiv = looksTextile ? 'Textile' : 'Readymade';
        setAutoDivision(fallbackDiv);
        setAutoSection('');
        setLineItemsSynced(prevItems =>
          prevItems.map((item) => ({
            ...item,
            department: deptName,
            division: fallbackDiv,
            section: ''
          }))
        );
      } else {
        setAutoDivision('');
        setAutoSection('');
      }
    }
  };

  const handleItemDepartmentChange = (index: number, deptName: string) => {
    const trimmedDept = deptName.trim().toLowerCase();
    const match = hierarchyList.find(h => h.department.trim().toLowerCase() === trimmedDept);

    const div = match ? match.division : (lineItems[index]?.division || autoDivision || 'Readymade');
    const sec = match ? match.section : (lineItems[index]?.section || autoSection || 'Main Store');

    updateLineItem(index, {
      department: deptName,
      division: div,
      section: sec
    });
  };

  // Line item camera & photo upload state
  const [activeItemCameraIndex, setActiveItemCameraIndex] = useState<number | null>(null);
  const [activeItemCameraMode, setActiveItemCameraMode] = useState<'append' | 'replace'>('append');
  const [uploadingPhotoUrls, setUploadingPhotoUrls] = useState<Record<string, boolean>>({});
  const [manualQtyIndices, setManualQtyIndices] = useState<Record<number, boolean>>({});
  const manualQtyIndicesRef = useRef<Record<number, boolean>>({});
  manualQtyIndicesRef.current = manualQtyIndices;
  const itemFileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetUploadIndex, setTargetUploadIndex] = useState<number | null>(null);
  const [snapOptionsModal, setSnapOptionsModal] = useState<{
    index: number;
    colour: string;
    setOption: string;
    costRate: string;
    qty: string;
    isManualQty: boolean;
  } | null>(null);
  const snapModalDraftRef = useRef<typeof snapOptionsModal>(null);
  snapModalDraftRef.current = snapOptionsModal;

  // Full-size image preview viewer modal
  const [viewingImageModalUrl, setViewingImageModalUrl] = useState<{ url: string; title: string } | null>(null);

  // Direct WhatsApp / system share state (user chooses recipient directly; no supplier number prompt)
  const [sharingWhatsAppId, setSharingWhatsAppId] = useState<number | null>(null);

  const handleShareWhatsApp = async (po: PurchaseOrder) => {
    if (sharingWhatsAppId === po.id) return;
    setSharingWhatsAppId(po.id);
    try {
      const supp = mergedSuppliers.find(
        (s) => Number(s.id) === Number(po.supplier_id) || s.name.toLowerCase() === po.supplier_name.toLowerCase()
      );
      await sharePurchaseOrderOnWhatsApp(po, supp, companyProfile);
    } catch (err) {
      console.error('Error sharing on WhatsApp:', err);
    } finally {
      setSharingWhatsAppId(null);
    }
  };

  const [downloadingPdfId, setDownloadingPdfId] = useState<number | null>(null);

  const handleQuickDownloadPDF = async (po: PurchaseOrder) => {
    if (downloadingPdfId === po.id) return;
    setDownloadingPdfId(po.id);
    try {
      const supp = mergedSuppliers.find(s => Number(s.id) === Number(po.supplier_id) || s.name.toLowerCase() === po.supplier_name.toLowerCase());
      const { downloadPurchaseOrderPDF } = await import('../lib/pdfGenerator');
      await downloadPurchaseOrderPDF(po, supp, companyProfile);
    } catch (err: any) {
      console.error('Error generating PDF:', err);
      alert(`Could not generate PDF: ${err?.message || 'Unknown error'}`);
    } finally {
      setDownloadingPdfId(null);
    }
  };

  // Line items for Create PO
  const [lineItems, setLineItems] = useState<Array<PurchaseOrderItem>>([
    {
      item_sku: 'ITEM-001',
      item_name: '',
      quantity_ordered: 1,
      quantity_received: 0,
      unit_price: 0,
      tax_percent: 0,
      taxable_amount: 0,
      tax_amount: 0,
      total_price: 0,
      location: HEAD_OFFICE_FULL_LOCATION,
      division: 'Readymade',
      section: 'Main Store',
      department: '',
      c1_brand: '',
      c2_size: '',
      c3_design: '',
      c4_colour: ''
    }
  ]);

  const lineItemsRef = useRef<Array<PurchaseOrderItem>>(lineItems);
  lineItemsRef.current = lineItems;

  const setLineItemsSynced = (
    updater:
      | Array<PurchaseOrderItem>
      | ((prev: Array<PurchaseOrderItem>) => Array<PurchaseOrderItem>)
  ) => {
    setLineItems((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      lineItemsRef.current = next;
      return next;
    });
  };

  const addLineItem = () => {
    const defaultDept = selectedDepartment || '';
    const defaultDiv = autoDivision || 'Readymade';
    const defaultSec = autoSection || 'Main Store';
    const defaultLoc = HEAD_OFFICE_FULL_LOCATION;

    setLineItemsSynced((prev) => [
      ...prev,
      {
        item_sku: `ITEM-${String(prev.length + 1).padStart(3, '0')}`,
        item_name: '',
        quantity_ordered: 1,
        quantity_received: 0,
        unit_price: 0,
        tax_percent: 0,
        taxable_amount: 0,
        tax_amount: 0,
        total_price: 0,
        location: defaultLoc,
        department: defaultDept,
        division: defaultDiv,
        section: defaultSec,
        c1_brand: '',
        c2_size: '',
        c3_design: '',
        c4_colour: ''
      }
    ]);
  };

  const computeLineItemTotals = (item: PurchaseOrderItem): PurchaseOrderItem => {
    const qty = Number(item.quantity_ordered) || 0;
    const price = Number(item.unit_price) || 0;
    const taxable = qty * price;
    return {
      ...item,
      tax_percent: 0,
      taxable_amount: taxable,
      tax_amount: 0,
      total_price: taxable
    };
  };

  const updateLineItem = (index: number, updates: Partial<PurchaseOrderItem>) => {
    setLineItemsSynced((prev) => {
      if (!prev[index]) return prev;
      const updated = [...prev];
      updated[index] = computeLineItemTotals({ ...updated[index], ...updates });
      return updated;
    });
  };

  const handleManualQtyChange = (index: number, rawVal: string) => {
    const isCleared = rawVal.trim() === '';
    const numericQty = isCleared ? 0 : Math.max(0, Number(rawVal) || 0);
    setManualQtyIndices((prev) => ({ ...prev, [index]: !isCleared }));
    updateLineItem(index, { quantity_ordered: numericQty });
  };

  const handleResetAutoQty = (index: number) => {
    const existing = lineItemsRef.current[index];
    if (!existing) return;
    const [startSize, endSize] = parseSizeRange(existing.c2_size);
    const photoCount = parsePhotoList(existing.photo_uri).length;
    const autoQty = computeAutoQuantity(startSize, endSize, existing.c4_colour, existing.c1_brand, photoCount);
    setManualQtyIndices((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
    if (autoQty) {
      updateLineItem(index, { quantity_ordered: autoQty.totalQty });
    }
  };

  const handleSizeRangeChange = (index: number, nextStart: string, nextEnd: string) => {
    const existing = lineItemsRef.current[index];
    const nextSize = formatSizeRange(nextStart, nextEnd);
    const photoCount = parsePhotoList(existing?.photo_uri).length;
    const autoQty = computeAutoQuantity(nextStart, nextEnd, existing?.c4_colour, existing?.c1_brand, photoCount);
    const isManual = !!manualQtyIndicesRef.current[index];
    updateLineItem(index, {
      c2_size: nextSize,
      ...(!isManual && autoQty ? { quantity_ordered: autoQty.totalQty } : {})
    });
  };

  const handleColourOrSetChange = (
    index: number,
    field: 'c4_colour' | 'c1_brand',
    value: string
  ) => {
    const existing = lineItemsRef.current[index];
    const [startSize, endSize] = parseSizeRange(existing?.c2_size);
    const photoCount = parsePhotoList(existing?.photo_uri).length;
    const prevAutoQty = computeAutoQuantity(startSize, endSize, existing?.c4_colour, existing?.c1_brand, photoCount);
    const nextColour = field === 'c4_colour' ? value : existing?.c4_colour || '';
    const nextSet = field === 'c1_brand' ? value : existing?.c1_brand || '';
    const nextAutoQty = computeAutoQuantity(startSize, endSize, nextColour, nextSet, photoCount);
    const isManual = !!manualQtyIndicesRef.current[index];
    const multiplierChanged = prevAutoQty?.totalQty !== nextAutoQty?.totalQty;
    updateLineItem(index, {
      [field]: value,
      ...(!isManual && multiplierChanged && nextAutoQty ? { quantity_ordered: nextAutoQty.totalQty } : {})
    });
  };

  const openCameraWithNewPicRow = (sourceIndex: number, overrides?: Partial<PurchaseOrderItem>) => {
    const currentList = lineItemsRef.current;
    const sourceItem = currentList[sourceIndex];
    const nextIndex = currentList.length;

    const updatedSource = sourceItem
      ? computeLineItemTotals({ ...sourceItem, ...overrides })
      : undefined;

    const [startSize, endSize] = parseSizeRange(updatedSource?.c2_size);
    const baseQty = computeAutoQuantity(startSize, endSize, '', '')?.totalQty ?? 1;
    const rateVal = updatedSource ? Number(updatedSource.unit_price) || 0 : 0;

    const newItem: PurchaseOrderItem = computeLineItemTotals({
      item_sku: `ITEM-${String(nextIndex + 1).padStart(3, '0')}`,
      item_name: '',
      quantity_ordered: baseQty,
      quantity_received: 0,
      unit_price: rateVal,
      tax_percent: 0,
      taxable_amount: baseQty * rateVal,
      tax_amount: 0,
      total_price: baseQty * rateVal,
      location: updatedSource?.location || HEAD_OFFICE_FULL_LOCATION,
      department: updatedSource?.department || selectedDepartment || '',
      division: updatedSource?.division || autoDivision || 'Readymade',
      section: updatedSource?.section || autoSection || 'Main Store',
      c1_brand: '',
      c2_size: updatedSource?.c2_size || '',
      c3_design: '',
      c4_colour: ''
    });

    const nextList = [...currentList];
    if (updatedSource) {
      nextList[sourceIndex] = updatedSource;
    }
    nextList.push(newItem);
    setLineItemsSynced(nextList);
    setSnapOptionsModal(null);
    setActiveItemCameraIndex(nextIndex);
  };

  const removeItemPhoto = (index: number, photoIndex?: number) => {
    setLineItemsSynced((prev) => {
      const item = prev[index];
      if (!item) return prev;
      const updated = [...prev];
      const [startSize, endSize] = parseSizeRange(item.c2_size);
      const isManual = !!manualQtyIndicesRef.current[index];
      if (photoIndex === undefined) {
        const nextAutoQty = computeAutoQuantity(startSize, endSize, item.c4_colour, item.c1_brand, 0);
        updated[index] = computeLineItemTotals({
          ...item,
          photo_uri: null,
          ...(!isManual ? { quantity_ordered: nextAutoQty?.totalQty ?? 1 } : {})
        });
      } else {
        const photos = parsePhotoList(item.photo_uri);
        const removedUrl = photos[photoIndex];
        if (removedUrl && removedUrl.startsWith('blob:')) {
          URL.revokeObjectURL(removedUrl);
        }
        const nextPhotos = photos.filter((_, i) => i !== photoIndex);
        const nextAutoQty = computeAutoQuantity(
          startSize,
          endSize,
          item.c4_colour,
          item.c1_brand,
          nextPhotos.length
        );
        updated[index] = computeLineItemTotals({
          ...item,
          photo_uri: serializePhotoList(nextPhotos),
          ...(!isManual ? { quantity_ordered: nextAutoQty?.totalQty ?? 1 } : {})
        });
      }
      return updated;
    });
  };

  const handleSelectInventoryItem = (index: number, invItem: InventoryItem) => {
    const unitPrice = invItem.unit_cost || 0;

    updateLineItem(index, {
      inventory_item_id: invItem.id,
      item_sku: invItem.sku || `ITEM-${String(index + 1).padStart(3, '0')}`,
      item_name: invItem.name,
      unit_price: unitPrice,
      tax_percent: 0,
      photo_uri: invItem.photo_uri || undefined,
      division: invItem.division || 'Readymade',
      section: invItem.section || '',
      department: invItem.department || '',
      c1_brand: invItem.category1 || '',
      c2_size: invItem.category5 || '',
      c3_design: invItem.category4 || '',
      c4_colour: invItem.category6 || ''
    });
  };

  const removeLineItem = (index: number) => {
    if (lineItemsRef.current.length > 1) {
      setLineItemsSynced((prev) => prev.filter((_, i) => i !== index));
      setManualQtyIndices((prev) => {
        const next: Record<number, boolean> = {};
        Object.entries(prev).forEach(([k, v]) => {
          const num = Number(k);
          if (num < index) next[num] = v;
          else if (num > index) next[num - 1] = v;
        });
        return next;
      });
    }
  };

  const replacePhotoUrlInItem = (index: number, oldUrl: string, newUrl: string) => {
    setLineItemsSynced((prev) => {
      const item = prev[index];
      if (!item) return prev;
      const photos = parsePhotoList(item.photo_uri);
      const pos = photos.indexOf(oldUrl);
      if (pos === -1) return prev;
      const nextPhotos = [...photos];
      nextPhotos[pos] = newUrl;
      const updated = [...prev];
      updated[index] = computeLineItemTotals({
        ...item,
        photo_uri: serializePhotoList(nextPhotos)
      });
      return updated;
    });
  };

  const uploadSinglePhotoForItem = async (index: number, file: File, previewUrl: string) => {
    setUploadingPhotoUrls((prev) => ({ ...prev, [previewUrl]: true }));
    let resolvedUrl: string | null = null;
    try {
      const uploadedUrl = await uploadPoAttachment(file, `dress_${index + 1}`);
      const finalUrl = uploadedUrl || (await fileToOptimizedDataUrl(file));
      if (finalUrl) {
        resolvedUrl = finalUrl;
        replacePhotoUrlInItem(index, previewUrl, finalUrl);
      }
    } catch (err: any) {
      console.error('Error uploading line item photo, applying fallback:', err);
      try {
        const fallbackDataUrl = await fileToOptimizedDataUrl(file);
        resolvedUrl = fallbackDataUrl;
        replacePhotoUrlInItem(index, previewUrl, fallbackDataUrl);
      } catch {
        alert('Error processing item photo.');
      }
    } finally {
      if (resolvedUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
      setUploadingPhotoUrls((prev) => {
        const next = { ...prev };
        delete next[previewUrl];
        return next;
      });
    }
  };

  const handleCaptureItemPhotos = (
    index: number,
    entries: CapturedPhotoEntry[],
    mode: 'append' | 'replace' = 'append'
  ) => {
    if (entries.length === 0) return;

    const newUrls = entries.map((e) => e.previewUrl);
    setLineItemsSynced((prev) => {
      const item = prev[index];
      if (!item) return prev;
      const existing = mode === 'append' ? parsePhotoList(item.photo_uri) : [];
      const nextPhotos = [...existing, ...newUrls];
      const [startSize, endSize] = parseSizeRange(item.c2_size);
      const nextAutoQty = computeAutoQuantity(
        startSize,
        endSize,
        item.c4_colour,
        item.c1_brand,
        nextPhotos.length
      );
      const isManual = !!manualQtyIndicesRef.current[index];
      const updated = [...prev];
      updated[index] = computeLineItemTotals({
        ...item,
        photo_uri: serializePhotoList(nextPhotos),
        ...(!isManual && nextAutoQty ? { quantity_ordered: nextAutoQty.totalQty } : {})
      });
      return updated;
    });

    entries.forEach((entry) => {
      void uploadSinglePhotoForItem(index, entry.file, entry.previewUrl);
    });
  };

  const handleGuidedPoVoice = async () => {
    if (
      voiceListeningTarget === 'po_assistant' ||
      voiceListeningTarget === 'supplier' ||
      voiceListeningTarget === 'department'
    ) {
      voiceFlowSeqRef.current += 1;
      await stopActiveVoiceCapture();
      setVoiceListeningTarget(null);
      return;
    }

    const flowToken = ++voiceFlowSeqRef.current;
    const isDeptOnlyStep = Boolean(supplierIdRef.current) && !selectedDepartmentRef.current.trim();
    const initialTarget = isDeptOnlyStep ? 'department' : 'supplier';

    setVoiceFeedback(null);
    setVoicePartialTranscript('');
    setVoiceListeningTarget(initialTarget);

    let step1SupplierChoices: VoiceCandidate<Supplier>[] | undefined;

    try {
      const firstResult = await captureVoiceCommand({
        language: 'en-IN',
        preferOffline: true,
        onPartial: (partial) => setVoicePartialTranscript(partial),
        onStateChange: (status) => {
          if (status === 'idle') {
            setVoiceListeningTarget((prev) => (prev === initialTarget ? null : prev));
          }
        },
      });

      if (voiceFlowSeqRef.current !== flowToken) return;

      const parsed1 = parsePoVoiceCommand(
        firstResult.transcript,
        mergedSuppliersRef.current,
        departmentOptionsRef.current,
        isDeptOnlyStep ? 'department' : 'po_assistant',
        firstResult.matches.slice(1)
      );

      if (isDeptOnlyStep) {
        if (parsed1.departmentMatch) {
          setShowQuickAddDept(false);
          handleDepartmentChange(parsed1.departmentMatch.value);
          setVoiceFeedback({
            type: 'success',
            message: `Selected Dept: ${parsed1.departmentMatch.value}`,
            transcript: firstResult.transcript,
            departmentChoices: parsed1.departmentCandidates,
          });
        } else {
          setVoiceFeedback({
            type: 'info',
            message: parsed1.unmatchedReason || `Could not match department "${firstResult.transcript}".`,
            transcript: firstResult.transcript,
            departmentChoices: parsed1.departmentCandidates,
          });
        }
        return;
      }

      const appliedStep1: string[] = [];

      if (parsed1.supplierMatch) {
        setShowQuickAddSupplier(false);
        setSupplierId(parsed1.supplierMatch.value.id);
        appliedStep1.push(`Supplier: ${parsed1.supplierMatch.value.name}`);
      }
      step1SupplierChoices = parsed1.supplierCandidates;

      if (parsed1.departmentMatch) {
        setShowQuickAddDept(false);
        handleDepartmentChange(parsed1.departmentMatch.value);
        appliedStep1.push(`Dept: ${parsed1.departmentMatch.value}`);
      }

      if (parsed1.startSize || parsed1.endSize) {
        const currentItem = lineItemsRef.current[0];
        const [curStart, curEnd] = parseSizeRange(currentItem?.c2_size);
        const nextStart = parsed1.startSize || curStart;
        const nextEnd = parsed1.endSize || curEnd;
        handleSizeRangeChange(0, nextStart, nextEnd);
        appliedStep1.push(`Size: ${formatSizeRange(nextStart, nextEnd)}`);
      }

      if (!parsed1.supplierMatch) {
        if (parsed1.departmentMatch && !supplierIdRef.current) {
          setVoiceFeedback({
            type: 'success',
            message: `Selected Dept: ${parsed1.departmentMatch.value} — Now speak Supplier name...`,
            transcript: firstResult.transcript,
            supplierChoices: parsed1.supplierCandidates,
            departmentChoices: parsed1.departmentCandidates,
          });
          setVoicePartialTranscript('');

          await new Promise((resolve) => setTimeout(resolve, 260));
          if (voiceFlowSeqRef.current !== flowToken) return;

          setVoiceListeningTarget('supplier');
          const supResult = await captureVoiceCommand({
            language: 'en-IN',
            preferOffline: true,
            onPartial: (partial) => setVoicePartialTranscript(partial),
            onStateChange: (status) => {
              if (status === 'idle') {
                setVoiceListeningTarget((prev) => (prev === 'supplier' ? null : prev));
              }
            },
          });

          if (voiceFlowSeqRef.current !== flowToken) return;

          const parsedSup = parsePoVoiceCommand(
            supResult.transcript,
            mergedSuppliersRef.current,
            departmentOptionsRef.current,
            'supplier',
            supResult.matches.slice(1)
          );

          if (parsedSup.supplierMatch) {
            setShowQuickAddSupplier(false);
            setSupplierId(parsedSup.supplierMatch.value.id);
            setVoiceFeedback({
              type: 'success',
              message: `Supplier: ${parsedSup.supplierMatch.value.name} · Dept: ${parsed1.departmentMatch.value}`,
              transcript: `${firstResult.transcript} → ${supResult.transcript}`,
              supplierChoices: parsedSup.supplierCandidates,
              departmentChoices: parsed1.departmentCandidates,
            });
          } else {
            setVoiceFeedback({
              type: 'info',
              message: `Selected Dept: ${parsed1.departmentMatch.value} · Could not match Supplier "${supResult.transcript}". Pick below or tap Voice again.`,
              transcript: supResult.transcript,
              supplierChoices: parsedSup.supplierCandidates,
              departmentChoices: parsed1.departmentCandidates,
            });
          }
          return;
        }

        setVoiceFeedback({
          type: 'info',
          message:
            parsed1.unmatchedReason ||
            `Could not match Supplier from "${firstResult.transcript}". Tap a suitable choice or retry.`,
          transcript: firstResult.transcript,
          supplierChoices: parsed1.supplierCandidates,
          departmentChoices: parsed1.departmentCandidates,
        });
        return;
      }

      // If Department was already matched in the same utterance or already selected, stop cleanly
      if (parsed1.departmentMatch || selectedDepartmentRef.current.trim()) {
        setVoiceFeedback({
          type: 'success',
          message: appliedStep1.join(' · '),
          transcript: firstResult.transcript,
          supplierChoices: parsed1.supplierCandidates,
          departmentChoices: parsed1.departmentCandidates,
        });
        return;
      }

      // Step 2: Supplier matched cleanly -> automatically listen for Department next
      setVoiceFeedback({
        type: 'success',
        message: `${appliedStep1.join(' · ')} — Now speak Department...`,
        transcript: firstResult.transcript,
        supplierChoices: step1SupplierChoices,
      });
      setVoicePartialTranscript('');

      await new Promise((resolve) => setTimeout(resolve, 260));
      if (voiceFlowSeqRef.current !== flowToken) return;

      setVoiceListeningTarget('department');
      const secondResult = await captureVoiceCommand({
        language: 'en-IN',
        preferOffline: true,
        onPartial: (partial) => setVoicePartialTranscript(partial),
        onStateChange: (status) => {
          if (status === 'idle') {
            setVoiceListeningTarget((prev) => (prev === 'department' ? null : prev));
          }
        },
      });

      if (voiceFlowSeqRef.current !== flowToken) return;

      const parsed2 = parsePoVoiceCommand(
        secondResult.transcript,
        mergedSuppliersRef.current,
        departmentOptionsRef.current,
        'department',
        secondResult.matches.slice(1)
      );

      if (parsed2.departmentMatch) {
        setShowQuickAddDept(false);
        handleDepartmentChange(parsed2.departmentMatch.value);
        setVoiceFeedback({
          type: 'success',
          message: `Supplier: ${parsed1.supplierMatch.value.name} · Dept: ${parsed2.departmentMatch.value}`,
          transcript: `${firstResult.transcript} → ${secondResult.transcript}`,
          supplierChoices: step1SupplierChoices,
          departmentChoices: parsed2.departmentCandidates,
        });
      } else {
        setVoiceFeedback({
          type: 'info',
          message: `Supplier: ${parsed1.supplierMatch.value.name} · Could not match Dept "${secondResult.transcript}". Pick below or tap Voice again.`,
          transcript: secondResult.transcript,
          supplierChoices: step1SupplierChoices,
          departmentChoices: parsed2.departmentCandidates,
        });
      }
    } catch (err: unknown) {
      if (voiceFlowSeqRef.current !== flowToken) return;
      const voiceErr = err as { code?: string; message?: string; canOpenSettings?: boolean };
      if (voiceErr?.code !== 'CANCELLED') {
        setVoiceFeedback({
          type: 'error',
          message: voiceErr?.message || 'Voice command could not be captured.',
          canOpenSettings: Boolean(voiceErr?.canOpenSettings),
          supplierChoices: step1SupplierChoices,
        });
      }
    } finally {
      setVoiceListeningTarget((prev) =>
        prev === 'supplier' || prev === 'department' || prev === 'po_assistant' ? null : prev
      );
      setVoicePartialTranscript('');
      checkVoiceSupport().then(setVoiceAvailability).catch(() => {});
    }
  };

  const handleTriggerVoice = async (
    targetKey: string,
    mode: VoiceTargetMode,
    itemIndex = 0
  ) => {
    if (voiceListeningTarget === targetKey) {
      await stopActiveVoiceCapture();
      setVoiceListeningTarget(null);
      return;
    }

    setVoiceFeedback(null);
    setVoicePartialTranscript('');
    setVoiceListeningTarget(targetKey);

    try {
      const result = await captureVoiceCommand({
        language: 'en-IN',
        preferOffline: true,
        onPartial: (partial) => setVoicePartialTranscript(partial),
        onStateChange: (status) => {
          if (status === 'idle') {
            setVoiceListeningTarget((prev) => (prev === targetKey ? null : prev));
          }
        },
      });

      const parsed = parsePoVoiceCommand(
        result.transcript,
        mergedSuppliersRef.current,
        departmentOptionsRef.current,
        mode,
        result.matches.slice(1)
      );

      const appliedSummary: string[] = [];

      if (parsed.supplierMatch) {
        setShowQuickAddSupplier(false);
        setSupplierId(parsed.supplierMatch.value.id);
        appliedSummary.push(`Supplier: ${parsed.supplierMatch.value.name}`);
      }

      if (parsed.departmentMatch) {
        setShowQuickAddDept(false);
        handleDepartmentChange(parsed.departmentMatch.value);
        appliedSummary.push(`Dept: ${parsed.departmentMatch.value}`);
      }

      if (parsed.startSize || parsed.endSize) {
        const currentItem = lineItemsRef.current[itemIndex];
        const [curStart, curEnd] = parseSizeRange(currentItem?.c2_size);
        const nextStart = parsed.startSize || curStart;
        const nextEnd = parsed.endSize || curEnd;
        handleSizeRangeChange(itemIndex, nextStart, nextEnd);
        appliedSummary.push(`Size: ${formatSizeRange(nextStart, nextEnd)}`);
      }

      const activeModal = snapModalDraftRef.current;
      let latestModalSnapshot = activeModal;
      if (
        activeModal &&
        (mode === 'snap_assistant' ||
          mode === 'colour' ||
          mode === 'set' ||
          mode === 'rate' ||
          mode === 'qty')
      ) {
        const modalItem = lineItemsRef.current[activeModal.index];
        const [mStart, mEnd] = parseSizeRange(modalItem?.c2_size);
        const mPhotoCount = parsePhotoList(modalItem?.photo_uri).length;

        const prevAuto = computeAutoQuantity(
          mStart,
          mEnd,
          activeModal.colour,
          activeModal.setOption,
          mPhotoCount
        );
        const nextColour = parsed.colour !== undefined ? parsed.colour : activeModal.colour;
        const nextSet = parsed.setOption !== undefined ? parsed.setOption : activeModal.setOption;
        const nextRate = parsed.costRate !== undefined ? parsed.costRate : activeModal.costRate;
        const nextAuto = computeAutoQuantity(mStart, mEnd, nextColour, nextSet, mPhotoCount);
        let nextQty = activeModal.qty;
        let nextIsManual = activeModal.isManualQty;

        if (parsed.qty !== undefined) {
          nextQty = parsed.qty;
          nextIsManual = true;
        } else if (
          !activeModal.isManualQty &&
          nextAuto &&
          (prevAuto?.totalQty !== nextAuto.totalQty || activeModal.qty.trim() === '')
        ) {
          nextQty = String(nextAuto.totalQty);
        }

        latestModalSnapshot = {
          ...activeModal,
          colour: nextColour,
          setOption: nextSet,
          costRate: nextRate,
          qty: nextQty,
          isManualQty: nextIsManual,
        };
        setSnapOptionsModal(latestModalSnapshot);

        if (parsed.colour !== undefined) appliedSummary.push(`Colour: ${parsed.colour}`);
        if (parsed.setOption !== undefined) appliedSummary.push(`Set: ${parsed.setOption}`);
        if (parsed.costRate !== undefined) appliedSummary.push(`Rate: ₹${parsed.costRate}`);
        if (parsed.qty !== undefined) appliedSummary.push(`Qty: ${parsed.qty}`);
      } else {
        if (parsed.colour !== undefined) {
          handleColourOrSetChange(itemIndex, 'c4_colour', parsed.colour);
          appliedSummary.push(`Colour: ${parsed.colour}`);
        }
        if (parsed.setOption !== undefined) {
          handleColourOrSetChange(itemIndex, 'c1_brand', parsed.setOption);
          appliedSummary.push(`Set: ${parsed.setOption}`);
        }
        if (parsed.costRate !== undefined) {
          updateLineItem(itemIndex, { unit_price: Number(parsed.costRate) || 0 });
          appliedSummary.push(`Rate: ₹${parsed.costRate}`);
        }
        if (parsed.qty !== undefined) {
          handleManualQtyChange(itemIndex, parsed.qty);
          appliedSummary.push(`Qty: ${parsed.qty}`);
        }
        if (parsed.design !== undefined) {
          updateLineItem(itemIndex, { c3_design: parsed.design });
          appliedSummary.push(`Design: ${parsed.design}`);
        }
      }

      if (parsed.action === 'add_pic' && latestModalSnapshot) {
        appliedSummary.push('Opening camera for extra pic');
        handleOpenCameraForItem(latestModalSnapshot.index, 'append');
      } else if (parsed.action === 'open_camera') {
        appliedSummary.push('Opening camera');
        handleOpenCameraForItem(latestModalSnapshot ? latestModalSnapshot.index : itemIndex, 'append');
      } else if (parsed.action === 'save_details' && latestModalSnapshot) {
        const idx = latestModalSnapshot.index;
        const parsedRate =
          latestModalSnapshot.costRate.trim() === '' ? 0 : Number(latestModalSnapshot.costRate) || 0;
        const parsedQty =
          latestModalSnapshot.qty.trim() !== '' ? Math.max(0, Number(latestModalSnapshot.qty) || 0) : undefined;
        setManualQtyIndices((prev) => ({
          ...prev,
          [idx]: latestModalSnapshot!.isManualQty && latestModalSnapshot!.qty.trim() !== ''
        }));
        updateLineItem(idx, {
          c4_colour: latestModalSnapshot.colour.trim(),
          c1_brand: latestModalSnapshot.setOption.trim(),
          unit_price: parsedRate,
          ...(parsedQty !== undefined ? { quantity_ordered: parsedQty } : {})
        });
        setSnapOptionsModal(null);
        appliedSummary.push('Saved photo details');
      } else if (parsed.action === 'create_po') {
        if (latestModalSnapshot) {
          const idx = latestModalSnapshot.index;
          const parsedRate =
            latestModalSnapshot.costRate.trim() === '' ? 0 : Number(latestModalSnapshot.costRate) || 0;
          const parsedQty =
            latestModalSnapshot.qty.trim() !== '' ? Math.max(0, Number(latestModalSnapshot.qty) || 0) : undefined;
          const updatedList = [...lineItemsRef.current];
          if (updatedList[idx]) {
            updatedList[idx] = computeLineItemTotals({
              ...updatedList[idx],
              c4_colour: latestModalSnapshot.colour.trim(),
              c1_brand: latestModalSnapshot.setOption.trim(),
              unit_price: parsedRate,
              ...(parsedQty !== undefined ? { quantity_ordered: parsedQty } : {})
            });
          }
          setLineItemsSynced(updatedList);
          await handleCreatePO(undefined, updatedList);
        } else {
          await handleCreatePO();
        }
        return;
      }

      const showSupplierChoices =
        (parsed.supplierCandidates?.length || 0) > 1 &&
        (!parsed.supplierMatch || parsed.supplierMatch.score < 0.9);
      const showDeptChoices =
        (parsed.departmentCandidates?.length || 0) > 1 &&
        (!parsed.departmentMatch || parsed.departmentMatch.score < 0.9);

      if (appliedSummary.length > 0) {
        setVoiceFeedback({
          type: 'success',
          message: appliedSummary.join(' · '),
          transcript: result.transcript,
          supplierChoices: showSupplierChoices ? parsed.supplierCandidates : undefined,
          departmentChoices: showDeptChoices ? parsed.departmentCandidates : undefined,
        });
      } else {
        setVoiceFeedback({
          type: 'info',
          message: parsed.unmatchedReason || `Could not match "${result.transcript}".`,
          transcript: result.transcript,
          supplierChoices: parsed.supplierCandidates?.length ? parsed.supplierCandidates : undefined,
          departmentChoices: parsed.departmentCandidates?.length
            ? parsed.departmentCandidates
            : undefined,
        });
      }
    } catch (err: unknown) {
      const voiceErr = err as { code?: string; message?: string; canOpenSettings?: boolean };
      if (voiceErr?.code !== 'CANCELLED') {
        setVoiceFeedback({
          type: 'error',
          message: voiceErr?.message || 'Voice command could not be captured.',
          canOpenSettings: Boolean(voiceErr?.canOpenSettings),
        });
      }
    } finally {
      setVoiceListeningTarget((prev) => (prev === targetKey ? null : prev));
      setVoicePartialTranscript('');
      checkVoiceSupport().then(setVoiceAvailability).catch(() => {});
    }
  };

  const handleRequestMicPermission = async () => {
    const status = await requestMicrophonePermission();
    const updated = await checkVoiceSupport().catch(() => null);
    if (updated) setVoiceAvailability(updated);

    if (status === 'granted') {
      setVoiceFeedback({
        type: 'success',
        message: 'Microphone allowed! Tap Speak or any Voice mic button.',
      });
    } else if (status === 'no_device') {
      setVoiceFeedback({
        type: 'error',
        message: 'No microphone was found on this device.',
      });
    } else {
      setVoiceFeedback({
        type: 'error',
        message:
          'Browser still has Microphone blocked. Click the tune/lock icon to the left of the URL, set Microphone to Allow, and reload.',
      });
    }
  };

  const handleOpenCameraForItem = (index: number, mode: 'append' | 'replace' = 'append') => {
    setActiveItemCameraMode(mode);
    setActiveItemCameraIndex(index);
  };

  const handleOpenSnapDetails = (index: number) => {
    const existingItem = lineItemsRef.current[index];
    if (!existingItem) return;
    setSnapOptionsModal({
      index,
      colour: existingItem.c4_colour || '',
      setOption: existingItem.c1_brand || '',
      costRate: existingItem.unit_price ? String(existingItem.unit_price) : '',
      qty: existingItem.quantity_ordered ? String(existingItem.quantity_ordered) : '',
      isManualQty: !!manualQtyIndices[index]
    });
  };

  const handleTriggerItemFileInput = (index: number) => {
    setTargetUploadIndex(index);
    if (itemFileInputRef.current) {
      itemFileInputRef.current.value = '';
      itemFileInputRef.current.click();
    }
  };

  const handleItemFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0 && targetUploadIndex !== null) {
      const entries = files.map((file) => ({
        file,
        previewUrl: URL.createObjectURL(file)
      }));
      handleCaptureItemPhotos(targetUploadIndex, entries, 'append');
      if (!snapModalDraftRef.current) {
        handleOpenSnapDetails(targetUploadIndex);
      }
    }
    setTargetUploadIndex(null);
  };

  const calculateSubtotal = (items: PurchaseOrderItem[] = lineItems) =>
    items.reduce((sum, item) => sum + item.taxable_amount, 0);

  const handleCreatePO = async (
    e?: React.FormEvent,
    lineItemsOverride?: PurchaseOrderItem[]
  ): Promise<boolean> => {
    e?.preventDefault();
    const activeItems = lineItemsOverride ?? lineItemsRef.current;

    if (!supplierId) {
      alert('Please select a supplier');
      return false;
    }
    if (!selectedDepartment || !selectedDepartment.trim()) {
      alert('Please select or enter a Department');
      return false;
    }
    const invalidItemIndex = activeItems.findIndex(
      item => Number(item.quantity_ordered) <= 0
    );
    if (invalidItemIndex !== -1) {
      alert(`Item #${invalidItemIndex + 1} must have ${isPoTextile ? 'MTR' : 'a Quantity'} greater than 0.`);
      return false;
    }
    const nonIntIndex = activeItems.findIndex(
      item => !Number.isInteger(Number(item.quantity_ordered))
    );
    if (nonIntIndex !== -1) {
      alert(`Item #${nonIntIndex + 1} ${isPoTextile ? 'MTR' : 'Quantity'} must be a whole number (decimals are not supported by the current database schema).`);
      return false;
    }
    if (Object.keys(uploadingPhotoUrls).length > 0) {
      alert('Please wait a moment for photos to finish uploading before creating the PO.');
      return false;
    }

    setIsSubmitting(true);
    try {
      const selectedSupplier = mergedSuppliers.find(s => Number(s.id) === Number(supplierId));
      const supplierName = selectedSupplier?.name || 'Selected Vendor';

      const orderDateMillis = Date.now();
      const expectedDeliveryMillis = orderDateMillis;
      const subtotal = calculateSubtotal(activeItems);
      const grandTotal = subtotal;
      const finalLocation = HEAD_OFFICE_FULL_LOCATION;

      const draft: OfflinePurchaseOrderDraft = {
        userId: currentUser?.id,
        supplier_id: Number(supplierId),
        supplier_name: supplierName,
        order_date_millis: orderDateMillis,
        expected_delivery_date_millis: expectedDeliveryMillis,
        subtotal,
        total_amount: grandTotal,
        notes,
        location: finalLocation,
        department: selectedDepartment.trim(),
        division: autoDivision || 'Readymade',
        section: autoSection || 'Main Store',
        created_by: currentUser?.full_name || currentUser?.username || 'Web Portal',
        items: activeItems.map((item, idx) => ({
          inventory_item_id: item.inventory_item_id || null,
          item_sku: item.item_sku || `ITEM-${idx + 1}`,
          item_name: item.c3_design?.trim() || '',
          quantity_ordered: item.quantity_ordered,
          unit_price: item.unit_price,
          taxable_amount: item.taxable_amount,
          photo_uri: item.photo_uri || null,
          location: finalLocation,
          division: item.division || autoDivision || 'Readymade',
          section: item.section || autoSection || 'Main Store',
          department: item.department?.trim() || selectedDepartment.trim(),
          c1_brand: item.c1_brand || '',
          c2_size: item.c2_size || '',
          c3_design: item.c3_design?.trim() ? item.c3_design.trim() : null,
          c4_colour: item.c4_colour || '',
        })),
      };

      const publishResult = await publishOrQueuePurchaseOrder(draft);

      setIsCreateOpen(false);
      setSupplierId(0);
      setShowQuickAddSupplier(false);
      setShowQuickAddDept(false);
      setNotes('');
      setManualQtyIndices({});
      setSnapOptionsModal(null);
      setActiveItemCameraIndex(null);
      setUploadingPhotoUrls({});
      setLineItemsSynced([
        {
          item_sku: 'ITEM-001',
          item_name: '',
          quantity_ordered: 1,
          quantity_received: 0,
          unit_price: 0,
          tax_percent: 0,
          taxable_amount: 0,
          tax_amount: 0,
          total_price: 0,
          location: finalLocation,
          division: autoDivision || 'Readymade',
          section: autoSection || 'Main Store',
          department: selectedDepartment.trim(),
          c1_brand: '',
          c2_size: '',
          c3_design: '',
          c4_colour: ''
        }
      ]);

      if (publishResult.mode === 'queued') {
        await onPendingQueueChanged?.();
        setPoFeedback({
          type: 'queued',
          message: `No network: PO saved locally (${publishResult.poNumber}). It will automatically publish with an official unique PO# once internet returns.`
        });
      } else {
        setPoFeedback({
          type: 'synced',
          message: `Purchase Order ${publishResult.poNumber} published to server.`
        });
        await (onOrdersChanged ? onOrdersChanged() : onRefresh());
      }
      return true;
    } catch (err: any) {
      alert(`Error creating PO: ${err.message}`);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePO = async (order: PurchaseOrder) => {
    if (order.is_offline_pending && order.offline_local_id) {
      if (confirm(`Discard unsynced offline draft ${order.po_number}?`)) {
        await deletePendingOfflinePO(order.offline_local_id);
        if (selectedPOForView?.id === order.id) {
          setSelectedPOForView(null);
        }
        await onPendingQueueChanged?.();
      }
      return;
    }

    if (!currentUser?.can_delete_po && !currentUser?.is_admin) {
      alert('You do not have permission to delete purchase orders.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('Please connect to the internet to delete a published Purchase Order.');
      return;
    }
    if (confirm('Are you sure you want to delete this purchase order?')) {
      const photoUrls = [
        ...parsePhotoList(order.photo_uri),
        ...(order.items || []).flatMap((it) => parsePhotoList(it.photo_uri))
      ];
      await supabase.from('purchase_orders').delete().eq('id', order.id);
      void deletePoAttachmentsFromStorage(photoUrls);
      if (selectedPOForView?.id === order.id) {
        setSelectedPOForView(null);
      }
      await (onOrdersChanged ? onOrdersChanged() : onRefresh());
    }
  };

  // Extract unique filter options for PO list (memoized to avoid re-scanning on every modal keystroke)
  const poSupplierOptions = useMemo(
    () => Array.from(new Set(orders.map(o => o.supplier_name).filter(Boolean))).sort(),
    [orders]
  );
  const poDepartmentOptions = useMemo(
    () =>
      Array.from(
        new Set(
          orders
            .flatMap(o => (o.items || []).map(i => i.department).concat([o.department || '']))
            .filter((d): d is string => Boolean(d) && (d ?? '').trim().toLowerCase() !== 'general')
        )
      ).sort(),
    [orders]
  );

  // Filtered orders with Slicers (memoized)
  const filteredOrders = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return orders.filter(po => {
      const matchesSearch = !q ||
        po.po_number.toLowerCase().includes(q) ||
        po.supplier_name.toLowerCase().includes(q) ||
        (po.notes && po.notes.toLowerCase().includes(q)) ||
        (po.items || []).some(i =>
          (i.item_name || '').toLowerCase().includes(q) ||
          (i.c4_colour || '').toLowerCase().includes(q) ||
          (i.c3_design || '').toLowerCase().includes(q) ||
          (i.c1_brand || '').toLowerCase().includes(q) ||
          (i.c2_size || '').toLowerCase().includes(q) ||
          (i.department || '').toLowerCase().includes(q)
        );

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
  }, [orders, searchQuery, statusFilter, selectedSupplierFilter, selectedDepartmentFilter, selectedDateFilter]);

  const clearPOFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSelectedSupplierFilter('ALL');
    setSelectedDepartmentFilter('ALL');
    setSelectedDateFilter('');
  };

  const hasActivePOFilters = searchQuery || statusFilter !== 'ALL' || selectedSupplierFilter !== 'ALL' || selectedDepartmentFilter !== 'ALL' || selectedDateFilter;

  return (
    <div className="space-y-6">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Purchase Orders</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage, approve, print, and track all supplier purchase orders
          </p>
        </div>
        <button
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold text-sm shadow-sm transition-all hover:scale-[1.02]"
        >
          <Plus className="w-4 h-4" />
          Create New Purchase Order
        </button>
      </div>

      {poFeedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-semibold ${
            poFeedback.type === 'queued'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{poFeedback.message}</span>
          <button
            type="button"
            onClick={() => setPoFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Tabs, Slicers & Search Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200/80 space-y-3">
        {/* Status Pills & Reset */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 pb-2 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
            {['ALL', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'DRAFT', 'CANCELLED'].map(status => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                  statusFilter === status
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/80'
                }`}
              >
                {status === 'ALL' ? 'All Orders' : status.replace('_', ' ')}
              </button>
            ))}
          </div>

          {hasActivePOFilters && (
            <button
              onClick={clearPOFilters}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 whitespace-nowrap self-end md:self-auto"
            >
              <X className="w-3.5 h-3.5" /> Reset Slicers
            </button>
          )}
        </div>

        {/* 4 Interactive Slicers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {/* Slicer 1: Search Keywords */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Search Keywords</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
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
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-600" /> Order Date
            </label>
            <input
              type="date"
              value={selectedDateFilter}
              onChange={(e) => setSelectedDateFilter(e.target.value)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            />
          </div>

          {/* Slicer 3: Supplier Slicer */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Building className="w-3 h-3 text-indigo-600" /> Supplier Slicer
            </label>
            <select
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
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
              <Layers className="w-3 h-3 text-indigo-600" /> Department Slicer
            </label>
            <select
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

      {/* Orders Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
        {filteredOrders.length === 0 ? (
          <div className="py-16 text-center text-slate-400">
            <FileText className="w-12 h-12 mx-auto text-slate-300 mb-3" />
            <p className="text-base font-semibold text-slate-700">No purchase orders found</p>
            <p className="text-xs text-slate-400 mt-1">Try clearing your filters or create a new order</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (no horizontal scrolling needed for actions) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredOrders.map(order => {
                const orderDate = new Date(Number(order.order_date_millis)).toLocaleDateString('en-IN');

                return (
                  <div key={order.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="font-bold text-indigo-600 text-sm">{order.po_number}</span>
                        {order.is_offline_pending && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            Pending Sync
                          </span>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        order.is_offline_pending
                          ? 'bg-slate-100 text-slate-700 border border-slate-200'
                          : order.status === 'ISSUED'
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : order.status === 'PARTIALLY_RECEIVED'
                          ? 'bg-blue-100 text-blue-800 border border-blue-200'
                          : order.status === 'RECEIVED'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {order.is_offline_pending ? 'SAVED LOCALLY' : order.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 truncate">{order.supplier_name}</span>
                      <span className="font-extrabold text-slate-900 text-sm shrink-0">
                        ₹{Number(order.total_amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Order: {orderDate}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100">
                      <button
                        onClick={() => handleShareWhatsApp(order)}
                        disabled={sharingWhatsAppId === order.id}
                        title="Share PO on WhatsApp"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-green-600 hover:bg-green-700 disabled:opacity-60 rounded-lg shadow-sm transition-colors"
                      >
                        {sharingWhatsAppId === order.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MessageCircle className="w-3.5 h-3.5" />
                        )}
                        <span>WhatsApp</span>
                      </button>
                      <button
                        onClick={() => handleQuickDownloadPDF(order)}
                        title="Download PDF"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        onClick={() => setSelectedPOForView(order)}
                        title="View / Print PO"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      {(order.is_offline_pending || currentUser?.is_admin || currentUser?.can_delete_po) && (
                        <button
                          onClick={() => handleDeletePO(order)}
                          title={order.is_offline_pending ? 'Discard Offline Draft' : 'Delete PO'}
                          className="p-1.5 text-rose-500 bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-bold text-slate-500">
                <tr>
                  <th className="py-3.5 px-4">PO Number</th>
                  <th className="py-3.5 px-4">Supplier</th>
                  <th className="py-3.5 px-4">Order Date</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Approx. Total</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map(order => {
                  const orderDate = new Date(Number(order.order_date_millis)).toLocaleDateString('en-IN');

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-indigo-600 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{order.po_number}</span>
                          {order.is_offline_pending && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              Pending Sync
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800">
                        {order.supplier_name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 text-xs whitespace-nowrap">
                        {orderDate}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          order.is_offline_pending
                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                            : order.status === 'ISSUED'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : order.status === 'PARTIALLY_RECEIVED'
                            ? 'bg-blue-100 text-blue-800 border border-blue-200'
                            : order.status === 'RECEIVED'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}>
                          {order.is_offline_pending ? 'SAVED LOCALLY' : order.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-extrabold text-slate-900">
                        ₹{Number(order.total_amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleShareWhatsApp(order)}
                            disabled={sharingWhatsAppId === order.id}
                            title="Share PO on WhatsApp"
                            className="p-1.5 text-white bg-green-600 hover:bg-green-700 disabled:opacity-60 rounded-lg shadow-sm transition-colors"
                          >
                            {sharingWhatsAppId === order.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <MessageCircle className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            onClick={() => handleQuickDownloadPDF(order)}
                            title="Download PDF"
                            className="p-1.5 text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setSelectedPOForView(order)}
                            title="View / Print PO"
                            className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {(order.is_offline_pending || currentUser?.is_admin || currentUser?.can_delete_po) && (
                            <button
                              onClick={() => handleDeletePO(order)}
                              title={order.is_offline_pending ? 'Discard Offline Draft' : 'Delete PO'}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* CREATE PURCHASE ORDER MODAL */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 overflow-y-auto overflow-x-hidden p-2 sm:p-4"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="min-h-full flex items-center justify-center py-3 sm:py-8 pb-[env(safe-area-inset-bottom)]">
            <div className="bg-white rounded-2xl sm:rounded-3xl max-w-4xl w-full max-w-full overflow-x-hidden p-3 sm:p-6 shadow-2xl border border-slate-100 my-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">Create New Purchase Order</h2>
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                  v{APP_VERSION}
                </span>
              </div>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
                  e.preventDefault();
                }
              }}
              className="mt-5 space-y-6"
            >
              {/* Single Guided Voice Selection (Supplier -> Department) */}
              {!snapOptionsModal && (
                <VoiceAssistantBar
                  variant="po"
                  isListening={
                    voiceListeningTarget === 'po_assistant' ||
                    voiceListeningTarget === 'supplier' ||
                    voiceListeningTarget === 'department'
                  }
                  isOffline={isOfflineVoiceEnv}
                  availability={voiceAvailability}
                  partialTranscript={voicePartialTranscript}
                  listeningLabel={
                    voiceListeningTarget === 'department'
                      ? 'Step 2: Speak Department...'
                      : 'Step 1: Speak Supplier name...'
                  }
                  activeStepLabel={
                    supplierId && !selectedDepartment.trim()
                      ? 'Voice: Speak Dept'
                      : !supplierId && selectedDepartment.trim()
                        ? 'Voice: Speak Supplier'
                        : 'Voice: Supplier → Dept'
                  }
                  feedback={voiceFeedback}
                  selectedSupplierId={supplierId}
                  selectedDepartment={selectedDepartment}
                  onToggleListen={handleGuidedPoVoice}
                  onRequestMicPermission={handleRequestMicPermission}
                  onDismissFeedback={() => setVoiceFeedback(null)}
                  onSelectSupplier={(sup) => {
                    setSupplierId(sup.id);
                    setShowQuickAddSupplier(false);
                    setVoiceFeedback((prev) => ({
                      type: 'success',
                      message: selectedDepartmentRef.current.trim()
                        ? `Supplier: ${sup.name} · Dept: ${selectedDepartmentRef.current}`
                        : `Selected Supplier: ${sup.name}`,
                      supplierChoices: prev?.supplierChoices,
                      departmentChoices: prev?.departmentChoices,
                    }));
                  }}
                  onSelectDepartment={(dept) => {
                    handleDepartmentChange(dept);
                    setShowQuickAddDept(false);
                    setVoiceFeedback((prev) => ({
                      type: 'success',
                      message: supplierIdRef.current
                        ? `Selected Dept: ${dept}`
                        : `Selected Dept: ${dept}`,
                      supplierChoices: prev?.supplierChoices,
                      departmentChoices: prev?.departmentChoices,
                    }));
                  }}
                  onOpenVoiceSettings={() => {
                    openAndroidVoiceSettings().catch(() => {});
                  }}
                />
              )}

              {/* Order of Input: Step 1 (Supplier), Step 2 (Department with auto Division & Section), Step 3 (Multi-Branch Selection) */}
              <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Step 1: Supplier / Vendor */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded-full bg-indigo-600 text-white inline-flex items-center justify-center text-[10px]">1</span>
                        Supplier / Vendor *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowQuickAddSupplier(prev => !prev)}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline flex items-center gap-0.5"
                      >
                        <Plus className="w-3 h-3" />
                        {showQuickAddSupplier ? 'Cancel' : 'New Vendor'}
                      </button>
                    </div>

                    {showQuickAddSupplier ? (
                      <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-indigo-900">Quick Add Supplier</span>
                          <button
                            type="button"
                            onClick={() => setShowQuickAddSupplier(false)}
                            className="text-slate-400 hover:text-slate-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          placeholder="Supplier Name *"
                          value={quickSuppName}
                          onChange={(e) => setQuickSuppName(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            placeholder="Phone (optional)"
                            value={quickSuppPhone}
                            onChange={(e) => setQuickSuppPhone(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            placeholder="GSTIN (optional)"
                            value={quickSuppGst}
                            onChange={(e) => setQuickSuppGst(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder="Location / City (e.g. Surat, Mumbai)"
                          value={quickSuppLocation}
                          onChange={(e) => setQuickSuppLocation(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handleQuickAddSupplier}
                          disabled={!quickSuppName.trim() || isSavingSupplier}
                          className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors"
                        >
                          {isSavingSupplier ? 'Saving...' : 'Add & Select Supplier'}
                        </button>
                      </div>
                    ) : (
                      <>
                        <SearchableSupplierSelect
                          suppliers={mergedSuppliers}
                          value={supplierId}
                          onChange={(id) => setSupplierId(id)}
                          required
                        />

                        {mergedSuppliers.length === 0 && (
                          <div className="mt-1.5 flex items-center justify-between text-xs text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200">
                            <span>No suppliers loaded.</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleManualRefreshSuppliers}
                                disabled={isRefreshingSuppliers}
                                className="font-bold text-amber-800 underline inline-flex items-center gap-1"
                              >
                                <RefreshCw className={`w-3 h-3 ${isRefreshingSuppliers ? 'animate-spin' : ''}`} />
                                Reload
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowQuickAddSupplier(true)}
                                className="font-bold text-indigo-700 underline"
                              >
                                + Add One
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Step 2: Department (Auto-inserts Division & Section!) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded-full bg-indigo-600 text-white inline-flex items-center justify-center text-[10px]">2</span>
                        Department * (Auto-Hierarchy)
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowQuickAddDept((prev) => !prev)}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline flex items-center gap-0.5"
                      >
                        <Plus className="w-3 h-3" />
                        {showQuickAddDept ? 'Cancel' : 'New Department'}
                      </button>
                    </div>

                    {showQuickAddDept ? (
                      <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-indigo-900">Quick Add Department</span>
                          <button
                            type="button"
                            onClick={() => setShowQuickAddDept(false)}
                            className="text-slate-400 hover:text-slate-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          placeholder="Department Name * (e.g. Shirts, Textile)"
                          value={quickDeptName}
                          onChange={(e) => setQuickDeptName(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            placeholder="Division (optional)"
                            value={quickDeptDivision}
                            onChange={(e) => setQuickDeptDivision(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            placeholder="Section (optional)"
                            value={quickDeptSection}
                            onChange={(e) => setQuickDeptSection(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <label
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer text-[11px] font-semibold ${
                              quickDeptType === 'Readymade'
                                ? 'bg-blue-50 border-blue-400 text-blue-900'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            <input
                              type="radio"
                              name="quickDeptType"
                              checked={quickDeptType === 'Readymade'}
                              onChange={() => setQuickDeptType('Readymade')}
                            />
                            Readymade (Qty)
                          </label>
                          <label
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer text-[11px] font-semibold ${
                              quickDeptType === 'Textile'
                                ? 'bg-amber-50 border-amber-400 text-amber-900'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            <input
                              type="radio"
                              name="quickDeptType"
                              checked={quickDeptType === 'Textile'}
                              onChange={() => setQuickDeptType('Textile')}
                            />
                            Textile (MTR)
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={handleQuickAddDepartment}
                          disabled={!quickDeptName.trim() || isSavingDept}
                          className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors"
                        >
                          {isSavingDept ? 'Saving...' : 'Add & Select Department'}
                        </button>
                      </div>
                    ) : (
                      <>
                        <SearchableDepartmentInput
                          options={departmentOptions}
                          value={selectedDepartment}
                          onChange={(dept) => handleDepartmentChange(dept)}
                          placeholder="Type or select Department..."
                          required
                        />

                        {departmentOptions.length === 0 && (
                          <div className="mt-1.5 flex items-center justify-between text-xs text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200">
                            <span>No departments added yet.</span>
                            <button
                              type="button"
                              onClick={() => setShowQuickAddDept(true)}
                              className="font-bold text-indigo-700 underline"
                            >
                              + Add One
                            </button>
                          </div>
                        )}

                        {/* Auto-populated Hierarchy badge */}
                        {(autoDivision || autoSection) && (
                          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                              <Sparkles className="w-3 h-3 text-emerald-600" />
                              <span>
                                Auto: {autoDivision || 'Readymade'}
                                {autoSection ? ` > ${autoSection}` : ''}
                              </span>
                            </div>
                            {isPoTextile && (
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                                <span>Unit: MTR</span>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Compact Delivery Location Banner (branches removed in v3.0) */}
                <div className="pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Delivery: <span className="text-indigo-400 font-bold">{HEAD_OFFICE_NAME}</span> — {HEAD_OFFICE_ADDRESS}
                  </span>
                </div>
              </div>

              {/* Line Items Editor */}
              <div className="space-y-3">
                <datalist id="popt-size-chart">
                  {ALL_SIZE_CHART_OPTIONS.map((sz) => (
                    <option key={sz} value={sz} />
                  ))}
                </datalist>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-indigo-600 text-white inline-flex items-center justify-center text-[10px]">3</span>
                    PO Product Line Items ({lineItems.length})
                  </h3>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={addLineItem}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm transition-all active:scale-[0.98]"
                    >
                      <Plus className="w-4 h-4" /> Add Product to PO
                    </button>
                  </div>
                </div>

                {/* Mobile & Small Tablet Card Layout */}
                <div className="md:hidden space-y-3">
                  {lineItems.map((item, idx) => {
                    const itemPhotos = parsePhotoList(item.photo_uri);
                    const [startSize, endSize] = parseSizeRange(item.c2_size);
                    const sizeCount = calculateSizeCount(startSize, endSize);

                    return (
                      <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-3 space-y-3 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              Product #{idx + 1}
                            </span>
                            {sizeCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                {sizeCount} {sizeCount === 1 ? 'size' : 'sizes'}
                              </span>
                            )}
                          </div>
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLineItem(idx)}
                              className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                              title="Remove product"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* 1. Starting Size & Ending Size FIRST (with native mobile select helper + free typing) */}
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Size</label>
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                list="popt-size-chart"
                                placeholder="Start"
                                value={startSize}
                                onChange={(e) => handleSizeRangeChange(idx, e.target.value, endSize)}
                                className="w-full min-w-0 px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                              />
                              <select
                                aria-label={`Pick start size for product ${idx + 1}`}
                                value={
                                  ALL_SIZE_CHART_OPTIONS.includes(startSize.trim().toUpperCase() as any)
                                    ? startSize.trim().toUpperCase()
                                    : ''
                                }
                                onChange={(e) => {
                                  if (e.target.value) handleSizeRangeChange(idx, e.target.value, endSize);
                                }}
                                className="w-8 shrink-0 px-1 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600"
                              >
                                <option value="">▾</option>
                                {ALL_SIZE_CHART_OPTIONS.map((sz) => (
                                  <option key={sz} value={sz}>{sz}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">End Size</label>
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                list="popt-size-chart"
                                placeholder="End"
                                value={endSize}
                                onChange={(e) => handleSizeRangeChange(idx, startSize, e.target.value)}
                                className="w-full min-w-0 px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                              />
                              <select
                                aria-label={`Pick end size for product ${idx + 1}`}
                                value={
                                  ALL_SIZE_CHART_OPTIONS.includes(endSize.trim().toUpperCase() as any)
                                    ? endSize.trim().toUpperCase()
                                    : ''
                                }
                                onChange={(e) => {
                                  if (e.target.value) handleSizeRangeChange(idx, startSize, e.target.value);
                                }}
                                className="w-8 shrink-0 px-1 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600"
                              >
                                <option value="">▾</option>
                                {ALL_SIZE_CHART_OPTIONS.map((sz) => (
                                  <option key={sz} value={sz}>{sz}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>

                        {/* 2. Snap / Upload Photo Option (separate pics on the same product) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-[11px] font-semibold text-slate-600">
                              Snap / Photos{' '}
                              {itemPhotos.length > 0
                                ? `(${itemPhotos.length} ${itemPhotos.length === 1 ? 'design' : 'designs'})`
                                : ''}
                            </label>
                            {itemPhotos.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenSnapDetails(idx)}
                                className="text-[11px] font-semibold text-indigo-600 hover:underline"
                              >
                                Details &amp; Create PO
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {itemPhotos.map((photoUrl, pIdx) => {
                              const isThisPhotoUploading = !!uploadingPhotoUrls[photoUrl];
                              return (
                                <div
                                  key={`${idx}-${pIdx}`}
                                  className="relative w-14 h-14 shrink-0 rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                                >
                                  <img
                                    src={photoUrl}
                                    alt={`Product ${idx + 1} pic ${pIdx + 1}`}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover cursor-pointer"
                                    onClick={() =>
                                      setViewingImageModalUrl({
                                        url: photoUrl,
                                        title: `${item.c3_design || `Product #${idx + 1}`} (Pic #${pIdx + 1})`
                                      })
                                    }
                                  />
                                  {isThisPhotoUploading && (
                                    <div className="absolute inset-0 bg-slate-900/45 flex items-center justify-center text-white">
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    </div>
                                  )}
                                  <span className="absolute bottom-0 left-0 px-1 bg-slate-900/70 text-[9px] font-bold text-white rounded-tr">
                                    #{pIdx + 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeItemPhoto(idx, pIdx)}
                                    className="absolute top-0.5 right-0.5 p-0.5 rounded bg-white/90 text-rose-600"
                                    title={`Remove photo #${pIdx + 1}`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              );
                            })}

                            {itemPhotos.length === 0 ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenCameraForItem(idx, 'append')}
                                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold border border-indigo-200"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  <span>Snap</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTriggerItemFileInput(idx)}
                                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-slate-50 text-slate-600 text-xs font-medium border border-slate-200"
                                >
                                  <Upload className="w-3.5 h-3.5" />
                                  <span>Upload</span>
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleOpenCameraForItem(idx, 'append')}
                                  title="Add another pic to this product"
                                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition-transform active:scale-95"
                                >
                                  <Plus className="w-3.5 h-3.5" /> Add Pic
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTriggerItemFileInput(idx)}
                                  title="Upload another photo for this product"
                                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-50 text-slate-600 border border-slate-200 text-[11px] font-medium"
                                >
                                  <Upload className="w-3 h-3" /> Upload
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 3. Colour & Set (Visible and editable right in the form) */}
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Colour</label>
                            <input
                              type="text"
                              placeholder="e.g. 2 or Red"
                              value={item.c4_colour || ''}
                              onChange={(e) => handleColourOrSetChange(idx, 'c4_colour', e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Set</label>
                            <input
                              type="text"
                              placeholder="e.g. 2 or Full Set"
                              value={item.c1_brand || ''}
                              onChange={(e) => handleColourOrSetChange(idx, 'c1_brand', e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                            />
                          </div>
                        </div>

                        {/* 4. Design, Qty, Rate */}
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Design</label>
                            <input
                              type="text"
                              placeholder="Floral, Plain, Checks"
                              value={item.c3_design || ''}
                              onChange={(e) => updateLineItem(idx, { c3_design: e.target.value })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <label className="block text-[11px] font-semibold text-slate-600">
                                  {isPoTextile ? 'MTR *' : 'Qty *'}
                                </label>
                                {manualQtyIndices[idx] && (() => {
                                  const auto = computeAutoQuantity(startSize, endSize, item.c4_colour, item.c1_brand, itemPhotos.length);
                                  return auto && auto.totalQty !== Number(item.quantity_ordered) ? (
                                    <button
                                      type="button"
                                      onClick={() => handleResetAutoQty(idx)}
                                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                                    >
                                      Auto: {auto.totalQty}
                                    </button>
                                  ) : null;
                                })()}
                              </div>
                              <input
                                type="number"
                                inputMode="numeric"
                                min="1"
                                step="1"
                                placeholder="1"
                                value={item.quantity_ordered === 0 ? '' : item.quantity_ordered}
                                onChange={(e) => handleManualQtyChange(idx, e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold"
                                required
                              />
                              {!manualQtyIndices[idx] && itemPhotos.length > 1 && (() => {
                                const auto = computeAutoQuantity(startSize, endSize, item.c4_colour, item.c1_brand, itemPhotos.length);
                                return auto ? (
                                  <div className="mt-1 text-[10px] font-semibold text-indigo-600">
                                    {auto.sizeCount}s × {auto.colourCount}c × {auto.setCount} set × {auto.designCount}d = {auto.totalQty}
                                  </div>
                                ) : null;
                              })()}
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Rate (₹)</label>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={item.unit_price === 0 ? '' : item.unit_price}
                                onChange={(e) => updateLineItem(idx, { unit_price: e.target.value === '' ? 0 : Number(e.target.value) })}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table Layout */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                      <tr>
                        <th className="p-3 w-36 min-w-[140px]">Start &amp; End Size</th>
                        <th className="p-3 w-28 min-w-[115px]">Snap / Pic</th>
                        <th className="p-3 w-24 min-w-[90px]">Colour</th>
                        <th className="p-3 w-24 min-w-[90px]">Set</th>
                        <th className="p-3 min-w-[120px]">Design</th>
                        <th className="p-3 w-20 min-w-[72px]">{isPoTextile ? 'MTR *' : 'Qty *'}</th>
                        <th className="p-3 w-28 min-w-[100px]">Rate (₹)</th>
                        <th className="p-3 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lineItems.map((item, idx) => {
                        const itemPhotos = parsePhotoList(item.photo_uri);
                        const [startSize, endSize] = parseSizeRange(item.c2_size);
                        const sizeCount = calculateSizeCount(startSize, endSize);

                        return (
                          <tr key={idx} className="hover:bg-slate-50/50 align-top">
                            {/* 1. Size Range: Starting Size & Ending Size FIRST */}
                            <td className="p-2">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    list="popt-size-chart"
                                    placeholder="Start"
                                    value={startSize}
                                    onChange={(e) => handleSizeRangeChange(idx, e.target.value, endSize)}
                                    className="w-full px-1.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                                  />
                                  <span className="text-slate-400 text-[10px]">-</span>
                                  <input
                                    type="text"
                                    list="popt-size-chart"
                                    placeholder="End"
                                    value={endSize}
                                    onChange={(e) => handleSizeRangeChange(idx, startSize, e.target.value)}
                                    className="w-full px-1.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                                  />
                                </div>
                                {sizeCount > 0 && (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold">
                                    {sizeCount} {sizeCount === 1 ? 'size' : 'sizes'}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 2. Dress / Item Photo Column (separate pics on the same product) */}
                            <td className="p-2">
                              {itemPhotos.length > 0 ? (
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {itemPhotos.map((photoUrl, pIdx) => {
                                      const isThisPhotoUploading = !!uploadingPhotoUrls[photoUrl];
                                      return (
                                        <div
                                          key={`${idx}-${pIdx}`}
                                          className="relative group w-11 h-11 rounded-lg overflow-hidden border border-slate-200 shadow-xs bg-slate-50 shrink-0"
                                        >
                                          <img
                                            src={photoUrl}
                                            alt={`${item.item_name || `Product #${idx + 1}`} pic ${pIdx + 1}`}
                                            loading="lazy"
                                            decoding="async"
                                            className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform"
                                            onClick={() =>
                                              setViewingImageModalUrl({
                                                url: photoUrl,
                                                title: `${item.c3_design || `Product #${idx + 1}`} (Pic #${pIdx + 1})`
                                              })
                                            }
                                          />
                                          {isThisPhotoUploading && (
                                            <div className="absolute inset-0 bg-slate-900/50 flex items-center justify-center text-white">
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            </div>
                                          )}
                                          <span className="absolute bottom-0 left-0 px-1 bg-slate-900/70 text-[8px] font-bold text-white rounded-tr">
                                            #{pIdx + 1}
                                          </span>
                                          <div className="absolute inset-0 bg-slate-900/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-0.5 p-0.5">
                                            <button
                                              type="button"
                                              title="View Fullsize"
                                              onClick={() =>
                                                setViewingImageModalUrl({
                                                  url: photoUrl,
                                                  title: `${item.c3_design || `Product #${idx + 1}`} (Pic #${pIdx + 1})`
                                                })
                                              }
                                              className="p-0.5 rounded bg-white/90 hover:bg-white text-slate-800 shadow-xs"
                                            >
                                              <ZoomIn className="w-2.5 h-2.5" />
                                            </button>
                                            <button
                                              type="button"
                                              title={`Remove Photo #${pIdx + 1}`}
                                              onClick={() => removeItemPhoto(idx, pIdx)}
                                              className="p-0.5 rounded bg-white/90 hover:bg-white text-rose-600 shadow-xs"
                                            >
                                              <X className="w-2.5 h-2.5" />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenCameraForItem(idx, 'append')}
                                      title="Add another pic to this product"
                                      aria-label="Add pic"
                                      className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold shadow-2xs shrink-0"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Add Pic</span>
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleTriggerItemFileInput(idx)}
                                      className="text-[9px] font-medium text-slate-500 hover:text-indigo-600 hover:underline"
                                    >
                                      + Upload
                                    </button>
                                    <span className="text-slate-300">·</span>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenSnapDetails(idx)}
                                      className="text-[9px] font-semibold text-indigo-600 hover:underline"
                                    >
                                      Details
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-col gap-1 w-16">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenCameraForItem(idx, 'append')}
                                    title="Snap live camera photo of this dress"
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold border border-indigo-200/80 transition-colors shadow-2xs"
                                  >
                                    <Camera className="w-3 h-3 shrink-0" />
                                    <span>Snap</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleTriggerItemFileInput(idx)}
                                    title="Upload picture from gallery / file"
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 text-slate-600 text-[9px] font-medium border border-slate-200 transition-colors"
                                  >
                                    <Upload className="w-2.5 h-2.5 shrink-0" />
                                    <span>Upload</span>
                                  </button>
                                </div>
                              )}
                            </td>

                            {/* 3. Colour */}
                            <td className="p-2">
                              <input
                                type="text"
                                placeholder="e.g. 2, Red"
                                value={item.c4_colour || ''}
                                onChange={(e) => handleColourOrSetChange(idx, 'c4_colour', e.target.value)}
                                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                            </td>

                            {/* 4. Set */}
                            <td className="p-2">
                              <input
                                type="text"
                                placeholder="e.g. 2, Set"
                                value={item.c1_brand || ''}
                                onChange={(e) => handleColourOrSetChange(idx, 'c1_brand', e.target.value)}
                                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                            </td>

                            {/* 5. Design */}
                            <td className="p-2">
                              <input
                                type="text"
                                placeholder="Floral, Plain, Checks"
                                value={item.c3_design || ''}
                                onChange={(e) => updateLineItem(idx, { c3_design: e.target.value })}
                                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                            </td>

                            {/* 6. Qty / MTR (Mandatory) */}
                            <td className="p-2">
                              <input
                                type="number"
                                inputMode="numeric"
                                min="1"
                                step="1"
                                placeholder="1"
                                value={item.quantity_ordered === 0 ? '' : item.quantity_ordered}
                                onChange={(e) => handleManualQtyChange(idx, e.target.value)}
                                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                                required
                              />
                              {manualQtyIndices[idx] && (() => {
                                const auto = computeAutoQuantity(startSize, endSize, item.c4_colour, item.c1_brand, itemPhotos.length);
                                return auto && auto.totalQty !== Number(item.quantity_ordered) ? (
                                  <button
                                    type="button"
                                    onClick={() => handleResetAutoQty(idx)}
                                    className="mt-1 text-[10px] font-bold text-indigo-600 hover:underline block"
                                  >
                                    Auto: {auto.totalQty}
                                  </button>
                                ) : null;
                              })()}
                              {!manualQtyIndices[idx] && itemPhotos.length > 1 && (() => {
                                const auto = computeAutoQuantity(startSize, endSize, item.c4_colour, item.c1_brand, itemPhotos.length);
                                return auto ? (
                                  <div className="mt-1 text-[9px] font-semibold text-indigo-600 whitespace-nowrap">
                                    {auto.sizeCount}s×{auto.colourCount}c×{auto.setCount}×{auto.designCount}d
                                  </div>
                                ) : null;
                              })()}
                            </td>

                            {/* 7. Rate / Amount */}
                            <td className="p-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={item.unit_price === 0 ? '' : item.unit_price}
                                onChange={(e) => updateLineItem(idx, { unit_price: e.target.value === '' ? 0 : Number(e.target.value) })}
                                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                              />
                            </td>

                            {/* Delete line item */}
                            <td className="p-2 text-center pt-3">
                              {lineItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeLineItem(idx)}
                                  className="text-slate-400 hover:text-rose-500"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Prominent "+ Add Product to PO" button under the table */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs border border-indigo-200 transition-all hover:scale-[1.01]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Add Another Product to this PO</span>
                  </button>
                  <span className="text-xs text-slate-400 font-medium ml-auto sm:ml-0">
                    Total Products: {lineItems.length}
                  </span>
                </div>
              </div>

              {/* Bottom: Notes & Total Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">PO Notes / Special Instructions</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add terms, packaging instructions, transport details..."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Approximate Total Summary Box (no tax breakdown) */}
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 flex flex-col justify-between space-y-2.5">
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Total Products:</span>
                      <span className="font-semibold text-slate-900">{lineItems.length}</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>{isPoTextile ? 'Total MTR:' : 'Total Quantity:'}</span>
                      <span className="font-semibold text-slate-900">
                        {formatQtyValue(lineItems.reduce((sum, item) => sum + (Number(item.quantity_ordered) || 0), 0))}{' '}
                        {isPoTextile ? 'mtr' : 'pcs'}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between text-base font-extrabold text-slate-900">
                    <span>Grand Total (Approx.):</span>
                    <span>₹{calculateSubtotal().toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs border border-slate-300 transition-all w-full sm:w-auto"
                >
                  <Plus className="w-4 h-4 text-indigo-600" />
                  <span>+ Add Product to PO</span>
                </button>
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(false)}
                    className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 text-center w-full sm:w-auto"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreatePO}
                    disabled={isSubmitting}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-600/30 transition-all disabled:opacity-50 hover:scale-[1.01] w-full sm:w-auto text-center"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Creating PO...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" /> 🚀 Create Purchase Order
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
      )}

      {/* PO DETAIL & PRINT MODAL */}
      {selectedPOForView && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm overflow-y-auto overflow-x-hidden p-2 sm:p-4"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="min-h-full flex items-center justify-center py-4 sm:py-8">
            <div className="bg-white rounded-2xl sm:rounded-3xl max-w-3xl w-full max-w-full overflow-x-hidden p-3.5 sm:p-8 shadow-2xl border border-slate-100 my-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 no-print">
              <span className="text-xs sm:text-sm font-bold text-slate-400">PURCHASE ORDER (APPROXIMATE)</span>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  onClick={() => handleShareWhatsApp(selectedPOForView)}
                  disabled={sharingWhatsAppId === selectedPOForView.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  {sharingWhatsAppId === selectedPOForView.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" />
                  )}
                  WhatsApp
                </button>
                <button
                  onClick={() => handleQuickDownloadPDF(selectedPOForView)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 border border-slate-600 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  onClick={() => setSelectedPOForView(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg ml-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Content */}
            <div className="mt-5 sm:mt-6 space-y-5 sm:space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b pb-5 sm:pb-6">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-black text-slate-900 break-words">{companyProfile?.company_name || 'PO Master'}</h1>
                  <p className="text-xs text-slate-500 mt-1">{companyProfile?.address}</p>
                  <p className="text-xs text-slate-500 break-words">{companyProfile?.phone} • {companyProfile?.email}</p>
                  {companyProfile?.gst_number && (
                    <p className="text-xs font-bold text-indigo-600 mt-1">GSTIN: {companyProfile.gst_number}</p>
                  )}
                </div>
                <div className="sm:text-right shrink-0">
                  <div className="text-lg sm:text-xl font-black text-indigo-600">{selectedPOForView.po_number}</div>
                  <div className="text-xs text-slate-500 mt-1">
                    Date: {new Date(Number(selectedPOForView.order_date_millis)).toLocaleDateString('en-IN')}
                  </div>
                  <div className="mt-2">
                    <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-800 border">
                      {selectedPOForView.status}
                    </span>
                  </div>
                </div>
              </div>

              {/* Vendor & Delivery Box */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 bg-slate-50 p-3.5 sm:p-4 rounded-xl text-xs">
                <div>
                  <div className="font-bold text-slate-400 uppercase tracking-wider mb-1">Vendor / Supplier:</div>
                  <div className="text-sm font-bold text-slate-900">{selectedPOForView.supplier_name}</div>
                  {selectedPOForView.department && (
                    <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold text-[11px] border border-indigo-200">
                      📁 Dept: {selectedPOForView.department}
                      {selectedPOForView.division && ` (${selectedPOForView.division} > ${selectedPOForView.section || 'General'})`}
                    </div>
                  )}
                </div>
                <div>
                  <div className="font-bold text-slate-400 uppercase tracking-wider mb-1">Delivery Location:</div>
                  <div className="text-sm font-bold text-slate-900">{HEAD_OFFICE_NAME}</div>
                  <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">{HEAD_OFFICE_ADDRESS}</div>
                  <div className="text-slate-500 mt-1.5">Created By: {selectedPOForView.created_by}</div>
                </div>
              </div>

              {/* Photo Preview if uploaded */}
              {selectedPOForView.photo_uri && (
                <div className="p-3 border rounded-xl bg-slate-50/50">
                  <div className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5" /> Sample Attachment
                  </div>
                  <img
                    src={selectedPOForView.photo_uri}
                    alt="PO Attachment"
                    loading="lazy"
                    decoding="async"
                    className="max-h-48 rounded-lg object-contain border"
                  />
                </div>
              )}

              {/* One card per product with WhatsApp-style grouped photo collage and full details below (no split qty) */}
              <div className="space-y-3">
                {selectedPOForView.items && selectedPOForView.items.length > 0 ? (() => {
                  const viewItemsList = selectedPOForView.items || [];

                  return viewItemsList.map((item, rowIdx) => {
                    const photos = parsePhotoList(
                      item.photo_uri || (viewItemsList.length === 1 ? selectedPOForView.photo_uri : null)
                    );
                    const qty = Number(item.quantity_ordered) || 0;
                    const unitPrice = Number(item.unit_price) || 0;
                    const total = qty * unitPrice;
                    const colour = (item.c4_colour || '').trim();
                    const setOption = (item.c1_brand || '').trim();
                    const rowIsTextile = isTextileDepartment(
                      item.department || selectedPOForView.department,
                      item.division || selectedPOForView.division,
                      hierarchyList,
                      inventory
                    );
                    const designLabel =
                      item.c3_design?.trim() ||
                      (item.item_name &&
                      !['cotton fabric roll', 'general', 'item'].includes(item.item_name.trim().toLowerCase()) &&
                      !/^item #\d+$/i.test(item.item_name.trim())
                        ? item.item_name
                        : '—');

                    return (
                      <div
                        key={rowIdx}
                        className="p-3.5 sm:p-4 bg-white border border-slate-200 rounded-2xl space-y-3 break-inside-avoid shadow-2xs"
                      >
                        {/* Row header */}
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold shrink-0">
                              #{rowIdx + 1}
                            </span>
                            <span className="font-bold text-slate-900 text-sm truncate">
                              {designLabel}
                            </span>
                            {((item.department && item.department.toLowerCase() !== 'general') || item.division) && (
                              <span className="text-[11px] text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 shrink-0">
                                {item.department && item.department.toLowerCase() !== 'general' ? item.department : ''}{' '}
                                {item.division ? `(${item.division})` : ''}
                              </span>
                            )}
                            {photos.length > 1 && (
                              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded shrink-0">
                                {photos.length} designs
                              </span>
                            )}
                          </div>
                          <span className="text-sm font-extrabold text-slate-900 shrink-0">
                            ₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        {/* WhatsApp-style grouped photos */}
                        {photos.length === 0 ? (
                          <div className="flex justify-center bg-slate-50 rounded-xl p-4 border border-dashed border-slate-200 text-slate-300">
                            <ImageIcon className="w-8 h-8" />
                          </div>
                        ) : photos.length === 1 ? (
                          <div className="flex justify-center bg-slate-50 rounded-xl p-2 border border-slate-100">
                            <img
                              src={photos[0]}
                              alt={`${designLabel} 1`}
                              loading="lazy"
                              decoding="async"
                              onClick={() => setViewingImageModalUrl({ url: photos[0], title: designLabel })}
                              className="w-48 h-48 sm:w-64 sm:h-64 object-contain rounded-xl cursor-pointer hover:opacity-95"
                            />
                          </div>
                        ) : photos.length === 2 ? (
                          <div className="grid grid-cols-2 gap-1.5 rounded-xl overflow-hidden bg-slate-100 p-1">
                            {photos.map((photoUrl, pIdx) => (
                              <img
                                key={pIdx}
                                src={photoUrl}
                                alt={`${designLabel} ${pIdx + 1}`}
                                loading="lazy"
                                decoding="async"
                                onClick={() => setViewingImageModalUrl({ url: photoUrl, title: `${designLabel} (${pIdx + 1}/${photos.length})` })}
                                className="w-full h-44 sm:h-56 object-cover rounded-lg cursor-pointer hover:opacity-95 bg-white"
                              />
                            ))}
                          </div>
                        ) : photos.length === 3 ? (
                          <div className="grid grid-cols-2 grid-rows-2 gap-1.5 h-64 sm:h-80 rounded-xl overflow-hidden bg-slate-100 p-1">
                            <img
                              src={photos[0]}
                              alt={`${designLabel} 1`}
                              loading="lazy"
                              decoding="async"
                              onClick={() => setViewingImageModalUrl({ url: photos[0], title: `${designLabel} (1/3)` })}
                              className="w-full h-full row-span-2 object-cover rounded-lg cursor-pointer hover:opacity-95 bg-white"
                            />
                            <img
                              src={photos[1]}
                              alt={`${designLabel} 2`}
                              loading="lazy"
                              decoding="async"
                              onClick={() => setViewingImageModalUrl({ url: photos[1], title: `${designLabel} (2/3)` })}
                              className="w-full h-full object-cover rounded-lg cursor-pointer hover:opacity-95 bg-white"
                            />
                            <img
                              src={photos[2]}
                              alt={`${designLabel} 3`}
                              loading="lazy"
                              decoding="async"
                              onClick={() => setViewingImageModalUrl({ url: photos[2], title: `${designLabel} (3/3)` })}
                              className="w-full h-full object-cover rounded-lg cursor-pointer hover:opacity-95 bg-white"
                            />
                          </div>
                        ) : (
                          <div
                            className={`grid gap-1.5 rounded-xl overflow-hidden bg-slate-100 p-1 ${
                              photos.length === 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
                            }`}
                          >
                            {photos.map((photoUrl, pIdx) => (
                              <img
                                key={pIdx}
                                src={photoUrl}
                                alt={`${designLabel} ${pIdx + 1}`}
                                loading="lazy"
                                decoding="async"
                                onClick={() => setViewingImageModalUrl({ url: photoUrl, title: `${designLabel} (${pIdx + 1}/${photos.length})` })}
                                className="w-full h-36 sm:h-44 object-cover rounded-lg cursor-pointer hover:opacity-95 bg-white"
                              />
                            ))}
                          </div>
                        )}

                        {/* Details directly below the grouped pics (full unsplit qty) */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-xs">
                          <div className="bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                            <div className="text-[10px] uppercase font-bold text-slate-400">Size</div>
                            <div className="font-bold text-slate-800">{item.c2_size || '—'}</div>
                          </div>
                          <div className="bg-violet-50/70 rounded-lg px-2.5 py-1.5 border border-violet-100">
                            <div className="text-[10px] uppercase font-bold text-violet-500">Colour</div>
                            <div className="font-bold text-violet-900">{colour || '—'}</div>
                          </div>
                          <div className="bg-amber-50/70 rounded-lg px-2.5 py-1.5 border border-amber-100">
                            <div className="text-[10px] uppercase font-bold text-amber-600">Set</div>
                            <div className="font-bold text-amber-900">{setOption || '—'}</div>
                          </div>
                          <div className="bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                            <div className="text-[10px] uppercase font-bold text-slate-400">
                              {rowIsTextile ? 'MTR' : 'Qty'}
                            </div>
                            <div className="font-extrabold text-slate-900">
                              {formatQtyValue(qty)} {rowIsTextile ? 'mtr' : 'pcs'}
                              {photos.length > 1 && (
                                <span className="ml-1 text-[10px] font-semibold text-indigo-600">
                                  ({photos.length} designs)
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                            <div className="text-[10px] uppercase font-bold text-slate-400">Rate</div>
                            <div className="font-bold text-slate-800">₹{unitPrice.toFixed(2)}</div>
                          </div>
                          <div className="bg-indigo-50/70 rounded-lg px-2.5 py-1.5 border border-indigo-100">
                            <div className="text-[10px] uppercase font-bold text-indigo-500">Approx. Total</div>
                            <div className="font-extrabold text-indigo-900">₹{total.toFixed(2)}</div>
                          </div>
                        </div>
                      </div>
                    );
                  });
                })() : (
                  <div className="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-1">
                    <div className="font-semibold text-slate-800">Standard Purchase Order Items</div>
                    <div className="flex justify-between font-bold text-slate-900 pt-1">
                      <span>Total</span>
                      <span>₹{Number(selectedPOForView.subtotal || selectedPOForView.total_amount).toFixed(2)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Approximate Grand Total Summary (no tax value) */}
              {(() => {
                const viewItems = selectedPOForView.items || [];
                const viewIsTextile =
                  viewItems.length > 0
                    ? viewItems.every((it) =>
                        isTextileDepartment(
                          it.department || selectedPOForView.department,
                          it.division || selectedPOForView.division,
                          hierarchyList,
                          inventory
                        )
                      )
                    : isTextileDepartment(
                        selectedPOForView.department,
                        selectedPOForView.division,
                        hierarchyList,
                        inventory
                      );
                const viewTotalQty = viewItems.reduce(
                  (sum, it) => sum + (Number(it.quantity_ordered) || 0),
                  0
                );
                return (
                  <div className="flex justify-end pt-2">
                    <div className="w-full sm:w-80 space-y-2 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>{viewIsTextile ? 'Total MTR:' : 'Total Quantity:'}</span>
                        <span className="font-semibold text-slate-900">
                          {formatQtyValue(viewTotalQty)} {viewIsTextile ? 'mtr' : 'pcs'}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-extrabold text-slate-900 border-t pt-2">
                        <span>Grand Total (Approx.):</span>
                        <span>
                          ₹{(
                            viewItems.length > 0
                              ? viewItems.reduce(
                                  (sum, it) => sum + (Number(it.quantity_ordered) || 0) * (Number(it.unit_price) || 0),
                                  0
                                )
                              : Number(selectedPOForView.subtotal || selectedPOForView.total_amount || 0)
                          ).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Notes */}
              {selectedPOForView.notes && (
                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border">
                  <span className="font-bold text-slate-700 block mb-1">Notes / Instructions:</span>
                  {selectedPOForView.notes}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Live Camera Viewfinder Dialog for Individual Dress / Line Item (supports multiple pics on same product) */}
      {activeItemCameraIndex !== null && (
        <CameraCaptureDialog
          isOpen={true}
          allowMultiple={true}
          onClose={() => setActiveItemCameraIndex(null)}
          title={`Snap Photo: ${lineItems[activeItemCameraIndex]?.c3_design || `Product #${activeItemCameraIndex + 1}`}`}
          onPhotoCaptured={(file, previewUrl) => {
            const idx = activeItemCameraIndex;
            setActiveItemCameraIndex(null);
            if (idx !== null) {
              handleCaptureItemPhotos(idx, [{ file, previewUrl }], activeItemCameraMode);
              if (!snapModalDraftRef.current || snapModalDraftRef.current.index !== idx) {
                handleOpenSnapDetails(idx);
              }
            }
          }}
          onPhotosCaptured={(photos) => {
            const idx = activeItemCameraIndex;
            setActiveItemCameraIndex(null);
            if (idx !== null && photos.length > 0) {
              handleCaptureItemPhotos(idx, photos, activeItemCameraMode);
              if (!snapModalDraftRef.current || snapModalDraftRef.current.index !== idx) {
                handleOpenSnapDetails(idx);
              }
            }
          }}
        />
      )}

      {/* Photo Details (Separate Pics + Add Pic + Colour, Set, Qty/MTR, Rate + Create PO) Dialog */}
      {snapOptionsModal && (() => {
        const modalItem = lineItems[snapOptionsModal.index];
        const modalPhotos = parsePhotoList(modalItem?.photo_uri);
        const modalPhotoCount = modalPhotos.length;
        const [modalStartSize, modalEndSize] = parseSizeRange(modalItem?.c2_size);
        const modalAutoQty = computeAutoQuantity(
          modalStartSize,
          modalEndSize,
          snapOptionsModal.colour,
          snapOptionsModal.setOption,
          modalPhotoCount
        );
        const modalDisplayedQty =
          !snapOptionsModal.isManualQty && modalAutoQty
            ? String(modalAutoQty.totalQty)
            : snapOptionsModal.qty;
        const modalQtyNum =
          !snapOptionsModal.isManualQty && modalAutoQty
            ? modalAutoQty.totalQty
            : snapOptionsModal.qty.trim() !== ''
              ? Math.max(0, Number(snapOptionsModal.qty) || 0)
              : modalAutoQty?.totalQty ?? 0;
        const modalRateNum =
          snapOptionsModal.costRate.trim() === '' ? 0 : Number(snapOptionsModal.costRate) || 0;
        const modalApproxTotal = modalQtyNum * modalRateNum;
        const isAnyModalPhotoUploading = modalPhotos.some((u) => !!uploadingPhotoUrls[u]);

        const updateModalField = (field: 'colour' | 'setOption', value: string) => {
          setSnapOptionsModal((prev) => {
            if (!prev) return null;
            const prevAuto = computeAutoQuantity(
              modalStartSize,
              modalEndSize,
              prev.colour,
              prev.setOption,
              modalPhotoCount
            );
            const nextColour = field === 'colour' ? value : prev.colour;
            const nextSet = field === 'setOption' ? value : prev.setOption;
            const nextAuto = computeAutoQuantity(
              modalStartSize,
              modalEndSize,
              nextColour,
              nextSet,
              modalPhotoCount
            );
            const shouldUpdateQty =
              !prev.isManualQty &&
              nextAuto &&
              (prevAuto?.totalQty !== nextAuto.totalQty || prev.qty.trim() === '');
            return {
              ...prev,
              [field]: value,
              ...(shouldUpdateQty ? { qty: String(nextAuto.totalQty) } : {})
            };
          });
        };

        const buildItemUpdates = (): Partial<PurchaseOrderItem> => {
          const parsedRate =
            snapOptionsModal.costRate.trim() === '' ? 0 : Number(snapOptionsModal.costRate) || 0;
          const parsedQty =
            !snapOptionsModal.isManualQty && modalAutoQty
              ? modalAutoQty.totalQty
              : snapOptionsModal.qty.trim() !== ''
                ? Math.max(0, Number(snapOptionsModal.qty) || 0)
                : modalAutoQty?.totalQty;
          return {
            c4_colour: snapOptionsModal.colour.trim(),
            c1_brand: snapOptionsModal.setOption.trim(),
            unit_price: parsedRate,
            ...(parsedQty !== undefined ? { quantity_ordered: parsedQty } : {})
          };
        };

        const commitModalUpdates = () => {
          const idx = snapOptionsModal.index;
          setManualQtyIndices((prev) => ({
            ...prev,
            [idx]: snapOptionsModal.isManualQty && snapOptionsModal.qty.trim() !== ''
          }));
          updateLineItem(idx, buildItemUpdates());
          setSnapOptionsModal(null);
        };

        const handleCreatePOFromSnapModal = async () => {
          const idx = snapOptionsModal.index;
          const updates = buildItemUpdates();
          setManualQtyIndices((prev) => ({
            ...prev,
            [idx]: snapOptionsModal.isManualQty && snapOptionsModal.qty.trim() !== ''
          }));
          const updatedList = [...lineItemsRef.current];
          if (updatedList[idx]) {
            updatedList[idx] = computeLineItemTotals({ ...updatedList[idx], ...updates });
          }
          setLineItemsSynced(updatedList);

          if (!supplierId || !selectedDepartment.trim()) {
            setSnapOptionsModal(null);
            alert(
              !supplierId
                ? 'Photo details saved! Please select a Supplier to create the PO.'
                : 'Photo details saved! Please select a Department to create the PO.'
            );
            return;
          }

          await handleCreatePO(undefined, updatedList);
        };

        return (
          <div className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div
              className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900">
                    Product #{snapOptionsModal.index + 1} Photos &amp; Details
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {modalPhotos.length > 0
                      ? `${modalPhotos.length} ${modalPhotos.length === 1 ? 'pic (1 design)' : `pics (${modalPhotos.length} designs)`} — each snap multiplies qty for same size, colour & set`
                      : 'Add pics — each snap counts as a separate design to multiply qty'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={commitModalUpdates}
                  title="Save and close"
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Voice Entry Bar right inside Post-Snap Modal */}
              <VoiceAssistantBar
                variant="snap"
                isListening={
                  voiceListeningTarget === 'snap_assistant' ||
                  voiceListeningTarget === 'snap_colour' ||
                  voiceListeningTarget === 'snap_set' ||
                  voiceListeningTarget === 'snap_qty' ||
                  voiceListeningTarget === 'snap_rate'
                }
                isOffline={isOfflineVoiceEnv}
                availability={voiceAvailability}
                partialTranscript={voicePartialTranscript}
                listeningLabel={
                  voiceListeningTarget === 'snap_colour'
                    ? 'Speak Colour (e.g. Navy Blue or 2)...'
                    : voiceListeningTarget === 'snap_set'
                      ? 'Speak Set Option (e.g. 2 or Full Set)...'
                      : voiceListeningTarget === 'snap_qty'
                        ? 'Speak Quantity...'
                        : voiceListeningTarget === 'snap_rate'
                          ? 'Speak Cost Rate...'
                          : 'Listening for Colour, Set, Rate...'
                }
                feedback={voiceFeedback}
                onToggleListen={() =>
                  handleTriggerVoice('snap_assistant', 'snap_assistant', snapOptionsModal.index)
                }
                onRequestMicPermission={handleRequestMicPermission}
                onDismissFeedback={() => setVoiceFeedback(null)}
                onOpenVoiceSettings={() => {
                  openAndroidVoiceSettings().catch(() => {});
                }}
              />

              {/* Separate Photos Grid + Add Pic to SAME product */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Separate Pics ({modalPhotos.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTriggerItemFileInput(snapOptionsModal.index)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                    >
                      <Upload className="w-3 h-3" /> Upload
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenCameraForItem(snapOptionsModal.index, 'append')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Pic
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {modalPhotos.map((photoUrl, pIdx) => {
                    const isUploading = !!uploadingPhotoUrls[photoUrl];
                    return (
                      <div
                        key={`modal-pic-${pIdx}`}
                        className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                      >
                        <img
                          src={photoUrl}
                          alt={`Product pic ${pIdx + 1}`}
                          onClick={() =>
                            setViewingImageModalUrl({
                              url: photoUrl,
                              title: `Product #${snapOptionsModal.index + 1} (Pic #${pIdx + 1})`
                            })
                          }
                          className="w-full h-full object-cover cursor-pointer"
                        />
                        {isUploading && (
                          <div className="absolute inset-0 bg-slate-900/45 flex items-center justify-center text-white">
                            <Loader2 className="w-4 h-4 animate-spin" />
                          </div>
                        )}
                        <span className="absolute bottom-0 left-0 px-1.5 py-0.5 bg-slate-900/75 text-[9px] font-bold text-white rounded-tr">
                          #{pIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeItemPhoto(snapOptionsModal.index, pIdx)}
                          aria-label={`Remove pic ${pIdx + 1}`}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-white/95 text-rose-600 shadow flex items-center justify-center"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => handleOpenCameraForItem(snapOptionsModal.index, 'append')}
                    className="aspect-square rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/60 hover:bg-indigo-100/70 text-indigo-700 flex flex-col items-center justify-center gap-0.5 transition-colors"
                  >
                    <Plus className="w-5 h-5" />
                    <span className="text-[10px] font-bold">Add Pic</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Colour <span className="text-slate-400 font-normal">(count or name)</span>
                    </label>
                    <VoiceMicButton
                      active={voiceListeningTarget === 'snap_colour'}
                      onClick={() =>
                        handleTriggerVoice('snap_colour', 'colour', snapOptionsModal.index)
                      }
                      label="Voice"
                      title="Speak Colour name or count"
                      disabled={voiceAvailability !== null && !voiceAvailability.supported}
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. 2 or Navy Blue, Red"
                    value={snapOptionsModal.colour}
                    onChange={(e) => updateModalField('colour', e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {['1', '2', '3', '4', '5', '6'].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => updateModalField('colour', cnt)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                          snapOptionsModal.colour === cnt
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Set Option
                    </label>
                    <VoiceMicButton
                      active={voiceListeningTarget === 'snap_set'}
                      onClick={() =>
                        handleTriggerVoice('snap_set', 'set', snapOptionsModal.index)
                      }
                      label="Voice"
                      title="Speak Set option (e.g. 2 or Full Set)"
                      disabled={voiceAvailability !== null && !voiceAvailability.supported}
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. 2 or Full Set, 4 Pcs"
                    value={snapOptionsModal.setOption}
                    onChange={(e) => updateModalField('setOption', e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {['1', '2', '3', '4', '6', 'Full Set'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateModalField('setOption', preset)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                          snapOptionsModal.setOption === preset
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isPoTextile ? 'MTR' : 'Qty'}
                      </label>
                      <div className="flex items-center gap-1.5">
                        {snapOptionsModal.isManualQty && modalAutoQty && (
                          <button
                            type="button"
                            onClick={() =>
                              setSnapOptionsModal((prev) =>
                                prev
                                  ? { ...prev, qty: String(modalAutoQty.totalQty), isManualQty: false }
                                  : null
                              )
                            }
                            className="text-[10px] font-bold text-indigo-600 hover:underline"
                          >
                            Auto: {modalAutoQty.totalQty}
                          </button>
                        )}
                        <VoiceMicButton
                          active={voiceListeningTarget === 'snap_qty'}
                          onClick={() =>
                            handleTriggerVoice('snap_qty', 'qty', snapOptionsModal.index)
                          }
                          title="Speak quantity"
                          disabled={voiceAvailability !== null && !voiceAvailability.supported}
                        />
                      </div>
                    </div>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="1"
                      value={modalDisplayedQty}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSnapOptionsModal((prev) =>
                          prev ? { ...prev, qty: val, isManualQty: val.trim() !== '' } : null
                        );
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        Rate (₹)
                      </label>
                      <VoiceMicButton
                        active={voiceListeningTarget === 'snap_rate'}
                        onClick={() =>
                          handleTriggerVoice('snap_rate', 'rate', snapOptionsModal.index)
                        }
                        title="Speak cost rate"
                        disabled={voiceAvailability !== null && !voiceAvailability.supported}
                      />
                    </div>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={snapOptionsModal.costRate}
                      onChange={(e) =>
                        setSnapOptionsModal((prev) => (prev ? { ...prev, costRate: e.target.value } : null))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-600">
                    {modalAutoQty && !snapOptionsModal.isManualQty
                      ? `${isPoTextile ? 'Auto MTR' : 'Auto Qty'} (${modalAutoQty.sizeCount}s × ${modalAutoQty.colourCount}c × ${modalAutoQty.setCount} set${modalAutoQty.designCount > 1 ? ` × ${modalAutoQty.designCount} designs` : ''} = ${modalAutoQty.totalQty} ${isPoTextile ? 'mtr' : 'pcs'})`
                      : `Approx. Item Total (${formatQtyValue(modalQtyNum)} ${isPoTextile ? 'mtr' : 'pcs'})`}
                  </span>
                  <span className="font-extrabold text-slate-900 shrink-0">
                    ₹{modalApproxTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {/* Secondary shortcut: Add another product row if needed */}
                <button
                  type="button"
                  onClick={() => {
                    const idx = snapOptionsModal.index;
                    setManualQtyIndices((prev) => ({
                      ...prev,
                      [idx]: snapOptionsModal.isManualQty && snapOptionsModal.qty.trim() !== ''
                    }));
                    openCameraWithNewPicRow(idx, buildItemUpdates());
                  }}
                  className="w-full px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 text-indigo-600" />
                  Add another product row (same size &amp; dept)
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSnapOptionsModal(null)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={commitModalUpdates}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200"
                >
                  Save Details
                </button>
                <button
                  type="button"
                  onClick={handleCreatePOFromSnapModal}
                  disabled={isSubmitting || isAnyModalPhotoUploading}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Creating...
                    </>
                  ) : isAnyModalPhotoUploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading...
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" /> Create PO
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Hidden file input for Line Item file uploads (supports multiple files) */}
      <input
        ref={itemFileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleItemFileSelected}
        className="hidden"
      />

      {/* Full-size Image Viewer Modal */}
      {viewingImageModalUrl && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setViewingImageModalUrl(null)}
        >
          <div 
            className="relative max-w-3xl max-h-[90vh] bg-white rounded-3xl overflow-hidden shadow-2xl border border-slate-700/50 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/80">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-bold text-slate-800">{viewingImageModalUrl.title}</span>
              </div>
              <button
                onClick={() => setViewingImageModalUrl(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-200/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-slate-900/5 overflow-auto max-h-[calc(90vh-65px)]">
              <img
                src={viewingImageModalUrl.url}
                alt={viewingImageModalUrl.title}
                className="max-w-full max-h-[75vh] rounded-xl object-contain shadow-md"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
