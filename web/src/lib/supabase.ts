import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/**
 * Hashes a password with SHA-256 using the Web Crypto API.
 */
export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes and compresses an image File via an offscreen canvas (maxWidth = 800px, JPEG quality = 0.7).
 * Reduces typical 3MB-10MB mobile photos to ~30KB-80KB before uploading to Storage or falling back to DB.
 */
async function optimizeImage(
  file: File,
  maxWidth = 800,
  quality = 0.7
): Promise<{ file: File; dataUrl: string }> {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (!file.type.startsWith('image/')) {
    return { file, dataUrl: rawDataUrl };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxWidth || height > maxWidth) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxWidth) / height);
            height = maxWidth;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ file, dataUrl: rawDataUrl });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve({ file, dataUrl });
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
            const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
            resolve({ file: compressedFile, dataUrl });
          },
          'image/jpeg',
          quality
        );
      } catch (canvasErr) {
        console.warn('Canvas optimization error, falling back to raw file:', canvasErr);
        resolve({ file, dataUrl: rawDataUrl });
      }
    };
    img.onerror = () => resolve({ file, dataUrl: rawDataUrl });
    img.src = rawDataUrl;
  });
}

/**
 * Optimizes an image File using an offscreen HTMLCanvasElement and returns a compact base64 Data URL.
 */
export async function fileToOptimizedDataUrl(file: File, maxWidth = 800, quality = 0.7): Promise<string> {
  const { dataUrl } = await optimizeImage(file, maxWidth, quality);
  return dataUrl;
}

/**
 * Compresses images client-side, then uploads to Supabase Storage (`po-attachments` bucket).
 * If storage upload fails (bucket missing, RLS policy 403, network offline, etc.),
 * it automatically falls back to the already-optimized base64 Data URL.
 */
export async function uploadPoAttachment(file: File, prefix: string = 'po'): Promise<string | null> {
  let optimized: { file: File; dataUrl: string } | null = null;
  try {
    optimized = await optimizeImage(file);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return optimized.dataUrl;
    }
    const uploadFile = optimized.file;
    const fileExt = uploadFile.name.split('.').pop() || 'jpg';
    const fileName = `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
    const filePath = `uploads/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from('po-attachments')
      .upload(filePath, uploadFile, {
        cacheControl: '3600',
        contentType: uploadFile.type || 'image/jpeg',
        upsert: false
      });

    if (uploadError) {
      console.warn('Supabase storage upload failed or not configured, using optimized base64 data URL fallback:', uploadError.message);
      return optimized.dataUrl;
    }

    const { data } = supabase.storage
      .from('po-attachments')
      .getPublicUrl(filePath);

    if (data?.publicUrl) {
      return data.publicUrl;
    }

    return optimized.dataUrl;
  } catch (err) {
    console.warn('Error during storage upload, falling back to optimized base64 data URL:', err);
    if (optimized?.dataUrl) {
      return optimized.dataUrl;
    }
    try {
      return await fileToOptimizedDataUrl(file);
    } catch (fallbackErr) {
      console.error('Failed to generate base64 fallback:', fallbackErr);
      return null;
    }
  }
}

/**
 * Deletes uploaded images from the `po-attachments` Storage bucket when a PO is deleted
 * so orphaned dress photos do not accumulate and waste storage quota.
 */
export async function deletePoAttachmentsFromStorage(
  urls: Array<string | null | undefined>
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const bucketMarker = '/storage/v1/object/public/po-attachments/';
  const objectPaths = Array.from(
    new Set(
      urls
        .filter((u): u is string => typeof u === 'string' && u.includes(bucketMarker))
        .map((u) => {
          const after = u.split(bucketMarker)[1] || '';
          return decodeURIComponent(after.split('?')[0]).trim();
        })
        .filter(Boolean)
    )
  );

  if (objectPaths.length === 0) return;

  try {
    await supabase.storage.from('po-attachments').remove(objectPaths);
  } catch (err) {
    console.warn('Failed to clean up PO storage attachments:', err);
  }
}
