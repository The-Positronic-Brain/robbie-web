/** Pairing a phone: a QR to scan, the code to type, and word when the phone has arrived. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Device } from '@robbie-brain/contracts';
import { useClient, useSession } from '../session';
import {
  countdown,
  PAIRING_MINUTES,
  pairedDevice,
  pairingPayload,
  pairingServer,
  qrMatrix,
} from '../pairing.ts';
import { ErrorNote } from './Bits';

const POLL_MS = 3000;

interface Offer {
  code: string;
  deadline: number;
  /** The devices there before this code, so a new one can be told. */
  known: ReadonlySet<string>;
}

export function Pairing({ onDevices }: { onDevices: (devices: Device[]) => void }) {
  const { client } = useClient();
  const { serverUrl, expired: sessionEnded } = useSession();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [connected, setConnected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Bumped to drop an answer that arrives after the panel was left. */
  const round = useRef(0);
  const known = useRef<ReadonlySet<string> | null>(null);

  const hide = () => {
    round.current += 1;
    known.current = null;
    setOffer(null);
    setConnected(null);
    setBusy(false);
  };
  // Behind the sign-in screen, or in a page the browser keeps for Back, no code stays.
  useEffect(() => {
    if (sessionEnded) hide();
  }, [sessionEnded]);
  useEffect(() => {
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('pagehide', hide);
      round.current += 1;
    };
  }, []);

  const start = async () => {
    const mine = ++round.current;
    setBusy(true);
    setError(null);
    setConnected(null);
    try {
      // The first list of this pairing stays the measure: a phone that used the earlier code
      // while the new one was being made still counts.
      const before = known.current ?? new Set((await client.devices()).items.map((d) => d.id));
      const made = await client.createDeviceEnrollment({
        label: 'New device',
        expires_in_minutes: PAIRING_MINUTES,
      });
      if (round.current !== mine) return;
      known.current = before;
      setNow(Date.now());
      // Counted here, so a computer whose clock is off shows the right time left.
      setOffer({ code: made.code, deadline: Date.now() + PAIRING_MINUTES * 60_000, known: before });
    } catch (cause) {
      if (round.current === mine) setError(cause);
    } finally {
      if (round.current === mine) setBusy(false);
    }
  };

  const left = offer ? offer.deadline - now : 0;
  const live = offer !== null && left > 0;

  useEffect(() => {
    if (!live) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [live]);

  // Asked while a code is out, and once more when it runs out.
  useEffect(() => {
    if (!offer) return;
    let current = true;
    const look = () => {
      client
        .devices()
        .then(({ items }) => {
          if (!current) return;
          onDevices(items);
          const found = pairedDevice(items, offer.known);
          if (!found) return;
          known.current = null;
          setOffer(null);
          setConnected(found.name);
        })
        // The next look may get through.
        .catch(() => undefined);
    };
    if (!live) {
      look();
      return () => {
        current = false;
      };
    }
    const poll = setInterval(look, POLL_MS);
    return () => {
      current = false;
      clearInterval(poll);
    };
  }, [client, offer, live, onDevices]);

  return (
    <div className="pairing">
      {offer ? null : (
        <div className="row">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void start()}
          >
            {connected === null ? 'Pair a device' : 'Pair another device'}
          </button>
        </div>
      )}
      <p className="pairing__done" role="status">
        {connected === null ? '' : `Phone connected: ${connected}`}
      </p>
      <ErrorNote error={error} />
      {offer ? (
        <div className="pairing__offer">
          {live ? <Code serverUrl={serverUrl} code={offer.code} /> : null}
          <p className="muted" role={live ? undefined : 'status'}>
            {live
              ? `Works once. Expires in ${countdown(left)}.`
              : 'This code has expired. Make a new one.'}
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void start()}>
            New code
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Code({ serverUrl, code }: { serverUrl: string; code: string }) {
  const server = pairingServer(serverUrl);
  const origin = server.kind === 'ok' ? server.origin : null;
  return (
    <>
      {origin ? (
        <>
          <p>In the Robbie app on your phone, scan this code from the sign-in screen.</p>
          <Qr payload={pairingPayload(origin, code)} />
          <p className="muted">
            It connects to <span className="mono">{origin}</span>. No camera? Type this code:
          </p>
        </>
      ) : (
        <>
          <p className="pairing__warning">
            {server.kind === 'local'
              ? `There is no QR code because ${serverUrl.replace(/\/+$/, '')} means “this computer”: your phone cannot reach that address. Open Robbie with this computer’s network address to get one.`
              : 'There is no QR code for this server address.'}
          </p>
          <p className="muted">You can still type this code into the app’s pairing screen:</p>
        </>
      )}
      <p className="pairing__code mono">{code}</p>
    </>
  );
}

/** Black on white in both themes: cameras expect it. */
function Qr({ payload }: { payload: string }) {
  const { size, path } = useMemo(() => {
    const rows = qrMatrix(payload);
    return {
      size: rows.length,
      path: rows
        .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
        .join(''),
    };
  }, [payload]);
  return (
    <svg
      className="pairing__qr"
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code to pair a phone with this server"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
