import React, { useEffect, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = '実行する',
  cancelLabel = 'やめる',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="fixed inset-0 m-auto w-[min(92vw,440px)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0 text-[var(--text-ink)] shadow-xl backdrop:bg-black/45"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="p-6">
        <h2
          id="confirm-dialog-title"
          className="text-lg font-semibold tracking-tight text-[var(--text-ink)]"
        >
          {title}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)] whitespace-pre-line">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50 whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
              danger
                ? 'bg-[var(--accent-shu)] hover:opacity-90'
                : 'bg-[var(--accent-ai)] hover:bg-[var(--accent-ai-hover)]'
            }`}
          >
            {busy ? '処理中…' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
};
