/** "Delete note": the last thing on an open note, and the question asked before doing it. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useClient, useSession } from '../session';
import { deleteNote, noteDeletion, type NoteDeletion } from '../deletion-api';
import { deletionLines, failureWords } from '../note-deletion';
import { useLatest } from '../hooks';

export function DeleteNote({
  noteId,
  audio,
  spaceId,
  onDeleting,
}: {
  noteId: string;
  audio: boolean;
  spaceId: string;
  /** True from the request until it fails; the page must not react to its own deletion. */
  onDeleting: (deleting: boolean) => void;
}) {
  const { client } = useClient();
  const { me, subscribe, announce, say } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const latest = useLatest();
  const [effect, setEffect] = useState<NoteDeletion | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const load = useCallback(() => {
    const current = latest();
    return noteDeletion(client, noteId).then(
      (found) => {
        if (current()) setEffect(found);
        return found;
      },
      (cause: unknown) => {
        // Gone, not readable, or a server without the route: nothing to offer.
        if (current() && (cause as { status?: number }).status === 404) setEffect(null);
        throw cause;
      },
    );
  }, [client, noteId, latest]);
  const refresh = useCallback(() => void load().catch(() => {}), [load]);
  useEffect(refresh, [refresh]);
  useEffect(
    () =>
      subscribe((change) => {
        if (change.eventType?.startsWith('claim.')) refresh();
      }),
    [subscribe, refresh],
  );

  if (!effect?.can_delete) {
    return problem ? (
      <p className="error" role="alert">
        {problem}
      </p>
    ) : null;
  }

  // Counted again when asked: the question states what would happen now.
  const ask = () => {
    if (busy) return;
    setProblem('');
    setBusy(true);
    load()
      .then((found) => setAsking(found.can_delete))
      .catch((cause: unknown) => setProblem(failureWords(cause)))
      .finally(() => setBusy(false));
  };

  const close = () => setAsking(false);

  const leave = () => {
    say('Note deleted');
    announce({ eventType: 'capture.deleted' });
    if (location.key === 'default') navigate('/notes', { replace: true });
    else navigate(-1);
    // The button that was pressed is gone with the note.
    requestAnimationFrame(() => {
      const main = document.querySelector('main');
      main?.setAttribute('tabindex', '-1');
      main?.focus({ preventScroll: true });
    });
  };

  const confirm = () => {
    setBusy(true);
    onDeleting(true);
    deleteNote(client, noteId)
      .then(leave)
      .catch((cause: unknown) => {
        const status = (cause as { status?: number }).status;
        if (status === 404) return leave();
        onDeleting(false);
        setBusy(false);
        close();
        setProblem(failureWords(cause));
        if (status === 403) refresh();
      });
  };

  const space = me?.spaces.find((s) => s.id === spaceId);

  return (
    <div className="deletenote">
      <button type="button" className="btn btn--danger" aria-haspopup="dialog" onClick={ask}>
        Delete note
      </button>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      {asking ? (
        <DeleteDialog
          title="Delete this note?"
          lines={deletionLines(effect, {
            audio,
            organization: space && space.kind !== 'personal' ? space.name : null,
          })}
          busy={busy}
          onCancel={close}
          onConfirm={confirm}
        />
      ) : null}
    </div>
  );
}

/** A modal question about erasing something. Focus starts on Cancel. */
export function DeleteDialog({
  title,
  lines,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  lines: string[];
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const body = useId();
  // Closed while still in the document, so focus goes back to what opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="confirm confirm--modal"
      role="alertdialog"
      aria-labelledby={heading}
      aria-describedby={body}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 className="confirm__title" id={heading}>
        {title}
      </h2>
      <div id={body} className="muted">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <p className="visually-hidden" role="status">
        {busy ? 'Deleting…' : ''}
      </p>
      <div className="row row--wrap">
        <button type="button" className="btn" ref={cancel} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn--danger" disabled={busy} onClick={onConfirm}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
