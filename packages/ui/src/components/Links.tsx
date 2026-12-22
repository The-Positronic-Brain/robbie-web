/**
 * The decisions a person makes about a note and a mission: link it, take it out, or refuse a
 * suggestion. Each says what happened and offers the way back that the server has.
 */
import { useEffect, useRef, useState } from 'react';
import { useClient, useSession } from '../session';
import { writableSpaces } from '../access';
import { ErrorNote } from './Bits';

export interface Pair {
  missionId: string;
  mission: string;
  evidenceId: string;
}

interface Done {
  text: string;
  undo?: { label: string; run: () => void };
}

/** Only somebody who can write to the space decides; a reader sees and nothing more. */
export function useCanDecide(spaceId: string | undefined): boolean {
  const { me } = useSession();
  return writableSpaces(me?.spaces ?? []).some((space) => space.id === spaceId);
}

export function useLinkActions(onChanged: (pair: Pair) => void) {
  const { client } = useClient();
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const run = (pair: Pair, action: Promise<unknown>, after: Done) => {
    setBusy(true);
    setError(null);
    action
      .then(() => {
        setDone(after);
        onChanged(pair);
      })
      .catch((cause: unknown) => {
        if ((cause as { status?: number }).status !== 409) return setError(cause);
        setDone({ text: 'Somebody already linked it.' });
        onChanged(pair);
      })
      .finally(() => setBusy(false));
  };

  const relink = (pair: Pair) =>
    run(pair, client.linkNote(pair.missionId, pair.evidenceId), {
      text: `Linked to ${pair.mission}.`,
    });

  const link = (pair: Pair) =>
    run(pair, client.linkNote(pair.missionId, pair.evidenceId), {
      text: `Linked to ${pair.mission}.`,
      undo: {
        label: 'Undo',
        run: () =>
          run(pair, client.unlinkNote(pair.missionId, pair.evidenceId), {
            text: 'Link undone. It will not be suggested there again.',
          }),
      },
    });

  const unlink = (pair: Pair) =>
    run(pair, client.unlinkNote(pair.missionId, pair.evidenceId), {
      text: `Taken out of ${pair.mission}. It will not be suggested there again.`,
      undo: { label: 'Undo', run: () => relink(pair) },
    });

  const dismiss = (pair: Pair) =>
    run(pair, client.dismissNote(pair.missionId, pair.evidenceId), {
      text: `Dismissed. It will not be suggested for ${pair.mission} again.`,
      // A refusal cannot be taken back into a suggestion; linking is what the server offers.
      undo: { label: 'Link it after all', run: () => relink(pair) },
    });

  return { link, unlink, dismiss, busy, done, error };
}

/** What just happened. It takes the focus, since the button that was pressed is often gone. */
export function LinkNotice({ actions }: { actions: ReturnType<typeof useLinkActions> }) {
  const { done, error, busy } = actions;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) box.current?.focus();
  }, [done]);
  return (
    <>
      <div className="linknotice" role="status" tabIndex={-1} ref={box}>
        {done ? (
          <>
            <span>{done.text}</span>
            {done.undo ? (
              <button
                type="button"
                className="btn btn--small"
                disabled={busy}
                onClick={done.undo.run}
              >
                {done.undo.label}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      <ErrorNote error={error} />
    </>
  );
}
