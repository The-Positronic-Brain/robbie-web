/** What the recorders share: how many people speak, and naming what was just recorded. */
import { useEffect, useState } from 'react';
import { User, Users } from 'lucide-react';
import { useClient, useSession } from '../session';
import { canRename, renameNote } from '../rename-api';
import { RenameDialog } from './RenameNote';

export function VoicesSwitch({
  several,
  onChange,
  disabled,
}: {
  several: boolean;
  onChange: (several: boolean) => void;
  disabled?: boolean;
}) {
  const Icon = several ? Users : User;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={several}
      aria-label="Several people speaking"
      className="voices"
      disabled={disabled}
      onClick={() => onChange(!several)}
    >
      <Icon size={16} aria-hidden="true" />
      {several ? 'Several voices' : 'One voice'}
    </button>
  );
}

export interface SavedRecording {
  evidenceId: string;
  spaceName: string;
  title: string;
}

/** Stays until dismissed or the next recording; the note itself offers the same later. */
export function RecordingSaved({
  saved,
  onDone,
  onRenamed,
}: {
  saved: SavedRecording | null;
  onDone: () => void;
  onRenamed: () => void;
}) {
  const { client } = useClient();
  const { announce } = useSession();
  /** The recording being named, and whether this server can. */
  const [naming, setNaming] = useState<string | null>(null);
  const [named, setNamed] = useState<{ id: string; title: string } | null>(null);
  const [possible, setPossible] = useState(true);
  useEffect(() => {
    if (saved) void canRename(client).then(setPossible);
  }, [client, saved]);
  const title = named && named.id === saved?.evidenceId ? named.title : (saved?.title ?? '');

  return (
    <>
      <div className="dock__status" role="status">
        {saved ? (
          <>
            <strong>Recording saved.</strong> Kept in {saved.spaceName}. The words follow once it is
            transcribed.
          </>
        ) : null}
      </div>
      {saved ? (
        <div className="row row--wrap">
          {possible ? (
            <button
              type="button"
              className="btn btn--small"
              aria-haspopup="dialog"
              onClick={() => setNaming(saved.evidenceId)}
            >
              Name it
            </button>
          ) : null}
          <button type="button" className="btn btn--small" onClick={onDone}>
            Dismiss
          </button>
        </div>
      ) : null}
      {naming ? (
        <RenameDialog
          name={title}
          onClose={() => setNaming(null)}
          save={async (typed) => {
            const result = await renameNote(client, naming, typed);
            setNamed({ id: naming, title: result.title_is_auto ? '' : (result.title ?? '') });
            announce({ eventType: 'evidence.renamed' });
            onRenamed();
          }}
        />
      ) : null}
    </>
  );
}
