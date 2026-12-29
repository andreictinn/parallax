import { useCallback, useEffect, useRef, useState } from 'react';
import { saveBackupFile } from '../lib/backupFile';
import {
  buildLearningExportJson,
  readLearningStoreJson,
  type ParallaxLearningStore,
} from '../lib/learning';
import {
  listLearningCopies,
  readLearningCopy,
  type KeptLearningCopy,
  type LearningCopyReason,
  type LearningStorageStatus,
} from '../lib/learningStorage';

interface LearningDataPanelProps {
  store: ParallaxLearningStore;
  status: LearningStorageStatus;
  /** Keeps a copy of the current data, then replaces it. False = no change. */
  onReplace: (incoming: ParallaxLearningStore) => Promise<boolean>;
}

const COPY_LABELS: Record<LearningCopyReason, string> = {
  corrupt: 'Data that could not be read',
  newer: 'Data from a newer app version',
  partial: 'Data with some unreadable records',
  'before-migration': 'Before an app upgrade',
  'before-restore': 'Before restoring a backup',
};

const PRIMARY_BUTTON =
  'min-h-[40px] px-3.5 py-1.5 rounded-xl bg-accent-solid text-accent-ink text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
const SECONDARY_BUTTON =
  'min-h-[40px] px-3 py-1.5 rounded-xl border border-line bg-card text-xs font-medium text-ink hover:border-accent cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

