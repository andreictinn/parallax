import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-30 max-w-md mx-auto bg-card border border-accent rounded-xl px-4 py-3 shadow-lg flex items-center justify-between gap-3"
    >
      <span className="text-xs font-medium text-ink">
        New version of Parallax is ready.
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setNeedRefresh(false);
          }}
          className="text-xs text-muted hover:text-ink px-2 py-1 cursor-pointer"
        >
          Later
        </button>
        <button
          type="button"
          onClick={() => {
            void updateServiceWorker(true);
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-accent text-white cursor-pointer"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
