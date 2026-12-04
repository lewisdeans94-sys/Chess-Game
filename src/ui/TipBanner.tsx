import { markSeen, TIPS, useSeenTips, type TipId } from './tips';

/**
 * Shows the first not-yet-seen tip of `ids` as a small banner; "Got it" moves to the next. On board
 * screens it sits at the bottom (above the thumb bar on phones) so it never hides the top rank.
 */
export function TipBanner({ ids, placement = 'top' }: { ids: readonly (Exclude<TipId, 'tutorial'> | false | null | undefined)[]; placement?: 'top' | 'bottom' }) {
  const seen = useSeenTips();
  const id = ids.find((x): x is Exclude<TipId, 'tutorial'> => !!x && !seen.has(x));
  if (!id) return null;
  const tip = TIPS[id];
  return (
    <aside className={`tip-banner ${placement}`} role="status" aria-label={`Tip: ${tip.title}`}>
      <div>
        <strong>{tip.title}</strong> {tip.text}
      </div>
      <button type="button" className="small-btn" onClick={() => markSeen(id)}>
        Got it
      </button>
    </aside>
  );
}
