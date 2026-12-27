import { expect, test } from 'vitest'
import { Sequence, type OrderBy } from '../src/order.ts'
import { seeded } from '../src/random.ts'
import type { Photo } from '../src/sources/types.ts'

const photo = (name: string, taken: number | null = null, modified = 0): Photo => ({
  id: name,
  name,
  taken,
  modified,
  load: () => Promise.reject(new Error('not used')),
})
const sequence = (photos: Photo[], by: OrderBy, back = false) => new Sequence(photos, by, back, seeded(1))
const take = (s: Sequence, n: number) => Array.from({ length: n }, () => s.next()?.name)

test('file names sort the way people read them', () => {
  const photos = ['p - 10', 'p - 2', 'p - 1'].map((n) => photo(n))
  expect(take(sequence(photos, 'name'), 3)).toEqual(['p - 1', 'p - 2', 'p - 10'])
  expect(take(sequence(photos, 'name', true), 3)).toEqual(['p - 10', 'p - 2', 'p - 1'])
})

test('date taken falls back to the file date', () => {
  const photos = [photo('late', 300), photo('undated', null, 200), photo('early', 100, 999)]
  expect(take(sequence(photos, 'taken'), 3)).toEqual(['early', 'undated', 'late'])
})

test('file date ignores the date taken', () => {
  expect(take(sequence([photo('a', 1, 20), photo('b', 2, 10)], 'modified'), 2)).toEqual(['b', 'a'])
})

test('equal dates fall back to file name, and back is the exact reverse', () => {
  const photos = ['x 10', 'x 9', 'x 1'].map((n) => photo(n, null, 5))
  expect(take(sequence(photos, 'modified'), 3)).toEqual(['x 1', 'x 9', 'x 10'])
  expect(take(sequence(photos, 'modified', true), 3)).toEqual(['x 10', 'x 9', 'x 1'])
})

test.each<OrderBy>(['name', 'taken', 'modified'])('%s order starts again at the end', (by) => {
  expect(take(sequence([photo('a', 1, 1), photo('b', 2, 2)], by), 3)).toEqual(['a', 'b', 'a'])
})

test('random shows everything once a round and never repeats back to back', () => {
  const photos = Array.from({ length: 30 }, (_, i) => photo(`p${i}`))
  const s = sequence(photos, 'random')
  let previous: string | undefined
  const rounds = new Set<string>()
  for (let round = 0; round < 50; round++) {
    const names = take(s, 30)
    expect(new Set(names).size).toBe(30)
    for (const name of names) {
      expect(name).not.toBe(previous)
      previous = name
    }
    rounds.add(names.join())
  }
  expect(rounds.size).toBe(50)
})

test('two photos in random order still alternate', () => {
  const names = take(sequence([photo('a'), photo('b')], 'random'), 20)
  for (let i = 1; i < names.length; i++) expect(names[i]).not.toBe(names[i - 1])
})

test('one photo repeats, and none gives nothing', () => {
  const s = sequence([photo('only')], 'random')
  expect(take(s, 3)).toEqual(['only', 'only', 'only'])
  s.drop('only')
  expect(s.next()).toBeNull()
})

test('dropping a photo does not skip the next one', () => {
  const s = sequence(['a', 'b', 'c'].map((n) => photo(n)), 'name')
  expect(take(s, 2)).toEqual(['a', 'b'])
  s.drop('b')
  expect(take(s, 3)).toEqual(['c', 'a', 'c'])
})

test('the photos around one are listed nearest first, going round at the ends', () => {
  const s = sequence(['a', 'b', 'c', 'd'].map((n) => photo(n)), 'name')
  expect(s.around('b', 1).map((p) => p.name)).toEqual(['c', 'd', 'a'])
  expect(s.around('a', -1).map((p) => p.name)).toEqual(['d', 'c', 'b'])
})

test('in random order, back leads to the photo shown before', () => {
  const s = sequence(Array.from({ length: 9 }, (_, i) => photo(`p${i}`)), 'random')
  const [first, second] = take(s, 2)
  expect(s.around(second!, -1)[0].name).toBe(first)
  expect(s.around(first!, 1)[0].name).toBe(second)
})

test('a photo already looked at is not shown again straight away', () => {
  const s = sequence(['a', 'b', 'c', 'd'].map((n) => photo(n)), 'name')
  s.next()
  s.seen('b')
  s.seen('d')
  expect(take(s, 2)).toEqual(['c', 'd'])
})

test('dropping a photo keeps the earlier ones within reach', () => {
  const s = sequence(['a', 'b', 'c'].map((n) => photo(n)), 'name')
  take(s, 2)
  s.drop('b')
  expect(s.around('c', -1)[0].name).toBe('a')
})
