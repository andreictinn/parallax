import { useEffect, useRef, useState } from 'react';
import {
  clearNativeEditionCache,
  getNativeCacheStats,
  isNativeCapacitorRuntime,
} from '../lib/api';
import type { TextSize } from '../lib/storage';
import {
  ACCENT_OPTIONS,
  getSurfaceMeta,
  SURFACE_OPTIONS,
  type AccentTheme,
  type SurfaceTheme,
} from '../lib/theme';
import type { TrackId } from '../types/edition';
import { BottomSheet } from './BottomSheet';

const TEXT_SIZE_OPTIONS: ReadonlyArray<{ id: TextSize; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
  { id: 'xl', label: 'XL' },
];

const TRACK_OPTIONS: ReadonlyArray<{ id: TrackId; label: string }> = [
  { id: 'core-geopolitics', label: 'Core · IR' },
  { id: 'enterprise-ai', label: 'Enterprise AI' },
  { id: 'uk-northwest-money', label: 'UK & Money' },
  { id: 'macro-energy-climate', label: 'Macro & Energy' },
  { id: 'frontier-science', label: 'Science 101' },
  { id: 'pc-film-sff', label: 'PC & Sci-Fi' },
];

interface SettingsSheetProps {
  isOpen: boolean;
  surface: SurfaceTheme;
  accent: AccentTheme;
  textSize: TextSize;
  defaultTrack: TrackId;
  activeDate: string;
  coreCompleted: number;
  coreTotal: number;
  totalCompleted: number;
  learningModulesCompleted: number;
  learningActiveCards: number;
  learningActivityCount: number;
  isRefreshing: boolean;
  onSelectSurface: (surface: SurfaceTheme) => void;
  onSelectAccent: (accent: AccentTheme) => void;
  onSelectTextSize: (size: TextSize) => void;
  onSelectDefaultTrack: (trackId: TrackId) => void;
  onExportLearningJson: () => string;
  onImportLearningJson: (rawJson: string) => boolean;
  onRefresh: () => void;
  onResetTodayProgress: () => void;
  onResetAllProgress: () => void;
  onClose: () => void;
}

