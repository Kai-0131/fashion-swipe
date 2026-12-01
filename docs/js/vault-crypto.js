// AES-GCM helpers for the private box. Same code runs in the browser and in Node 20+.
// Encrypted bytes are laid out as iv (12 bytes) followed by the ciphertext.
const subtle = () => globalThis.crypto.subtle;
const IV_LEN = 12;

function toB64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function newKeyB64() {
  return toB64url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

export async function importKey(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(b64)) throw new Error('鍵の形が違います');
  return subtle().importKey('raw', fromB64url(b64), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptBytes(key, data) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(IV_LEN + ct.length);
  out.set(iv, 0);
  out.set(ct, IV_LEN);
  return out;
}

export async function decryptBytes(key, data) {
  try {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, IV_LEN) }, key, bytes.subarray(IV_LEN));
    return new Uint8Array(plain);
  } catch {
    throw new Error('鍵が合いません');
  }
}

export const encryptJson = (key, obj) => encryptBytes(key, new TextEncoder().encode(JSON.stringify(obj)));
export const decryptJson = async (key, bytes) => JSON.parse(new TextDecoder().decode(await decryptBytes(key, bytes)));
