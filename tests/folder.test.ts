import { expect, test } from 'vitest'
import { folderSource } from '../src/sources/folder.ts'

const file = (path: string, modified = 7) => {
  const f = new File(['x'], path.split('/').at(-1)!, { lastModified: modified })
  if (path.includes('/')) Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

test('uses every kind of photo, whatever the case of its ending', async () => {
  const names = ['a.JPG', 'b.jpeg', 'c.png', 'd.WebP', 'e.avif', 'f.gif', 'g.bmp', 'h.HEIC', 'i.heif']
  const source = await folderSource(names.map((n) => file(n)), 'Holiday')
  expect(source.photos.map((p) => p.name)).toEqual(names)
  expect(source).toMatchObject({ id: 'folder:Holiday', name: 'Holiday', defaultBorder: 'even', failures: 'drop' })
  expect(source.photos[0]).toMatchObject({ taken: null, modified: 7 })
})

test('ignores other files, hidden files and subfolders', async () => {
  const files = ['H/Thumbs.db', 'H/.DS_Store', 'H/._a.jpg', 'H/notes.txt', 'H/sub/b.jpg', 'H/a.jpg'].map((n) => file(n))
  expect((await folderSource(files, 'H')).photos.map((p) => p.name)).toEqual(['a.jpg'])
})

test('photos with the same name in two folders are kept apart', async () => {
  const [one, two] = [await folderSource([file('a.jpg')], 'One'), await folderSource([file('a.jpg')], 'Two')]
  expect(one.photos[0].id).not.toBe(two.photos[0].id)
})
