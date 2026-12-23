/** On a mission: the notes a person linked, the ones suggested, and what it is about. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { MissionSnapshot } from '@robbie-brain/sdk';
import { useClient } from '../session';
import { Empty, ErrorNote, Loading, Panel } from './Bits';
import { Claim } from './Claim';
import { LinkNotice, useCanDecide, useLinkActions, type Pair } from './Links';
import { reasonWords } from '../notes';
import { dayLabel } from '../home';

export function MissionNotes({
  snapshot,
  onChanged,
}: {
  snapshot: MissionSnapshot;
  onChanged: () => void;
}) {
  const { mission } = snapshot;
  const canDecide = useCanDecide(mission.space_id);
  const actions = useLinkActions(onChanged);
  // A server from before these routes sends none of this.
  if (!snapshot.linked_notes) return null;

  const pair = (note: { evidence_id: string; decision_version?: number }): Pair => ({
    missionId: mission.id,
    mission: mission.title,
    evidenceId: note.evidence_id,
    version: note.decision_version,
  });
  const named = (title: string | null) => title ?? 'Untitled note';

  return (
    <>
      <LinkNotice actions={actions} />

      <Panel title="Notes in this mission" count={snapshot.linked_note_count}>
        {snapshot.linked_notes.length === 0 ? (
          <Empty title="No notes linked yet">
            Link a suggested note below, or open any note and add it to this mission.
          </Empty>
        ) : (
          <ul className="links">
            {snapshot.linked_notes.map((note) => (
              <li key={note.evidence_id} className="links__row">
                <span className="chip chip--gold">Linked</span>
                <Link to={`/notes/${note.evidence_id}`}>{named(note.title)}</Link>
                <span className="muted">{dayLabel(note.created_at)}</span>
                {canDecide ? (
                  <button
                    type="button"
                    className="btn btn--small links__end"
                    disabled={actions.busy}
                    aria-label={`Remove ${named(note.title)}`}
                    onClick={() => actions.unlink(pair(note))}
                  >
                    Remove
                  </button>
                ) : null}
                {note.claims.length > 0 ? (
                  <div className="links__claims stack stack--tight">
                    {/* Linking accepts nothing: each claim keeps the standing it has. */}
                    {note.claims.map((claim) => (
                      <Claim
                        key={claim.id}
                        // The snapshot's claims do not repeat the space: it is the mission's.
                        claim={{ ...claim, space_id: mission.space_id }}
                        noteId={note.evidence_id}
                      />
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {snapshot.suggested_notes.length > 0 ? (
        <Panel title="May belong here" count={snapshot.suggested_notes.length}>
          <ul className="links">
            {snapshot.suggested_notes.map((note) => (
              <li key={note.evidence_id} className="links__row">
                <span className="chip chip--quiet">Suggested</span>
                <Link to={`/notes/${note.evidence_id}`}>{named(note.title)}</Link>
                <p className="links__why muted">{reasonWords(note.reason)}</p>
                {canDecide ? (
                  <span className="links__acts">
                    <button
                      type="button"
                      className="btn btn--small"
                      disabled={actions.busy}
                      aria-label={`Link ${named(note.title)}`}
                      onClick={() => actions.link(pair(note))}
                    >
                      Link
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      disabled={actions.busy}
                      aria-label={`Dismiss ${named(note.title)}`}
                      onClick={() => actions.dismiss(pair(note))}
                    >
                      Dismiss
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <About snapshot={snapshot} canDecide={canDecide} onChanged={onChanged} />
    </>
  );
}

function About({
  snapshot,
  canDecide,
  onChanged,
}: {
  snapshot: MissionSnapshot;
  canDecide: boolean;
  onChanged: () => void;
}) {
  const { client } = useClient();
  const [options, setOptions] = useState<{ id: string; name: string }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const edit = () => {
    setEditing(true);
    setError(null);
    setPicked(new Set(snapshot.entities.map((e) => e.id)));
    client
      .listEntities([snapshot.mission.space_id])
      .then(({ items }) => {
        // What is chosen stays offered even when the list was cut short.
        const rest = snapshot.entities.filter((e) => !items.some((i) => i.id === e.id));
        setOptions([...rest, ...items]);
      })
      .catch(setError);
  };

  const save = () => {
    setBusy(true);
    setError(null);
    client
      .setMissionEntities(snapshot.mission.id, [...picked])
      .then(() => {
        setEditing(false);
        onChanged();
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };

  return (
    <Panel
      title="What this mission is about"
      action={
        canDecide && !editing ? (
          <button type="button" className="btn btn--small" onClick={edit}>
            Change
          </button>
        ) : null
      }
    >
      {editing ? (
        <form
          className="stack stack--tight"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {options === null ? (
            <Loading rows={2} />
          ) : options.length === 0 ? (
            <p className="muted">
              No people, companies, groups, projects or places are known here yet.
            </p>
          ) : (
            <fieldset className="about">
              <legend className="visually-hidden">What this mission is about</legend>
              {options.map((option) => (
                <label key={option.id} className="about__option">
                  <input
                    type="checkbox"
                    checked={picked.has(option.id)}
                    onChange={() =>
                      setPicked((current) => {
                        const next = new Set(current);
                        if (!next.delete(option.id)) next.add(option.id);
                        return next;
                      })
                    }
                  />
                  {option.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="row">
            <button className="btn btn--primary" disabled={busy || options === null}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : snapshot.entities.length === 0 ? (
        <p className="muted measure">
          Nothing named yet. Saying who or what it is about helps Robbie suggest its notes.
        </p>
      ) : (
        <ul className="about about--chips">
          {snapshot.entities.map((entity) => (
            <li key={entity.id} className="chip chip--quiet">
              {entity.name}
            </li>
          ))}
        </ul>
      )}
      <ErrorNote error={error} />
    </Panel>
  );
}
