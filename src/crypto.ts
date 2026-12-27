/** Locks and unlocks published photos. Shared by the web page and the publishing command. */
export const ITERATIONS = 600_000
const IV_BYTES = 12

type Bytes = Uint8Array<ArrayBuffer>

/** Phones add capitals and trailing spaces, so neither counts. */
export function normalisePassword(password: string): string {
  return password.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Deliberately slow, so guessing passwords takes a long time. The key cannot be read back out of the browser. */
export async function deriveKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const text = new TextEncoder().encode(normalisePassword(password))
  const material = await crypto.subtle.importKey('raw', text, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encrypt(key: CryptoKey, data: Bytes): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)
  const result = new Uint8Array(IV_BYTES + locked.byteLength)
  result.set(iv)
  result.set(new Uint8Array(locked), IV_BYTES)
  return result
}

/** Throws if the key is wrong or the data has been changed. */
export async function decrypt(key: CryptoKey, data: Bytes): Promise<Bytes> {
  const iv = data.slice(0, IV_BYTES)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data.slice(IV_BYTES)))
}
