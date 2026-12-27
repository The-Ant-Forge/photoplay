import { listBackgrounds, openBackground, OWN_BACKGROUND, ownBackground, saveOwnBackground } from './backgrounds.ts'
import { CloseUps } from './close-ups.ts'
import { DownloadError } from './download.ts'
import type { Size } from './geometry.ts'
import { Pile } from './pile.ts'
import type { PrintStyle } from './pile.ts'
import { Player } from './player.ts'
import { Prints } from './prints.ts'
import { librarySettings, loadSettings, saveSettings, withoutLibrary } from './settings.ts'
import type { Settings } from './settings.ts'
import { Show } from './show.ts'
import { decode } from './sources/decode.ts'
import { pickFolder } from './sources/folder.ts'
import { Folders } from './sources/folders.ts'
import { fetchIndex, forgetKey, reopen, unlock } from './sources/published.ts'
import type { Photo, PhotoSource } from './sources/types.ts'
import { Stage } from './stage.ts'
import { watchSwipes } from './swipe.ts'
import { createNotice } from './ui/notice.ts'
import { Panel, toggleFullScreen } from './ui/panel.ts'
import { onShiftAlone, PhotoName } from './ui/photo-name.ts'
import { askPassword } from './ui/unlock.ts'
import type { UnlockResult } from './ui/unlock.ts'
import './ui/style.css'

const storage = safeStorage()
const canvas = document.querySelector<HTMLCanvasElement>('#desk')!
const pile = new Pile()
const prints = new Prints()
const photoName = new PhotoName(document.body)
const notify = createNotice(document.body)
/** The published libraries, once unlocked. */
const libraries: PhotoSource[] = []
const folders = new Folders()
let choice = 0
let settings = loadSettings(storage)

const desk = (): Size => stage.size
const style = (): PrintStyle => {
  const { size, border } = librarySettings(settings, show.source ?? { id: '', defaultBorder: 'even' })
  return { size, border, shadow: settings.shadow }
}
const prepare = (photo: Photo) => prints.prepare(photo, stage.pixels(style().size * Math.min(desk().w, desk().h)))
const closeUps = new CloseUps(prepare)
const show: Show = new Show({
  prepare,
  notify,
  order: () => ({ by: settings.order, back: settings.back }),
  rng: Math.random,
})
const player = new Player({
  next: () => show.next(),
  beside: (id, step) => show.beside(id, step),
  pile,
  desk,
  style,
  maxTilt: () => (settings.tiltDegrees * Math.PI) / 180,
  intervalMs: () => settings.seconds * 1000,
  reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  onView: (id) => {
    photoName.name = id && (prints.photo(id)?.name ?? null)
    if (id) loadAround(id)
  },
  rng: Math.random,
})
const stage: Stage = new Stage(canvas, player, pile, prints, closeUps)

/** Loads the open photo at full size, then the ones a swipe would show. */
function loadAround(id: string): void {
  const photo = prints.photo(id)
  if (photo) closeUps.want([photo, ...show.neighbours(id)])
}

let reachable = true
const [backgrounds, published] = await Promise.all([
  listBackgrounds(),
  fetchIndex().catch(() => {
    reachable = false
    return null
  }),
  folders.load(),
])
let unlocked = false
let withdrawOffer = () => {}
let hasOwnBackground = (await ownBackground()) !== null

const panel = new Panel(document.body, {
  settings: () => settings,
  current: () => show.source,
  libraries: () => libraries,
  folders: () => folders.list,
  backgrounds: () => [...backgrounds, ...(hasOwnBackground ? [{ id: OWN_BACKGROUND, name: 'My own picture' }] : [])],
  locked: () => published !== null && !unlocked,
  canForget: () => unlocked,
  onChange: apply,
  onLibrary: (id) => void chooseLibrary(id),
  onAddFolder: () => void addFolder(),
  onRemoveFolder: (id) => void removeFolder(id),
  onPickBackground: (file) => void useOwnBackground(file),
  onUnlock: () => void unlockPublished(),
  onForget: () => void forgetPassword(),
  onClear: () => player.reset(),
  player,
})

