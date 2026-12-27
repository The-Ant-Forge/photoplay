import { expect, test } from 'vitest'
import { decrypt, deriveKey, encrypt } from '../src/crypto.ts'

const salt = new Uint8Array(16).fill(7)
const data = new TextEncoder().encode('a family photo')
const key = (password: string) => deriveKey(password, salt, 1000)

test('what is locked can be unlocked with the same password', async () => {
  const locked = await encrypt(await key('blue kettle'), data)
  expect(await decrypt(await key('blue kettle'), locked)).toEqual(data)
  expect(Buffer.from(locked).includes('family')).toBe(false)
})

test('locking the same thing twice gives different results', async () => {
  const k = await key('blue kettle')
  expect(await encrypt(k, data)).not.toEqual(await encrypt(k, data))
})

test('a wrong password or a changed byte is refused', async () => {
  const locked = await encrypt(await key('blue kettle'), data)
  await expect(decrypt(await key('red kettle'), locked)).rejects.toThrow()
  locked[locked.length - 1] ^= 1
  await expect(decrypt(await key('blue kettle'), locked)).rejects.toThrow()
})

test.each(['  Blue Kettle ', 'BLUE  KETTLE', 'blue\u00a0kettle'])('capitals and stray spaces do not matter: "%s"', async (typed) => {
  const locked = await encrypt(await key('blue kettle'), data)
  expect(await decrypt(await key(typed), locked)).toEqual(data)
})

test('accented letters match however the keyboard makes them', async () => {
  const locked = await encrypt(await key('caf\u00e9 table'), data)
  expect(await decrypt(await key('cafe\u0301 table'), locked)).toEqual(data)
})
