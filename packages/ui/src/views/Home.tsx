import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { MissionListItem } from '@robbie-brain/sdk';
import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  FileText,
  FileX,
  Flag,
  MessageCircleQuestionMark,
  Mic,
  Plus,
  Quote,
  Share2,
  Square,
  TriangleAlert,
  User,
  type LucideIcon,
} from 'lucide-react';
import { useClient, useSession, useVoiceTransport } from '../session';
import { Loading } from '../components/Bits';
import { isAdministrator, organizationRole } from '../access';
import { Destination, SpaceTag, useDestination } from '../components/Spaces';
import { useKeptRecording, KeptRecording, type Take } from '../components/KeptRecording';
import { RecordingSaved, VoicesSwitch, type SavedRecording } from '../components/Capture';
import { MAX_NAME } from '../rename-api';
import { useHousehold } from '../components/Household';
import { SuggestionsRow } from './Suggestions';
import { formatDuration, pickMediaType, useRecorder, type RecordedAudio } from '../voice';
import {
  BrandMark,
  Glyph,
  type GlyphOutline,
  type GlyphShape,
  type GlyphTone,
} from '../components/Glyph';
import {
  NEED_SOURCE,
  groupByDay,
  homeHeadline,
  homeSummary,
  isOpenMission,
  missionStateLabel,
  needWords,
  noteStage,
  type NeedKind,
  type NoteStage,
} from '../home';

/**
 * Home: the first screen after connecting (the phone's home, at desktop width).
 *
 * One sentence says whether anything waits for the person; "Needs you" lists what does, most
 * urgent first, each one step from its screen; capture is the one primary action and stays in
 * view; missions and the notes that came in sit below. Everything here is a summary of lists
 * other screens own, so every row leads to the screen that owns it.
 */

type Read<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'error' };

const SPINE_LIMIT = 8;

