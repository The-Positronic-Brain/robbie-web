/** What `/notes` and the earlier `/voice` show, by what the server can do. */
import { Navigate, useSearchParams } from 'react-router-dom';
import { Loading } from '../components/Bits';
import { useHousehold } from '../components/Household';
import { AllNotes } from './AllNotes';
import { Notes } from './Notes';
import { VoiceNotes } from './VoiceNotes';

export function NotesRoute() {
  const household = useHousehold();
  if (household === null) return <Loading rows={4} />;
  return household ? <AllNotes /> : <Notes />;
}

export function VoiceRoute() {
  const household = useHousehold();
  const [params] = useSearchParams();
  if (household === null) return <Loading rows={4} />;
  if (!household) return <VoiceNotes />;
  const open = params.get('open');
  const ask = params.has('voices') ? '?voices=name' : '';
  return (
    <Navigate
      to={open ? `/notes/${encodeURIComponent(open)}${ask}` : '/notes?kind=audio'}
      replace
    />
  );
}
