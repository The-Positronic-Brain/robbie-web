/** Under a proposal that calls somebody "Voice 1": an invitation to say who that is. */
import { Link } from 'react-router-dom';
import { writableSpaces } from '../access';
import { useSession } from '../session';
import { noNameWords, unnamedVoices, voicesPath } from '../voices.ts';

export function UnnamedVoices({
  statement,
  spaceId,
  noteId,
}: {
  statement: string;
  spaceId: string | undefined;
  /** The note it was read from; without one there is nowhere to lead. */
  noteId?: string | null | undefined;
}) {
  const { me } = useSession();
  const voices = unnamedVoices(statement);
  const may = writableSpaces(me?.spaces ?? []).some((space) => space.id === spaceId);
  if (voices.length === 0 || !may) return null;
  return (
    <p className="unnamed muted">
      {noNameWords(voices)}
      {noteId ? (
        <>
          {' '}
          <Link to={voicesPath(noteId)}>Name voices</Link>
        </>
      ) : null}
    </p>
  );
}
