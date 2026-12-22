/** One field, "Name", for a note: saved on the server, or with a recording still waiting. */
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_NAME } from '../rename-api';

export function RenameDialog({
  name,
  automatic = false,
  save,
  onClose,
}: {
  name: string;
  /** The name shown is one Robbie made up. */
  automatic?: boolean;
  /** Rejects with what to tell the person; the dialog then stays open. */
  save: (typed: string) => Promise<unknown> | void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const heading = useId();
  const hint = useId();
  const input = useId();
  const [typed, setTyped] = useState(name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Focused in the same turn as the tap, which is what brings up a phone's keyboard.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    field.current?.focus();
    field.current?.select();
    return () => element?.close();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (typed === name) return onClose();
    setBusy(true);
    setProblem('');
    try {
      await save(typed);
      onClose();
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      setProblem(
        status === undefined
          ? 'The name was not saved: the server could not be reached.'
          : `The name was not saved: ${(cause as Error).message}`,
      );
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="confirm confirm--modal"
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form className="stack stack--tight" onSubmit={(event) => void submit(event)}>
        <h2 className="confirm__title" id={heading}>
          Name this note
        </h2>
        <label className="field__label" htmlFor={input}>
          Name
        </label>
        <input
          id={input}
          ref={field}
          className="input"
          value={typed}
          maxLength={MAX_NAME}
          readOnly={busy}
          aria-describedby={hint}
          enterKeyHint="done"
          onChange={(event) => setTyped(event.target.value)}
        />
        <p id={hint} className="muted">
          {automatic ? 'This is an automatic name. ' : ''}Leave it empty and Robbie names it.
        </p>
        {problem ? (
          <p className="error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="row row--wrap">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
