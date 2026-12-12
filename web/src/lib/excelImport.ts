import type { Supplier } from '../types';

export interface ParsedSupplierImportRow {
  rowNumber: number;
  code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  gst_number: string;
  payment_terms: string;
  category: string;
  error?: string;
}

export interface SupplierImportPreview {
  validRows: ParsedSupplierImportRow[];
  invalidRows: ParsedSupplierImportRow[];
  duplicateInFileCount: number;
  matchedExistingCount: number;
}

interface ZipEntryRecord {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress .xlsx files. Please export as .csv and import.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function extractXlsxXmlEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Check for legacy binary .xls (OLE2 compound file)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error('Legacy .xls format is not supported. Please save the workbook as .xlsx or .csv in Excel.');
  }

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (readUint32LE(view, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid .xlsx file (could not find workbook directory).');
  }

  const centralDirSize = readUint32LE(view, eocdOffset + 12);
  const centralDirOffset = readUint32LE(view, eocdOffset + 16);
  const decoder = new TextDecoder('utf-8');
  const records: ZipEntryRecord[] = [];

  let cursor = centralDirOffset;
  const centralEnd = centralDirOffset + centralDirSize;
  while (cursor + 46 <= centralEnd && cursor + 46 <= bytes.length) {
    if (readUint32LE(view, cursor) !== 0x02014b50) break;
    const compressionMethod = readUint16LE(view, cursor + 10);
    const compressedSize = readUint32LE(view, cursor + 20);
    const fileNameLen = readUint16LE(view, cursor + 28);
    const extraLen = readUint16LE(view, cursor + 30);
    const commentLen = readUint16LE(view, cursor + 32);
    const localHeaderOffset = readUint32LE(view, cursor + 42);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + fileNameLen));
    records.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  const xmlMap = new Map<string, string>();
  for (const rec of records) {
    const needed =
      rec.name === 'xl/sharedStrings.xml' ||
      rec.name === 'xl/workbook.xml' ||
      rec.name === 'xl/_rels/workbook.xml.rels' ||
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(rec.name);
    if (!needed) continue;

    const lh = rec.localHeaderOffset;
    if (lh + 30 > bytes.length || readUint32LE(view, lh) !== 0x04034b50) continue;
    const lhNameLen = readUint16LE(view, lh + 26);
    const lhExtraLen = readUint16LE(view, lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + rec.compressedSize);

    let inflated: Uint8Array;
    if (rec.compressionMethod === 0) {
      inflated = rawSlice;
    } else if (rec.compressionMethod === 8) {
      inflated = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }
    xmlMap.set(rec.name, decoder.decode(inflated));
  }

  return xmlMap;
}

function columnLettersToIndex(colRef: string): number {
  let idx = 0;
  for (let i = 0; i < colRef.length; i++) {
    const code = colRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    }
  }
  return Math.max(0, idx - 1);
}

function parseSharedStrings(xmlText?: string): string[] {
  if (!xmlText) return [];
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const items = Array.from(doc.getElementsByTagName('si'));
  return items.map((si) => {
    const tNodes = Array.from(si.getElementsByTagName('t'));
    return tNodes.map((n) => n.textContent || '').join('');
  });
}

function parseWorksheetRows(sheetXml: string, sharedStrings: string[]): string[][] {
  const doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const rowElements = Array.from(doc.getElementsByTagName('row'));
  const rows: string[][] = [];

  for (const rowEl of rowElements) {
    const rowValues: string[] = [];
    const cells = Array.from(rowEl.getElementsByTagName('c'));
    let fallbackCol = 0;

    for (const cell of cells) {
      const ref = cell.getAttribute('r') || '';
      const colMatch = ref.match(/^[A-Z]+/i);
      const colIdx = colMatch ? columnLettersToIndex(colMatch[0].toUpperCase()) : fallbackCol;
      fallbackCol = colIdx + 1;

      const cellType = cell.getAttribute('t') || '';
      let val = '';
      if (cellType === 'inlineStr') {
        const tNodes = Array.from(cell.getElementsByTagName('t'));
        val = tNodes.map((n) => n.textContent || '').join('');
      } else {
        const vNode = cell.getElementsByTagName('v')[0];
        const rawV = vNode?.textContent || '';
        if (cellType === 's') {
          const sIdx = parseInt(rawV, 10);
          val = !isNaN(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : '';
        } else {
          val = rawV;
        }
      }

      while (rowValues.length < colIdx) rowValues.push('');
      rowValues[colIdx] = val.trim();
    }

    if (rowValues.some((v) => v !== '')) {
      rows.push(rowValues);
    }
  }

  return rows;
}

function parseDelimitedText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount >= semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c !== '')) {
    rows.push(currentRow);
  }
  return rows;
}

function normalizeHeaderKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

type SupplierColKey =
  | 'name'
  | 'code'
  | 'contact_person'
  | 'phone'
  | 'email'
  | 'address'
  | 'gst_number'
  | 'payment_terms'
  | 'category';

