/** "Move to another organization", and the question asked before doing it. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useClient, useSession } from '../session';
import { writableSpaces, type Space } from '../access';
import { orderSpaces } from '../organizations.ts';
import { missionMove, moveMission, type MoveEffect } from '../move-api';
import { moveFailure, moveLines } from '../move-words';
import { useLatest } from '../hooks';
import { SpaceIcon } from './Spaces';

export function MoveMission({
  missionId,
  spaceId,
  version,
  onChanged,
}: {
  missionId: string;
  spaceId: string;
  version: number;
  onChanged: () => void;
}) {
  const { client } = useClient();
  const { me, announce, say } = useSession();
  const [allowed, setAllowed] = useState(false);
  const [open, setOpen] = useState(false);
  const spaces = me?.spaces ?? [];
  const source = spaces.find((s) => s.id === spaceId);
  const targets = orderSpaces(writableSpaces(spaces)).filter((s) => s.id !== spaceId);

  useEffect(() => {
    let current = true;
    missionMove(client, missionId)
      .then((found) => current && setAllowed(found.can_move))
      // A server without the route, or no answer: nothing to offer.
      .catch(() => current && setAllowed(false));
    return () => {
      current = false;
    };
  }, [client, missionId, spaceId]);

  if (!allowed || !source || targets.length === 0) return null;

  return (
    <div className="movemission">
      <button
        type="button"
        className="btn btn--small"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Move to another organization
      </button>
      {open ? (
        <MoveDialog
          missionId={missionId}
          source={source}
          targets={targets}
          version={version}
          onConflict={onChanged}
          onClose={() => setOpen(false)}
          onMoved={(target) => {
            setOpen(false);
            say(`Moved to ${target.name}.`);
            announce({ eventType: 'mission.moved' });
          }}
        />
      ) : null}
    </div>
  );
}

function MoveDialog({
  missionId,
  source,
  targets,
  version,
  onConflict,
  onClose,
  onMoved,
}: {
  missionId: string;
  source: Space;
  targets: Space[];
  version: number;
  onConflict: () => void;
  onClose: () => void;
  onMoved: (target: Space) => void;
}) {
  const { client } = useClient();
  const latest = useLatest();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const [to, setTo] = useState('');
  const [effect, setEffect] = useState<MoveEffect | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const target = targets.find((s) => s.id === to);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, []);

  const choose = useCallback(
    (id: string) => {
      const current = latest();
      setTo(id);
      setEffect(null);
      setProblem('');
      missionMove(client, missionId, id)
        .then((found) => current() && setEffect(found))
        .catch((cause: unknown) => current() && setProblem(moveFailure(cause)));
    },
    [client, missionId, latest],
  );

  const move = () => {
    if (!target) return;
    setBusy(true);
    setProblem('');
    moveMission(client, missionId, target.id, version)
      .then(() => onMoved(target))
      .catch((cause: unknown) => {
        setProblem(moveFailure(cause));
        setBusy(false);
        // Whatever changed under the person is read again, so trying again can work.
        if ((cause as { status?: number }).status === 409) onConflict();
      });
  };

  return (
    <dialog
      ref={dialog}
      className="confirm confirm--modal"
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 className="confirm__title" id={heading}>
        Move this mission
      </h2>
      <fieldset className="moveto" disabled={busy}>
        <legend className="visually-hidden">Move to</legend>
        {targets.map((space) => (
          <label key={space.id} className="moveto__option">
            <input
              type="radio"
              name="move-to"
              checked={to === space.id}
              onChange={() => choose(space.id)}
            />
            <SpaceIcon kind={space.kind} />
            <span className="moveto__name">{space.name}</span>
            <span className="muted">{space.kind === 'personal' ? 'Only you' : 'Shared'}</span>
          </label>
        ))}
      </fieldset>
      <div className="muted" role="status">
        {target && effect?.can_move
          ? moveLines(effect, source, target).map((line) => <p key={line}>{line}</p>)
          : null}
        {effect && !effect.can_move ? <p>You can no longer move this mission.</p> : null}
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row row--wrap">
        <button type="button" className="btn" ref={cancel} disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy || !effect?.can_move}
          onClick={move}
        >
          {busy ? 'Moving…' : 'Move'}
        </button>
      </div>
    </dialog>
  );
}