function apply(changed: Settings): void {
  const before = settings
  settings = changed
  saveSettings(storage, settings)
  photoName.wanted = settings.showNames
  if (settings.order !== before.order || settings.back !== before.back) {
    show.reorder()
    player.discardNext()
    if (player.viewed) loadAround(player.viewed.item.photoId)
  }
  stage.setBackgroundFit(settings.backgroundFit, settings.backgroundPercent)
  if (settings.background !== before.background) void showBackground()
}

function openLibrary(source: PhotoSource): void {
  if (!show.open(source)) return
  withdrawOffer()
  player.reset()
  settings = { ...settings, library: source.id }
  saveSettings(storage, settings)
  panel.refresh()
}

/** Adds the published libraries to the list. */
function addPublished(sources: PhotoSource[]): void {
  libraries.unshift(...sources)
  unlocked = true
}

async function tryPassword(password: string): Promise<UnlockResult> {
  try {
    const sources = await unlock(published!, password)
    if (!sources) return 'wrong'
    addPublished(sources)
    return 'unlocked'
  } catch {
    return 'unreachable'
  }
}

/** Asks for the password, then shows the published photos. */
async function unlockPublished(): Promise<void> {
  panel.close()
  const result = await askPassword(document.body, tryPassword)
  if (result === 'unlocked') openLibrary(libraries[0])
  else if (!show.source) {
    // Open the options first, so there is something to go on from if no folder is chosen.
    panel.open()
    if (result === 'own-folder') await useOwnPhotos()
  }
  panel.refresh()
}

/** Goes back to a folder added earlier, or asks for the first one. */
async function useOwnPhotos(): Promise<void> {
  const known = ownFolder()
  if (!known) return addFolder()
  await chooseLibrary(known)
  if (show.source) panel.close()
}

/** The visitor's folder from last time, or else the first on their list. */
function ownFolder(): string | undefined {
  return (folders.list.find((f) => f.id === settings.library) ?? folders.list[0])?.id
}

async function forgetPassword(): Promise<void> {
  await forgetKey(published!)
  // Starting again clears the photos from the screen and from memory.
  location.reload()
}

/** Shows another library. Reading a folder can take a while, so only the latest choice counts. */
async function chooseLibrary(id: string): Promise<void> {
  const mine = ++choice
  const source = libraries.find((l) => l.id === id) ?? (await folders.open(id))
  if (mine !== choice) return
  if (source) openLibrary(source)
  else if (folders.list.some((f) => f.id === id)) notify(`${folderName(id)} could not be opened. It may have moved, or need permission.`)
  panel.refresh()
}

const folderName = (id: string) => folders.list.find((f) => f.id === id)?.name

async function addFolder(): Promise<void> {
  const firstTime = show.source === null
  const picked = await pickFolder()
  if (!picked) return
  const mine = ++choice
  const source = await folders.add(picked)
  if (mine === choice) openLibrary(source)
  panel.refresh()
  if (firstTime && show.source) panel.close()
}

/** Takes a folder off the list. If it was on show, another that is ready takes its place. */
async function removeFolder(id: string): Promise<void> {
  choice++
  await folders.remove(id)
  settings = withoutLibrary(settings, id)
  if (settings.library === id) {
    settings = { ...settings, library: null }
    withdrawOffer()
  }
  saveSettings(storage, settings)
  if (show.source?.id === id) {
    show.close()
    player.reset()
    const ready = []
    for (const folder of folders.list) if (await folders.isReady(folder.id)) ready.push(folder)
    const other = libraries[0] ?? ready[0]
    if (other) await chooseLibrary(other.id)
  }
  panel.refresh()
}

