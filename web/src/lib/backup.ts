import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { supabase } from './supabase';

const BACKUP_TABLES = [
  'company_profile',
  'locations',
  'suppliers',
  'inventory',
  'purchase_orders',
  'po_items',
  'po_tax_breakdowns',
  'category_tax_rules',
  'store_hierarchy'
] as const;

export interface BackupResult {
  filename: string;
  compressed: boolean;
  rawBytes: number;
  finalBytes: number;
  tableCounts: Record<string, number>;
}

async function gzipBytes(input: Uint8Array): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: input, compressed: false };
  }
  const stream = new Blob([input as unknown as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return { bytes: new Uint8Array(buffer), compressed: true };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Exports all core ERP tables from Supabase as a gzip-compressed JSON backup
 * (`popt-backup-YYYY-MM-DD.json.gz`, or `.json` if CompressionStream is unavailable).
 */
export async function exportCompressedDatabaseBackup(): Promise<BackupResult> {
  const tableData: Record<string, unknown[]> = {};
  const tableCounts: Record<string, number> = {};

  const results = await Promise.all(
    BACKUP_TABLES.map(async (table) => {
      const { data, error } = await supabase.from(table).select('*');
      if (error) {
        throw new Error(`Failed to export ${table}: ${error.message}`);
      }
      return { table, rows: data ?? [] };
    })
  );

  for (const { table, rows } of results) {
    tableData[table] = rows;
    tableCounts[table] = rows.length;
  }

  const payload = {
    exported_at: new Date().toISOString(),
    app: 'POPT-Master',
    schema_version: 1,
    table_counts: tableCounts,
    data: tableData
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const { bytes, compressed } = await gzipBytes(jsonBytes);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `popt-backup-${dateStamp}.${compressed ? 'json.gz' : 'json'}`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = uint8ToBase64(bytes);
    const saved = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache
    });
    await Share.share({
      title: 'POPT Master Database Backup',
      text: `Compressed database backup (${dateStamp})`,
      url: saved.uri,
      dialogTitle: 'Save or Share Database Backup'
    });
  } else {
    const blob = new Blob([bytes as unknown as BlobPart], {
      type: compressed ? 'application/gzip' : 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return {
    filename,
    compressed,
    rawBytes: jsonBytes.byteLength,
    finalBytes: bytes.byteLength,
    tableCounts
  };
}
