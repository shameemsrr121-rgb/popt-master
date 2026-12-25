import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { PurchaseOrder, Supplier, CompanyProfile } from '../types';
import { parsePhotoList } from './photoList';
import { getCachedStoreHierarchy, isTextileDepartment, formatQtyValue } from './storeHierarchy';
import { HEAD_OFFICE_FULL_LOCATION } from './headOffice';

/**
 * Format clean, human-readable WhatsApp message text with order details.
 */
export function formatPurchaseOrderWhatsAppMessage(
  po: PurchaseOrder,
  supplier?: Supplier,
  company?: CompanyProfile | null
): string {
  const companyTitle = company?.company_name || 'PO Master';
  const supplierName = supplier?.name || po.supplier_name || 'Valued Supplier';
  const orderDate = po.order_date_millis
    ? new Date(Number(po.order_date_millis)).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      })
    : 'N/A';

  const cachedHierarchy = getCachedStoreHierarchy();
  const itemsList = po.items || [];
  const itemsText = itemsList.length > 0
    ? itemsList.map((item, idx) => {
        const label =
          item.c3_design?.trim() ||
          item.item_name?.trim() ||
          item.department?.trim() ||
          `Item #${idx + 1}`;
        const photos = parsePhotoList(
          item.photo_uri || (itemsList.length === 1 ? po.photo_uri : null)
        );
        const qty = Number(item.quantity_ordered) || 0;
        const unitPrice = Number(item.unit_price) || 0;
        const total = qty * unitPrice;
        const colour = (item.c4_colour || '').trim();
        const setOption = (item.c1_brand || '').trim();
        const meta = [
          item.c2_size ? `Size: ${item.c2_size}` : '',
          colour ? `Colour: ${colour}` : '',
          setOption ? `Set: ${setOption}` : '',
          photos.length > 1 ? `${photos.length} pics` : ''
        ].filter(Boolean).join(', ');
        const metaSuffix = meta ? ` (${meta})` : '';
        const unitLabel = isTextileDepartment(
          item.department || po.department,
          item.division || po.division,
          cachedHierarchy
        )
          ? 'mtr'
          : 'pcs';
        return `${idx + 1}. *${label}*${metaSuffix} - ${formatQtyValue(qty)} ${unitLabel} @ ₹${unitPrice.toLocaleString('en-IN')} = ₹${total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
      }).join('\n')
    : 'No items listed';

  const totalAmount = Number(po.total_amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const lines = [
    `*PURCHASE ORDER: ${po.po_number || 'PO-NEW'}*`,
    `*Supplier:* ${supplierName}`,
    `*Date:* ${orderDate}`,
    `*Delivery Location:* ${HEAD_OFFICE_FULL_LOCATION}`,
    '----------------------------------',
    '*Ordered Items:*',
    itemsText,
    '----------------------------------',
    `*Total Amount:* ₹${totalAmount}`,
    '----------------------------------',
    po.notes ? `*Notes:* ${po.notes}\n----------------------------------` : '',
    `Sent via ${companyTitle}`
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * Clean phone number to WhatsApp international format (e.g. 919876543210)
 */
export function sanitizeWhatsAppPhone(phone?: string): string {
  if (!phone) return '';
  // Remove all non-numeric characters
  const clean = phone.replace(/\D/g, '');
  if (!clean) return '';
  // If 10 digits (typical Indian mobile), prepend 91
  if (clean.length === 10) {
    return `91${clean}`;
  }
  return clean;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const base64 = result.split(',')[1] || '';
        resolve(base64);
      } else {
        reject(new Error('Failed to convert PDF blob to base64'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Share Purchase Order via WhatsApp:
 * 1. On native Capacitor mobile apps (Android/iOS), writes the PDF to Cache and opens the native Share sheet (WhatsApp, etc.) with the PDF attached.
 * 2. On mobile browsers, attempts Web Share API with attached PDF file.
 * 3. Fallback: triggers direct PDF download and opens wa.me link.
 */
export async function sharePurchaseOrderOnWhatsApp(
  po: PurchaseOrder,
  supplier?: Supplier,
  company?: CompanyProfile | null,
  overridePhone?: string,
  preloadedPdfBlob?: Blob | null
): Promise<{ method: 'capacitor_share' | 'share_api' | 'wa_link'; success: boolean }> {
  const targetPhone = sanitizeWhatsAppPhone(overridePhone || supplier?.phone || '');
  const safePoNumber = (po.po_number || 'Purchase_Order').replace(/[^a-zA-Z0-9._-]/g, '_');
  const pdfFileName = `${safePoNumber}.pdf`;
  const messageText = formatPurchaseOrderWhatsAppMessage(po, supplier, company);

  if (Capacitor.isNativePlatform()) {
    try {
      const pdfBlob = preloadedPdfBlob ?? await (await import('./pdfGenerator')).getPurchaseOrderPDFBlob(po, supplier, company);
      const base64Data = await blobToBase64(pdfBlob);

      const writeResult = await Filesystem.writeFile({
        path: pdfFileName,
        data: base64Data,
        directory: Directory.Cache
      });

      await Share.share({
        title: `Purchase Order ${po.po_number || ''}`.trim(),
        text: messageText,
        files: [writeResult.uri],
        dialogTitle: 'Send PO PDF on WhatsApp'
      });

      return { method: 'capacitor_share', success: true };
    } catch (nativeErr: any) {
      if (nativeErr?.message?.toLowerCase?.().includes('cancel')) {
        return { method: 'capacitor_share', success: false };
      }
      console.warn('Capacitor native PDF share failed, falling back:', nativeErr);
    }
  }

  // Check Web Share API with file support.
  // Use preloadedPdfBlob when available so navigator.share() runs synchronously within the user gesture.
  let canShareFile = false;
  let pdfFile: File | null = null;

  try {
    const pdfBlob = preloadedPdfBlob ?? await (await import('./pdfGenerator')).getPurchaseOrderPDFBlob(po, supplier, company);
    pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' });

    if (
      typeof navigator !== 'undefined' &&
      navigator.canShare &&
      navigator.canShare({ files: [pdfFile] })
    ) {
      canShareFile = true;
    }
  } catch (err) {
    console.warn('PDF File preparation for Web Share API encountered error:', err);
    canShareFile = false;
  }

  // Attempt Web Share API if supported
  if (canShareFile && pdfFile && navigator.share) {
    try {
      await navigator.share({
        files: [pdfFile]
      });
      return { method: 'share_api', success: true };
    } catch (shareError: any) {
      if (shareError.name === 'AbortError') {
        return { method: 'share_api', success: false };
      }
      console.warn('Web Share failed, falling back to WhatsApp link + download:', shareError);
    }
  }

  // Fallback: Download PDF for the user to attach, and open a valid WhatsApp link with pre-filled summary
  try {
    const { downloadPurchaseOrderPDF } = await import('./pdfGenerator');
    await downloadPurchaseOrderPDF(po, supplier, company);
  } catch (downloadErr) {
    console.error('PDF download error:', downloadErr);
  }

  const encodedText = encodeURIComponent(messageText);
  const whatsappUrl = targetPhone
    ? `https://wa.me/${targetPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
  window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  return { method: 'wa_link', success: true };
}
