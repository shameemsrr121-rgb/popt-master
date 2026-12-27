import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { jsPDF } from 'jspdf';
import { PurchaseOrder, PurchaseOrderItem, Supplier, CompanyProfile } from '../types';
import { parsePhotoList } from './photoList';
import { getCachedStoreHierarchy, isTextileDepartment, formatQtyValue } from './storeHierarchy';
import { HEAD_OFFICE_NAME, HEAD_OFFICE_ADDRESS } from './headOffice';

const imageCache = new Map<string, Promise<string | null>>();

/**
 * Downscales any image (Blob or data URL) to a crisp JPEG (max 960px)
 * so single-pic-per-page PDFs render sharp on mobile without memory bloat.
 */
async function toCompactPdfJpeg(sourceUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceUrl.startsWith('data:image/jpeg') ? sourceUrl : null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(sourceUrl.startsWith('data:image/jpeg') ? sourceUrl : null);
      }
    };
    img.onerror = () => resolve(sourceUrl.startsWith('data:image/jpeg') ? sourceUrl : null);
    img.src = sourceUrl;
  });
}

/**
 * Loads an image from URL or data URI, caches it, and converts to JPEG for jsPDF embedding.
 */
export async function loadImageAsBase64(url?: string | null): Promise<string | null> {
  if (!url || !url.trim()) return null;
  const cleanUrl = url.trim();

  const cached = imageCache.get(cleanUrl);
  if (cached) return cached;

  const task = (async () => {
    if (cleanUrl.startsWith('data:image/')) {
      return toCompactPdfJpeg(cleanUrl);
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(cleanUrl, { mode: 'cors', signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      try {
        return await toCompactPdfJpeg(objectUrl);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      return null;
    }
  })();

  imageCache.set(cleanUrl, task);
  const result = await task;
  if (!result) imageCache.delete(cleanUrl);
  return result;
}

function getDesignLabel(item: PurchaseOrderItem): string {
  const rawName = (item.item_name || '').trim();
  const isLegacyPlaceholder =
    !rawName ||
    ['cotton fabric roll', 'general', 'item'].includes(rawName.toLowerCase()) ||
    /^item #\d+$/i.test(rawName);
  return item.c3_design?.trim() || (!isLegacyPlaceholder ? rawName : '—');
}

function drawImageFitInRect(
  doc: jsPDF,
  imgData: string,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): void {
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(rx, ry, rw, rh, 1.5, 1.5, 'F');
  try {
    const props = doc.getImageProperties(imgData);
    const ratio = props.width && props.height ? props.width / props.height : 1;
    const maxW = Math.max(1, rw - 2);
    const maxH = Math.max(1, rh - 2);
    let drawW = maxH * ratio;
    let drawH = maxH;
    if (drawW > maxW) {
      drawW = maxW;
      drawH = drawW / ratio;
    }
    const imgX = rx + (rw - drawW) / 2;
    const imgY = ry + (rh - drawH) / 2;
    doc.addImage(imgData, 'JPEG', imgX, imgY, drawW, drawH);
  } catch {
    // Ignore broken image draw
  }
}

function drawPhotoCollageInBox(
  doc: jsPDF,
  imgs: string[],
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  const gap = 2.5;
  const count = imgs.length;

  if (count === 1) {
    drawImageFitInRect(doc, imgs[0], boxX, boxY, boxW, boxH);
    return;
  }

  if (count === 2) {
    const cellW = (boxW - gap) / 2;
    drawImageFitInRect(doc, imgs[0], boxX, boxY, cellW, boxH);
    drawImageFitInRect(doc, imgs[1], boxX + cellW + gap, boxY, cellW, boxH);
    return;
  }

  if (count === 3) {
    // Exact WhatsApp 3-photo collage: 1 tall photo on left + 2 stacked photos on right
    const cellW = (boxW - gap) / 2;
    const rightCellH = (boxH - gap) / 2;
    drawImageFitInRect(doc, imgs[0], boxX, boxY, cellW, boxH);
    drawImageFitInRect(doc, imgs[1], boxX + cellW + gap, boxY, cellW, rightCellH);
    drawImageFitInRect(doc, imgs[2], boxX + cellW + gap, boxY + rightCellH + gap, cellW, rightCellH);
    return;
  }

  // 4+ photos: clean balanced grid (2 cols for 4..6, 3 cols for 7+)
  const cols = count <= 6 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const cellW = (boxW - gap * (cols - 1)) / cols;
  const cellH = (boxH - gap * (rows - 1)) / rows;

  imgs.forEach((imgData, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const cx = boxX + c * (cellW + gap);
    const cy = boxY + r * (cellH + gap);
    drawImageFitInRect(doc, imgData, cx, cy, cellW, cellH);
  });
}

export function generatePurchaseOrderPDF(
  po: PurchaseOrder,
  supplier?: Supplier,
  company?: CompanyProfile | null,
  itemPhotoGroups?: string[][]
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const primaryColor: [number, number, number] = [30, 41, 59];
  const accentColor: [number, number, number] = [79, 70, 229];
  const lightBg: [number, number, number] = [248, 250, 252];
  const borderColor: [number, number, number] = [226, 232, 240];

  // Top Accent Bar
  doc.setFillColor(...accentColor);
  doc.rect(0, 0, pageWidth, 4, 'F');

  // --- HEADER SECTION ---
  let currentY = 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...primaryColor);
  doc.text(company?.company_name || 'PO MASTER TEXTILES', margin, currentY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  currentY += 5;

  if (company?.address) {
    const addressLines = doc.splitTextToSize(company.address, 98);
    doc.text(addressLines, margin, currentY);
    currentY += addressLines.length * 3.8;
  }

  const phoneEmail = [
    company?.phone ? `Ph: ${company.phone}` : '',
    company?.email ? `Email: ${company.email}` : ''
  ].filter(Boolean).join('  |  ');

  if (phoneEmail) {
    doc.text(phoneEmail, margin, currentY);
    currentY += 3.8;
  }

  if (company?.gst_number) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...accentColor);
    doc.text(`GSTIN: ${company.gst_number}`, margin, currentY);
    doc.setFont('helvetica', 'normal');
    currentY += 4;
  }

  const rightColX = pageWidth - margin;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...accentColor);
  doc.text('PURCHASE ORDER', rightColX, 14, { align: 'right' });

  doc.setFontSize(11);
  doc.setTextColor(...primaryColor);
  doc.text(po.po_number || 'PO-DRAFT', rightColX, 20, { align: 'right' });

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);

  const orderDate = po.order_date_millis
    ? new Date(Number(po.order_date_millis)).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      })
    : 'N/A';

  doc.text(`Date: ${orderDate}`, rightColX, 25.5, { align: 'right' });

  const status = (po.status || 'DRAFT').toUpperCase();
  const statusWidth = 24;
  const statusX = rightColX - statusWidth;
  doc.setFillColor(...lightBg);
  doc.setDrawColor(...borderColor);
  doc.roundedRect(statusX, 29, statusWidth, 5.5, 1, 1, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(status, statusX + statusWidth / 2, 32.8, { align: 'center' });

  currentY = Math.max(currentY + 2, 39);
  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.4);
  doc.line(margin, currentY, pageWidth - margin, currentY);

  // --- VENDOR & DELIVERY BOXES ---
  currentY += 4;
  const boxHeight = 31;
  const boxWidth = (contentWidth - 6) / 2;

  doc.setFillColor(...lightBg);
  doc.setDrawColor(...borderColor);
  doc.roundedRect(margin, currentY, boxWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...accentColor);
  doc.text('VENDOR / SUPPLIER', margin + 4, currentY + 5);

  doc.setFontSize(10);
  doc.setTextColor(...primaryColor);
  doc.text(supplier?.name || po.supplier_name || 'Vendor', margin + 4, currentY + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);

  let vendorY = currentY + 14.5;
  if (supplier?.contact_person) {
    doc.text(`Attn: ${supplier.contact_person}`, margin + 4, vendorY);
    vendorY += 3.8;
  }
  const supContact = [supplier?.phone, supplier?.email].filter(Boolean).join(' | ');
  if (supContact) {
    doc.text(supContact, margin + 4, vendorY);
    vendorY += 3.8;
  }
  if (supplier?.gst_number) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(`GSTIN: ${supplier.gst_number}`, margin + 4, vendorY);
    doc.setFont('helvetica', 'normal');
  }

  const shipBoxX = margin + boxWidth + 6;
  doc.setFillColor(...lightBg);
  doc.setDrawColor(...borderColor);
  doc.roundedRect(shipBoxX, currentY, boxWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...accentColor);
  doc.text('DELIVERY LOCATION', shipBoxX + 4, currentY + 5);

  doc.setFontSize(9.5);
  doc.setTextColor(...primaryColor);
  doc.text(HEAD_OFFICE_NAME, shipBoxX + 4, currentY + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  const addrLines = doc.splitTextToSize(HEAD_OFFICE_ADDRESS, boxWidth - 8);
  doc.text(addrLines, shipBoxX + 4, currentY + 14.5);

  let shipMetaY = currentY + 14.5 + addrLines.length * 3.4 + 1;
  doc.setTextColor(100, 116, 139);
  if (po.created_by) {
    doc.text(`Created By: ${po.created_by}`, shipBoxX + 4, shipMetaY);
    shipMetaY += 3.5;
  }
  doc.text('Order Type: Approximate PO', shipBoxX + 4, shipMetaY);

  currentY += boxHeight + 5;

  // --- ONE CARD PER PRODUCT: WHATSAPP-STYLE GROUPED PHOTO COLLAGE + FULL DETAILS BELOW (NO SPLIT QTY) ---
  const cachedHierarchy = getCachedStoreHierarchy();
  const baseItemsList = po.items || [];

  baseItemsList.forEach((item, index) => {
    const qty = Number(item.quantity_ordered) || 0;
    const unitPrice = Number(item.unit_price) || 0;
    const total = qty * unitPrice;
    const colour = (item.c4_colour || '').trim();
    const setOption = (item.c1_brand || '').trim();
    const imgs = (itemPhotoGroups && itemPhotoGroups[index]) || [];
    const hasImg = imgs.length > 0;
    const isLastRow = index === baseItemsList.length - 1;

    if (index > 0) {
      doc.addPage();
      // Top Accent Bar on continuation page
      doc.setFillColor(...accentColor);
      doc.rect(0, 0, pageWidth, 4, 'F');

      // Compact page header showing PO# & item counter
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...primaryColor);
      doc.text(`${po.po_number || 'PO'}  •  ${supplier?.name || po.supplier_name || 'Vendor'}`, margin, 11);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...accentColor);
      doc.text(`Item ${index + 1} of ${baseItemsList.length}`, pageWidth - margin, 11, { align: 'right' });

      doc.setDrawColor(...borderColor);
      doc.setLineWidth(0.35);
      doc.line(margin, 13.5, pageWidth - margin, 13.5);
      currentY = 17;
    }

    const headerH = 10;
    const detailsH = 34;
    const summaryReserve = isLastRow ? 60 : 0;
    const availableHeight = pageHeight - 12 - summaryReserve - currentY;
    const minCardHeight = headerH + (hasImg ? 85 : 0) + detailsH + 4;
    const cardHeight = hasImg ? Math.max(minCardHeight, availableHeight) : headerH + detailsH + 6;
    const photoAreaH = hasImg ? Math.max(70, cardHeight - headerH - detailsH - 4) : 0;

    const designLabel = getDesignLabel(item);
    const deptDiv = [
      item.department && item.department.toLowerCase() !== 'general' ? item.department : '',
      item.division || ''
    ].filter(Boolean).join(' • ');
    const photoTag = imgs.length > 1 ? `  [${imgs.length} designs]` : '';

    // Card outer container
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...borderColor);
    doc.setLineWidth(0.4);
    doc.roundedRect(margin, currentY, contentWidth, cardHeight, 2.5, 2.5, 'FD');

    // Card top header strip
    doc.setFillColor(...lightBg);
    doc.roundedRect(margin, currentY, contentWidth, headerH, 2.5, 2.5, 'F');
    doc.rect(margin, currentY + headerH - 2, contentWidth, 2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...primaryColor);
    const titleLeft = `#${index + 1}  ${designLabel}${deptDiv ? `  (${deptDiv})` : ''}${photoTag}`;
    doc.text(titleLeft, margin + 4, currentY + 6.8);

    doc.setTextColor(...accentColor);
    doc.text(
      `Rs. ${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      pageWidth - margin - 4,
      currentY + 6.8,
      { align: 'right' }
    );

    let innerY = currentY + headerH + 2;

    // WhatsApp-style grouped photos collage
    if (hasImg) {
      const boxW = contentWidth - 10;
      const boxH = photoAreaH - 3;
      const boxX = margin + 5;
      drawPhotoCollageInBox(doc, imgs, boxX, innerY, boxW, boxH);
      innerY += photoAreaH;
    }

    // Details directly BELOW the grouped pics (large crisp mobile-readable grid with line wrapping)
    const colW = (contentWidth - 8) / 3;
    const x1 = margin + 4;
    const x2 = margin + 4 + colW;
    const x3 = margin + 4 + colW * 2;

    const drawField = (label: string, value: string, x: number, y: number, boldAccent = false) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(label.toUpperCase(), x, y);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      if (boldAccent) {
        doc.setTextColor(...accentColor);
      } else {
        doc.setTextColor(...primaryColor);
      }
      const wrapped = doc.splitTextToSize(value || '—', colW - 4);
      doc.text(wrapped.slice(0, 2), x, y + 4.8);
    };

    // Row 1 below pics: Size | Colour | Set
    drawField('Size', item.c2_size || '—', x1, innerY + 4.5);
    drawField('Colour', colour || '—', x2, innerY + 4.5);
    drawField('Set', setOption || '—', x3, innerY + 4.5);

    // Row 2 below pics: Qty / MTR | Rate | Approx. Total
    const rowIsTextile = isTextileDepartment(
      item.department || po.department,
      item.division || po.division,
      cachedHierarchy
    );
    drawField(
      rowIsTextile ? 'MTR' : 'Quantity',
      `${formatQtyValue(qty)} ${rowIsTextile ? 'mtr' : 'pcs'}${imgs.length > 1 ? ` (${imgs.length} designs)` : ''}`,
      x1,
      innerY + 19.5
    );
    drawField(
      'Rate',
      `Rs. ${unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      x2,
      innerY + 19.5
    );
    drawField(
      'Approx. Total',
      `Rs. ${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      x3,
      innerY + 19.5,
      true
    );

    currentY += cardHeight + 4;
  });

  if (baseItemsList.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No items added to this PO', margin, currentY + 6);
    currentY += 14;
  }

  // --- SUMMARY & TOTALS SECTION ---
  let summaryY = currentY + 4;
  if (summaryY + 42 > pageHeight - margin) {
    doc.addPage();
    summaryY = 16;
  }

  const summaryBoxWidth = 80;
  const summaryX = pageWidth - margin - summaryBoxWidth;
  const notesWidth = summaryX - margin - 6;

  if (po.notes || company?.terms_and_conditions) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...primaryColor);
    doc.text('TERMS & INSTRUCTIONS:', margin, summaryY + 3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);

    let noteText = po.notes ? `Note: ${po.notes}\n` : '';
    if (company?.terms_and_conditions) {
      noteText += company.terms_and_conditions;
    }

    const noteLines = doc.splitTextToSize(noteText.trim(), notesWidth);
    doc.text(noteLines, margin, summaryY + 7.5);
  }

  doc.setFillColor(...lightBg);
  doc.setDrawColor(...borderColor);
  doc.roundedRect(summaryX, summaryY, summaryBoxWidth, 24, 2, 2, 'FD');

  const baseItems = po.items || [];
  const grandTotal =
    baseItems.length > 0
      ? baseItems.reduce(
          (sum, it) => sum + (Number(it.quantity_ordered) || 0) * (Number(it.unit_price) || 0),
          0
        )
      : Number(po.subtotal || po.total_amount || 0);
  const totalQty = baseItems.reduce((sum, item) => sum + (Number(item.quantity_ordered) || 0), 0);
  const allItemsTextile =
    baseItems.length > 0
      ? baseItems.every((it) =>
          isTextileDepartment(
            it.department || po.department,
            it.division || po.division,
            cachedHierarchy
          )
        )
      : isTextileDepartment(po.department, po.division, cachedHierarchy);

  let rowY = summaryY + 7;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(allItemsTextile ? 'Total MTR:' : 'Total Quantity:', summaryX + 4, rowY);
  doc.text(
    `${formatQtyValue(totalQty)} ${allItemsTextile ? 'mtr' : 'pcs'}`,
    summaryX + summaryBoxWidth - 4,
    rowY,
    { align: 'right' }
  );

  rowY += 4.5;
  doc.setDrawColor(...borderColor);
  doc.line(summaryX + 4, rowY, summaryX + summaryBoxWidth - 4, rowY);

  rowY += 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...accentColor);
  doc.text('Approx. Total:', summaryX + 4, rowY);
  doc.text(
    `Rs. ${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    summaryX + summaryBoxWidth - 4,
    rowY,
    { align: 'right' }
  );

  // --- SIGNATORY & FOOTER SECTION ---
  const footerY = Math.max(summaryY + 28, pageHeight - 30);

  if (company?.bank_name && company?.account_number) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Bank: ${company.bank_name}  |  A/C: ${company.account_number}  |  IFSC: ${company.ifsc_code || 'N/A'}`,
      margin,
      footerY + 12
    );
  }

  const signX = pageWidth - margin - 50;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`For ${company?.company_name || 'PO Master'}`, signX, footerY + 4);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(signX, footerY + 15, signX + 50, footerY + 15);

  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Authorized Signatory', signX + 10, footerY + 19);

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Generated via POPT Purchase Order Master | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 6,
      { align: 'center' }
    );
  }

  return doc;
}

async function loadItemPhotoGroups(po: PurchaseOrder): Promise<string[][]> {
  const items = po.items || [];
  return Promise.all(
    items.map(async (item) => {
      const urls = parsePhotoList(
        item.photo_uri || (items.length === 1 ? po.photo_uri : null)
      );
      const loaded = await Promise.all(urls.map((u) => loadImageAsBase64(u)));
      return loaded.filter((img): img is string => !!img);
    })
  );
}

export async function downloadPurchaseOrderPDF(
  po: PurchaseOrder,
  supplier?: Supplier,
  company?: CompanyProfile | null
): Promise<void> {
  const itemPhotoGroups = await loadItemPhotoGroups(po);
  const doc = generatePurchaseOrderPDF(po, supplier, company, itemPhotoGroups);
  const safePoNumber = (po.po_number || 'purchase_order').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `${safePoNumber}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] || '';
    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache
    });
    try {
      await Share.share({
        title: `Purchase Order ${po.po_number || ''}`.trim(),
        files: [writeResult.uri],
        dialogTitle: 'Save or Share Purchase Order PDF'
      });
    } catch (shareErr: any) {
      const msg = String(shareErr?.message || shareErr || '').toLowerCase();
      if (!msg.includes('cancel') && !msg.includes('abort')) {
        throw shareErr;
      }
    }
    return;
  }

  doc.save(filename);
}

export async function getPurchaseOrderPDFBlob(
  po: PurchaseOrder,
  supplier?: Supplier,
  company?: CompanyProfile | null
): Promise<Blob> {
  const itemPhotoGroups = await loadItemPhotoGroups(po);
  const doc = generatePurchaseOrderPDF(po, supplier, company, itemPhotoGroups);
  return doc.output('blob');
}
