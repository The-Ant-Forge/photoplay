import { expect, test } from 'vitest'
import { CloseUps } from '../src/close-ups.ts'
import type { Photo } from '../src/sources/types.ts'

const settled = () => new Promise((resolve) => setTimeout(resolve))

function setup() {
  const log: string[] = []
  const closed: string[] = []
  const waiting = new Map<string, { finish(): void; fail(): void }>()
  const photo = (id: string): Photo => ({
    id,
    name: id,
    taken: null,
    modified: 0,
    load: (side) => {
      log.push(`${id} ${side}`)
      return new Promise((resolve, reject) =>
        waiting.set(id, {
          finish: () => resolve({ close: () => closed.push(`${id} ${side}`) } as unknown as ImageBitmap),
          fail: () => reject(new Error('offline')),
        }),
      )
    },
  })
  const closeUps = new CloseUps(async (p) => void log.push(`${p.id} print`))
  const finish = async (id: string) => {
    waiting.get(id)!.finish()
    await settled()
  }
  const fail = async (id: string) => {
    waiting.get(id)!.fail()
    await settled()
  }
  return { closeUps, log, closed, finish, fail, a: photo('a'), b: photo('b'), c: photo('c') }
}

test('the open photo loads first, then its neighbours, once each', async () => {
  const { closeUps, log, finish, a, b, c } = setup()
  closeUps.want([a, b, c])
  closeUps.fit(100)
  closeUps.fit(100)
  await settled()
  expect(log).toEqual(['a 100'])
  await finish('a')
  expect(log).toEqual(['a 100', 'b print', 'b 100'])
  await finish('b')
  await finish('c')
  closeUps.fit(100)
  await settled()
  expect(log).toEqual(['a 100', 'b print', 'b 100', 'c print', 'c 100'])
  expect(closeUps.get('c')).not.toBeNull()
})

test('moving on keeps what is still wanted and frees the rest', async () => {
  const { closeUps, log, closed, finish, a, b, c } = setup()
  closeUps.want([a, b])
  closeUps.fit(100)
  await finish('a')
  closeUps.want([b, c])
  closeUps.fit(100)
  expect(closed).toEqual(['a 100'])
  await finish('b')
  await finish('c')
  expect(log.filter((line) => line === 'b 100')).toHaveLength(1)
  expect(closeUps.get('b')).not.toBeNull()
  expect(closeUps.get('a')).toBeNull()
})

test('a picture arriving after the photo was put back is freed', async () => {
  const { closeUps, closed, finish, log, a, b } = setup()
  closeUps.want([a, b])
  closeUps.fit(100)
  closeUps.clear()
  await finish('a')
  expect(closed).toEqual(['a 100'])
  expect(log).toEqual(['a 100'])
})

test('a bigger window loads a bigger picture and shows the old one meanwhile', async () => {
  const { closeUps, closed, finish, a } = setup()
  closeUps.want([a])
  closeUps.fit(100)
  await finish('a')
  closeUps.fit(200)
  await settled()
  expect(closeUps.get('a')).not.toBeNull()
  expect(closed).toEqual([])
  await finish('a')
  expect(closed).toEqual(['a 100'])
})

test('one that fails does not hold up the others, and is tried again when next wanted', async () => {
  const { closeUps, log, finish, fail, a, b } = setup()
  closeUps.want([a, b])
  closeUps.fit(100)
  await fail('a')
  await finish('b')
  expect(closeUps.get('b')).not.toBeNull()
  closeUps.want([a, b])
  closeUps.fit(100)
  await settled()
  expect(log.filter((line) => line === 'a 100')).toHaveLength(2)
})