function formatWhen(date: Date): string {
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) return 'Unknown';
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LearningDataPanel({
  store,
  status,
  onReplace,
}: LearningDataPanelProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [copies, setCopies] = useState<KeptLearningCopy[]>([]);
  const [incoming, setIncoming] = useState<{
    store: ParallaxLearningStore;
    droppedCount: number;
  } | null>(null);
  const [isReplacing, setIsReplacing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isReady = status === 'ready';
  const moduleCount = Object.keys(store.completedModules).length;
  const cardCount = Object.keys(store.cards).length;

  const refreshCopies = useCallback(() => {
    void listLearningCopies()
      .then(setCopies)
      .catch(() => {
        setMessage('Could not list the saved copies.');
      });
  }, []);

  useEffect(refreshCopies, [refreshCopies, status]);

  const saveFile = (name: string, content: string) => {
    setMessage(null);
    void saveBackupFile(name, content)
      .then((saved) => {
        setMessage(saved ? `Saved ${name}.` : 'Backup cancelled. No file saved.');
      })
      .catch(() => {
        setMessage('The file could not be saved. Try Copy as text instead.');
      });
  };

  const handleSaveBackup = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    saveFile(
      `parallax-learning-${stamp}.json`,
      buildLearningExportJson(store),
    );
  };

  const handleCopyText = () => {
    if (!('clipboard' in navigator)) {
      setMessage('The clipboard is not available here.');
      return;
    }
    navigator.clipboard.writeText(buildLearningExportJson(store)).then(
      () => {
        setMessage('Backup copied as text.');
      },
      () => {
        setMessage('The clipboard is not available here.');
      },
    );
  };

  const previewRestore = (raw: string) => {
    setIncoming(null);
    const result = readLearningStoreJson(raw);
    if (result.status === 'ok') {
      setMessage(null);
      setIncoming({ store: result.store, droppedCount: result.droppedCount });
    } else if (result.status === 'newer') {
      setMessage(
        'This was saved by a newer version of Parallax. Update the app, then try again.',
      );
    } else {
      setMessage('This is not a readable Parallax backup.');
    }
  };

  const handleFileChosen = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    file.text().then(previewRestore, () => {
      setMessage('Could not read the selected file.');
    });
  };

  const withCopy = (copy: KeptLearningCopy, use: (raw: string) => void) => {
    readLearningCopy(copy.key).then(
      (raw) => {
        if (raw === null) setMessage('That copy could not be found.');
        else use(raw);
      },
      () => {
        setMessage('That copy could not be read.');
      },
    );
  };

  const confirmReplace = () => {
    if (!incoming) return;
    setIsReplacing(true);
    void onReplace(incoming.store).then((replaced) => {
      setIsReplacing(false);
      setIncoming(null);
      setMessage(
        replaced
          ? 'Backup restored. Your previous data is in Saved copies below.'
          : 'A copy of your current data could not be made, so nothing was changed.',
      );
      refreshCopies();
    });
  };

  const comparison: Array<[string, string, string]> = incoming
    ? [
        [
          'Modules learned',
          String(moduleCount),
          String(Object.keys(incoming.store.completedModules).length),
        ],
        [
          'Recall cards',
          String(cardCount),
          String(Object.keys(incoming.store.cards).length),
        ],
        [
          'Activity events',
          String(store.activityLog.length),
          String(incoming.store.activityLog.length),
        ],
        [
          'Last changed',
          formatWhen(new Date(store.updatedAt)),
          formatWhen(new Date(incoming.store.updatedAt)),
        ],
      ]
    : [];

  return (
    <div className="rounded-xl border border-line bg-paper p-3.5 space-y-3">
      <div>
        <div className="text-sm font-semibold text-ink">
          {String(moduleCount)} {moduleCount === 1 ? 'module' : 'modules'}{' '}
          learned · {String(cardCount)} recall{' '}
          {cardCount === 1 ? 'card' : 'cards'}
        </div>
        <div className="text-xs text-muted mt-0.5">
          Kept only on this phone. Save a backup file before changing phones.
        </div>
      </div>

      {message && (
        <div role="status" className="text-xs font-medium text-accent">
          {message}
        </div>
      )}

      {incoming ? (
        <div className="rounded-xl border border-accent bg-card p-3.5 space-y-3">
          <div className="text-sm font-semibold text-ink">
            Replace your current learning data?
          </div>
          <table className="w-full text-xs text-ink">
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-1 font-medium">
                  <span className="sr-only">Item</span>
                </th>
                <th scope="col" className="py-1 font-medium">
                  Now
                </th>
                <th scope="col" className="py-1 font-medium">
                  Backup
                </th>
              </tr>
            </thead>
            <tbody>
              {comparison.map(([label, now, backup]) => (
                <tr key={label} className="border-t border-line">
                  <th scope="row" className="py-1.5 pr-2 text-left font-medium">
                    {label}
                  </th>
                  <td className="py-1.5 pr-2">{now}</td>
                  <td className="py-1.5">{backup}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {incoming.droppedCount > 0 && (
            <p className="text-xs font-medium text-accent">
              {String(incoming.droppedCount)} unreadable{' '}
              {incoming.droppedCount === 1 ? 'record' : 'records'} in this
              backup will be left out.
            </p>
          )}
          <p className="text-xs text-muted">
            Everything under “Now” will be replaced. A copy of it is kept on
            this phone first.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmReplace}
              disabled={isReplacing || !isReady}
              className={PRIMARY_BUTTON}
            >
              Replace my learning data
            </button>
            <button
              type="button"
              onClick={() => {
                setIncoming(null);
                setMessage('Restore cancelled. Nothing was changed.');
              }}
              disabled={isReplacing}
              className={SECONDARY_BUTTON}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSaveBackup}
            disabled={!isReady}
            className={PRIMARY_BUTTON}
          >
            Save backup file
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            disabled={!isReady}
            className={SECONDARY_BUTTON}
          >
            Copy as text
          </button>
          <button
            type="button"
            onClick={() => {
              fileInputRef.current?.click();
            }}
            disabled={!isReady}
            className={SECONDARY_BUTTON}
          >
            Restore from file
          </button>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleFileChosen}
        className="hidden"
        aria-label="Import learning backup"
      />

      {copies.length > 0 && (
        <div className="pt-3 border-t border-line space-y-2.5">
          <div className="text-xs font-semibold text-ink">Saved copies</div>
          {copies.map((copy) => (
            <div key={copy.key} className="space-y-1.5">
              <div className="text-xs text-muted">
                {COPY_LABELS[copy.reason]} · {formatWhen(copy.keptAt)}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!isReady || incoming !== null}
                  onClick={() => {
                    withCopy(copy, previewRestore);
                  }}
                  className={SECONDARY_BUTTON}
                >
                  Restore copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    withCopy(copy, (raw) => {
                      saveFile(
                        `parallax-copy-${String(copy.keptAt.getTime())}.json`,
                        raw,
                      );
                    });
                  }}
                  className={SECONDARY_BUTTON}
                >
                  Save copy to file
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
