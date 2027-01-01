import { Capacitor, registerPlugin } from '@capacitor/core';

export interface VoiceAvailabilityInfo {
  supported: boolean;
  isNativeAndroid: boolean;
  onDeviceAvailable: boolean;
  online: boolean;
  permissionGranted?: boolean;
  permissionState?: 'granted' | 'prompt' | 'denied' | 'unknown';
}

export interface VoiceCaptureResult {
  matches: string[];
  transcript: string;
  engine: 'android_on_device' | 'android_offline_intent' | 'android_speech' | 'web_speech';
}

export interface VoiceCaptureError {
  code: string;
  message: string;
  canOpenSettings?: boolean;
}

interface NativeOfflineVoicePlugin {
  isAvailable(): Promise<{
    available: boolean;
    recognitionAvailable: boolean;
    onDeviceAvailable: boolean;
    permissionGranted: boolean;
    online: boolean;
  }>;
  startListening(options?: {
    language?: string;
    preferOffline?: boolean;
    maxResults?: number;
  }): Promise<{
    matches: string[];
    engine?: string;
  }>;
  stopListening(): Promise<void>;
  cancelListening(): Promise<void>;
  openVoiceSettings(): Promise<void>;
  addListener(
    eventName: 'partialResults',
    listenerFunc: (data: { matches: string[] }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'listeningState',
    listenerFunc: (data: { status: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const OfflineVoiceNative = registerPlugin<NativeOfflineVoicePlugin>('OfflineVoice');

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      length: number;
      [altIndex: number]: {
        transcript: string;
        confidence: number;
      };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type BrowserSpeechCtor = new () => BrowserSpeechRecognition;

function getWebSpeechCtor(): BrowserSpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechCtor;
    webkitSpeechRecognition?: BrowserSpeechCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

let activeWebRecognition: BrowserSpeechRecognition | null = null;
let activeNativeSession = false;
let webMicGrantedInSession = false;

export async function checkVoiceSupport(): Promise<VoiceAvailabilityInfo> {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const info = await OfflineVoiceNative.isAvailable();
      return {
        supported: Boolean(info.available),
        isNativeAndroid: true,
        onDeviceAvailable: Boolean(info.onDeviceAvailable),
        online: Boolean(info.online),
        permissionGranted: Boolean(info.permissionGranted),
      };
    } catch {
      // Fallback to Web Speech check if native plugin check unexpectedly fails
    }
  }

  const webSupported = Boolean(getWebSpeechCtor());
  let permissionState: VoiceAvailabilityInfo['permissionState'] = 'unknown';
  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (
        status.state === 'granted' ||
        status.state === 'prompt' ||
        status.state === 'denied'
      ) {
        permissionState = status.state;
        if (status.state === 'granted') {
          webMicGrantedInSession = true;
        }
      }
    } catch {
      // Some browsers (e.g. Safari/Firefox) do not support permissions.query('microphone')
    }
  }
  return {
    supported: webSupported,
    isNativeAndroid: false,
    onDeviceAvailable: false,
    online,
    permissionGranted: permissionState === 'granted',
    permissionState,
  };
}

/**
 * Trigger the browser's native microphone permission dialog directly inside a user gesture
 * and immediately release the audio stream so SpeechRecognition can bind cleanly.
 */
export async function requestMicrophonePermission(): Promise<
  'granted' | 'denied' | 'no_device' | 'unsupported'
> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    const info = await checkVoiceSupport();
    return info.permissionGranted ? 'granted' : 'denied';
  }
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
    return getWebSpeechCtor() ? 'granted' : 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    webMicGrantedInSession = true;
    return 'granted';
  } catch (rawErr: unknown) {
    const errName = (rawErr as { name?: string })?.name || '';
    if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
      return 'no_device';
    }
    return 'denied';
  }
}

