import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsqr from 'jsqr';
import { countdown, pairedDevice, pairingPayload, pairingServer, qrMatrix } from './pairing.ts';

// The package is CommonJS with a default export its types do not describe under Node.
const decode = jsqr as unknown as (
  data: Uint8ClampedArray,
  width: number,
  height: number,
) => { data: string } | null;

test('the code carries exactly the agreed address', () => {
  assert.equal(
    pairingPayload('http://192.168.1.20:8080', '7KQ2M-XW9PD-3HTRA-5NCVB'),
    'robbie://pair?v=1&server=http%3A%2F%2F192.168.1.20%3A8080&code=7KQ2M-XW9PD-3HTRA-5NCVB',
  );
  assert.equal(
    pairingPayload('https://robbie.test', 'a b&c'),
    'robbie://pair?v=1&server=https%3A%2F%2Frobbie.test&code=a%20b%26c',
  );
});

test('what the camera reads back is that address', () => {
  const payload = pairingPayload('https://robbie.test', '7KQ2M-XW9PD-3HTRA-5NCVB');
  const modules = qrMatrix(payload);
  const scale = 4;
  const side = modules.length * scale;
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const value = modules[Math.floor(y / scale)]![Math.floor(x / scale)] ? 0 : 255;
      pixels.set([value, value, value, 255], (y * side + x) * 4);
    }
  }
  assert.equal(decode(pixels, side, side)?.data, payload);
  // The quiet zone a camera needs.
  for (const row of [...modules.slice(0, 4), ...modules.slice(-4)]) {
    assert.ok(row.every((dark) => !dark));
  }
});

test('only an address a phone could reach gets a code', () => {
  assert.deepEqual(pairingServer('http://192.168.1.20:8080/'), {
    kind: 'ok',
    origin: 'http://192.168.1.20:8080',
  });
  for (const local of [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://[::1]:8080',
    'http://app.localhost',
    'http://0.0.0.0:8080',
  ]) {
    assert.equal(pairingServer(local).kind, 'local', local);
  }
  for (const bad of [
    'tauri://localhost',
    'http://robbie.test/brain',
    'http://someone:secret@robbie.test',
    'http://robbie.test/?a=1',
    'not an address',
  ]) {
    assert.equal(pairingServer(bad).kind, 'unusable', bad);
  }
});

test('the countdown and the new device', () => {
  assert.equal(countdown(300_000), '5:00');
  assert.equal(countdown(4_200), '0:05');
  assert.equal(countdown(-1), '0:00');
  const known = new Set(['a']);
  assert.equal(pairedDevice([{ id: 'a' }], known), undefined);
  assert.equal(pairedDevice([{ id: 'a' }, { id: 'b', revoked_at: 'x' }], known), undefined);
  assert.equal(pairedDevice([{ id: 'a' }, { id: 'c' }], known)?.id, 'c');
});
