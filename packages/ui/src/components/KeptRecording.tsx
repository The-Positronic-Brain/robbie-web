/**
 * A recording that has not reached the server is not thrown away.
 *
 * When a session ends during a recording the microphone is closed at once, and the audio waits
 * here, in memory, for the same person to sign back in. The same holds for any failed upload.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { givenName } from '../rename-api';
import { VoicesSwitch } from './Capture';
import { RenameDialog } from './RenameNote';
import { useSession } from '../session';
import { DeleteDialog } from './DeleteNote';
import type { RecordedAudio, Recorder } from '../voice';

/** A recording with what the person has said about it, until the upload starts. */
export interface Take extends RecordedAudio {
  title: string;
  several: boolean;
}

export function useKeptRecording(recorder: Recorder, send: (audio: RecordedAudio) => void) {
  const { expired } = useSession();
  const [audio, keep] = useState<Take | null>(null);
  // The name and the voices may have changed since the render that started recording.
  const sendNow = useRef(send);
  sendNow.current = send;
  const discard = useCallback(() => keep(null), []);

  useEffect(() => {
    // Still waiting for the microphone: nothing is recorded, and it must not start now.
    if (expired && recorder.state === 'requesting') return recorder.cancel();
    if (!expired || recorder.state !== 'recording') return;
    void recorder.stop().then((recorded) => recorded && sendNow.current(recorded));
  }, [expired, recorder.state]);

  return { audio, keep, discard };
}

export function KeptRecording({
  kept,
  destination,
  onSend,
}: {
  kept: ReturnType<typeof useKeptRecording>;
  destination: string;
  onSend: (audio: Take) => void;
}) {
  const { audio, keep, discard } = kept;
  const [asking, setAsking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  if (!audio) return null;
  return (
    <div className="row row--wrap">
      <span>A recording has not been saved yet.{audio.title ? ` Name: ${audio.title}.` : ''}</span>
      <VoicesSwitch several={audio.several} onChange={(several) => keep({ ...audio, several })} />
      <button
        type="button"
        className="btn btn--small"
        aria-haspopup="dialog"
        onClick={() => setRenaming(true)}
      >
        Rename
      </button>
      {renaming ? (
        <RenameDialog
          name={audio.title}
          onClose={() => setRenaming(false)}
          save={(typed) => keep({ ...audio, title: givenName(typed) ?? '' })}
        />
      ) : null}
      <button
        type="button"
        className="btn btn--small"
        disabled={!destination}
        onClick={() => {
          discard();
          onSend(audio);
        }}
      >
        {destination ? `Save to ${destination}` : 'Choose where to save first'}
      </button>
      <button
        type="button"
        className="btn btn--small btn--danger"
        aria-haspopup="dialog"
        onClick={() => setAsking(true)}
      >
        Delete recording
      </button>
      {asking ? (
        <DeleteDialog
          title="Delete this recording?"
          lines={['It has not been sent. This recording is erased.']}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            discard();
          }}
        />
      ) : null}
    </div>
  );
}