export function SettingsSheet({
  isOpen,
  surface,
  accent,
  textSize,
  defaultTrack,
  activeDate,
  coreCompleted,
  coreTotal,
  totalCompleted,
  learningModulesCompleted,
  learningActiveCards,
  learningActivityCount,
  isRefreshing,
  onSelectSurface,
  onSelectAccent,
  onSelectTextSize,
  onSelectDefaultTrack,
  onExportLearningJson,
  onImportLearningJson,
  onRefresh,
  onResetTodayProgress,
  onResetAllProgress,
  onClose,
}: SettingsSheetProps) {
  const activeSurfaceMeta = getSurfaceMeta(surface);
  const isCustomised =
    surface !== 'paper' || accent !== 'burgundy' || textSize !== 'standard';
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [cacheStats, setCacheStats] = useState(() => getNativeCacheStats());
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [learningMessage, setLearningMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmClearAll(false);
    setCacheMessage(null);
    setLearningMessage(null);
    setCacheStats(getNativeCacheStats());
  }, [isOpen]);

  const handleClearCache = () => {
    clearNativeEditionCache();
    setCacheStats(getNativeCacheStats());
    setCacheMessage('Cached editions cleared.');
  };

  const handleExportDownload = () => {
    try {
      const json = onExportLearningJson();
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `parallax-learning-${stamp}.json`;

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        isNativeCapacitorRuntime()
      ) {
        void navigator
          .share({
            title: filename,
            text: json,
          })
          .then(() => {
            setLearningMessage('Shared learning & activity log JSON.');
          })
          .catch(() => {});
        return;
      }

      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setLearningMessage(`Exported ${filename}.`);
    } catch {
      setLearningMessage('Unable to export file — try Copy JSON instead.');
    }
  };

  const handleCopyJson = () => {
    const json = onExportLearningJson();
    if (typeof navigator !== 'undefined' && 'clipboard' in navigator) {
      void navigator.clipboard
        .writeText(json)
        .then(() => {
          setLearningMessage('Copied learning & activity JSON to clipboard.');
        })
        .catch(() => {
          setLearningMessage('Clipboard unavailable in this environment.');
        });
    } else {
      setLearningMessage('Clipboard unavailable in this environment.');
    }
  };

  const handleImportFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    void file
      .text()
      .then((raw) => {
        const ok = onImportLearningJson(raw);
        setLearningMessage(
          ok
            ? '✓ Restored FSRS schedules & activity history.'
            : 'Invalid Parallax learning backup JSON.',
        );
      })
      .catch(() => {
        setLearningMessage('Could not read selected file.');
      });
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="settings-sheet-title"
      maxHeightClass="max-h-[88vh]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Preferences
          </div>
          <h3
            id="settings-sheet-title"
            className="font-serif text-xl font-bold text-ink"
          >
            Settings
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[42px] text-xs font-semibold px-4 py-2 rounded-xl bg-chip text-ink hover:opacity-85 transition-opacity cursor-pointer"
        >
          Done
        </button>
      </div>

      <div className="space-y-6">
        {/* Group 1: Appearance & Reading */}
        <section aria-labelledby="settings-group-appearance">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h4
              id="settings-group-appearance"
              className="text-xs font-bold uppercase tracking-wider text-accent"
            >
              Appearance &amp; Reading
            </h4>
            {isCustomised && (
              <button
                type="button"
                onClick={() => {
                  onSelectSurface('paper');
                  onSelectAccent('burgundy');
                  onSelectTextSize('standard');
                }}
                className="text-xs font-medium text-muted hover:text-accent transition-colors cursor-pointer"
              >
                Reset appearance
              </button>
            )}
          </div>

          {/* Live Preview Card */}
          <div className="rounded-xl border border-line bg-paper p-3.5 mb-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-accent mb-1">
              01 · Live Editorial Preview
            </div>
            <p className="font-serif reader-body text-ink leading-relaxed">
              Structural depth with instant{' '}
              <span className="explainer-pill font-sans font-medium text-accent">
                Tap-to-Explain
              </span>{' '}
              clarity.
            </p>
          </div>

          {/* Reading Surface */}
          <div className="mb-4">
            <div className="text-xs font-semibold text-ink mb-2">
              Reading Surface
            </div>
            <div
              className="grid grid-cols-2 sm:grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Reading surface"
            >
              {SURFACE_OPTIONS.map((item) => {
                const isSelected = item.id === surface;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      onSelectSurface(item.id);
                    }}
                    className={`min-h-[54px] rounded-xl p-2.5 border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'border-accent bg-accent-soft ring-1 ring-accent'
                        : 'border-line bg-paper hover:bg-chip'
                    }`}
                  >
                    <span
                      className="w-8 h-8 rounded-lg shrink-0 border flex items-center justify-center font-serif text-xs font-bold shadow-sm"
                      style={{
                        backgroundColor: item.bgHex,
                        borderColor: item.borderHex,
                        color: item.inkHex,
                      }}
                      aria-hidden="true"
                    >
                      Aa
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-ink truncate">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-muted truncate">
                        {item.subtitle}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Colour */}
          <div className="mb-4">
            <div className="text-xs font-semibold text-ink mb-2">
              Accent Colour
            </div>
            <div
              className="grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Accent colour"
            >
              {ACCENT_OPTIONS.map((item) => {
                const isSelected = item.id === accent;
                const swatchColor = activeSurfaceMeta.isDark
                  ? item.darkSwatch
                  : item.lightSwatch;

                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      onSelectAccent(item.id);
                    }}
                    className={`min-h-[44px] rounded-xl px-3 py-2 border transition-all flex items-center gap-2 cursor-pointer ${
                      isSelected
                        ? 'border-accent bg-accent-soft ring-1 ring-accent'
                        : 'border-line bg-paper hover:bg-chip'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                      style={{ backgroundColor: swatchColor }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-ink truncate">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Text Size */}
          <div>
            <div className="text-xs font-semibold text-ink mb-2">Text Size</div>
            <div
              className="grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Text size"
            >
              {TEXT_SIZE_OPTIONS.map((option) => {
                const isSelected = option.id === textSize;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      onSelectTextSize(option.id);
                    }}
                    className={`min-h-[44px] rounded-xl px-3 py-2 border text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'border-accent bg-accent-solid text-accent-ink'
                        : 'border-line bg-paper text-ink hover:bg-chip'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Group 2: Learning & Activity Log (v2.0 FSRS + Telemetry) */}
        <section
          aria-labelledby="settings-group-learning"
          className="pt-5 border-t border-line"
        >
          <h4
            id="settings-group-learning"
            className="text-xs font-bold uppercase tracking-wider text-accent mb-3"
          >
            Learning &amp; Activity Log
          </h4>

          <div className="rounded-xl border border-line bg-paper p-3.5 space-y-3">
            <div>
              <div className="text-sm font-semibold text-ink">
                {String(learningModulesCompleted)}{' '}
                {learningModulesCompleted === 1 ? 'module' : 'modules'} learned
                · {String(learningActiveCards)} active FSRS{' '}
                {learningActiveCards === 1 ? 'card' : 'cards'}
              </div>
              <div className="text-xs text-muted mt-0.5">
                {String(learningActivityCount)} on-device activity{' '}
                {learningActivityCount === 1 ? 'event' : 'events'} recorded for
                review &amp; phone backup
              </div>
            </div>

            {learningMessage && (
              <div className="text-xs font-medium text-accent">
                {learningMessage}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportDownload}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-accent-solid text-accent-ink text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                Export JSON
              </button>

              <button
                type="button"
                onClick={handleCopyJson}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-ink hover:border-accent cursor-pointer"
              >
                Copy JSON
              </button>

              <button
                type="button"
                onClick={() => {
                  fileInputRef.current?.click();
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-ink hover:border-accent cursor-pointer"
              >
                Import Backup
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFileChange}
                className="hidden"
                aria-label="Import learning backup JSON"
              />
            </div>
          </div>
        </section>

        {/* Group 3: Briefing & Data */}
        <section
          aria-labelledby="settings-group-briefing"
          className="pt-5 border-t border-line"
        >
          <h4
            id="settings-group-briefing"
            className="text-xs font-bold uppercase tracking-wider text-accent mb-3"
          >
            Briefing &amp; Data
          </h4>

          <div className="space-y-4">
            {/* Check for new edition */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper p-3.5">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">
                  Latest Edition
                </div>
                <div className="text-xs text-muted truncate">
                  {activeDate
                    ? `Viewing ${activeDate}`
                    : 'Daily 05:30 UK refresh'}
                </div>
              </div>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="min-h-[42px] shrink-0 px-3.5 py-2 rounded-xl bg-accent-solid text-accent-ink text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer disabled:cursor-wait"
              >
                {isRefreshing ? 'Checking…' : '↻ Check Now'}
              </button>
            </div>

            {/* Default Launch Track */}
            <div>
              <div className="text-xs font-semibold text-ink mb-2">
                Default Track on Launch
              </div>
              <div
                className="grid grid-cols-3 gap-2"
                role="radiogroup"
                aria-label="Default track on launch"
              >
                {TRACK_OPTIONS.map((track) => {
                  const isSelected = track.id === defaultTrack;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => {
                        onSelectDefaultTrack(track.id);
                      }}
                      className={`min-h-[42px] rounded-xl px-2.5 py-2 border text-xs font-medium truncate transition-all cursor-pointer ${
                        isSelected
                          ? 'border-accent bg-accent-soft text-accent font-semibold ring-1 ring-accent'
                          : 'border-line bg-paper text-ink hover:bg-chip'
                      }`}
                    >
                      {track.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Offline Cache */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper p-3.5">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">
                  Offline Cache
                </div>
                <div className="text-xs text-muted">
                  {cacheMessage ??
                    `${String(cacheStats.editionCount)} cached ${
                      cacheStats.editionCount === 1 ? 'edition' : 'editions'
                    } (${String(cacheStats.approxKb)} KB)`}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearCache}
                disabled={cacheStats.editionCount === 0}
                className="min-h-[40px] shrink-0 px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-ink hover:border-accent disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Clear cache
              </button>
            </div>
          </div>
        </section>

        {/* Group 4: Reading Progress */}
        <section
          aria-labelledby="settings-group-progress"
          className="pt-5 border-t border-line"
        >
          <h4
            id="settings-group-progress"
            className="text-xs font-bold uppercase tracking-wider text-accent mb-3"
          >
            Briefing Progress
          </h4>

          <div className="rounded-xl border border-line bg-paper p-3.5">
            <div className="text-sm font-semibold text-ink mb-0.5">
              {String(coreCompleted)} of {String(coreTotal)} Core read today
            </div>
            <div className="text-xs text-muted mb-3">
              {String(totalCompleted)} total{' '}
              {totalCompleted === 1 ? 'deck' : 'decks'} saved on device (14-day
              history)
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onResetTodayProgress}
                disabled={!activeDate || totalCompleted === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-ink hover:border-accent disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Reset today
              </button>

              {!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearAll(true);
                  }}
                  disabled={totalCompleted === 0}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-muted hover:text-accent hover:border-accent disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Clear all progress
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onResetAllProgress();
                    setConfirmClearAll(false);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-accent-solid text-accent-ink text-xs font-semibold cursor-pointer"
                >
                  Confirm clear all
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Group 5: About */}
        <section
          aria-labelledby="settings-group-about"
          className="pt-5 border-t border-line"
        >
          <h4
            id="settings-group-about"
            className="text-xs font-bold uppercase tracking-wider text-accent mb-2"
          >
            About Parallax
          </h4>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Version 2.0.0-m1 · Schema v1.0</span>
            <span>
              {isNativeCapacitorRuntime()
                ? 'Offline-ready Android APK'
                : 'Local Preview'}
            </span>
          </div>
        </section>
      </div>
    </BottomSheet>
  );
}
