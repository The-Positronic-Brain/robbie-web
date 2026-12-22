/**
 * A recording that has not reached the server is not thrown away.
 *
 * When a session ends during a recording the microphone is closed at once, and the audio waits
 * here, in memory, for the same person to sign back in. The same holds for any failed upload.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../session';
import { DeleteDialog } from './DeleteNote';
import type { RecordedAudio, Recorder } from '../voice';

export function useKeptRecording(recorder: Recorder, send: (audio: RecordedAudio) => void) {
  const { expired } = useSession();
  const [audio, keep] = useState<RecordedAudio | null>(null);
  const discard = useCallback(() => keep(null), []);

  useEffect(() => {
    // Still waiting for the microphone: nothing is recorded, and it must not start now.
    if (expired && recorder.state === 'requesting') return recorder.cancel();
    if (!expired || recorder.state !== 'recording') return;
    void recorder.stop().then((recorded) => recorded && send(recorded));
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
  onSend: (audio: RecordedAudio) => void;
}) {
  const { audio, discard } = kept;
  const [asking, setAsking] = useState(false);
  if (!audio) return null;
  return (
    <div className="row row--wrap">
      <span>A recording has not been saved yet.</span>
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