export function Home() {
  const { client, spaceIds } = useClient();
  const { subscribe, me } = useSession();
  const administrator = isAdministrator(organizationRole(me, client));
  const [notebook, setNotebook] = useState(false);
  const spaceKey = spaceIds.join(',');

  const [review, setReview] = useState<Read<{ inDoubt: number; proposals: number }>>({
    status: 'loading',
  });
  const [missions, setMissions] = useState<Read<MissionListItem[]>>({ status: 'loading' });
  const household = useHousehold();
  const [notes, setNotes] = useState<Read<SpineItem[]>>({ status: 'loading' });
  const [noteTotal, setNoteTotal] = useState(0);
  const [unread, setUnread] = useState<Read<number>>({ status: 'loading' });

  const loadReview = useCallback(() => {
    if (spaceIds.length === 0)
      return setReview({ status: 'ok', value: { inDoubt: 0, proposals: 0 } });
    client
      .reviewQueue(spaceIds)
      .then(({ items }) => {
        const inDoubt = items.filter((c) => c.needs_review_since).length;
        setReview({ status: 'ok', value: { inDoubt, proposals: items.length - inDoubt } });
      })
      .catch(() => setReview({ status: 'error' }));
  }, [client, spaceKey]);

  const loadMissions = useCallback(() => {
    if (spaceIds.length === 0) return setMissions({ status: 'ok', value: [] });
    client
      .listMissions(spaceIds)
      .then(({ items }) => setMissions({ status: 'ok', value: items }))
      .catch(() => setMissions({ status: 'error' }));
  }, [client, spaceKey]);

  const loadNotes = useCallback(() => {
    if (spaceIds.length === 0) return setNotes({ status: 'ok', value: [] });
    if (household === null) return;
    const read: Promise<[SpineItem[], number]> = household
      ? client
          .listNotes(spaceIds, { limit: 100 })
          .then(({ items, total }) => [
            items.map((n) => ({ ...n, occurred_at: n.captured_at })),
            total,
          ])
      : client
          .listVoiceNotes(spaceIds)
          .then(({ items }) => [items.map((n) => ({ ...n, kind: 'audio' })), items.length]);
    read
      .then(([value, total]) => {
        setNotes({ status: 'ok', value });
        setNoteTotal(total);
      })
      .catch(() => setNotes({ status: 'error' }));
  }, [client, spaceKey, household]);

  const loadUnread = useCallback(() => {
    client
      .notifications()
      .then((response) => setUnread({ status: 'ok', value: response.unread_count }))
      .catch(() => setUnread({ status: 'error' }));
  }, [client]);

  useEffect(loadReview, [loadReview]);
  useEffect(loadMissions, [loadMissions]);
  useEffect(loadNotes, [loadNotes]);
  useEffect(loadUnread, [loadUnread]);

  // Best-effort like every other use of the stream: a dropped frame costs a visit, not truth.
  useEffect(
    () =>
      subscribe((change) => {
        const type = change.eventType ?? '';
        if (type.startsWith('claim.')) loadReview();
        if (type === 'capture.deleted' || /^(mission|open_loop)\./.test(type)) loadMissions();
        if (type.startsWith('capture.')) loadNotes();
        if (type === 'notification.created') loadUnread();
      }),
    [subscribe, loadReview, loadMissions, loadNotes, loadUnread],
  );

  // A note in flight has no event that says it finished, so this polls while one is.
  const inFlight =
    notes.status === 'ok' &&
    notes.value.some(
      (note) =>
        noteStage(note.ingest_state) !== 'ready' && noteStage(note.ingest_state) !== 'failed',
    );
  useEffect(() => {
    if (!inFlight) return;
    const timer = setInterval(loadNotes, 5000);
    return () => clearInterval(timer);
  }, [inFlight, loadNotes]);

  const known = <T, R>(read: Read<T>, pick: (value: T) => R): R | null | undefined =>
    read.status === 'ok' ? pick(read.value) : read.status === 'error' ? null : undefined;

  const counts = {
    'in-doubt': known(review, (r) => r.inDoubt),
    proposals: known(review, (r) => r.proposals),
    questions: known(missions, (list) =>
      list
        .filter((m) => isOpenMission(m.state))
        .reduce((sum, m) => sum + (Number(m.open_loop_count) || 0), 0),
    ),
    unread: known(unread, (n) => n),
    'failed-notes': known(
      notes,
      (list) => list.filter((n) => noteStage(n.ingest_state) === 'failed').length,
    ),
  };
  const loading = Object.values(counts).some((value) => value === undefined);
  const summary = homeSummary(
    Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v === undefined ? 0 : v])),
  );
  // While anything is still on its way the sentence waits too, so it never says "all caught
  // up" a second before the review queue answers with four proposals.
  const headline =
    loading && summary.total === 0 ? 'Checking what needs you…' : homeHeadline(summary);

  // An account that only administers has an empty notebook, and that is not its home.
  if (administrator && !notebook) {
    const reads = [review, missions, notes];
    if (reads.some((read) => read.status === 'loading')) return <Loading rows={4} />;
    const empty =
      review.status === 'ok' &&
      review.value.inDoubt + review.value.proposals === 0 &&
      missions.status === 'ok' &&
      missions.value.length === 0 &&
      notes.status === 'ok' &&
      notes.value.length === 0;
    if (empty) return <AdministratorHome onNotebook={() => setNotebook(true)} />;
  }

  return (
    <div className="home">
      <header className="home__head">
        <BrandMark size={44} />
        <div>
          <h1 className="home__headline" aria-live="polite">
            {headline}
          </h1>
          <p className="home__sub">
            Capture what happened; Robbie turns it into claims you can check, and asks you when it
            is unsure.
          </p>
        </div>
      </header>

      <div className="home__grid">
        <div className="home__main">
          <section className="home__section" aria-labelledby="needs-title">
            <div className="home__title-row">
              <h2 id="needs-title">Needs you</h2>
            </div>
            <NeedsYou
              loading={loading}
              summary={summary}
              retry={() => {
                if (review.status === 'error') loadReview();
                if (missions.status === 'error') loadMissions();
                if (notes.status === 'error') loadNotes();
                if (unread.status === 'error') loadUnread();
              }}
            />
            <nav className="home__shortcuts" aria-label="What Robbie knows">
              <Shortcut
                to="/search"
                icon={BookOpen}
                tone="claim"
                label="What I know"
                detail="Ask about anything held"
              />
              <Shortcut
                to="/graph"
                icon={Share2}
                tone="entity"
                label="Belief map"
                detail="How it connects"
              />
              <Shortcut
                to="/entities"
                icon={User}
                tone="entity"
                label="People and places"
                detail="Who and where"
              />
            </nav>
          </section>

          <MissionStrip read={missions} retry={loadMissions} />

          <SuggestionsRow />

          <Spine read={notes} total={noteTotal} all={household === true} retry={loadNotes} />
        </div>

        <aside className="home__side" aria-label="Capture">
          <CaptureDock onCaptured={loadNotes} />
        </aside>
      </div>
    </div>
  );
}

