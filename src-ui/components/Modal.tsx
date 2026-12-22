import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  desc?: string;
  icon?: React.ReactNode;
  tone?: string;
  closeLabel: string;
  wide?: boolean;
  /** Off for the first-run guide, where a stray click must not throw the setup away. */
  closeOnScrim?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/** One dialog for the whole studio: Escape closes it, Tab stays inside, focus goes back where it was. */
export const Modal: React.FC<ModalProps> = ({ title, desc, icon, tone = 'step-blue', closeLabel, wide, closeOnScrim = true, onClose, children }) => {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !card.current) return;
      const items = [...card.current.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select, summary, [tabindex="0"]')].filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === card.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--scrim)] animate-fadeIn"
      onMouseDown={(e) => {
        if (closeOnScrim && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="modal-title" className={`modal-card w-full ${wide ? 'max-w-5xl' : 'max-w-xl'} max-h-[calc(100vh-2rem)] flex flex-col`}>
        <div className="flex items-start justify-between gap-3 p-6 pb-4">
          <div className="flex items-center gap-3">
            {icon && <span className={`step-badge ${tone}`} aria-hidden="true">{icon}</span>}
            <div>
              <h2 id="modal-title" className="panel-title">{title}</h2>
              {desc && <p className="panel-desc">{desc}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-icon" aria-label={closeLabel} title={closeLabel}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-6 pb-6 overflow-y-auto min-h-0">{children}</div>
      </div>
    </div>
  );
};
