import { expect, test } from 'vitest'
import { seeded } from '../src/random.ts'
import { Show } from '../src/show.ts'
import type { PhotoSource } from '../src/sources/types.ts'

function setup(names: string[], bad: string[], failures: PhotoSource['failures'] = 'drop') {
  const notices: string[] = []
  const tried: string[] = []
  const broken = new Set(bad)
  const show = new Show({
    prepare: async (photo) => {
      tried.push(photo.name)
      if (broken.has(photo.name)) throw new Error('unreadable')
      return { w: 3, h: 2 }
    },
    notify: (text) => notices.push(text),
    order: () => ({ by: 'name', back: false }),
    rng: seeded(1),
  })
  const source = (list: string[]): PhotoSource => ({
    id: 'folder',
    name: 'Test',
    defaultBorder: 'even',
    failures,
    photos: list.map((name) => ({ id: name, name, taken: null, modified: 0, load: () => Promise.reject() })),
  })
  const opened = show.open(source(names))
  return { show, source, notices, tried, broken, opened }
}

test('unreadable photos are skipped, counted and not tried again', async () => {
  const { show, notices, tried } = setup(['a', 'b', 'c', 'd'], ['a', 'b', 'd'])
  expect((await show.next())?.photoId).toBe('c')
  expect((await show.next())?.photoId).toBe('c')
  expect(notices.at(-1)).toBe('3 photos could not be read')
  await show.next()
  expect(tried.filter((n) => n === 'a')).toHaveLength(1)
})

test('one unreadable photo is reported in the singular', async () => {
  const { show, notices } = setup(['a', 'b'], ['a'])
  await show.next()
  expect(notices).toEqual(['1 photo could not be read'])
})

test('a folder where nothing can be read says so once', async () => {
  const { show, notices } = setup(['a', 'b'], ['a', 'b'])
  expect(await show.next()).toBeNull()
  expect(await show.next()).toBeNull()
  expect(notices).toEqual(['None of the photos in that folder could be read'])
})

test('an empty folder is refused and the current photos carry on', async () => {
  const { show, source, notices } = setup(['a'], [])
  expect(show.open(source([]))).toBe(false)
  expect(notices).toEqual(['No photos found in that folder'])
  expect((await show.next())?.photoId).toBe('a')
})

test('failed downloads are tried again on their next turn', async () => {
  const { show, broken } = setup(['a', 'b'], ['a'], 'retry')
  expect((await show.next())?.photoId).toBe('b')
  broken.clear()
  expect((await show.next())?.photoId).toBe('a')
})

test('when downloads keep failing it says so and stops for now, instead of trying every photo', async () => {
  const { show, tried, broken, notices } = setup(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], 'retry')
  expect(await show.next()).toBeNull()
  expect(tried).toHaveLength(2)
  expect(notices).toEqual(['The photos could not be reached. Check your connection, or reload the page.'])
  broken.clear()
  expect(await show.next()).not.toBeNull()
})

test('the photo beside another can be fetched in either direction', async () => {
  const { show } = setup(['a', 'b', 'c'], [])
  await show.next()
  expect((await show.beside('b', 1))?.photoId).toBe('c')
  expect((await show.beside('b', -1))?.photoId).toBe('a')
})

test('moving to the next photo steps past unreadable ones', async () => {
  const { show, notices } = setup(['a', 'b', 'c'], ['b'])
  expect((await show.beside('a', 1))?.photoId).toBe('c')
  expect(notices).toEqual(['1 photo could not be read'])
})

test('a lone photo has nothing beside it', async () => {
  const { show, notices } = setup(['a'], [])
  expect(await show.beside('a', 1)).toBeNull()
  expect(notices).toEqual([])
})

test('the neighbours of a photo are known, so they can be loaded early', () => {
  const { show } = setup(['a', 'b', 'c'], [])
  expect(show.neighbours('a').map((p) => p.name)).toEqual(['b', 'c'])
  expect(setup(['a', 'b'], []).show.neighbours('a').map((p) => p.name)).toEqual(['b'])
  expect(setup(['a'], []).show.neighbours('a')).toEqual([])
})