export async function openAndroidVoiceSettings(): Promise<boolean> {
  if (!(Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android')) {
    return false;
  }
  try {
    await OfflineVoiceNative.openVoiceSettings();
    return true;
  } catch {
    return false;
  }
}

export async function stopActiveVoiceCapture(): Promise<void> {
  if (activeNativeSession) {
    activeNativeSession = false;
    try {
      await OfflineVoiceNative.stopListening();
    } catch {
      // Ignore stop error
    }
  }
  if (activeWebRecognition) {
    try {
      activeWebRecognition.stop();
    } catch {
      // Ignore stop error
    }
  }
}

export async function cancelActiveVoiceCapture(): Promise<void> {
  if (activeNativeSession) {
    activeNativeSession = false;
    try {
      await OfflineVoiceNative.cancelListening();
    } catch {
      // Ignore cancel error
    }
  }
  if (activeWebRecognition) {
    const rec = activeWebRecognition;
    activeWebRecognition = null;
    try {
      rec.abort();
    } catch {
      // Ignore abort error
    }
  }
}

export async function captureVoiceCommand(options?: {
  language?: string;
  preferOffline?: boolean;
  onPartial?: (transcript: string) => void;
  onStateChange?: (status: 'listening' | 'processing' | 'idle') => void;
}): Promise<VoiceCaptureResult> {
  const language = options?.language || 'en-IN';
  const preferOffline = options?.preferOffline ?? true;

  // Prefer native Capacitor OfflineVoice plugin on Android (supports true on-device/offline speech)
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await cancelActiveVoiceCapture();

    let partialHandle: { remove: () => Promise<void> } | null = null;
    let stateHandle: { remove: () => Promise<void> } | null = null;

    try {
      partialHandle = await OfflineVoiceNative.addListener('partialResults', (data) => {
        const first = data?.matches?.[0];
        if (first && options?.onPartial) {
          options.onPartial(first);
        }
      });
      stateHandle = await OfflineVoiceNative.addListener('listeningState', (data) => {
        if (!options?.onStateChange) return;
        if (data?.status === 'started' || data?.status === 'speaking') {
          options.onStateChange('listening');
        } else if (data?.status === 'processing') {
          options.onStateChange('processing');
        } else if (data?.status === 'stopped') {
          options.onStateChange('idle');
        }
      });

      activeNativeSession = true;
      options?.onStateChange?.('listening');

      const result = await OfflineVoiceNative.startListening({
        language,
        preferOffline,
        maxResults: 5,
      });

      const matches = (result?.matches || []).map((m) => m.trim()).filter(Boolean);
      if (matches.length === 0) {
        const err: VoiceCaptureError = {
          code: 'NO_MATCH',
          message: 'No speech detected. Tap the mic and speak clearly.',
        };
        throw err;
      }

      const rawEngine = result?.engine;
      const engine: VoiceCaptureResult['engine'] =
        rawEngine === 'android_on_device'
          ? 'android_on_device'
          : rawEngine === 'android_offline_intent'
            ? 'android_offline_intent'
            : 'android_speech';

      return {
        matches,
        transcript: matches[0],
        engine,
      };
    } catch (rawErr: unknown) {
      const capErr = rawErr as { code?: string; message?: string };
      const code = String(capErr?.code || 'VOICE_ERROR');
      const err: VoiceCaptureError = {
        code,
        message: capErr?.message || 'Voice capture failed. Please try again.',
        canOpenSettings: code === 'OFFLINE_PACK_MISSING',
      };
      throw err;
    } finally {
      activeNativeSession = false;
      options?.onStateChange?.('idle');
      await partialHandle?.remove().catch(() => {});
      await stateHandle?.remove().catch(() => {});
    }
  }

  // Browser / PWA fallback: Web Speech API
  const SpeechCtor = getWebSpeechCtor();
  if (!SpeechCtor) {
    const err: VoiceCaptureError = {
      code: 'UNSUPPORTED',
      message:
        'Voice input is not supported in this browser. Use Chrome/Edge or the POPT Android App.',
    };
    throw err;
  }

  // Stop any prior browser recognizer synchronously without breaking user gesture activation
  if (activeWebRecognition) {
    const prevRec = activeWebRecognition;
    activeWebRecognition = null;
    try {
      prevRec.abort();
    } catch {
      // Ignore abort error
    }
  }

  // Prompt the user for microphone permission cleanly via getUserMedia only if not already granted
  if (
    !webMicGrantedInSession &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  ) {
    let alreadyGranted = false;
    if (navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (perm.state === 'granted') {
          webMicGrantedInSession = true;
          alreadyGranted = true;
        }
      } catch {
        // Permissions API unsupported; fall through to getUserMedia
      }
    }
    if (!alreadyGranted) {
      const permResult = await requestMicrophonePermission();
      if (permResult === 'no_device') {
        const err: VoiceCaptureError = {
          code: 'NO_MICROPHONE',
          message: 'No microphone was detected on this device.',
        };
        throw err;
      }
      if (permResult === 'denied') {
        const err: VoiceCaptureError = {
          code: 'PERMISSION_DENIED',
          message:
            'Microphone permission is blocked. Click the tune/lock icon next to the site URL, set Microphone to Allow, reload, and tap Allow when prompted.',
        };
        throw err;
      }
    }
  }

  return new Promise<VoiceCaptureResult>((resolve, reject) => {
    const recognition = new SpeechCtor();
    activeWebRecognition = recognition;
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;

    let settled = false;
    let latestTranscript = '';
    const finalMatches: string[] = [];

    const finishError = (err: VoiceCaptureError) => {
      if (settled) return;
      settled = true;
      if (activeWebRecognition === recognition) {
        activeWebRecognition = null;
      }
      options?.onStateChange?.('idle');
      reject(err);
    };

    const finishSuccess = (matches: string[]) => {
      if (settled) return;
      settled = true;
      if (activeWebRecognition === recognition) {
        activeWebRecognition = null;
      }
      options?.onStateChange?.('idle');
      resolve({
        matches,
        transcript: matches[0],
        engine: 'web_speech',
      });
    };

    recognition.onstart = () => {
      options?.onStateChange?.('listening');
    };

    recognition.onresult = (event) => {
      const collected: string[] = [];
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res || res.length === 0) continue;
        const top = (res[0]?.transcript || '').trim();
        if (top) {
          latestTranscript = top;
          options?.onPartial?.(top);
        }
        if (res.isFinal) {
          for (let j = 0; j < res.length; j += 1) {
            const alt = (res[j]?.transcript || '').trim();
            if (alt && !collected.includes(alt)) {
              collected.push(alt);
            }
          }
        }
      }
      if (collected.length > 0) {
        finalMatches.splice(0, finalMatches.length, ...collected);
        finishSuccess(collected);
      }
    };

    recognition.onerror = (event) => {
      const errCode = event?.error || 'error';
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      if (errCode === 'aborted') {
        finishError({ code: 'CANCELLED', message: 'Voice listening cancelled.' });
        return;
      }
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        finishError({
          code: 'PERMISSION_DENIED',
          message:
            'Microphone permission is blocked. Click the lock/tune icon next to the URL, set Microphone to Allow, and try again.',
        });
        return;
      }
      if (errCode === 'network') {
        finishError({
          code: 'NETWORK_REQUIRED',
          message: offline
            ? 'Browser speech needs internet when offline. Install the POPT Android APK with an offline speech pack for 100% offline voice commands.'
            : 'Speech service connection interrupted. Please try again.',
        });
        return;
      }
      if (errCode === 'no-speech') {
        finishError({
          code: 'NO_MATCH',
          message: 'No speech detected. Tap the mic and speak clearly.',
        });
        return;
      }
      finishError({
        code: errCode.toUpperCase(),
        message: `Voice recognition failed (${errCode}).`,
      });
    };

    recognition.onend = () => {
      if (settled) return;
      if (finalMatches.length > 0) {
        finishSuccess(finalMatches);
      } else if (latestTranscript) {
        finishSuccess([latestTranscript]);
      } else {
        finishError({
          code: 'NO_MATCH',
          message: 'No speech detected. Tap the mic and speak clearly.',
        });
      }
    };

    try {
      recognition.start();
    } catch (e: unknown) {
      finishError({
        code: 'START_FAILED',
        message: e instanceof Error ? e.message : 'Unable to start microphone.',
      });
    }
  });
}
