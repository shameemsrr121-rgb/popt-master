import React from 'react';
import { Check, Mic, MicOff, Settings, Sparkles, WifiOff, X } from 'lucide-react';
import { Supplier } from '../types';
import { VoiceAvailabilityInfo } from '../lib/voiceRecognition';
import { VoiceCandidate } from '../lib/voiceCommandParser';

export interface VoiceUiFeedback {
  type: 'success' | 'info' | 'error';
  message: string;
  transcript?: string;
  canOpenSettings?: boolean;
  supplierChoices?: VoiceCandidate<Supplier>[];
  departmentChoices?: VoiceCandidate<string>[];
}

interface VoiceMicButtonProps {
  active: boolean;
  onClick: () => void;
  title?: string;
  label?: string;
  size?: 'xs' | 'sm';
  disabled?: boolean;
}

export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  active,
  onClick,
  title = 'Speak using voice command',
  label,
  size = 'xs',
  disabled = false,
}) => {
  const paddingClass = label
    ? size === 'sm'
      ? 'px-2.5 py-1 text-xs'
      : 'px-2 py-0.5 text-[11px]'
    : size === 'sm'
      ? 'p-1.5'
      : 'p-1';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={active ? 'Tap to stop listening' : title}
      aria-label={title}
      className={`inline-flex items-center gap-1 rounded-lg font-semibold border transition-all active:scale-95 disabled:opacity-50 ${paddingClass} ${
        active
          ? 'bg-rose-600 text-white border-rose-500 shadow-sm animate-pulse'
          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
      }`}
    >
      {active ? (
        <MicOff className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
      ) : (
        <Mic className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
      )}
      {label && <span>{active ? 'Stop' : label}</span>}
    </button>
  );
};

interface VoiceFeedbackBannerProps {
  isListening: boolean;
  partialTranscript: string;
  listeningLabel?: string;
  feedback: VoiceUiFeedback | null;
  selectedSupplierId?: number;
  selectedDepartment?: string;
  onDismiss: () => void;
  onSelectSupplier?: (supplier: Supplier) => void;
  onSelectDepartment?: (department: string) => void;
  onOpenVoiceSettings?: () => void;
}

