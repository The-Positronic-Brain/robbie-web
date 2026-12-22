import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { NoteList } from '@robbie-brain/sdk';
import { FileText, FileX, Mic, PenLine } from 'lucide-react';
import { useClient, useSession } from '../session';
import { Empty, ErrorNote, Loading } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { SpaceFilter, SpaceTag, useViewScope } from '../components/Spaces';
import { writableSpaces } from '../access';
import { useLatest } from '../hooks';
import { formatDuration } from '../voice';
import { groupByDay, noteStage } from '../home';
import { olderThanPage, previewWords } from '../notes';
import { Composer } from './VoiceNotes';
import { TextComposer } from './Notes';

type Note = NoteList['items'][number];
type Kind = '' | 'audio' | 'text';

const PAGE = 50;
const KINDS: [Kind, string][] = [
  ['', 'All'],
  ['audio', 'Voice'],
  ['text', 'Written'],
];

/** Every note, spoken or written, newest first. */
export function AllNotes() {
  const { client } = useClient();
  const { me, subscribe } = useSession();
  const view = useViewScope();
  const latest = useLatest();
  const [params] = useSearchParams();
  const [kind, setKind] = useState<Kind>(() => {
    const asked = params.get('kind');
    return asked === 'audio' || asked === 'text' ? asked : '';
  });
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<NoteList | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const asked = params.get('new');
  const [recording, setRecording] = useState(asked === 'voice');
  const [writing, setWriting] = useState(asked === 'text');
  const canWrite = writableSpaces(me?.spaces ?? []).length > 0;
  const scope = view.ids.join(',');

  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const read = useCallback(
    (cursor?: string) =>
      client.listNotes(scope.split(','), {
        limit: PAGE,
        ...(kind ? { kind } : {}),
        ...(q ? { q } : {}),
        ...(cursor ? { cursor } : {}),
      }),
    [client, scope, kind, q],
  );

  // A changed filter starts over, so rows of the previous one never sit under the new one.
  useEffect(() => setList(null), [read]);

  /** A note was deleted, maybe one further down: every loaded row has to be read again. */
  const dropped = useRef(false);
  const loaded = useRef(0);
  loaded.current = list?.items.length ?? 0;
  const refresh = useCallback(() => {
    if (!scope) return;
    const current = latest();
    const again = dropped.current;
    const upTo = async (rows: number) => {
      let page = await read();
      const items = [...page.items];
      while (page.next_cursor && items.length < rows) {
        page = await read(page.next_cursor);
        items.push(...page.items);
      }
      return { ...page, items };
    };
    (again ? upTo(loaded.current) : read())
      .then((first) => {
        if (!current()) return;
        dropped.current = false;
        setError(null);
        setList((old) => {
          if (again) return first;
          const older = old && olderThanPage(old.items, first.items, first.next_cursor !== null);
          if (!old || !older || older.length === 0) return first;
          return { ...old, total: first.total, items: [...first.items, ...older] };
        });
      })
      .catch((cause: unknown) => {
        if (current()) setError(cause);
      });
  }, [read, scope, latest]);
  useEffect(refresh, [refresh]);

  const loadMore = () => {
    if (!list?.next_cursor) return;
    const current = latest();
    setMore(true);
    read(list.next_cursor)
      .then((page) => {
        if (!current()) return;
        const seen = new Set(list.items.map((n) => n.id));
        setList({
          ...page,
          items: [...list.items, ...page.items.filter((n) => !seen.has(n.id))],
        });
      })
      .catch((cause: unknown) => {
        if (current()) setError(cause);
      })
      .finally(() => setMore(false));
  };

  useEffect(
    () =>
      subscribe((change) => {
        const type = change.eventType ?? '';
        if (/^capture\.(deleted|renamed)$/.test(type)) dropped.current = true;
        if (type.startsWith('capture.') || type.startsWith('claim.')) refresh();
      }),
    [subscribe, refresh],
  );
  // Transcription finishes without an event to say so.
  const working = list?.items.some((n) => ['stored', 'parsed'].includes(n.ingest_state));
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  const days = useMemo(() => groupByDay(list?.items ?? [], (n) => n.captured_at), [list]);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="hexagon" tone="note" icon={FileText} size={44} />
          <div>
            <h1>Notes</h1>
          </div>
        </div>
        {canWrite ? (
          <div className="row">
            <button
              type="button"
              className="btn btn--primary"
              aria-expanded={recording}
              onClick={() => setRecording(true)}
            >
              <Mic size={16} aria-hidden="true" /> Record
            </button>
            <button
              type="button"
              className="btn"
              aria-expanded={writing}
              onClick={() => setWriting(true)}
            >
              <PenLine size={16} aria-hidden="true" /> Write
            </button>
          </div>
        ) : null}
      </div>

      {/* Once open a form stays: closing it would throw away what is being recorded or typed. */}
      {recording ? <Composer onCaptured={refresh} /> : null}
      {writing ? <TextComposer onSaved={refresh} /> : null}

      <div className="notesbar">
        <input
          type="search"
          className="input notesbar__search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="Search notes"
          aria-label="Search notes"
          maxLength={200}
        />
        <fieldset className="segmented">
          <legend className="visually-hidden">Kind of note</legend>
          {KINDS.map(([value, label]) => (
            <label key={label} className="segmented__option">
              <input
                type="radio"
                name="note-kind"
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <SpaceFilter view={view} />
      </div>

      <ErrorNote error={error} />

      {list === null ? (
        error ? null : (
          <Loading />
        )
      ) : (
        <>
          <p className="muted notes__total" role="status">
            {list.total === 1 ? '1 note' : `${list.total} notes`}
          </p>
          {list.items.length === 0 ? (
            <Empty title={q || kind || view.scope ? 'No notes match' : 'No notes yet'}>
              {q || kind || view.scope
                ? 'Try other words, or show all kinds and places.'
                : 'Record or write one; it shows up here.'}
            </Empty>
          ) : (
            days.map(([day, items]) => (
              <section key={day} className="notes__day">
                <h2 className="notes__daymark">{day}</h2>
                <ul className="noterows">
                  {items.map((note) => (
                    <Row key={note.id} note={note} />
                  ))}
                </ul>
              </section>
            ))
          )}
          {list.next_cursor ? (
            <button type="button" className="btn" disabled={more} onClick={loadMore}>
              {more ? 'Loading…' : 'Load more'}
            </button>
          ) : null}
        </>
      )}
    </>
  );
}

function Row({ note }: { note: Note }) {
  const stage = noteStage(note.ingest_state);
  const audio = note.kind === 'audio';
  const preview = previewWords(note.preview, note.ingest_state);
  const { proposed, in_doubt: doubt } = note.claims;
  return (
    <li>
      <Link className="noterow" to={`/notes/${note.id}`}>
        <Glyph
          shape="hexagon"
          tone={stage === 'failed' ? 'danger' : stage === 'ready' ? 'note' : 'muted'}
          outline={stage === 'waiting' ? 'dotted' : stage === 'transcribing' ? 'dashed' : 'solid'}
          corrected={Boolean(note.transcript_edited_at)}
          icon={stage === 'failed' ? FileX : audio ? Mic : FileText}
          size={32}
        />
        <span className="noterow__body">
          <span className="noterow__title">{note.title ?? 'Untitled note'}</span>
          {preview ? <span className="noterow__preview">{preview}</span> : null}
          <span className="noterow__meta">
            <span className="visually-hidden">{audio ? 'Voice note' : 'Written note'}, </span>
            <time dateTime={note.captured_at}>
              {new Date(note.captured_at).toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
            {note.duration_ms !== null ? <span>{formatDuration(note.duration_ms)}</span> : null}
            <SpaceTag spaceId={note.space_id} />
            {stage === 'failed' ? <span className="chip chip--danger">Failed</span> : null}
            {proposed > 0 ? <span className="chip chip--quiet">{proposed} waiting</span> : null}
            {doubt > 0 ? <span className="chip chip--attention">{doubt} in doubt</span> : null}
          </span>
        </span>
      </Link>
    </li>
  );
}
