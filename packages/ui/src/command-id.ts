/**
 * A fresh idempotency key for one user action.
 *
 * `crypto.randomUUID` exists only in secure contexts; a Brain Server reached over plain HTTP
 * on a LAN address is a legitimate setup, so this falls back to building a version 4 UUID from
 * `getRandomValues`, which is available everywhere.
 */
export function newCommandId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : fromRandomValues();
}

function fromRandomValues(): `${string}-${string}-${string}-${string}-${string}` {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
