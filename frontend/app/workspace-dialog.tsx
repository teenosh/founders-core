'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from './close-icon';

/** Shared editor shell. Native dialog owns focus, background inertness and focus restoration. */
export function WorkspaceDialog({ title, context, children, onClose, busy = false, protectChanges = true, hasChanges = false, wide = false }: {
  title: string; context?: string; children: ReactNode; onClose: () => void;
  busy?: boolean; protectChanges?: boolean; hasChanges?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const continueButton = useRef<HTMLButtonElement>(null);
  const beforeConfirmation = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focusFrame = useRef<number | null>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => { if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current); dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);

  useEffect(() => { if (confirmDiscard) continueButton.current?.focus(); }, [confirmDiscard]);

  function continueEditing() {
    setConfirmDiscard(false);
    // Restore after React has removed inert from the editor.
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      const target = beforeConfirmation.current;
      if (target && ref.current?.contains(target) && target.getClientRects().length && !target.matches(':disabled')) target.focus();
      else closeButton.current?.focus();
    });
  }

  function requestClose() {
    if (busy) return;
    if (confirmDiscard) return;
    if (protectChanges && (dirty.current || hasChanges)) {
      beforeConfirmation.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }

  function trackChange(target: EventTarget) {
    // Filtering choices does not change the document being edited.
    if (target instanceof Element && target.closest('[data-dialog-filter]')) return;
    dirty.current = true;
  }

  return <dialog ref={ref} className={`workspace-dialog${wide ? ' workspace-dialog-wide' : ''}`} aria-labelledby={id} aria-busy={busy}
    onCancel={(event) => { event.preventDefault(); if (confirmDiscard) continueEditing(); else requestClose(); }}
    onInputCapture={(event) => trackChange(event.target)} onChangeCapture={(event) => trackChange(event.target)}
    onClickCapture={(event) => {
      if (event.target instanceof Element && event.target.closest('[data-dialog-dismiss]')) {
        event.preventDefault(); event.stopPropagation(); requestClose();
      }
    }}
    onMouseDown={(event) => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestClose();
    }}>
    <header className="workspace-dialog-header" inert={confirmDiscard}><div>{context && <p className="eyebrow">{context}</p>}<h2 id={id}>{title}</h2></div><button ref={closeButton} type="button" className="workspace-close" onClick={requestClose} disabled={busy} aria-label="Закрыть окно"><CloseIcon /></button></header>
    <div className="workspace-dialog-body" inert={confirmDiscard}>{children}</div>
    {confirmDiscard && <section className="workspace-discard" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-discard`} aria-describedby={`${id}-discard-copy`}>
      <div><h3 id={`${id}-discard`}>Изменения не сохранены</h3><p id={`${id}-discard-copy`}>Закрыть окно и оставить данные без изменений?</p></div>
      <div className="workspace-discard-actions"><button ref={continueButton} type="button" className="primary-button" onClick={continueEditing}>Продолжить редактирование</button><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Закрыть без сохранения</button></div>
    </section>}
  </dialog>;
}
