import { listBackgrounds, openBackground, OWN_BACKGROUND, ownBackground, saveOwnBackground } from './backgrounds.ts'
import { CloseUps } from './close-ups.ts'
import { DownloadError } from './download.ts'
import type { Size } from './geometry.ts'
import { Pile } from './pile.ts'
import type { PrintStyle } from './pile.ts'
import { Player } from './player.ts'
import { Prints } from './prints.ts'
import { librarySettings, loadSettings, saveSettings } from './settings.ts'
import type { Settings } from './settings.ts'
import { Show } from './show.ts'
import { decode } from './sources/decode.ts'
import { folderSource, pickFolder, rememberedFolder } from './sources/folder.ts'
import type { Picked } from './sources/folder.ts'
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
const libraries: PhotoSource[] = []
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
])
let unlocked = false
let withdrawOffer = () => {}
let hasOwnBackground = (await ownBackground()) !== null

const panel = new Panel(document.body, {
  settings: () => settings,
  current: () => show.source,
  libraries: () => libraries,
  backgrounds: () => [...backgrounds, ...(hasOwnBackground ? [{ id: OWN_BACKGROUND, name: 'My own picture' }] : [])],
  locked: () => published !== null && !unlocked,
  canForget: () => unlocked,
  onChange: apply,
  onPickFolder: () => void chooseFolder(),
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
  if (settings.library !== before.library) {
    const chosen = libraries.find((l) => l.id === settings.library)
    if (chosen) openLibrary(chosen)
  }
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
  else if (!show.source) panel.open()
  panel.refresh()
}

async function forgetPassword(): Promise<void> {
  await forgetKey(published!)
  // Starting again clears the photos from the screen and from memory.
  location.reload()
}

async function chooseFolder(): Promise<void> {
  const firstTime = show.source === null
  const picked = await pickFolder()
  if (!picked) return
  await openFolder(picked)
  if (firstTime && show.source) panel.close()
}

async function openFolder(picked: Picked): Promise<void> {
  const source = await folderSource(picked.files, picked.name)
  if (source.photos.length > 0) {
    const old = libraries.findIndex((l) => l.id === source.id)
    libraries.splice(old < 0 ? libraries.length : old, 1, source)
  }
  openLibrary(source)
}

/** Reopens last time's folder. The browser may insist on a click first. */
async function reopenFolder(): Promise<void> {
  const last = await rememberedFolder()
  if (!last) return
  const open = async () => {
    const picked = await last.open()
    if (picked) await openFolder(picked)
    else notify(`${last.name} could not be opened. Choose a folder in the options.`)
  }
  if (last.allowed) await open()
  else await askToReopen(last.name, open)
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
  if (settings.library === 'folder') await reopenFolder()
  if (show.source) return
  const last = libraries.find((l) => l.id === settings.library) ?? libraries[0]
  if (last) openLibrary(last)
  else if (published && reachable) await unlockPublished()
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
