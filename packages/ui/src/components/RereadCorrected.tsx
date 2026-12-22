import { useEffect, useRef, useState } from 'react';
import { writableSpaces } from '../access';
import { orderSpaces } from '../organizations.ts';
import { rereadAll, rereadWords } from '../corrected';
import { useClient, useSession } from '../session';
import { ErrorNote } from './Bits';

/** Asks for corrected notes of one space to be read again, for those who may write in it. */
export function RereadCorrected({
  viewed,
  onDone,
}: {
  viewed: readonly string[];
  onDone: () => void;
}) {
  const { client } = useClient();
  const { me } = useSession();
  const spaces = orderSpaces(writableSpaces(me?.spaces ?? []));
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState<unknown>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const space =
    spaces.find((s) => s.id === chosen) ?? spaces.find((s) => viewed.includes(s.id)) ?? spaces[0];
  if (!space) return null;

  const run = () => {
    setBusy(true);
    setSaid('');
    setError(null);
    rereadAll(
      () => client.rereadCorrectedNotes(space.id),
      () => here.current,
    )
      .then((total) => {
        setSaid(rereadWords(total));
        onDone();
      })
      .catch((cause: unknown) => {
        if ((cause as { status?: number }).status === 404) {
          setSaid('This server cannot do that yet.');
        } else setError(cause);
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="stack stack--tight reread">
      <div className="row row--wrap">
        {spaces.length > 1 ? (
          <select
            className="select"
            aria-label="Where to refresh"
            value={space.id}
            disabled={busy}
            onChange={(event) => {
              setChosen(event.target.value);
              setSaid('');
            }}
          >
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        <button type="button" className="btn btn--small" disabled={busy} onClick={run}>
          {busy ? 'Asking…' : 'Refresh proposals from corrected notes'}
        </button>
      </div>
      <p className="muted" role="status">
        {said}
      </p>
      <ErrorNote error={error} />
    </div>
  );
}
