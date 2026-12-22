import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import type { NoteDetail } from '@robbie-brain/sdk';
import { useClient, useSession } from '../session';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { DeleteNote } from '../components/DeleteNote';
import { useHousehold } from '../components/Household';
import { NoteMissionsPanel } from '../components/NoteMissionsPanel';
import { SpaceTag } from '../components/Spaces';
import { formatDuration } from '../voice';
import { isMissingRoute } from '../notes';
import { useLatest } from '../hooks';
import { useCitableMissions, VoiceNoteBody } from './VoiceNotes';

/** One note: its recording or its words, and the missions it belongs to. */
export function NotePage() {
  const { noteId = '' } = useParams();
  const household = useHousehold();
  if (household === null) return <Loading rows={4} />;
  if (!household) return <Navigate to="/notes" replace />;
  return <OneNote key={noteId} noteId={noteId} />;
}

function OneNote({ noteId }: { noteId: string }) {
  const { client } = useClient();
  const { subscribe } = useSession();
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [error, setError] = useState<unknown>(null);

  /** Another device deleted a note while this one was open. */
  const [deletion, setDeletion] = useState(false);
  const deletingHere = useRef(false);
  const onDeleting = useCallback((value: boolean) => {
    deletingHere.current = value;
  }, []);

  const latest = useLatest();
  const load = useCallback(() => {
    if (deletingHere.current) return;
    const current = latest();
    client
      .note(noteId)
      .then((found) => {
        if (!current()) return;
        setNote(found);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!current()) return;
        // Removed, or no longer this person's to read: its content does not stay up.
        if (isMissingRoute(cause)) setNote(null);
        setError(cause);
      });
  }, [client, noteId, latest]);
  useEffect(load, [load]);
  useEffect(
    () =>
      subscribe((change) => {
        const type = change.eventType ?? '';
        if (deletingHere.current) return;
        if (type === 'capture.deleted') setDeletion(true);
        if (type.startsWith('capture.') || type.startsWith('claim.')) load();
      }),
    [subscribe, load],
  );
  const working = note !== null && ['received', 'stored', 'parsed'].includes(note.ingest_state);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [working, load]);

  const crumb = (
    <p className="crumb">
      <Link to="/notes">Notes</Link>
    </p>
  );
  if (!note) {
    if (!error) return <Loading rows={4} />;
    return (
      <div className="stack">
        {crumb}
        {isMissingRoute(error) && deletion ? (
          <WasDeleted />
        ) : isMissingRoute(error) ? (
          <Empty title="This note is not available">It may have been removed.</Empty>
        ) : (
          <ErrorNote error={error} />
        )}
      </div>
    );
  }

  const { proposed, accepted, in_doubt: doubt } = note.claims;
  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          {crumb}
          <h1>{note.title ?? 'Untitled note'}</h1>
          <p className="noterow__meta">
            <time dateTime={note.captured_at}>{new Date(note.captured_at).toLocaleString()}</time>
            {note.duration_ms !== null ? <span>{formatDuration(note.duration_ms)}</span> : null}
            <SpaceTag spaceId={note.space_id} />
            {accepted > 0 ? <span>{accepted} accepted</span> : null}
            {proposed > 0 ? <Link to="/review">{proposed} waiting</Link> : null}
            {doubt > 0 ? <Link to="/review">{doubt} in doubt</Link> : null}
          </p>
        </div>
      </div>
      <ErrorNote error={error} />
      {note.kind === 'audio' ? <Recording note={note} onChanged={load} /> : <Words note={note} />}
      <NoteMissionsPanel noteId={note.id} spaceId={note.space_id} onGone={load} />
      <DeleteNote
        noteId={note.id}
        audio={note.kind === 'audio'}
        spaceId={note.space_id}
        onDeleting={onDeleting}
      />
    </>
  );
}

function WasDeleted() {
  const back = useRef<HTMLAnchorElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <div role="alert">
      <Empty title="This note was deleted">
        <Link ref={back} to="/notes">
          Back to notes
        </Link>
      </Empty>
    </div>
  );
}

function Recording({ note, onChanged }: { note: NoteDetail; onChanged: () => void }) {
  const missions = useCitableMissions();
  return (
    <Panel title="Recording">
      <VoiceNoteBody note={note} missions={missions} onChanged={onChanged} />
    </Panel>
  );
}

function Words({ note }: { note: NoteDetail }) {
  if (note.segments.length === 0) {
    return (
      <Panel title="Note">
        <p className="muted" role="status">
          {note.ingest_state === 'failed'
            ? 'This note could not be processed.'
            : 'Still being processed.'}
        </p>
        {note.unprocessed_text ? <p className="notetext">{note.unprocessed_text}</p> : null}
      </Panel>
    );
  }
  let heading = '';
  return (
    <Panel title="Note">
      {note.segments.map((segment) => {
        const next = segment.heading_path?.join(' · ') ?? '';
        const title = next !== heading ? next : '';
        heading = next;
        return (
          <div key={segment.id}>
            {title ? <h3>{title}</h3> : null}
            <p className="notetext">{segment.content}</p>
          </div>
        );
      })}
    </Panel>
  );
}
