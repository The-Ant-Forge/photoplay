import { expect, test } from 'vitest'
import { Prints } from '../src/prints.ts'

test('asking again while a photo is loading does not download it twice', async () => {
  let loads = 0
  const photo = {
    id: 'a',
    name: 'a',
    taken: null,
    modified: 0,
    load: async () => {
      loads++
      return { width: 3, height: 2, close() {} } as ImageBitmap
    },
  }
  const prints = new Prints()
  const sizes = await Promise.all([prints.prepare(photo, 100), prints.prepare(photo, 100)])
  expect(sizes).toEqual([{ w: 3, h: 2 }, { w: 3, h: 2 }])
  expect(loads).toBe(1)
})
