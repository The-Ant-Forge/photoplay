import { expect, test } from 'vitest'
import { librarySettings, loadSettings, saveSettings, withLibrary, type Settings } from '../src/settings.ts'

function memory(text: string | null = null) {
  let saved = text
  return { getItem: () => saved, setItem: (_: string, value: string) => void (saved = value) }
}
const published = { id: 'a', defaultBorder: 'none' as const }
const folder = { id: 'folder', defaultBorder: 'even' as const }

test('starts with sensible settings', () => {
  const s = loadSettings(memory())
  expect(s).toEqual({
    library: null, background: null, backgroundFit: 'fill', backgroundPercent: 100, order: 'taken', back: false,
    seconds: 3, tiltDegrees: 12, shadow: 0.4, showNames: false, theme: 'auto', perLibrary: {},
  })
  expect(librarySettings(s, folder)).toEqual({ size: 0.35, border: { style: 'even', color: '#ffffff', width: 0.04 } })
  expect(librarySettings(s, published).border.style).toBe('none')
})

test('settings come back as they were saved', () => {
  const store = memory()
  const s: Settings = { ...loadSettings(store), order: 'random', back: true, seconds: 9, showNames: true, library: 'a' }
  saveSettings(store, s)
  expect(loadSettings(store)).toEqual(s)
})

test('each library keeps its own size and border', () => {
  const s = withLibrary(loadSettings(memory()), published, { size: 0.6 })
  expect(librarySettings(s, published)).toMatchObject({ size: 0.6, border: { style: 'none' } })
  expect(librarySettings(s, folder).size).toBe(0.35)
})

test.each([
  [{ seconds: 0, tiltDegrees: -5, shadow: -1, backgroundPercent: 0 }, { seconds: 1, tiltDegrees: 0, shadow: 0, backgroundPercent: 10 }],
  [{ seconds: 999, tiltDegrees: 90, shadow: 7 }, { seconds: 60, tiltDegrees: 45, shadow: 1 }],
])('values out of range are pulled back in: %o', (saved, expected) => {
  expect(loadSettings(memory(JSON.stringify(saved)))).toMatchObject(expected)
})

test('library values out of range are pulled back in', () => {
  const saved = { perLibrary: { a: { size: 9, border: { style: 'even', color: '#123456', width: 0 } } } }
  const s = loadSettings(memory(JSON.stringify(saved)))
  expect(librarySettings(s, published)).toEqual({ size: 0.8, border: { style: 'even', color: '#123456', width: 0.01 } })
})

test.each(['not json', 'null', '[]', '{"theme":"pink","backgroundFit":"huge","order":"sideways","seconds":"5","back":1,"perLibrary":{"a":null}}'])(
  'damaged settings fall back to the usual ones: %s',
  (text) => {
    const s = loadSettings(memory(text))
    expect(s).toMatchObject({ order: 'taken', seconds: 3, back: false, backgroundFit: 'fill', theme: 'auto' })
    expect(librarySettings(s, published).size).toBe(0.35)
  },
)

test('blocked storage is not a problem', () => {
  const blocked = {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
  }
  const s = loadSettings(blocked)
  expect(s.seconds).toBe(3)
  expect(() => saveSettings(blocked, s)).not.toThrow()
  expect(loadSettings(null).seconds).toBe(3)
})
