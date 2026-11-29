import { useEffect, useRef, type ReactNode } from 'react';

export interface ModalProps {
  /** Accessible name and visible heading. */
  title: string;
  /** Optional line under the heading. */
  subtitle?: ReactNode;
  children: ReactNode;
  /** Extra class for the dialog box (e.g. a wider layout). */
  className?: string;
}

/**
 * A centred pop-up over a dimmed screen for decisions the player has to make before carrying on
 * (promotion, rewards). It has no close button and ignores taps on the backdrop: the dialog's own
 * buttons are the only way out. Focus moves to the first button so keyboards land inside it.
 */
export function Modal({ title, subtitle, children, className }: ModalProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="modal-backdrop" onPointerDownCapture={(e) => e.stopPropagation()}>
      <div ref={boxRef} className={`modal${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal-title">{title}</h2>
        {subtitle && <p className="modal-sub">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
