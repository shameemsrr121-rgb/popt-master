export const APP_VERSION = '3.2.2';
export const APP_VERSION_CODE = 14;

export const DEFAULT_APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_DOWNLOAD_URL || '/POPT-Master.apk';

export const VERSION_MANIFEST_URL = 'https://popt-master.vercel.app/version.json';

export interface RemoteVersionInfo {
  version: string;
  versionCode: number;
  apkUrl?: string;
}

export async function checkForNewerAppVersion(): Promise<RemoteVersionInfo | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const res = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RemoteVersionInfo>;
    if (
      typeof data.versionCode === 'number' &&
      typeof data.version === 'string' &&
      data.versionCode > APP_VERSION_CODE
    ) {
      return {
        version: data.version,
        versionCode: data.versionCode,
        apkUrl: data.apkUrl || DEFAULT_APK_DOWNLOAD_URL,
      };
    }
    return null;
  } catch {
    return null;
  }
}
