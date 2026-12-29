import { useMemo, useState } from 'react';
import {
  formatRelativeDueText,
  type DueRecallSummary,
  type ParallaxLearningStore,
} from '../lib/learning';
import {
  ALL_PILLAR_IDS,
  PILLAR_SHORT_LABELS,
  type ModuleManifestEntry,
  type ModulesManifest,
  type PillarId,
} from '../types/modules';

interface LearnViewProps {
  manifest: ModulesManifest | null;
  loading: boolean;
  error: string | null;
  openingModuleId: string | null;
  learningStore: ParallaxLearningStore;
  dueSummary: DueRecallSummary;
  onStartReview: () => void;
  onOpenModule: (entry: ModuleManifestEntry) => void;
}

type PillarFilter = 'all' | PillarId;

export function LearnView({
  manifest,
  loading,
  error,
  openingModuleId,
  learningStore,
  dueSummary,
  onStartReview,
  onOpenModule,
}: LearnViewProps) {
  const [selectedPillar, setSelectedPillar] = useState<PillarFilter>('all');

  const modules = useMemo(() => manifest?.modules ?? [], [manifest]);

  const filteredModules = useMemo(() => {
    const base =
      selectedPillar === 'all'
        ? modules
        : modules.filter((m) => m.pillar_id === selectedPillar);

    return [...base].sort((a, b) => {
      const aAvail = a.status === 'available' ? 1 : 0;
      const bAvail = b.status === 'available' ? 1 : 0;
      return bAvail - aAvail;
    });
  }, [modules, selectedPillar]);

  const cardsByModuleCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const card of Object.values(learningStore.cards)) {
      if (!card.archived) {
        counts[card.moduleId] = (counts[card.moduleId] ?? 0) + 1;
      }
    }
    return counts;
  }, [learningStore.cards]);

  if (loading && !manifest) {
    return (
      <div className="my-auto py-16 text-center text-sm text-muted">
        Loading microlearning library…
      </div>
    );
  }

  if (error && !manifest) {
    return (
      <div
        role="alert"
        className="my-auto rounded-2xl border border-accent bg-card p-5 text-sm text-ink"
      >
        <div className="font-serif font-bold text-base mb-1">
          Library Unavailable
        </div>
        <p className="text-muted">{error}</p>
      </div>
    );
  }

  const sessionCount = dueSummary.sessionQueue.length;

  return (
    <div className="space-y-4">
      {/* 1. Calm On-Device Spaced Recall Card */}
      {dueSummary.totalDueCount > 0 ? (
        <section
          aria-label="Spaced recall queue"
          className="rounded-2xl border border-accent bg-card p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-accent">
              Spaced Recall · Due Now
            </span>
            <span className="text-xs text-muted">
              ~{String(Math.max(15, sessionCount * 15))} sec
            </span>
          </div>

          <h2 className="font-serif text-xl font-bold text-ink leading-snug">
            {String(dueSummary.totalDueCount)}{' '}
            {dueSummary.totalDueCount === 1 ? 'idea' : 'ideas'} ready to
            reinforce
          </h2>

          <p className="mt-1 text-xs text-muted leading-relaxed">
            {dueSummary.totalDueCount > sessionCount
              ? `Calm batch of ${String(sessionCount)} cards at a time — scheduled locally by FSRS.`
              : 'Quick active recall scheduled locally on your device. Zero streaks.'}
          </p>

          <button
            type="button"
            onClick={onStartReview}
            className="mt-3.5 min-h-[44px] w-full py-2.5 px-4 rounded-xl bg-accent-solid text-accent-ink text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
          >
            Start Quick Review ({String(sessionCount)}) →
          </button>
        </section>
      ) : (
        <section
          aria-label="Spaced recall status"
          className="rounded-2xl border border-line bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-success">
              ✓ Recall Queue Clear
            </span>
            {dueSummary.activeCardCount > 0 && (
              <span className="text-xs text-muted">
                {String(dueSummary.activeCardCount)} in FSRS
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted leading-relaxed">
            {dueSummary.nextUpcomingDueAt
              ? `Next recall check due ${formatRelativeDueText(dueSummary.nextUpcomingDueAt)}.`
              : 'Finish any module below to schedule its 1–2 recall takeaways on your phone.'}
          </p>
        </section>
      )}

      {/* 2. Horizontal Pillar Filter Chips */}
      <div
        className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1"
        role="tablist"
        aria-label="Learning pillars"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedPillar === 'all'}
          onClick={() => {
            setSelectedPillar('all');
          }}
          className={`min-h-[36px] px-3.5 py-1.5 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            selectedPillar === 'all'
              ? 'bg-accent-solid border-accent-solid text-accent-ink font-semibold'
              : 'bg-card border-line text-muted hover:text-ink hover:border-accent'
          }`}
        >
          All ({String(modules.length)})
        </button>

        {ALL_PILLAR_IDS.map((pillarId) => {
          const isSelected = selectedPillar === pillarId;
          return (
            <button
              key={pillarId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setSelectedPillar(pillarId);
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-accent-solid border-accent-solid text-accent-ink font-semibold'
                  : 'bg-card border-line text-muted hover:text-ink hover:border-accent'
              }`}
            >
              {PILLAR_SHORT_LABELS[pillarId]}
            </button>
          );
        })}
      </div>

      {/* 3. Evergreen Microlearning Modules Catalog */}
      <div className="space-y-3.5 pb-4">
        {filteredModules.map((entry) => {
          const isAvailable = entry.status === 'available';
          const isCompleted = Boolean(
            learningStore.completedModules[entry.id],
          );
          const trackedCards = cardsByModuleCount[entry.id] ?? 0;
          const isOpening = openingModuleId === entry.id;

          if (!isAvailable) {
            return (
              <article
                key={entry.id}
                className="rounded-2xl border border-line bg-paper p-4 opacity-75"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                    {PILLAR_SHORT_LABELS[entry.pillar_id]} ·{' '}
                    {String(entry.estimated_minutes)} min
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-chip text-muted">
                    Queued
                  </span>
                </div>

                <h3 className="font-serif text-base font-bold text-ink leading-snug">
                  {entry.title}
                </h3>

                <p className="mt-1.5 text-xs text-muted leading-relaxed">
                  {entry.learning_goal}
                </p>
              </article>
            );
          }

          return (
            <article
              key={entry.id}
              className="group rounded-2xl border border-line bg-card hover:border-accent p-5 shadow-sm transition-all"
            >
              <button
                type="button"
                disabled={isOpening}
                onClick={() => {
                  onOpenModule(entry);
                }}
                aria-label={`Open module: ${entry.title}`}
                className="w-full text-left cursor-pointer disabled:cursor-wait"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                    {PILLAR_SHORT_LABELS[entry.pillar_id]} ·{' '}
                    {String(entry.estimated_minutes)} min
                  </span>

                  {isCompleted ? (
                    <span className="text-xs font-semibold text-success shrink-0">
                      ✓ Learned
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-accent-soft text-accent shrink-0">
                      {entry.depth === 'practitioner' ? 'Practical' : '101'}
                    </span>
                  )}
                </div>

                <h3 className="font-serif story-headline font-bold text-ink leading-snug group-hover:text-accent transition-colors">
                  {entry.title}
                </h3>

                <p className="mt-2 story-preview text-muted leading-relaxed">
                  {entry.learning_goal}
                </p>

                <div className="mt-3.5 pt-3 border-t border-line flex items-center justify-between gap-2 text-xs text-muted">
                  <span>
                    {String(entry.card_count)} cards +{' '}
                    {String(entry.recall_count)} recall{' '}
                    {entry.recall_count === 1 ? 'check' : 'checks'}
                  </span>
                  <span className="font-medium text-ink group-hover:text-accent transition-colors">
                    {isOpening
                      ? 'Opening…'
                      : trackedCards > 0
                        ? `${String(trackedCards)} in FSRS →`
                        : 'Read module →'}
                  </span>
                </div>
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
