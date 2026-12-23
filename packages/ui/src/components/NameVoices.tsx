/** "Name the voices": one field per voice of a recording, saved as one correction. */
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Play } from 'lucide-react';
import type { TranscriptSegment } from '@robbie-brain/sdk';
import { MAX_SPEAKER, quote, renameSegments, voicesOf } from '../voices.ts';
import { formatDuration } from '../voice';

export function NameVoicesDialog({
  lines,
  focus,
  onPlay,
  save,
  onClose,
}: {
  lines: TranscriptSegment[];
  /** The label of the voice to start on. */
  focus?: string | undefined;
  onPlay?: ((line: TranscriptSegment) => void) | undefined;
  /** Rejects with why; the dialog then stays open. */
  save: (segments: { id: string; speaker: string }[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<HTMLInputElement>(null);
  const heading = useId();
  const id = useId();
  // As they were when it opened: trying again sends the same lines.
  const [heard] = useState(lines);
  const voices = voicesOf(heard);
  const first = voices.find((v) => v.label === focus) ?? voices.find((v) => v.unnamed) ?? voices[0];
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(voices.map((v) => [v.label, v.unnamed ? '' : v.label])),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const segments = renameSegments(heard, typed);

  // Focused in the same turn as the tap, which is what brings up a phone's keyboard.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    start.current?.focus();
    start.current?.select();
    return () => element?.close();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || segments.length === 0) return;
    setBusy(true);
    setProblem('');
    try {
      await save(segments);
      onClose();
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      setProblem(
        status === undefined
          ? 'The names were not saved: the server could not be reached.'
          : `The names were not saved: ${(cause as Error).message}`,
      );
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="confirm confirm--modal namevoices"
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
      <form className="namevoices__form" onSubmit={(event) => void submit(event)}>
        <h2 className="confirm__title" id={heading}>
          Name the voices
        </h2>
        <ul className="namevoices__list">
          {voices.map((voice, at) => (
            <li key={voice.label} className="namevoices__row">
              <label className="namevoices__name" htmlFor={`${id}-${at}`}>
                {voice.name}
              </label>
              <p className="namevoices__quote muted" id={`${id}-${at}-quote`}>
                “{quote(voice.longest.content)}”
              </p>
              <div className="namevoices__field">
                {onPlay && voice.longest.start_ms !== null ? (
                  <button
                    type="button"
                    className="btn btn--small namevoices__play"
                    aria-label={`Play ${voice.name} at ${formatDuration(voice.longest.start_ms)}`}
                    title="Play this line"
                    onClick={() => onPlay(voice.longest)}
                  >
                    <Play size={14} aria-hidden="true" />
                  </button>
                ) : null}
                <input
                  id={`${id}-${at}`}
                  ref={voice === first ? start : undefined}
                  className="input"
                  value={typed[voice.label] ?? ''}
                  placeholder="Name"
                  maxLength={MAX_SPEAKER}
                  readOnly={busy}
                  autoComplete="off"
                  aria-describedby={`${id}-${at}-quote`}
                  onChange={(event) =>
                    setTyped((all) => ({ ...all, [voice.label]: event.target.value }))
                  }
                />
              </div>
            </li>
          ))}
        </ul>
        {problem ? (
          <p className="error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="row row--wrap">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={busy || segments.length === 0}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
