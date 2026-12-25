import React, { useRef, useState, useEffect } from 'react';
import { Camera, X, RefreshCw, Check, AlertCircle, Image as ImageIcon, Plus } from 'lucide-react';

export interface CapturedPhotoEntry {
  file: File;
  previewUrl: string;
}

interface CameraCaptureDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onPhotoCaptured: (file: File, previewUrl: string) => void;
  onPhotosCaptured?: (photos: CapturedPhotoEntry[]) => void;
  allowMultiple?: boolean;
  title?: string;
}

function dataUrlToFile(dataUrl: string, namePrefix = 'camera'): File {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], `${namePrefix}_${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`, {
    type: mime
  });
}

export const CameraCaptureDialog: React.FC<CameraCaptureDialogProps> = ({
  isOpen,
  onClose,
  onPhotoCaptured,
  onPhotosCaptured,
  allowMultiple = false,
  title = 'Take Live Photo'
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileFallbackRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [batchPhotos, setBatchPhotos] = useState<CapturedPhotoEntry[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStartingStream, setIsStartingStream] = useState(false);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  // Check camera devices
  useEffect(() => {
    if (!isOpen) return;

    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then(devices => {
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        if (videoInputs.length > 1) {
          setHasMultipleCameras(true);
        }
      }).catch(() => {});
    }
  }, [isOpen]);

  // Start video stream when modal opens
  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCapturedDataUrl(null);
      setBatchPhotos([]);
      setCameraError(null);
      return;
    }

    startCamera(facingMode);

    return () => {
      stopStream();
    };
  }, [isOpen, facingMode]);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCamera = async (mode: 'environment' | 'user') => {
    stopStream();
    setCameraError(null);
    setIsStartingStream(true);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera is not supported on this browser or connection. You can still use the direct camera capture option below.');
      setIsStartingStream(false);
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      streamRef.current = mediaStream;
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        videoRef.current.play().catch(e => console.error('Error playing video:', e));
      }
    } catch (err: any) {
      console.warn('getUserMedia error:', err);
      // Fallback try without facingMode constraints
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        streamRef.current = fallbackStream;
        if (videoRef.current) {
          videoRef.current.srcObject = fallbackStream;
          videoRef.current.play().catch(e => console.error('Error playing fallback video:', e));
        }
      } catch (e: any) {
        setCameraError(
          err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
            ? 'Camera permission was denied. Please allow camera access in your browser or choose a photo from files.'
            : 'Unable to start camera stream. You can capture directly using your device camera.'
        );
      }
    } finally {
      setIsStartingStream(false);
    }
  };

  const toggleCamera = () => {
    setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleSnap = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;

    // Create canvas matching video resolution
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Flip horizontal if front camera
    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedDataUrl(dataUrl);
    stopStream();
  };

  const handleRetake = () => {
    setCapturedDataUrl(null);
    startCamera(facingMode);
  };

  const emitPhotosAndClose = (photos: CapturedPhotoEntry[]) => {
    if (photos.length === 0) {
      onClose();
      return;
    }
    if (onPhotosCaptured) {
      onPhotosCaptured(photos);
    } else {
      photos.forEach((p) => onPhotoCaptured(p.file, p.previewUrl));
    }
    setBatchPhotos([]);
    setCapturedDataUrl(null);
    onClose();
  };

  const handleAddAnotherPic = () => {
    if (!capturedDataUrl) return;
    const file = dataUrlToFile(capturedDataUrl);
    setBatchPhotos((prev) => [...prev, { file, previewUrl: capturedDataUrl }]);
    setCapturedDataUrl(null);
    startCamera(facingMode);
  };

  const handleRemoveBatchPhoto = (removeIdx: number) => {
    setBatchPhotos((prev) => prev.filter((_, i) => i !== removeIdx));
  };

  const handleConfirmPhoto = () => {
    if (capturedDataUrl) {
      const currentEntry: CapturedPhotoEntry = {
        file: dataUrlToFile(capturedDataUrl),
        previewUrl: capturedDataUrl
      };
      emitPhotosAndClose([...batchPhotos, currentEntry]);
      return;
    }
    if (batchPhotos.length > 0) {
      emitPhotosAndClose(batchPhotos);
    }
  };

  // Device Native Camera fallback trigger
  const handleDeviceCameraCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      const previewUrl = URL.createObjectURL(file);
      if (allowMultiple) {
        emitPhotosAndClose([...batchPhotos, { file, previewUrl }]);
      } else {
        onPhotoCaptured(file, previewUrl);
        onClose();
      }
    }
  };

  if (!isOpen) return null;

  const totalPendingCount = batchPhotos.length + (capturedDataUrl ? 1 : 0);

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 text-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-700 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/40">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-5 h-5 text-indigo-400 shrink-0" />
            <h3 className="font-bold text-base text-slate-100 truncate">{title}</h3>
            {allowMultiple && totalPendingCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 text-[11px] font-bold shrink-0">
                {totalPendingCount} {totalPendingCount === 1 ? 'pic' : 'pics'}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewfinder / Captured Preview Area */}
        <div className="relative bg-black flex-1 flex items-center justify-center min-h-[300px] max-h-[460px] overflow-hidden">
          {capturedDataUrl ? (
            <div className="w-full h-full flex items-center justify-center bg-black">
              <img
                src={capturedDataUrl}
                alt="Captured sample"
                className="max-h-[450px] w-full object-contain"
              />
            </div>
          ) : cameraError ? (
            <div className="p-6 text-center space-y-4 max-w-sm">
              <AlertCircle className="w-12 h-12 text-amber-400 mx-auto" />
              <p className="text-sm text-slate-300 font-medium">{cameraError}</p>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => fileFallbackRef.current?.click()}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-md"
                >
                  <Camera className="w-4 h-4" /> Open Device Camera
                </button>
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="w-full py-2 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all border border-slate-700"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry Camera Permission
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover max-h-[460px] ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />

              {isStartingStream && (
                <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-400" />
                  <span>Connecting to camera...</span>
                </div>
              )}

              {/* Grid guide overlay */}
              <div className="absolute inset-4 border border-white/20 rounded-2xl pointer-events-none flex flex-col justify-between p-2">
                <div className="flex justify-between">
                  <div className="w-4 h-4 border-t-2 border-l-2 border-indigo-400" />
                  <div className="w-4 h-4 border-t-2 border-r-2 border-indigo-400" />
                </div>
                <div className="flex justify-between">
                  <div className="w-4 h-4 border-b-2 border-l-2 border-indigo-400" />
                  <div className="w-4 h-4 border-b-2 border-r-2 border-indigo-400" />
                </div>
              </div>

              {/* Flip camera button */}
              {hasMultipleCameras && (
                <button
                  type="button"
                  onClick={toggleCamera}
                  className="absolute top-4 right-4 p-2.5 rounded-full bg-slate-900/60 backdrop-blur-md text-white hover:bg-slate-900 border border-white/10 shadow-lg"
                  title="Switch Camera"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Captured batch thumbnails strip (separate pics preview) */}
        {allowMultiple && batchPhotos.length > 0 && (
          <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800 flex items-center gap-2 overflow-x-auto">
            {batchPhotos.map((entry, idx) => (
              <div
                key={idx}
                className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-700 shrink-0 bg-black"
              >
                <img
                  src={entry.previewUrl}
                  alt={`Captured ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0 left-0 px-1 bg-black/70 text-[9px] font-bold text-white rounded-tr">
                  #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveBatchPhoto(idx)}
                  aria-label={`Remove captured photo ${idx + 1}`}
                  className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 text-white hover:bg-rose-600 flex items-center justify-center"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
            {capturedDataUrl && (
              <div className="relative w-12 h-12 rounded-lg overflow-hidden border-2 border-indigo-400 shrink-0 bg-black opacity-85">
                <img
                  src={capturedDataUrl}
                  alt="Current preview"
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0 left-0 px-1 bg-indigo-600 text-[9px] font-bold text-white rounded-tr">
                  #{batchPhotos.length + 1}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Hidden input for device camera fallback */}
        <input
          ref={fileFallbackRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleDeviceCameraCapture}
          className="hidden"
        />

        {/* Bottom Shutter & Action Bar */}
        <div className="p-4 bg-slate-950/70 border-t border-slate-800 flex items-center justify-between gap-2">
          {capturedDataUrl ? (
            <div className="flex items-center justify-between w-full gap-2">
              <button
                type="button"
                onClick={handleRetake}
                className="py-2.5 px-3 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all"
              >
                <RefreshCw className="w-4 h-4" /> Retake
              </button>
              {allowMultiple && (
                <button
                  type="button"
                  onClick={handleAddAnotherPic}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-indigo-900/40"
                >
                  <Plus className="w-4 h-4" /> Add Pic
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirmPhoto}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-emerald-900/40"
              >
                <Check className="w-4 h-4" />
                {allowMultiple && totalPendingCount > 1
                  ? `Use ${totalPendingCount} Pics`
                  : 'Use Photo'}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full">
              {/* Native device camera prompt button */}
              <button
                type="button"
                onClick={() => fileFallbackRef.current?.click()}
                className="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-all"
                title="Use Phone Native Camera App"
              >
                <ImageIcon className="w-4 h-4 text-indigo-400" />
                <span className="hidden sm:inline">Phone Camera App</span>
              </button>

              {/* Shutter Button */}
              <button
                type="button"
                onClick={handleSnap}
                disabled={isStartingStream || !!cameraError}
                className="w-14 h-14 rounded-full border-4 border-indigo-400 bg-white hover:bg-slate-200 flex items-center justify-center shadow-lg shadow-indigo-500/20 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed mx-auto"
                title="Snap Photo"
              >
                <div className="w-10 h-10 rounded-full bg-indigo-600" />
              </button>

              {allowMultiple && batchPhotos.length > 0 ? (
                <button
                  type="button"
                  onClick={handleConfirmPhoto}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" /> Done ({batchPhotos.length})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
