import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Service worker status for the installable web app: a one-off "ready to play offline" note after
 * the first visit, and an "update ready" prompt when a new version has been downloaded. Updating is
 * the player's choice (the game saves after every move, so reloading never loses a run).
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      // No service worker (unsupported or blocked): the game still works online.
    },
  });
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="update-prompt" role="status">
      {needRefresh ? (
        <>
          <span>A new version of Pawn Again is ready.</span>
          <button type="button" className="pxbtn" onClick={() => void updateServiceWorker(true)}>
            Update
          </button>
          <button type="button" className="ghost" onClick={() => setNeedRefresh(false)}>
            Later
          </button>
        </>
      ) : (
        <>
          <span>Ready to play offline.</span>
          <button type="button" className="ghost" onClick={() => setOfflineReady(false)}>
            OK
          </button>
        </>
      )}
    </div>
  );
}
