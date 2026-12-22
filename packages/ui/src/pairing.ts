/** What the pairing QR says, and when there is no point drawing one. No React in here. */
import { encode } from 'uqr';

export const PAIRING_MINUTES = 5;

export type PairingServer =
  { kind: 'ok'; origin: string } | { kind: 'local' } | { kind: 'unusable' };

/** `localhost` and its relatives mean "this computer", which on a phone is the phone. */
const isThisComputer = (host: string) =>
  host === 'localhost' ||
  host.endsWith('.localhost') ||
  host.startsWith('127.') ||
  host === '[::1]' ||
  host === '0.0.0.0';

/** The phone takes an http(s) origin and nothing else. */
export function pairingServer(serverUrl: string): PairingServer {
  let url: URL;
  try {
    url = new URL(serverUrl);
  } catch {
    return { kind: 'unusable' };
  }
  const plain =
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password;
  if (!plain) return { kind: 'unusable' };
  return isThisComputer(url.hostname) ? { kind: 'local' } : { kind: 'ok', origin: url.origin };
}

export const pairingPayload = (origin: string, code: string): string =>
  `robbie://pair?v=1&server=${encodeURIComponent(origin)}&code=${encodeURIComponent(code)}`;

/** The modules of the symbol, with the four-module quiet zone included. */
export function qrMatrix(payload: string): boolean[][] {
  return encode(payload, { ecc: 'M', border: 4 }).data;
}

/** `4:05`. Never below zero. */
export function countdown(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A device that was not there when the code was made. */
export function pairedDevice<T extends { id: string; revoked_at?: string | null }>(
  devices: readonly T[],
  known: ReadonlySet<string>,
): T | undefined {
  return devices.find((device) => !known.has(device.id) && !device.revoked_at);
}