export const VoiceFeedbackBanner: React.FC<VoiceFeedbackBannerProps> = ({
  isListening,
  partialTranscript,
  listeningLabel = 'Listening...',
  feedback,
  selectedSupplierId,
  selectedDepartment,
  onDismiss,
  onSelectSupplier,
  onSelectDepartment,
  onOpenVoiceSettings,
}) => {
  if (!isListening && !feedback) return null;

  const hasChoices =
    Boolean(feedback?.supplierChoices?.length) ||
    Boolean(feedback?.departmentChoices?.length);

  return (
    <div className="space-y-1.5">
      {isListening && (
        <div className="px-3 py-2 rounded-xl bg-indigo-50/90 border border-indigo-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-indigo-900">{listeningLabel}</span>
              {partialTranscript && (
                <span className="ml-2 text-indigo-700 italic truncate">
                  "{partialTranscript}"
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs space-y-1.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold leading-snug">{feedback.message}</p>
              {feedback.transcript && (
                <p className="text-[11px] opacity-80 truncate">Heard: "{feedback.transcript}"</p>
              )}
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss voice status"
              className="p-0.5 opacity-60 hover:opacity-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {hasChoices && (
            <div className="space-y-1.5 pt-0.5">
              {feedback.supplierChoices && feedback.supplierChoices.length > 0 && onSelectSupplier && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase opacity-75">
                    Suitable Suppliers:
                  </span>
                  {feedback.supplierChoices.map((choice) => {
                    const isPicked =
                      Boolean(selectedSupplierId) &&
                      Number(selectedSupplierId) === Number(choice.value.id);
                    return (
                      <button
                        key={choice.value.id}
                        type="button"
                        onClick={() => onSelectSupplier(choice.value)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold transition-colors ${
                          isPicked
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-800 hover:bg-indigo-50'
                        }`}
                      >
                        {isPicked && <Check className="w-3 h-3 shrink-0" />}
                        <span>
                          {choice.label}
                          {choice.subtitle ? ` (${choice.subtitle})` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {feedback.departmentChoices &&
                feedback.departmentChoices.length > 0 &&
                onSelectDepartment && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase opacity-75">
                      Suitable Departments:
                    </span>
                    {feedback.departmentChoices.map((choice) => {
                      const isPicked =
                        Boolean(selectedDepartment) &&
                        selectedDepartment!.trim().toLowerCase() ===
                          choice.value.trim().toLowerCase();
                      return (
                        <button
                          key={choice.value}
                          type="button"
                          onClick={() => onSelectDepartment(choice.value)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold transition-colors ${
                            isPicked
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-800 hover:bg-indigo-50'
                          }`}
                        >
                          {isPicked && <Check className="w-3 h-3 shrink-0" />}
                          <span>{choice.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
            </div>
          )}

          {feedback.canOpenSettings && onOpenVoiceSettings && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={onOpenVoiceSettings}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
              >
                <Settings className="w-3 h-3" /> Open Android Offline Voice Settings
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface VoiceAssistantBarProps {
  variant: 'po' | 'snap';
  isListening: boolean;
  isOffline: boolean;
  availability: VoiceAvailabilityInfo | null;
  partialTranscript: string;
  listeningLabel?: string;
  feedback: VoiceUiFeedback | null;
  selectedSupplierId?: number;
  selectedDepartment?: string;
  activeStepLabel?: string;
  onToggleListen: () => void;
  onRequestMicPermission?: () => void;
  onDismissFeedback: () => void;
  onSelectSupplier?: (supplier: Supplier) => void;
  onSelectDepartment?: (department: string) => void;
  onOpenVoiceSettings?: () => void;
}

export const VoiceAssistantBar: React.FC<VoiceAssistantBarProps> = ({
  variant,
  isListening,
  isOffline,
  availability,
  partialTranscript,
  listeningLabel,
  feedback,
  selectedSupplierId,
  selectedDepartment,
  activeStepLabel,
  onToggleListen,
  onRequestMicPermission,
  onDismissFeedback,
  onSelectSupplier,
  onSelectDepartment,
  onOpenVoiceSettings,
}) => {
  const showAllowMicButton =
    Boolean(onRequestMicPermission) &&
    Boolean(availability?.supported) &&
    !availability?.isNativeAndroid &&
    availability?.permissionState !== 'granted';

  const engineBadge = availability?.isNativeAndroid
    ? availability.onDeviceAvailable
      ? 'Offline On-Device'
      : 'Android Offline Voice'
    : availability?.supported
      ? 'Voice Ready'
      : 'Voice Unavailable';

  const hintText =
    variant === 'po'
      ? '1-tap guided voice: speak Supplier first, then Department (shows top matching choices)'
      : 'Say: "Colour Navy Blue Set 2 Rate 450" or "2 colour 3 set" or "Add pic"';

  const primaryButtonText = isListening
    ? 'Stop Mic'
    : variant === 'po'
      ? activeStepLabel || 'Voice: Supplier → Dept'
      : 'Speak';

  return (
    <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="text-xs font-bold text-slate-900">
              {variant === 'po' ? 'Voice Selection (Supplier → Dept)' : 'Voice Snap Entry'}
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-white border border-indigo-200 text-[10px] font-bold text-indigo-700">
              {engineBadge}
            </span>
            {isOffline && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-800">
                <WifiOff className="w-2.5 h-2.5" /> Offline
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">{hintText}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showAllowMicButton && (
            <button
              type="button"
              onClick={onRequestMicPermission}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-xs font-bold transition-colors"
              title="Prompt browser to allow microphone access"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Allow Mic</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleListen}
            disabled={availability !== null && !availability.supported}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shadow-xs transition-all active:scale-95 disabled:opacity-50 shrink-0 ${
              isListening
                ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {isListening ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>{primaryButtonText}</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>{primaryButtonText}</span>
              </>
            )}
          </button>
        </div>
      </div>

      <VoiceFeedbackBanner
        isListening={isListening}
        partialTranscript={partialTranscript}
        listeningLabel={listeningLabel}
        feedback={feedback}
        selectedSupplierId={selectedSupplierId}
        selectedDepartment={selectedDepartment}
        onDismiss={onDismissFeedback}
        onSelectSupplier={onSelectSupplier}
        onSelectDepartment={onSelectDepartment}
        onOpenVoiceSettings={onOpenVoiceSettings}
      />
    </div>
  );
};