function AdministratorHome({ onNotebook }: { onNotebook: () => void }) {
  const { me } = useSession();
  return (
    <div className="home adminhome">
      <header className="home__head">
        <BrandMark size={44} />
        <div>
          <h1 className="home__headline">Hello, {me?.user.display_name}</h1>
          <p className="home__sub">
            This account manages who can use Robbie. You can&rsquo;t see anyone&rsquo;s Personal
            notes.
          </p>
        </div>
      </header>
      <section className="panel stack">
        <h2>Accounts for your household</h2>
        <p className="muted measure">
          Add each person, hand them their setup code, and they choose their own password. For notes
          of your own, it is best to add yourself as a second, ordinary account.
        </p>
        <div className="row row--wrap">
          <Link className="btn btn--primary" to="/people">
            Manage people
          </Link>
          <Link className="btn" to="/spaces">
            Organizations
          </Link>
          <button type="button" className="btn" onClick={onNotebook}>
            Take notes with this account
          </button>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Needs you
// ---------------------------------------------------------------------------------------------

interface NeedLook {
  shape: GlyphShape;
  outline: GlyphOutline;
  tone: GlyphTone;
  icon: LucideIcon;
  to: string;
  /** What following the row does, for a screen reader. */
  opens: string;
}

/** Each need drawn as what it is about: the map's shape for its kind, and its colour. */
const NEED_LOOK: Record<NeedKind, NeedLook> = {
  'in-doubt': {
    shape: 'square',
    outline: 'solid',
    tone: 'warning',
    icon: TriangleAlert,
    to: '/review',
    opens: 'Opens review',
  },
  proposals: {
    shape: 'square',
    outline: 'dashed',
    tone: 'claim',
    icon: Quote,
    to: '/review',
    opens: 'Opens review',
  },
  questions: {
    shape: 'diamond',
    outline: 'solid',
    tone: 'mission',
    icon: MessageCircleQuestionMark,
    to: '/questions',
    opens: 'Opens open questions',
  },
  unread: {
    shape: 'circle',
    outline: 'solid',
    tone: 'accent',
    icon: Bell,
    to: '/inbox',
    opens: 'Opens the inbox',
  },
  'failed-notes': {
    shape: 'hexagon',
    outline: 'solid',
    tone: 'danger',
    icon: FileX,
    to: '/voice',
    opens: 'Opens voice notes',
  },
};

function NeedsYou({
  loading,
  summary,
  retry,
}: {
  loading: boolean;
  summary: ReturnType<typeof homeSummary>;
  retry: () => void;
}) {
  const rows: ReactNode[] = summary.needs.map((need) => {
    const look = NEED_LOOK[need.kind];
    const words = needWords(need.kind, need.count);
    return (
      <li key={need.kind}>
        <Link
          className={`need need--${look.tone}`}
          to={look.to}
          aria-label={`${need.count} ${words}. ${look.opens}`}
        >
          <Glyph
            shape={look.shape}
            outline={look.outline}
            tone={look.tone}
            icon={look.icon}
            size={44}
          />
          <span className="need__count">{need.count}</span>
          <span className="need__words">{words}</span>
          <ChevronRight className="need__chev" size={20} aria-hidden="true" />
        </Link>
      </li>
    );
  });

  // A source that could not be read gets a row of its own that says so. One row per screen,
  // since in doubt and proposals both come from the review queue.
  const unknownSources = [...new Set(summary.unknown.map((kind) => NEED_SOURCE[kind]))];
  for (const source of unknownSources) {
    const kind = summary.unknown.find((k) => NEED_SOURCE[k] === source)!;
    const look = NEED_LOOK[kind];
    rows.push(
      <li key={`unknown-${source}`}>
        <Link
          className="need need--unknown"
          to={look.to}
          aria-label={`${source}: not checked yet. Open it to see what is waiting.`}
        >
          <Glyph shape={look.shape} outline="dashed" tone="muted" icon={look.icon} size={44} />
          <span className="need__text">
            <span className="need__title">{source}</span>
            <span className="need__detail">Not checked yet. Open it to see what is waiting.</span>
          </span>
          <ChevronRight className="need__chev" size={20} aria-hidden="true" />
        </Link>
      </li>,
    );
  }

  return (
    <div className="needs" aria-busy={loading}>
      {rows.length > 0 ? <ul className="needs__list">{rows}</ul> : null}
      {loading && summary.needs.length === 0 ? (
        <div className="needs__loading" aria-label="Checking what needs you">
          {[0, 1].map((i) => (
            <div key={i} className="need need--ghost">
              <Glyph shape="square" outline="dotted" tone="muted" icon={Quote} size={44} />
              <span className="skeleton" style={{ width: `${46 - i * 12}%` }} />
            </div>
          ))}
        </div>
      ) : null}
      {summary.allClear ? (
        <div className="need need--calm">
          <Glyph shape="circle" tone="note" icon={Check} size={44} filled />
          <span className="need__text">
            <span className="need__title">Nothing is waiting for you</span>
            <span className="need__detail">
              New proposals from your notes, and anything in doubt, will show up here.
            </span>
          </span>
        </div>
      ) : null}
      {summary.unknown.length > 0 && !loading ? (
        <button type="button" className="btn btn--small needs__retry" onClick={retry}>
          Check again
        </button>
      ) : null}
    </div>
  );
}

function Shortcut({
  to,
  icon: Icon,
  tone,
  label,
  detail,
}: {
  to: string;
  icon: LucideIcon;
  tone: GlyphTone;
  label: string;
  detail: string;
}) {
  return (
    <Link className={`shortcut shortcut--${tone}`} to={to}>
      <Icon className="shortcut__icon" size={22} aria-hidden="true" />
      <span>
        <span className="shortcut__label">{label}</span>
        <span className="shortcut__detail">{detail}</span>
      </span>
    </Link>
  );
}

// ---------------------------------------------------------------------------------------------
// Missions
// ---------------------------------------------------------------------------------------------

function MissionStrip({ read, retry }: { read: Read<MissionListItem[]>; retry: () => void }) {
  const open = read.status === 'ok' ? read.value.filter((m) => isOpenMission(m.state)) : [];
  // Blocked first: a blocked mission is the one most likely to need a person.
  const order = ['blocked', 'review', 'active', 'draft'];
  const sorted = [...open].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));

  return (
    <section className="home__section" aria-labelledby="missions-title">
      <div className="home__title-row">
        <h2 id="missions-title">
          Missions
          {read.status === 'ok' ? <span className="home__count">{open.length} open</span> : null}
        </h2>
        <Link className="home__more" to="/missions">
          All missions
        </Link>
      </div>
      {read.status === 'loading' ? (
        <div className="strip" aria-busy="true" aria-label="Loading missions">
          {[0, 1, 2].map((i) => (
            <div key={i} className="strip__card strip__card--ghost">
              <Glyph shape="diamond" outline="dotted" tone="muted" icon={Flag} size={36} />
              <span className="skeleton" style={{ width: 120 }} />
            </div>
          ))}
        </div>
      ) : read.status === 'error' ? (
        <Unreadable what="Missions" retry={retry} />
      ) : (
        <ul className="strip">
          {sorted.map((mission) => {
            const blocked = mission.state === 'blocked';
            const loops = Number(mission.open_loop_count) || 0;
            const doubt = Number(mission.claims_needing_review) || 0;
            return (
              <li key={mission.id}>
                <Link
                  className={`strip__card${blocked ? ' strip__card--blocked' : ''}`}
                  to={`/missions/${mission.id}`}
                >
                  <Glyph
                    shape="diamond"
                    outline={mission.state === 'draft' ? 'dashed' : 'solid'}
                    tone={blocked ? 'warning' : 'mission'}
                    icon={Flag}
                    size={36}
                    filled={mission.state === 'active'}
                  />
                  <span className="strip__text">
                    <span className="strip__title">{mission.title}</span>
                    <span className="strip__meta">
                      {missionStateLabel(mission.state)}
                      {loops > 0 ? `, ${loops} open` : ''}
                      {doubt > 0 ? `, ${doubt} in doubt` : ''}
                    </span>
                    <SpaceTag spaceId={mission.space_id} />
                  </span>
                </Link>
              </li>
            );
          })}
          <li>
            <Link className="strip__card strip__card--new" to="/missions?new=1">
              <span className="strip__plus" aria-hidden="true">
                <Plus size={20} />
              </span>
              <span className="strip__text">
                <span className="strip__title">New mission</span>
                <span className="strip__meta">A goal and what would finish it</span>
              </span>
            </Link>
          </li>
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// The notes spine
// ---------------------------------------------------------------------------------------------

const STAGE_OUTLINE: Record<NoteStage, GlyphOutline> = {
  waiting: 'dotted',
  transcribing: 'dashed',
  ready: 'solid',
  failed: 'solid',
};
const STAGE_TONE: Record<NoteStage, GlyphTone> = {
  waiting: 'muted',
  transcribing: 'claim',
  ready: 'note',
  failed: 'danger',
};
const STAGE_WORDS: Record<NoteStage, string> = {
  waiting: 'Waiting to be transcribed',
  transcribing: 'Transcribing',
  ready: 'Transcribed',
  failed: 'Transcription failed',
};

/** A row of the spine, from either list. */
interface SpineItem {
  id: string;
  space_id: string;
  kind: string;
  title: string | null;
  occurred_at?: string | null;
  created_at: string;
  duration_ms: number | null;
  ingest_state: string;
  transcript_edited_at?: string | null;
  speaker_count?: number | null;
  diarization_unavailable?: boolean;
  ingest_error?: string | null;
}

function Spine({
  read,
  total,
  all,
  retry,
}: {
  read: Read<SpineItem[]>;
  total: number;
  /** Written notes too, and each has its own page. */
  all: boolean;
  retry: () => void;
}) {
  const notes = read.status === 'ok' ? read.value.slice(0, SPINE_LIMIT) : [];
  const days = useMemo(() => groupByDay(notes, (n) => n.occurred_at ?? n.created_at), [notes]);

  return (
    <section className="home__section" aria-labelledby="notes-title">
      <div className="home__title-row">
        <h2 id="notes-title">
          Notes
          {read.status === 'ok' && total > 0 ? <span className="home__count">{total}</span> : null}
        </h2>
        <Link className="home__more" to={all ? '/notes' : '/voice'}>
          {all ? 'All notes' : 'All voice notes'}
        </Link>
      </div>

      {read.status === 'loading' ? (
        <ol className="spine" aria-busy="true" aria-label="Loading your notes">
          {[0, 1, 2].map((i) => (
            <li key={i} className="spine__note spine__note--ghost">
              <span className="spine__node">
                <Glyph shape="hexagon" outline="dotted" tone="muted" icon={Mic} size={34} />
              </span>
              <span className="skeleton" style={{ width: `${54 - i * 10}%`, marginTop: 14 }} />
            </li>
          ))}
        </ol>
      ) : read.status === 'error' ? (
        <Unreadable what="Notes" retry={retry} />
      ) : notes.length === 0 ? (
        <div className="spine-empty">
          <Glyph shape="hexagon" outline="dotted" tone="note" icon={Mic} size={52} />
          <div>
            <p className="spine-empty__title">Nothing recorded yet</p>
            <p className="muted">
              Record or write your first note. It shows up here, and its outline fills in as it is
              transcribed.
            </p>
          </div>
        </div>
      ) : (
        <ol className="spine">
          {days.map(([day, items]) => (
            <li key={day} className="spine__day">
              <h3 className="spine__daymark">{day}</h3>
              <ol>
                {items.map((note) => (
                  <SpineNote key={note.id} note={note} all={all} />
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SpineNote({ note, all }: { note: SpineItem; all: boolean }) {
  const audio = note.kind === 'audio';
  const stage = noteStage(note.ingest_state);
  const corrected = Boolean(note.transcript_edited_at);
  const title = note.title?.trim() || 'Untitled note';
  const at = note.occurred_at ?? note.created_at;
  const voices = note.speaker_count ?? 0;

  return (
    <li className="spine__note">
      <Link
        className="spine__link"
        to={all ? `/notes/${note.id}` : `/voice?open=${encodeURIComponent(note.id)}`}
      >
        <span className="spine__node">
          <Glyph
            shape="hexagon"
            outline={STAGE_OUTLINE[stage]}
            tone={STAGE_TONE[stage]}
            icon={stage === 'failed' ? FileX : audio ? Mic : FileText}
            filled={stage === 'ready'}
            corrected={corrected}
            size={34}
          />
        </span>
        <span className="spine__body">
          <span className="spine__top">
            <span className="spine__title">{title}</span>
            <time className="spine__time" dateTime={at}>
              {timeOfDay(at)}
            </time>
          </span>
          <span className="spine__meta">
            {audio ? <span>{formatDuration(note.duration_ms ?? 0)}</span> : null}
            <SpaceTag spaceId={note.space_id} />
            {stage !== 'ready' ? (
              <span className={`spine__stage spine__stage--${stage}`}>
                {audio
                  ? STAGE_WORDS[stage]
                  : stage === 'failed'
                    ? 'Failed'
                    : 'Still being processed'}
              </span>
            ) : null}
            {voices > 1 ? <span className="tag">{voices} voices</span> : null}
            {corrected ? <span className="tag tag--gold">Corrected</span> : null}
            {note.diarization_unavailable ? <span className="tag">One voice only</span> : null}
          </span>
          {note.ingest_error ? <span className="spine__error">{note.ingest_error}</span> : null}
        </span>
      </Link>
    </li>
  );
}

function timeOfDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function Unreadable({ what, retry }: { what: string; retry: () => void }) {
  return (
    <div className="unreadable" role="status">
      <p>
        <strong>{what} could not be read.</strong> The Brain Server did not answer; nothing here has
        been lost.
      </p>
      <button type="button" className="btn btn--small" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------------------------

/** The capture dock: write a note, or record one where this client can reach a microphone. */
export function CaptureDock({ onCaptured }: { onCaptured?: () => void }) {
  const { spaceIds } = useSession();
  const destination = useDestination();
  const { spaceId, spaces } = destination;
  const [several, setSeveral] = useState(false);

  if (spaceIds.length > 0 && spaces.length === 0) {
    return (
      <div className="dock">
        <h2 className="dock__title">Capture</h2>
        <p className="muted">
          This session can only read, so it cannot save notes. Ask somebody for write access.
        </p>
      </div>
    );
  }
  if (spaces.length === 0) return null;
  const spaceName = destination.space?.name ?? '';

  return (
    <div className="dock">
      <div className="dock__head">
        <h2 className="dock__title">Capture</h2>
        <div className="chips">
          <Destination destination={destination} />
          {canRecord() ? <VoicesSwitch several={several} onChange={setSeveral} /> : null}
        </div>
      </div>
      {spaceId ? null : (
        <p className="muted" role="status">
          Choose where notes are saved before you write or record one.
        </p>
      )}
      <VoiceCapture
        spaceId={spaceId}
        spaceName={spaceName}
        several={several}
        setSeveral={setSeveral}
        onCaptured={onCaptured}
      />
      <TextCapture spaceId={spaceId} spaceName={spaceName} onCaptured={onCaptured} />
    </div>
  );
}

function TextCapture({
  spaceId,
  spaceName,
  onCaptured,
}: {
  spaceId: string;
  spaceName: string;
  onCaptured?: (() => void) | undefined;
}) {
  const { client } = useClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || busy || !spaceId) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    client
      .capture({ space_id: spaceId, text, media_type: 'text/markdown' })
      .then(() => {
        // Cleared only once the server has it: a failure leaves the words where they were.
        setText('');
        setSaved(`Saved to ${spaceName}. Robbie will read it and propose what it finds.`);
        onCaptured?.();
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
  };

  return (
    <form className="dock__write" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="dock-text">
        Write a note
      </label>
      <textarea
        id="dock-text"
        className="textarea dock__textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKey}
        placeholder="Or write it down: what happened, what you decided, what you are wondering."
        rows={4}
      />
      <div className="dock__actions">
        <span className="dock__hint">Ctrl + Enter saves. Markdown works.</span>
        <button className="btn btn--primary" disabled={busy || !text.trim() || !spaceId}>
          <FileText size={16} aria-hidden="true" />
          {busy ? 'Saving…' : 'Save note'}
        </button>
      </div>
      <p className="dock__status" role="status">
        {saved}
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

const canRecord = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.mediaDevices?.getUserMedia === 'function' &&
  pickMediaType() !== null;

function VoiceCapture({
  spaceId,
  spaceName,
  several,
  setSeveral,
  onCaptured,
}: {
  spaceId: string;
  spaceName: string;
  several: boolean;
  setSeveral: (several: boolean) => void;
  onCaptured?: (() => void) | undefined;
}) {
  const { client } = useClient();
  const transport = useVoiceTransport();
  const recorder = useRecorder();
  const [progress, setProgress] = useState<number | null>(null);
  const [saved, setSaved] = useState<SavedRecording | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const supported = useRef(canRecord()).current;

  const kept = useKeptRecording(recorder, (audio) => send(audio, { spaceId, spaceName }));

  const send = useCallback(
    (audio: RecordedAudio | Take, to: { spaceId: string; spaceName: string }) => {
      const take: Take = 'several' in audio ? audio : { ...audio, title: title.trim(), several };
      setTitle('');
      setSeveral(false);
      setSaved(null);
      setProgress(0);
      setError(null);
      transport
        .upload(
          client,
          take,
          {
            spaceId: to.spaceId,
            ...(take.title ? { title: take.title } : {}),
            ...(take.several ? { diarize: true } : {}),
          },
          setProgress,
        )
        .then(({ evidenceId }) => {
          setSaved({ evidenceId, spaceName: to.spaceName, title: take.title });
          onCaptured?.();
        })
        .catch((cause: unknown) => {
          kept.keep(take);
          setError(cause instanceof Error ? cause.message : String(cause));
        })
        .finally(() => setProgress(null));
    },
    [client, transport, title, several, setSeveral, onCaptured, kept.keep],
  );

  if (!supported) {
    return (
      <p className="dock__novoice muted">
        This window cannot reach a microphone, so notes here are written. The phone app records.
      </p>
    );
  }

  const live = recorder.state === 'recording';
  const busy =
    progress !== null || recorder.state === 'stopping' || recorder.state === 'requesting';

  return (
    <div className={`dock__voice${live ? ' dock__voice--live' : ''}`}>
      <button
        type="button"
        className="orb"
        aria-label={live ? 'Stop and save the recording' : 'Record a voice note'}
        aria-pressed={live}
        disabled={busy || (!live && !spaceId)}
        onClick={() => {
          setSaved(null);
          if (!live) return recorder.start();
          void recorder.stop().then((audio) => audio && send(audio, { spaceId, spaceName }));
        }}
        style={{ ['--level' as string]: live ? recorder.level.toFixed(3) : '0' }}
      >
        <span className="orb__ring" aria-hidden="true" />
        {live ? (
          <Square size={26} aria-hidden="true" fill="currentColor" />
        ) : (
          <Mic size={30} aria-hidden="true" />
        )}
      </button>
      <div className="dock__voicetext">
        {live ? (
          <>
            <p className="dock__clock" aria-live="off">
              <span className="dock__rec" aria-hidden="true" /> Recording{' '}
              <span className="mono">{formatDuration(recorder.elapsedMs)}</span>
            </p>
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Name (optional)"
              aria-label="Name (optional)"
              maxLength={MAX_NAME}
            />
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                recorder.cancel();
                setTitle('');
                setSeveral(false);
              }}
            >
              Discard
            </button>
          </>
        ) : progress !== null ? (
          <p role="status">Sending… {Math.round(progress * 100)}%</p>
        ) : (
          <>
            <p className="dock__lead">Record a voice note</p>
            <p className="dock__hint">Saved the moment you stop. Robbie transcribes it.</p>
          </>
        )}
        <RecordingSaved
          saved={saved}
          onDone={() => setSaved(null)}
          onRenamed={() => onCaptured?.()}
        />
        {recorder.error || error ? (
          <p className="error" role="alert">
            {recorder.error ?? error}
          </p>
        ) : null}
        <KeptRecording
          kept={kept}
          destination={spaceName}
          onSend={(audio) => spaceId && send(audio, { spaceId, spaceName })}
        />
      </div>
    </div>
  );
}
