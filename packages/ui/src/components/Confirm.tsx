import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A question asked in place, before something that affects another person. Focus lands on the
 * safe answer.
 */
export function Confirm({
  title,
  children,
  action,
  danger,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  action: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <div
      className="confirm"
      role="alertdialog"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
    >
      <p className="confirm__title">{title}</p>
      <div className="muted">{children}</div>
      <div className="row row--wrap">
        <button
          type="button"
          className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
          disabled={busy}
          onClick={onConfirm}
        >
          {action}
        </button>
        <button type="button" className="btn" ref={cancel} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