function matchHeaderColumn(header: string): SupplierColKey | null {
  const k = normalizeHeaderKey(header);
  if (!k) return null;

  if (
    ['suppliername', 'vendorname', 'name', 'supplier', 'vendor', 'partyname', 'party', 'companyname'].includes(k)
  ) {
    return 'name';
  }
  if (['code', 'suppliercode', 'vendorcode', 'partycode', 'id'].includes(k)) {
    return 'code';
  }
  if (['contactperson', 'contact', 'contactname', 'attn', 'person'].includes(k)) {
    return 'contact_person';
  }
  if (['phone', 'mobile', 'phonenumber', 'mobilenumber', 'contactnumber', 'whatsapp', 'tel', 'ph'].includes(k)) {
    return 'phone';
  }
  if (['email', 'emailid', 'mail'].includes(k)) {
    return 'email';
  }
  if (['address', 'location', 'city', 'place', 'area', 'town', 'state'].includes(k)) {
    return 'address';
  }
  if (['gst', 'gstin', 'gstnumber', 'gstno', 'taxid'].includes(k)) {
    return 'gst_number';
  }
  if (['paymentterms', 'terms', 'creditterms'].includes(k)) {
    return 'payment_terms';
  }
  if (['category', 'type', 'division'].includes(k)) {
    return 'category';
  }
  return null;
}

function makeAutoCode(name: string, seedIdx: number): string {
  const alpha = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'SUP';
  const suffix = String((Date.now() % 10000) + seedIdx).slice(-4).padStart(4, '0');
  return `SUP-${alpha}-${suffix}`;
}

export async function parseSuppliersSpreadsheet(
  file: File,
  existingSuppliers: Supplier[]
): Promise<SupplierImportPreview> {
  const lowerName = file.name.toLowerCase();
  let grid: string[][] = [];

  if (lowerName.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    const xmlMap = await extractXlsxXmlEntries(buffer);
    const sharedStrings = parseSharedStrings(xmlMap.get('xl/sharedStrings.xml'));
    const sheetKey =
      xmlMap.has('xl/worksheets/sheet1.xml')
        ? 'xl/worksheets/sheet1.xml'
        : Array.from(xmlMap.keys()).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
    if (!sheetKey) {
      throw new Error('No readable worksheet found inside this .xlsx workbook.');
    }
    grid = parseWorksheetRows(xmlMap.get(sheetKey)!, sharedStrings);
  } else if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
    const text = await file.text();
    grid = parseDelimitedText(text);
  } else if (lowerName.endsWith('.xls')) {
    throw new Error('Legacy .xls format is not supported. Please save the file as .xlsx or .csv in Excel.');
  } else {
    throw new Error('Unsupported file type. Please choose an Excel (.xlsx) or CSV (.csv) file.');
  }

  if (grid.length < 2) {
    throw new Error('Spreadsheet must include a header row and at least one supplier row.');
  }

  const headers = grid[0];
  const colMapping: Record<number, SupplierColKey> = {};
  headers.forEach((h, idx) => {
    const matched = matchHeaderColumn(h);
    if (matched && !Object.values(colMapping).includes(matched)) {
      colMapping[idx] = matched;
    }
  });

  if (!Object.values(colMapping).includes('name')) {
    throw new Error(
      'Could not find a "Supplier Name" or "Name" column in row 1. Download the sample template to see supported columns.'
    );
  }

  const existingByCode = new Set(existingSuppliers.map((s) => s.code.trim().toUpperCase()));
  const existingByName = new Set(existingSuppliers.map((s) => s.name.trim().toLowerCase()));
  const seenFileNames = new Set<string>();
  const seenFileCodes = new Set<string>();

  const validRows: ParsedSupplierImportRow[] = [];
  const invalidRows: ParsedSupplierImportRow[] = [];
  let duplicateInFileCount = 0;
  let matchedExistingCount = 0;

  for (let r = 1; r < grid.length; r++) {
    const rawRow = grid[r];
    if (!rawRow || rawRow.every((c) => !c.trim())) continue;

    const record: ParsedSupplierImportRow = {
      rowNumber: r + 1,
      code: '',
      name: '',
      contact_person: '',
      phone: '',
      email: '',
      address: '',
      gst_number: '',
      payment_terms: '',
      category: 'Readymade',
    };

    Object.entries(colMapping).forEach(([idxStr, field]) => {
      const val = (rawRow[Number(idxStr)] || '').trim();
      if (val) {
        record[field] = val;
      }
    });

    if (!record.name) {
      invalidRows.push({ ...record, error: 'Missing Supplier Name' });
      continue;
    }

    const nameKey = record.name.toLowerCase();
    if (!record.code) {
      let generated = makeAutoCode(record.name, r);
      while (seenFileCodes.has(generated) || existingByCode.has(generated)) {
        generated = makeAutoCode(record.name, r + Math.floor(Math.random() * 900 + 100));
      }
      record.code = generated;
    } else {
      record.code = record.code.toUpperCase();
    }

    if (seenFileNames.has(nameKey) || seenFileCodes.has(record.code)) {
      duplicateInFileCount++;
      invalidRows.push({ ...record, error: 'Duplicate row inside spreadsheet' });
      continue;
    }

    seenFileNames.add(nameKey);
    seenFileCodes.add(record.code);

    if (existingByCode.has(record.code) || existingByName.has(nameKey)) {
      matchedExistingCount++;
    }

    validRows.push(record);
  }

  return {
    validRows,
    invalidRows,
    duplicateInFileCount,
    matchedExistingCount,
  };
}

export function downloadSupplierImportTemplate(): void {
  const headers = [
    'Supplier Name',
    'Code',
    'Contact Person',
    'Phone',
    'Email',
    'Address / City',
    'GSTIN',
  ];
  const sample = [
    'Sri Lakshmi Silks',
    'SUP-SLS-001',
    'Ramesh Kumar',
    '9876543210',
    'orders@lakshmisilks.in',
    'Surat',
    '24AAECS1234F1Z5',
  ];
  const csv = `${headers.join(',')}\n${sample.map((v) => `"${v}"`).join(',')}\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Supplier_Import_Template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
