import React, { useEffect, useRef } from 'react';
import { useTableLabel } from './tableLabel';

/**
 * Plain words beside the pointer: the name of the object under it, or why a card cannot be played.
 * It has no box of its own, only an outline, so that the table stays a table.
 */
export const PointerLabel: React.FC<{
  /** A refusal wins over the name of whatever the pointer rests on */
  reject?: { nonce: number; title: string; reason: string } | null;
  hidden?: boolean;
}> = ({ reject = null, hidden = false }) => {
  const label = useTableLabel();
  const seat = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const place = () => {
    const el = seat.current;
    if (!el) return;
    const at = pointer.current ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.62 };
    const { offsetWidth: w, offsetHeight: h } = el;
    // Right of the pointer unless the words would run off the screen
    const x = at.x + 22 + w > window.innerWidth - 12 ? at.x - w - 16 : at.x + 22;
    const y = Math.min(window.innerHeight - h - 12, Math.max(12, at.y - h - 6));
    el.style.transform = `translate3d(${Math.round(Math.max(12, x))}px, ${Math.round(y)}px, 0)`;
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      place();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
    };
  }, []);
  useEffect(place);

  const shown = reject ? { title: reject.title, note: reject.reason } : hidden ? null : label;
  return (
    <div ref={seat} className="hud-ui hud-label" data-shown={shown ? '' : undefined} aria-hidden={!reject}>
      {shown && (
        <div
          key={reject ? `no-${reject.nonce}` : shown.title}
          className={reject ? 'animate-padlock-shake' : undefined}
          data-testid={reject ? 'padlock-reject-badge' : undefined}
          data-tone={reject ? 'red' : undefined}
          role={reject ? 'status' : undefined}
        >
          <strong>{shown.title}</strong>
          {shown.note && <span>{shown.note}</span>}
        </div>
      )}
    </div>
  );
};
