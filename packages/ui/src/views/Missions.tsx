import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { MissionListItem } from '@robbie-brain/sdk';
import { Flag, Plus } from 'lucide-react';
import { useClient } from '../session';
import { useLatest, useNotesChanged } from '../hooks';
import {
  Destination,
  SpaceFilter,
  SpaceTag,
  useDestination,
  useViewScope,
} from '../components/Spaces';
import { Empty, ErrorNote, Loading } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { draftWords } from '../organizations.ts';
import { isOpenMission, missionStateLabel } from '../home';

/** Blocked first: it is the one most likely to need a person. Finished ones go last. */
const ORDER = ['blocked', 'review', 'active', 'draft', 'done', 'abandoned'];

export function Missions() {
  const { client } = useClient();
  const view = useViewScope();
  const latest = useLatest();
  const [params, setParams] = useSearchParams();
  const [missions, setMissions] = useState<MissionListItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const creating = params.get('new') === '1';
  const setCreating = (open: boolean) => setParams(open ? { new: '1' } : {}, { replace: true });

  const load = () => {
    if (view.ids.length === 0) {
      setMissions([]);
      return;
    }
    const current = latest();
    client
      .listMissions(view.ids)
      .then((response) => {
        if (current()) setMissions(response.items);
      })
      .catch(setError);
  };

  useEffect(load, [client, view.ids.join(',')]);
  const loadNow = useRef(load);
  loadNow.current = load;
  useNotesChanged(useCallback(() => loadNow.current(), []));

  const sorted = [...(missions ?? [])].sort(
    (a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state),
  );
  const open = sorted.filter((m) => isOpenMission(m.state));
  const closed = sorted.filter((m) => !isOpenMission(m.state));

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="diamond" tone="mission" icon={Flag} size={44} filled />
          <div>
            <h1>Missions</h1>
            <p className="muted measure">
              A goal, what would count as finished, and everything believed, decided and left open
              on the way there.
            </p>
          </div>
        </div>
        {!creating ? (
          <button className="btn btn--primary" onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" /> New mission
          </button>
        ) : null}
      </div>

      <ErrorNote error={error} />
      <SpaceFilter view={view} />

      {creating ? <NewMission shown={view.scope} onCancel={() => setCreating(false)} /> : null}

      {missions === null && !error ? (
        <Loading rows={4} />
      ) : missions && missions.length === 0 ? (
        creating ? null : (
          <Empty
            title="No missions yet"
            glyph={<Glyph shape="diamond" tone="mission" outline="dotted" icon={Flag} size={52} />}
          >
            A mission keeps one goal together across days: start one for anything you will come back
            to.
            <br />
            <button
              className="btn btn--primary"
              style={{ marginTop: 'var(--s4)' }}
              onClick={() => setCreating(true)}
            >
              <Plus size={16} aria-hidden="true" /> New mission
            </button>
          </Empty>
        )
      ) : (
        <>
          <ul className="missions">
            {open.map((mission) => (
              <MissionRow key={mission.id} mission={mission} />
            ))}
          </ul>
          {closed.length > 0 ? (
            <details className="missions__closed">
              <summary>
                Finished and abandoned <span className="muted">{closed.length}</span>
              </summary>
              <ul className="missions">
                {closed.map((mission) => (
                  <MissionRow key={mission.id} mission={mission} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </>
  );
}

function MissionRow({ mission }: { mission: MissionListItem }) {
  const doubt = Number(mission.claims_needing_review) || 0;
  const loops = Number(mission.open_loop_count) || 0;
  const blocked = mission.state === 'blocked';
  return (
    <li>
      <Link className={`mission-row mission-row--${mission.state}`} to={`/missions/${mission.id}`}>
        <Glyph
          shape="diamond"
          tone={blocked ? 'warning' : isOpenMission(mission.state) ? 'mission' : 'muted'}
          outline={mission.state === 'draft' ? 'dashed' : 'solid'}
          filled={mission.state === 'active'}
          icon={Flag}
          size={40}
        />
        <span className="mission-row__body">
          <span className="mission-row__title">{mission.title}</span>
          <span className="mission-row__objective">{mission.objective}</span>
          <span className="mission-row__meta">
            <span className={`state-pill state-pill--${mission.state}`}>
              {missionStateLabel(mission.state)}
            </span>
            {doubt > 0 ? <span className="chip chip--attention">{doubt} in doubt</span> : null}
            <span>
              {loops === 0
                ? 'Nothing open'
                : loops === 1
                  ? '1 open question'
                  : `${loops} open questions`}
            </span>
            <span>Updated {new Date(mission.updated_at).toLocaleDateString()}</span>
            <SpaceTag spaceId={mission.space_id} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * Starting a mission: three questions, in the order a person thinks of them.
 *
 * Only the first two are required, but the third is asked plainly because a mission without a
 * finish line cannot be finished, only abandoned. It starts as a draft; "Start" on the mission
 * makes it active, so creating one never commits anyone to anything.
 */
function NewMission({ shown, onCancel }: { shown: string; onCancel: () => void }) {
  const { client } = useClient();
  const navigate = useNavigate();
  // The organization the list is showing, not the one notes are saved to.
  const destination = useDestination(shown);
  const { spaceId } = destination;
  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [definitionOfDone, setDefinitionOfDone] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (destination.spaces.length === 0) {
    return (
      <section className="panel newmission">
        <h2>New mission</h2>
        <p className="muted">This session can only read, so it cannot start a mission.</p>
        <button className="btn" onClick={onCancel}>
          Close
        </button>
      </section>
    );
  }

  return (
    <section className="panel newmission" aria-labelledby="new-mission-title">
      <div className="newmission__head">
        <Glyph shape="diamond" tone="mission" outline="dashed" icon={Flag} size={40} />
        <div>
          <h2 id="new-mission-title">New mission</h2>
          <p className="muted">{draftWords(destination.space)}</p>
        </div>
      </div>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!spaceId) return;
          setBusy(true);
          setError(null);
          client
            .createMission({
              space_id: spaceId,
              title: title.trim(),
              objective: objective.trim(),
              ...(definitionOfDone.trim() ? { definition_of_done: definitionOfDone.trim() } : {}),
            })
            .then(({ mission_id }) => navigate(`/missions/${mission_id}`))
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        <label className="field">
          <span className="field__label">What is it called?</span>
          <input
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Porto pilot launch"
            required
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field__label">What are you trying to do?</span>
          <textarea
            className="textarea"
            value={objective}
            onChange={(event) => setObjective(event.target.value)}
            placeholder="One or two sentences. This is what Robbie checks new notes against."
            required
          />
        </label>
        <label className="field">
          <span className="field__label">What would count as finished? (optional)</span>
          <textarea
            className="textarea"
            value={definitionOfDone}
            onChange={(event) => setDefinitionOfDone(event.target.value)}
            placeholder="Without this, “finished” is an opinion, and the outcome has nothing to be checked against."
          />
        </label>
        <Destination
          destination={destination}
          label="Organization"
          placeholder="Choose an organization…"
        />
        <ErrorNote error={error} />
        <div className="row">
          <button
            className="btn btn--primary"
            disabled={busy || !spaceId || !title.trim() || !objective.trim()}
          >
            {busy ? 'Creating…' : 'Create mission'}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
