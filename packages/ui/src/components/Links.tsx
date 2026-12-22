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
  /** Which decision the person was looking at; 0 when nobody had decided. */
  version?: number | undefined;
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

type Verb = 'link' | 'unlink' | 'dismiss';

/** `stale` is true when the screen was behind and has to be read again. */
export function useLinkActions(onChanged: (pair: Pair, stale: boolean) => void) {
  const { client } = useClient();
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  /** Somebody else decided first. Say what stands; the person chooses again, or not. */
  const standing = async (pair: Pair, verb: Verb): Promise<string> => {
    const now = await client.noteMissions(pair.evidenceId).catch(() => null);
    if (!now) return 'Somebody else decided this meanwhile. Look again before choosing.';
    const linked = now.confirmed.some((m) => m.mission_id === pair.missionId);
    if (linked && verb === 'dismiss') return 'Somebody already linked it.';
    return `Somebody else decided this meanwhile. The note is ${
      linked ? 'linked' : 'not linked'
    } to ${pair.mission}.`;
  };

  const send = (pair: Pair, verb: Verb) => {
    const args = [pair.missionId, pair.evidenceId, undefined, pair.version] as const;
    if (verb === 'link') return client.linkNote(...args);
    return verb === 'unlink' ? client.unlinkNote(...args) : client.dismissNote(...args);
  };

  const run = (pair: Pair, verb: Verb, after: (decided: Pair) => Done) => {
    setBusy(true);
    setError(null);
    send(pair, verb)
      .then((result) => {
        // A way back names the decision that was just made.
        setDone(after({ ...pair, version: result.decision_version }));
        onChanged(pair, false);
      })
      .catch(async (cause: unknown) => {
        const { status } = cause as { status?: number };
        if (status === 409) {
          setDone({ text: await standing(pair, verb) });
          return onChanged(pair, true);
        }
        setError(cause);
        // Gone, or no longer visible: what is on screen has to be read again.
        if (status === 404) onChanged(pair, true);
      })
      .finally(() => setBusy(false));
  };

  const relink = (pair: Pair) => run(pair, 'link', () => ({ text: `Linked to ${pair.mission}.` }));

  const link = (pair: Pair) =>
    run(pair, 'link', (decided) => ({
      text: `Linked to ${pair.mission}.`,
      undo: {
        label: 'Undo',
        run: () =>
          run(decided, 'unlink', () => ({
            text: 'Link undone. It will not be suggested there again.',
          })),
      },
    }));

  const unlink = (pair: Pair) =>
    run(pair, 'unlink', (decided) => ({
      text: `Taken out of ${pair.mission}. It will not be suggested there again.`,
      undo: { label: 'Undo', run: () => relink(decided) },
    }));

  const dismiss = (pair: Pair) =>
    run(pair, 'dismiss', (decided) => ({
      text: `Dismissed. It will not be suggested for ${pair.mission} again.`,
      // A refusal cannot be taken back into a suggestion; linking is what the server offers.
      undo: { label: 'Link it after all', run: () => relink(decided) },
    }));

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
