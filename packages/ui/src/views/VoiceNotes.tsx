import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AudioEvidence, AudioEvidenceDetail, TranscriptSegment } from '@robbie-brain/sdk';
import { useClient, useSession, useVoiceTransport } from '../session';
import { isRefreshed } from '../corrected';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { formatDuration, useRecorder, type RecordedAudio } from '../voice';
import { FileX, Mic, Square } from 'lucide-react';
import { Glyph } from '../components/Glyph';
import {
  Destination,
  SpaceFilter,
  SpaceTag,
  useDestination,
  useViewScope,
} from '../components/Spaces';
import { useKeptRecording, KeptRecording, type Take } from '../components/KeptRecording';
import { RecordingSaved, VoicesSwitch, type SavedRecording } from '../components/Capture';
import { useLatest } from '../hooks';
import { writableSpaces } from '../access';
import { noteStage } from '../home';
import { NameVoicesDialog } from '../components/NameVoices';
import { batches, storedSpeaker, toneByLabel, voiceName, voicesOf } from '../voices.ts';

/**
 * Voice notes (spec §2.2, §2.3, §18).
 *
 * The shape of this screen follows one fact: a recording is durable and playable the moment it
 * finishes uploading, and its transcript arrives later — or never, on an installation with no
 * transcription provider configured (ADR 0018). So the note is the object here and the
 * transcript is something it acquires. Nothing waits for words to appear.
 *
 * Two things a transcript is for, and both are actions on a single line rather than on the
 * note as a whole:
 *
 *   - **Correcting it.** ASR mishears names and jargon, and a transcript nobody can fix is one
 *     nobody can cite. Corrections keep the model's own words beside them (§3.9).
 *   - **Citing it.** A line becomes support for a claim, which is how something said out loud
 *     reaches a mission's context pack — claims carry the citations the compiler renders, so a
 *     recording that is never cited is searchable but never part of what an agent is told.
 */

const STATE_LABEL: Record<string, string> = {
  received: 'Receiving',
  stored: 'Saved — waiting to transcribe',
  parsed: 'Transcribing',
  segmented: 'Transcribed',
  indexed: 'Transcribed',
  available: 'Transcribed',
  failed: 'Transcription failed',
};

const CLAIM_TYPES = [
  'fact',
  'preference',
  'constraint',
  'assumption',
  'definition',
  'procedure',
] as const;

export interface MissionOption {
  id: string;
  spaceId: string;
  title: string;
}

/**
 * The missions a line can be cited into, loaded once for the screen.
 *
 * Closed missions are excluded: citing into a mission that is done adds evidence to a
 * conclusion already drawn, which is a correction (§11.3) rather than a capture, and it
 * belongs on the mission's own screen where that is what the controls say.
 */
