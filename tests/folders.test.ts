import { expect, test } from 'vitest'
import { Folders } from '../src/sources/folders.ts'
import type { Picked } from '../src/sources/folder.ts'

const picked = (name: string, ...files: string[]): Picked => ({ name, files: files.map((f) => new File(['x'], f)), handle: null })
const names = (folders: Folders) => folders.list.map((f) => f.name)

test('folders are listed in the order they were added', async () => {
  const folders = new Folders()
  await folders.add(picked('Holiday', 'a.jpg'))
  await folders.add(picked('Garden', 'b.jpg'))
  expect(names(folders)).toEqual(['Holiday', 'Garden'])
  expect((await folders.open(folders.list[0].id))!.photos.map((p) => p.name)).toEqual(['a.jpg'])
})

test('two folders with the same name can be told apart', async () => {
  const folders = new Folders()
  for (let i = 0; i < 3; i++) await folders.add(picked('My photos', 'a.jpg'))
  expect(names(folders)).toEqual(['My photos', 'My photos 2', 'My photos 3'])
  expect(new Set(folders.list.map((f) => f.id)).size).toBe(3)
})

test('a folder keeps the same id on a later visit, so its size and border are kept', async () => {
  const [one, two] = [new Folders(), new Folders()]
  expect((await one.add(picked('Holiday', 'a.jpg'))).id).toBe((await two.add(picked('Holiday', 'b.jpg'))).id)
})

test('a folder without photos is not added', async () => {
  const folders = new Folders()
  expect((await folders.add(picked('Papers', 'notes.txt'))).photos).toEqual([])
  expect(names(folders)).toEqual([])
})

test('a removed folder is gone and the others stay', async () => {
  const folders = new Folders()
  const holiday = await folders.add(picked('Holiday', 'a.jpg'))
  await folders.add(picked('Garden', 'b.jpg'))
  await folders.remove(holiday.id)
  expect(names(folders)).toEqual(['Garden'])
  expect(await folders.open(holiday.id)).toBeNull()
})