/** Reopens last time's folder. The browser may insist on a click first. */
async function reopenFolder(id: string): Promise<void> {
  if (await folders.isReady(id)) await chooseLibrary(id)
  else await askToReopen(folderName(id)!, () => chooseLibrary(id))
}

function askToReopen(name: string, open: () => Promise<void>): Promise<void> {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'reopen'
  button.textContent = `Open ${name}`
  document.body.append(button)
  return new Promise((resolve) => {
    withdrawOffer = () => {
      button.remove()
      resolve()
    }
    button.onclick = async () => {
      button.remove()
      await open()
      resolve()
    }
  })
}

/** Picks up where the last visit left off, or helps a new visitor to begin. */
async function begin(): Promise<void> {
  try {
    const sources = published && (await reopen(published))
    if (sources) addPublished(sources)
  } catch {
    reachable = false
  }
  if (!reachable) notify('The family photos could not be reached. Check your connection and reload the page.')
  // Someone with a folder has been here before, so do not ask for the password unless they were last looking at the family photos.
  const own = ownFolder()
  if (own && (own === settings.library || (settings.library === null && libraries.length === 0))) await reopenFolder(own)
  if (show.source) return
  const last = libraries.find((l) => l.id === settings.library) ?? libraries[0]
  if (last) openLibrary(last)
  else if (published && reachable && !(own && settings.library === own)) await unlockPublished()
  else panel.open()
}

async function showBackground(): Promise<void> {
  const id = settings.background ?? backgrounds[0]?.id ?? (hasOwnBackground ? OWN_BACKGROUND : null)
  if (!id) return
  try {
    const background = await openBackground(id, backgrounds)
    if (background) stage.setBackground(background)
  } catch (error) {
    notify(error instanceof DownloadError ? 'The background could not be downloaded. Check your connection.' : 'That background could not be opened')
  }
}

async function useOwnBackground(file: File): Promise<void> {
  try {
    ;(await decode(file, 64)).close()
  } catch {
    return notify('That picture could not be opened')
  }
  await saveOwnBackground(file)
  hasOwnBackground = true
  settings = { ...settings, background: OWN_BACKGROUND }
  saveSettings(storage, settings)
  panel.refresh()
  await showBackground()
}

const shortcuts: Record<string, () => void> = {
  ' ': () => player.togglePause(),
  arrowright: () => player.skip(),
  c: () => player.reset(),
  f: toggleFullScreen,
  o: () => panel.toggle(),
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!player.escape()) panel.close()
    return
  }
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
  const focus = document.activeElement
  if (focus?.closest('input, select')) return
  if (e.key === ' ' && focus?.closest('button')) return
  const action = shortcuts[e.key.toLowerCase()]
  if (!action) return
  e.preventDefault()
  action()
  panel.refresh()
})
onShiftAlone(() => {
  if (!player.viewed) return
  apply({ ...settings, showNames: !settings.showNames })
  panel.refresh()
})
const wasDragged = watchSwipes(canvas, {
  ready: () => player.viewed !== null,
  drag: (dx) => player.drag(dx),
  release: () => player.release(),
  swipe: (step) => player.turn(step),
})
canvas.addEventListener('click', (e) => {
  // With the options open, a click on the desk only puts them away.
  if (!wasDragged() && panel.close()) return
  // The later clicks of a double click are not separate requests.
  if (e.detail <= 1 && !wasDragged()) player.click({ x: e.clientX, y: e.clientY })
})
// Otherwise a slider used earlier would keep the keyboard shortcuts to itself.
canvas.addEventListener('pointerdown', () => (document.activeElement as HTMLElement | null)?.blur())

function safeStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

if (import.meta.env.MODE === 'test') Object.assign(window, { __photoplay: { player, pile, prints, closeUps, stage, decode } })
photoName.wanted = settings.showNames
stage.setBackgroundFit(settings.backgroundFit, settings.backgroundPercent)
stage.start()
void showBackground()
await begin()