export function useCitableMissions(): MissionOption[] {
  const { client, spaceIds } = useClient();
  const [missions, setMissions] = useState<MissionOption[]>([]);

  useEffect(() => {
    if (spaceIds.length === 0) return;
    let cancelled = false;
    client
      .listMissions(spaceIds, ['draft', 'active', 'blocked', 'review'])
      .then((response) => {
        if (!cancelled) {
          setMissions(
            response.items.map((m) => ({ id: m.id, spaceId: m.space_id, title: m.title })),
          );
        }
      })
      // A failure here costs the citation control, not the screen. The transcript is still
      // readable and correctable without it.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [client, spaceIds.join(',')]);

  return missions;
}

export function VoiceNotes({ missionId }: { missionId?: string } = {}) {
  const { client } = useClient();
  const { subscribe } = useSession();
  const view = useViewScope();
  const latest = useLatest();
  const [notes, setNotes] = useState<AudioEvidence[] | null>(null);
  const missions = useCitableMissions();
  const [error, setError] = useState<unknown>(null);
  // `?open=<id>` opens one note on arrival: the home screen's spine links here.
  const [params] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  /** `&voices=name` asks for the dialog too, once. */
  const [asked, setAsked] = useState(params.get('voices') ? params.get('open') : null);

  const refresh = useCallback(() => {
    if (view.ids.length === 0) return;
    const current = latest();
    client
      .listVoiceNotes(view.ids, missionId)
      .then((response) => {
        if (current()) setNotes(response.items);
      })
      .catch(setError);
  }, [client, view.ids.join(','), missionId, latest]);

  useEffect(refresh, [refresh]);

  // A transcript landing is a change like any other (§17.2). Best-effort: a dropped frame
  // costs a refresh, not correctness.
  useEffect(
    () =>
      subscribe((change) => {
        if (change.eventType?.startsWith('capture.')) refresh();
      }),
    [subscribe, refresh],
  );

  // A note being transcribed has no event to announce that it finished — the transcript is
  // applied by a compute worker completing a job, which is not a journalled command. So this
  // one screen polls, and only while something on it is actually in flight.
  const working = (notes ?? []).some((note) => note.ingest_state === 'parsed');
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  // Arriving from the home screen with a note named: bring it into view once the list is in.
  const wanted = params.get('open');
  const listed = notes !== null;
  useEffect(() => {
    if (!wanted || !listed) return;
    document.getElementById(`note-${wanted}`)?.scrollIntoView({ block: 'start' });
  }, [wanted, listed]);

  const days = useMemo(() => groupByDay(notes ?? []), [notes]);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="hexagon" tone="note" icon={Mic} size={44} filled />
          <div>
            <h1>Voice notes</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              Say it now, read it later. A note is saved as soon as you stop; the words follow when
              a worker has transcribed them, and you can fix them or cite them once they land.
            </p>
          </div>
        </div>
      </div>

      <Composer {...(missionId ? { missionId } : {})} onCaptured={refresh} />
      <SpaceFilter view={view} />

      <ErrorNote error={error} />

      {notes === null ? (
        <Loading />
      ) : notes.length === 0 ? (
        <Empty
          title="No voice notes yet"
          glyph={<Glyph shape="hexagon" tone="note" outline="dotted" icon={Mic} size={52} />}
        >
          Record one above. It is saved as evidence, with the same provenance as anything you type.
        </Empty>
      ) : (
        <Panel title="Notes" count={notes.length}>
          <div className="stack">
            {days.map(([label, items]) => (
              <section key={label} className="notes__day">
                {/* Grouped by when it was said, not when it arrived: a note recorded on a train
                    on Monday belongs under Monday even if it uploaded on Wednesday. */}
                <h3 className="notes__daymark">{label}</h3>
                <div className="stack stack--tight">
                  {items.map((note) => (
                    <Note
                      key={note.id}
                      note={note}
                      missions={missions}
                      open={openId === note.id}
                      onToggle={() => setOpenId(openId === note.id ? null : note.id)}
                      askVoices={asked === note.id}
                      onAskedVoices={() => setAsked(null)}
                      onChanged={refresh}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

export function Composer({
  missionId,
  onCaptured,
}: {
  missionId?: string;
  onCaptured: () => void;
}) {
  const { client } = useClient();
  const transport = useVoiceTransport();
  const recorder = useRecorder();
  const [title, setTitle] = useState('');
  /** Back to one voice after each recording: several cost the server about double. */
  const [several, setSeveral] = useState(false);
  const [saved, setSaved] = useState<SavedRecording | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const destination = useDestination();
  const { spaceId } = destination;
  const kept = useKeptRecording(recorder, (audio) => send(audio));

  const send = useCallback(
    (audio: RecordedAudio | Take) => {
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
            spaceId,
            ...(take.title ? { title: take.title } : {}),
            ...(missionId ? { missionId } : {}),
            ...(take.several ? { diarize: true } : {}),
          },
          setProgress,
        )
        .then(({ evidenceId }) => {
          setSaved({ evidenceId, spaceName: destination.space?.name ?? '', title: take.title });
          onCaptured();
        })
        .catch((cause: unknown) => {
          kept.keep(take);
          setError(cause);
        })
        .finally(() => setProgress(null));
    },
    [
      client,
      transport,
      spaceId,
      destination.space?.name,
      title,
      missionId,
      several,
      onCaptured,
      kept.keep,
    ],
  );

  const recording = recorder.state === 'recording';
  const busy = progress !== null || recorder.state === 'stopping';

  const toggle = useCallback(() => {
    if (!recording) {
      setSaved(null);
      recorder.start();
      return;
    }
    void recorder.stop().then((audio) => {
      if (audio) send(audio);
    });
  }, [recording, recorder, send]);

  if (destination.spaces.length === 0) return null;

  return (
    <section className="recorder">
      <div className="chips">
        <Destination destination={destination} disabled={busy} />
        <VoicesSwitch several={several} onChange={setSeveral} disabled={busy} />
      </div>
      <div className="recorder__main">
        <button
          type="button"
          className={`orb orb--compact${recording ? ' orb--live' : ''}`}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
          aria-pressed={recording}
          disabled={busy || recorder.state === 'requesting' || (!recording && !spaceId)}
          onClick={toggle}
          style={{ ['--level' as string]: recording ? recorder.level.toFixed(3) : '0' }}
        >
          <span className="orb__ring" aria-hidden="true" />
          {recording ? (
            <Square size={20} aria-hidden="true" fill="currentColor" />
          ) : (
            <Mic size={24} aria-hidden="true" />
          )}
        </button>

        <div className="recorder__body">
          <div className="recorder__row">
            <span className="mono recorder__clock">{formatDuration(recorder.elapsedMs)}</span>
            {/*
              The level meter is not decoration. A note recorded against a muted or
              unplugged microphone is silent, and without this the person finds out when the
              transcript comes back empty.
            */}
            <span className="recorder__meter" aria-hidden="true">
              <span
                className="recorder__level"
                style={{ transform: `scaleX(${recording ? recorder.level : 0})` }}
              />
            </span>
            {recording ? (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => {
                  recorder.cancel();
                  setSeveral(false);
                }}
              >
                Discard
              </button>
            ) : null}
          </div>

          <div className="recorder__row">
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What is this about? (optional)"
              aria-label="Note title"
              disabled={busy}
            />
          </div>
        </div>
      </div>

      {progress !== null ? (
        <p className="muted" role="status">
          Uploading… {Math.round(progress * 100)}%
        </p>
      ) : null}
      <RecordingSaved saved={saved} onDone={() => setSaved(null)} onRenamed={onCaptured} />
      {recorder.error ? <p className="error">{recorder.error}</p> : null}
      <ErrorNote error={error} />
      <KeptRecording
        kept={kept}
        destination={destination.space?.name ?? ''}
        onSend={(audio) => spaceId && send(audio)}
      />
    </section>
  );
}

/** One recording opened: the player and the words. Fetched when it is mounted. */
export function VoiceNoteBody({
  note,
  missions,
  onChanged,
  askVoices,
  onAskedVoices,
}: {
  note: Pick<AudioEvidence, 'id' | 'space_id' | 'ingest_state'> &
    Partial<Pick<AudioEvidence, 'ingest_error' | 'diarization_unavailable'>>;
  missions: MissionOption[];
  onChanged: () => void;
  /** Open "Name the voices" when the words arrive. */
  askVoices?: boolean;
  onAskedVoices?: () => void;
}) {
  const { client } = useClient();
  const transport = useVoiceTransport();
  const [detail, setDetail] = useState<AudioEvidenceDetail | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [playheadMs, setPlayheadMs] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement>(null);

  const load = useCallback(() => {
    client.voiceNote(note.id).then(setDetail).catch(setError);
  }, [client, note.id]);

  useEffect(() => {
    let cancelled = false;
    client
      .voiceNote(note.id)
      .then((response) => {
        if (!cancelled) setDetail(response);
      })
      .catch(setError);
    return () => {
      cancelled = true;
    };
  }, [client, note.id, note.ingest_state]);

  // The object URL is created on demand and revoked on the way out. Leaving them attached
  // holds the whole recording in memory for as long as the tab is open.
  useEffect(() => {
    let released: string | null = null;
    let cancelled = false;
    transport
      .source(client, note.id)
      .then((url) => {
        if (cancelled) {
          transport.releaseSource(url);
          return;
        }
        released = url;
        setSrc(url);
      })
      .catch(setError);
    return () => {
      cancelled = true;
      setSrc(null);
      if (released) transport.releaseSource(released);
    };
  }, [client, transport, note.id]);

  /** Where to stop when only one line was asked for. */
  const stopAt = useRef<number | null>(null);
  const seek = useCallback((ms: number, until: number | null = null) => {
    const element = audio.current;
    if (!element) return;
    stopAt.current = until;
    element.currentTime = ms / 1000;
    // Refused when there is nothing to play yet; the player itself shows that.
    element.play()?.catch(() => undefined);
  }, []);
  const stop = useCallback(() => {
    if (stopAt.current !== null) audio.current?.pause();
  }, []);

  const transcribing = note.ingest_state === 'parsed' || note.ingest_state === 'stored';

  return (
    <div className="note__body">
      {src ? (
        <audio
          ref={audio}
          className="note__player"
          src={src}
          controls
          preload="metadata"
          // Following the playhead is what makes a transcript usable while correcting it:
          // the line being read is the line being fixed, and finding it by eye in a
          // ten-minute note is the tedious part.
          onTimeUpdate={(event) => {
            const ms = event.currentTarget.currentTime * 1000;
            setPlayheadMs(ms);
            if (stopAt.current !== null && ms >= stopAt.current) event.currentTarget.pause();
          }}
          onPause={() => {
            stopAt.current = null;
            setPlayheadMs(null);
          }}
        />
      ) : (
        <p className="muted">Loading the recording…</p>
      )}

      <ErrorNote error={error} />
      {(detail?.ingest_error ?? note.ingest_error) ? (
        <p className="error">{detail?.ingest_error ?? note.ingest_error}</p>
      ) : null}
      {(detail?.diarization_unavailable ?? note.diarization_unavailable) ? (
        <p className="muted measure">
          Speaker labels were asked for and could not be produced — this installation has no
          diarizer configured (<code className="mono">ROBBIE_DIARIZATION_PROVIDER</code>). The
          transcript below is complete; only the voices are missing.
        </p>
      ) : null}

      {detail === null ? (
        <Loading rows={2} />
      ) : detail.transcript.length === 0 ? (
        <p className="muted measure">
          {transcribing
            ? 'Waiting for a worker to transcribe this. The recording is already saved.'
            : 'No transcript. Turn transcription on in the compute worker to get one — ' +
              'the recording is unaffected either way.'}
        </p>
      ) : (
        <Transcript
          evidenceId={note.id}
          spaceId={note.space_id}
          lines={detail.transcript}
          missions={missions}
          playheadMs={playheadMs}
          onSeek={seek}
          onStop={stop}
          askVoices={askVoices}
          onAskedVoices={onAskedVoices}
          onSaved={() => {
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function Note({
  note,
  missions,
  open,
  onToggle,
  onChanged,
  askVoices,
  onAskedVoices,
}: {
  note: AudioEvidence;
  missions: MissionOption[];
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
  askVoices: boolean;
  onAskedVoices: () => void;
}) {
  const transcribing = note.ingest_state === 'parsed' || note.ingest_state === 'stored';
  const stage = noteStage(note.ingest_state);

  return (
    <article id={`note-${note.id}`} className={`note ${open ? 'note--open' : ''}`}>
      <button type="button" className="note__head" onClick={onToggle} aria-expanded={open}>
        {/* The spine's hexagon: its outline says where the note is, gold says a person
            corrected it. */}
        <Glyph
          shape="hexagon"
          outline={stage === 'waiting' ? 'dotted' : stage === 'transcribing' ? 'dashed' : 'solid'}
          tone={
            stage === 'ready'
              ? 'note'
              : stage === 'failed'
                ? 'danger'
                : stage === 'transcribing'
                  ? 'claim'
                  : 'muted'
          }
          filled={stage === 'ready'}
          corrected={Boolean(note.transcript_edited_at)}
          icon={stage === 'failed' ? FileX : Mic}
          size={32}
        />
        <span className="note__title">{note.title ?? 'Untitled note'}</span>
        <SpaceTag spaceId={note.space_id} />
        <span className="mono muted">{formatDuration(note.duration_ms)}</span>
        <span className="muted note__when">{timeOfDay(note.occurred_at ?? note.created_at)}</span>
        <span
          className={`chip ${stage === 'failed' ? 'chip--danger' : transcribing ? 'chip--active' : 'chip--quiet'}`}
        >
          {STATE_LABEL[note.ingest_state] ?? note.ingest_state}
        </span>
        {note.speaker_count && note.speaker_count > 1 ? (
          <span className="chip chip--quiet">{note.speaker_count} voices</span>
        ) : null}
        {note.diarization_unavailable ? (
          <span
            className="chip chip--attention"
            title="This note was recorded as a conversation, but the compute worker has no diarizer configured. The words are all here; only the voices are missing."
          >
            No voices
          </span>
        ) : null}
        {note.transcript_edited_at ? (
          <span className="chip chip--gold" title="Someone has corrected this transcript">
            Corrected
          </span>
        ) : null}
      </button>

      {open ? (
        <VoiceNoteBody
          note={note}
          missions={missions}
          onChanged={onChanged}
          askVoices={askVoices}
          onAskedVoices={onAskedVoices}
        />
      ) : null}
    </article>
  );
}

interface Draft {
  content: string;
  speaker: string;
}

/**
 * The transcript, in one of two modes.
 *
 * Reading and correcting are separate modes rather than always-editable text, because the two
 * want opposite things from the same pixels: reading wants continuous prose with the speaker
 * changes visible, and correcting wants one addressable field per line with its timing next to
 * it. An always-editable transcript is worse at both, and it makes an accidental keystroke
 * indistinguishable from a considered correction.
 */
function Transcript({
  evidenceId,
  spaceId,
  lines,
  missions,
  playheadMs,
  onSeek,
  onStop,
  askVoices,
  onAskedVoices,
  onSaved,
}: {
  evidenceId: string;
  spaceId: string;
  lines: TranscriptSegment[];
  missions: MissionOption[];
  playheadMs: number | null;
  onSeek: (ms: number, until?: number | null) => void;
  /** Stops a single line being played; leaves a whole-note playback alone. */
  onStop: () => void;
  askVoices?: boolean | undefined;
  onAskedVoices?: (() => void) | undefined;
  onSaved: () => void;
}) {
  const { client } = useClient();
  const { me } = useSession();
  const canWrite = writableSpaces(me?.spaces ?? []).some((space) => space.id === spaceId);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [citing, setCiting] = useState<string | null>(null);
  /**
   * The words the claim should start from.
   *
   * Captured on `mousedown` rather than read when the form opens, because clicking a button
   * collapses the document selection first — reading it a moment later finds nothing, and the
   * "I highlighted the part that matters" gesture would silently do nothing.
   */
  const [seed, setSeed] = useState('');

  /** Whether the proposals of this note are still being brought up to date. */
  const [reading, setReading] = useState<'refreshing' | 'updated' | null>(null);
  const { subscribe } = useSession();
  useEffect(
    () =>
      subscribe((change) => {
        if (isRefreshed(change.eventType)) setReading((now) => (now ? 'updated' : now));
      }),
    [subscribe],
  );

  const voices = useMemo(() => voicesOf(lines), [lines]);
  const tones = useMemo(() => toneByLabel(lines), [lines]);
  /** Open on one voice, or on none in particular. */
  const [naming, setNaming] = useState<{ focus?: string } | null>(null);
  const landed = useRef(false);
  useEffect(() => {
    // `me` may not be in yet, and without it nobody can write.
    if (!askVoices || !me) return;
    if (canWrite && voices.length > 0) setNaming({});
    onAskedVoices?.();
  }, [askVoices, onAskedVoices, me, canWrite, voices.length]);

  const nameVoices = useCallback(
    async (segments: { id: string; speaker: string }[]) => {
      let changed = 0;
      for (const batch of batches(segments)) {
        const result = await client.correctTranscript(evidenceId, batch);
        changed += result.corrected + result.reverted;
        landed.current = true;
      }
      if (changed > 0) setReading('refreshing');
    },
    [client, evidenceId],
  );
  const closeNaming = useCallback(() => {
    setNaming(null);
    onStop();
    // Read again after a partial failure too: some lines carry the new name already.
    if (landed.current) onSaved();
    landed.current = false;
  }, [onStop, onSaved]);

  const startEditing = useCallback(() => {
    setReading(null);
    setDrafts(
      Object.fromEntries(
        lines.map((line) => [
          line.id,
          { content: line.content, speaker: voiceName(line.speaker ?? '') },
        ]),
      ),
    );
    setCiting(null);
    setError(null);
    setEditing(true);
  }, [lines]);

  const patches = useMemo(() => {
    if (!editing) return [];
    return lines.flatMap((line) => {
      const draft = drafts[line.id];
      if (!draft) return [];
      const content = draft.content.trim();
      const typed = draft.speaker.trim();
      const speaker =
        typed === ''
          ? null
          : storedSpeaker(typed, [
              line.speaker ?? '',
              line.original_speaker ?? '',
              ...voices.map((voice) => voice.label),
            ]);
      if (content === line.content && speaker === line.speaker) return [];
      return [{ id: line.id, content, speaker }];
    });
  }, [editing, drafts, lines, voices]);

  const emptied = editing && lines.some((line) => (drafts[line.id]?.content ?? '').trim() === '');

  const save = useCallback(() => {
    if (patches.length === 0) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError(null);
    client
      .correctTranscript(evidenceId, patches)
      .then((result) => {
        setEditing(false);
        if (result.corrected + result.reverted > 0) setReading('refreshing');
        onSaved();
      })
      .catch(setError)
      .finally(() => setSaving(false));
  }, [client, evidenceId, patches, onSaved]);

  const current = playheadMs === null ? null : lineAt(lines, playheadMs);

  return (
    <div className="transcript__wrap">
      {canWrite && !editing && voices.some((voice) => voice.unnamed) ? (
        <section className="whois" aria-label="Who is speaking?">
          <div>
            <h4 className="whois__title">Who is speaking?</h4>
            <p className="muted">Name the voices and Robbie rewrites its proposals.</p>
          </div>
          <button
            type="button"
            className="btn btn--small"
            aria-haspopup="dialog"
            onClick={() => setNaming({})}
          >
            Name voices
          </button>
        </section>
      ) : null}
      <div className="transcript__bar">
        <h4 className="transcript__heading">Transcript</h4>
        {editing ? (
          <span className="muted transcript__hint">
            {/* Said plainly, because the alternative assumption — that editing overwrites the
                recording — is the one that stops people from fixing anything. */}
            The recording does not change. What the model heard is kept.
          </span>
        ) : canWrite ? (
          <button type="button" className="btn btn--small" onClick={startEditing}>
            Correct the words
          </button>
        ) : null}
      </div>

      <p className="muted" role="status">
        {reading === 'refreshing' ? 'Saved. Proposals from this note are being refreshed.' : null}
        {reading === 'updated' ? (
          <>
            Proposals were updated. <Link to="/review">Look at them</Link>
          </>
        ) : null}
      </p>

      <ol className={`transcript ${editing ? 'transcript--editing' : ''}`}>
        {lines.map((line) => (
          <li
            key={line.id}
            className={`transcript__line ${current === line.id ? 'transcript__line--now' : ''}`}
          >
            <button
              type="button"
              className="mono transcript__at"
              // Seeking is why start_ms is stored alongside the text: a transcript you
              // can only read is a worse artefact than one you can jump into.
              onClick={() => line.start_ms !== null && onSeek(line.start_ms)}
              disabled={line.start_ms === null}
              title="Play from here"
            >
              {formatDuration(line.start_ms)}
            </button>

            {editing ? (
              <EditableLine
                line={line}
                draft={
                  drafts[line.id] ?? {
                    content: line.content,
                    speaker: voiceName(line.speaker ?? ''),
                  }
                }
                onChange={(draft) => setDrafts((all) => ({ ...all, [line.id]: draft }))}
              />
            ) : (
              <>
                <span className="transcript__said">
                  {line.speaker ? (
                    canWrite ? (
                      <button
                        type="button"
                        className={`transcript__who transcript__who--${tones.get(line.speaker)}`}
                        aria-label={`Name ${voiceName(line.speaker)}`}
                        aria-haspopup="dialog"
                        onClick={() => setNaming({ focus: line.speaker! })}
                      >
                        {voiceName(line.speaker)}
                      </button>
                    ) : (
                      <span
                        className={`transcript__who transcript__who--${tones.get(line.speaker)}`}
                      >
                        {voiceName(line.speaker)}
                      </span>
                    )
                  ) : null}
                  <span className="transcript__text">{line.content}</span>
                  {line.edited_at ? (
                    <span
                      className="transcript__mark"
                      title={`Corrected by a person. The model heard: "${line.original_content ?? ''}"`}
                    >
                      corrected
                    </span>
                  ) : null}
                </span>
                {canWrite ? (
                  <button
                    type="button"
                    className="btn btn--small transcript__cite"
                    onMouseDown={() => setSeed(selectionWithin(line.content))}
                    onClick={() => {
                      // Keyboard activation never had a selection to lose, so the whole line is
                      // the honest starting point there.
                      setCiting(citing === line.id ? null : line.id);
                    }}
                    aria-expanded={citing === line.id}
                    title="Turn this line into a claim in a mission"
                  >
                    Cite
                  </button>
                ) : null}
              </>
            )}

            {citing === line.id && !editing ? (
              <CiteForm
                spaceId={spaceId}
                evidenceId={evidenceId}
                line={line}
                seed={seed || line.content}
                missions={missions.filter((mission) => mission.spaceId === spaceId)}
                onDone={() => setCiting(null)}
              />
            ) : null}
          </li>
        ))}
      </ol>

      {editing ? (
        <div className="transcript__actions">
          <span className="muted">
            {patches.length === 0
              ? 'Nothing changed yet.'
              : `${patches.length} line${patches.length === 1 ? '' : 's'} changed.`}
          </span>
          {emptied ? (
            <span className="error">
              A line cannot be emptied — correct the words instead, or leave it as it was.
            </span>
          ) : null}
          <button
            type="button"
            className="btn btn--primary btn--small"
            onClick={save}
            disabled={saving || emptied}
          >
            {saving ? 'Saving…' : 'Save corrections'}
          </button>
          <button
            type="button"
            className="btn btn--small"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
            disabled={saving}
          >
            Cancel
          </button>
        </div>
      ) : null}

      <ErrorNote error={error} />

      {naming ? (
        <NameVoicesDialog
          lines={lines}
          focus={naming.focus}
          onPlay={(line) => line.start_ms !== null && onSeek(line.start_ms, line.end_ms)}
          save={nameVoices}
          onClose={closeNaming}
        />
      ) : null}
    </div>
  );
}

function EditableLine({
  line,
  draft,
  onChange,
}: {
  line: TranscriptSegment;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  return (
    <div className="transcript__edit">
      <textarea
        className="textarea transcript__field"
        value={draft.content}
        aria-label={`Transcript at ${formatDuration(line.start_ms)}`}
        rows={Math.max(1, Math.ceil(draft.content.length / 80))}
        onChange={(event) => onChange({ ...draft, content: event.target.value })}
      />
      <div className="transcript__editmeta">
        <input
          className="input input--tight"
          value={draft.speaker}
          placeholder="Voice (optional)"
          aria-label={`Speaker at ${formatDuration(line.start_ms)}`}
          onChange={(event) => onChange({ ...draft, speaker: event.target.value })}
        />
        {line.edited_at ? (
          <button
            type="button"
            className="btn btn--small"
            // Restoring is a correction like any other: it goes through the same command, and
            // the server recognises a line that matches the model's output and clears its mark.
            onClick={() =>
              onChange({
                content: line.original_content ?? draft.content,
                speaker: voiceName(line.original_speaker ?? ''),
              })
            }
            title={`The model heard: "${line.original_content ?? ''}"`}
          >
            Restore what the model heard
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Turning a spoken line into a claim (§3.4, §11.3, §13.3).
 *
 * The statement is pre-filled from the line and then edited, because a claim is a statement and
 * speech is not: "so yeah I think we should probably move to eighteen" is what was said, and
 * "we are moving to PostgreSQL 18" is what is meant. The line itself travels as the excerpt, so
 * provenance shows the words the person actually spoke next to the claim drawn from them.
 */
function CiteForm({
  spaceId,
  evidenceId,
  line,
  seed,
  missions,
  onDone,
}: {
  spaceId: string;
  evidenceId: string;
  line: TranscriptSegment;
  seed: string;
  missions: MissionOption[];
  onDone: () => void;
}) {
  const { client } = useClient();
  const [statement, setStatement] = useState(seed);
  const [missionId, setMissionId] = useState(missions[0]?.id ?? '');
  const [claimType, setClaimType] = useState<string>('fact');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [proposed, setProposed] = useState(false);

  const submit = useCallback(() => {
    setBusy(true);
    setError(null);
    client
      .proposeClaim({
        space_id: spaceId,
        statement: statement.trim(),
        claim_type: claimType,
        ...(missionId ? { mission_id: missionId } : {}),
        support: [{ evidence_id: evidenceId, segment_id: line.id, excerpt: line.content }],
      })
      .then(() => setProposed(true))
      .catch(setError)
      .finally(() => setBusy(false));
  }, [client, spaceId, statement, claimType, missionId, evidenceId, line]);

  if (proposed) {
    return (
      <div className="cite cite--done" role="status">
        <p>
          Proposed. Nothing believes it yet — <Link to="/review">accept it in review</Link> and it
          joins the mission&rsquo;s context pack, citing this line.
        </p>
        <button type="button" className="btn btn--small" onClick={onDone}>
          Done
        </button>
      </div>
    );
  }

  return (
    <div className="cite">
      {/* A claim is kept with the note it cites, so there is nothing to choose. */}
      <p className="muted">
        Saved where the note is: <SpaceTag spaceId={spaceId} />
      </p>
      <label className="field">
        <span className="field__label">Claim</span>
        <textarea
          className="textarea"
          value={statement}
          rows={2}
          onChange={(event) => setStatement(event.target.value)}
          placeholder="What this line establishes"
        />
      </label>

      <div className="row row--wrap">
        <label className="field">
          <span className="field__label">Mission</span>
          <select
            className="select"
            value={missionId}
            onChange={(event) => setMissionId(event.target.value)}
          >
            {/* Optional, and said so. A claim with no mission is still reviewable — it just
                does not reach any context pack, because packs are compiled per mission. */}
            <option value="">No mission (not in any context pack)</option>
            {missions.map((mission) => (
              <option key={mission.id} value={mission.id}>
                {mission.title}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field__label">Kind</span>
          <select
            className="select"
            value={claimType}
            onChange={(event) => setClaimType(event.target.value)}
          >
            {CLAIM_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="row">
        <button
          type="button"
          className="btn btn--primary btn--small"
          onClick={submit}
          disabled={busy || statement.trim().length === 0}
        >
          {busy ? 'Proposing…' : 'Propose claim'}
        </button>
        <button type="button" className="btn btn--small" onClick={onDone} disabled={busy}>
          Cancel
        </button>
      </div>

      <ErrorNote error={error} />
    </div>
  );
}

/**
 * The words to start the claim from.
 *
 * A selection inside the line wins over the whole line: someone who highlighted eight words of
 * a rambling sentence has already said which part is the point, and asking them to delete the
 * rest by hand ignores that. A selection made somewhere else on the page is not about this
 * line, so it is ignored.
 */
function selectionWithin(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const selected = window.getSelection()?.toString().trim() ?? '';
  return selected.length > 0 && fallback.includes(selected) ? selected : fallback;
}

/** The line being spoken at a given moment, for following along during playback. */
function lineAt(lines: readonly TranscriptSegment[], ms: number): string | null {
  let candidate: string | null = null;
  for (const line of lines) {
    if (line.start_ms === null) continue;
    if (line.start_ms > ms) break;
    // `end_ms` is not required to be contiguous with the next `start_ms`, so a gap between
    // lines keeps the previous one highlighted rather than flickering to nothing.
    candidate = line.id;
  }
  return candidate;
}

/** Notes under the day they were spoken, newest day first, preserving the server's order. */
function groupByDay(notes: readonly AudioEvidence[]): [string, AudioEvidence[]][] {
  const days = new Map<string, AudioEvidence[]>();
  for (const note of notes) {
    const label = dayLabel(note.occurred_at ?? note.created_at);
    const bucket = days.get(label);
    if (bucket) bucket.push(note);
    else days.set(label, [note]);
  }
  return [...days.entries()];
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Undated';
  const midnight = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function timeOfDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
