import { printLayout } from '../geometry.ts'
import type { BackgroundFit } from '../backdrop.ts'
import type { Border } from '../geometry.ts'
import type { OrderBy } from '../order.ts'
import type { Player } from '../player.ts'
import { librarySettings, LIMITS, THEMES, withLibrary } from '../settings.ts'
import type { LibrarySettings, Settings, Theme } from '../settings.ts'
import { ICONS } from './icons.ts'

export type PanelView = {
  settings(): Settings
  /** The library in use, or null before one is chosen. */
  current(): { id: string; defaultBorder: Border['style'] } | null
  libraries(): readonly { id: string; name: string }[]
  /** The visitor's own folders, which can be taken off the list. */
  folders(): readonly { id: string; name: string }[]
  backgrounds(): { id: string; name: string }[]
  /** True while published photos are waiting for their password. */
  locked(): boolean
  canForget(): boolean
  onChange(settings: Settings): void
  onLibrary(id: string): void
  onAddFolder(): void
  onRemoveFolder(id: string): void
  onPickBackground(file: File): void
  onUnlock(): void
  onForget(): void
  onClear(): void
  player: Player
}

const IDLE_MS = 3000
const CODE = 'https://github.com/The-Ant-Forge/photoplay'
const THEME_LOOKS: Record<Theme, { name: string; icon: string }> = {
  auto: { name: 'automatic', icon: ICONS.auto },
  light: { name: 'light', icon: ICONS.sun },
  dark: { name: 'dark', icon: ICONS.moon },
}

const TEMPLATE = `
<button type="button" class="options-button" data-open aria-expanded="false" aria-controls="options">Options</button>
<aside id="options" class="options" aria-label="Options" hidden>
  <div class="bar" role="toolbar" aria-label="Controls">
    <button type="button" data-pause></button>
    <button type="button" data-next></button>
    <button type="button" data-clear></button>
    <button type="button" data-full></button>
    <button type="button" data-theme-button></button>
    <button type="button" data-close class="close"></button>
  </div>
  <div class="scroll">
    <fieldset>
      <legend>Photos</legend>
      <p class="empty" data-empty>Add a folder of photos to start. They stay on this device.</p>
      <div data-libraries class="libraries"></div>
      <div class="row">
        <button type="button" data-folder>Add folder</button>
        <button type="button" data-unlock>Unlock family photos</button>
      </div>
      <label class="field">Order
        <select data-order>
          <option value="taken">Date taken</option>
          <option value="modified">File date</option>
          <option value="name">File name</option>
          <option value="random">Random</option>
        </select>
      </label>
      <label class="field" data-direction-field>Direction
        <select data-direction><option value="forward">Forward</option><option value="back">Back</option></select>
      </label>
      <label class="field">New photo every <span class="value" data-seconds-text></span>
        <input type="range" data-seconds step="1">
      </label>
      <label class="check"><input type="checkbox" data-names> Show the file name of an open photo</label>
    </fieldset>
    <fieldset>
      <legend>Prints</legend>
      <div class="preview" data-preview aria-hidden="true"><i><b></b></i><i><b></b></i></div>
      <label class="field" data-library-only>Size <span class="value" data-size-text></span>
        <input type="range" data-size step="0.01">
      </label>
      <label class="field">Tilt <span class="value" data-tilt-text></span>
        <input type="range" data-tilt step="1">
      </label>
      <label class="field">Shadow
        <input type="range" data-shadow step="0.05">
      </label>
      <label class="field" data-library-only>Border
        <select data-border>
          <option value="none">None</option><option value="even">Same on all sides</option><option value="polaroid">Polaroid (deeper at the bottom)</option>
        </select>
      </label>
      <div class="field" data-border-only>
        <span id="border-colour">Border colour</span>
        <div class="row" role="group" aria-labelledby="border-colour">
          <button type="button" class="swatch" data-colour="#ffffff" aria-label="White"></button>
          <button type="button" class="swatch" data-colour="#f3ead7" aria-label="Cream"></button>
          <button type="button" class="swatch" data-colour="#1a1a1a" aria-label="Black"></button>
          <input type="color" data-colour-any aria-label="Another colour" title="Another colour">
        </div>
      </div>
      <label class="field" data-border-only>Border width
        <input type="range" data-width step="0.005">
      </label>
    </fieldset>
    <fieldset>
      <legend>Desk</legend>
      <label class="field" data-background-field>Background <select data-background></select></label>
      <div class="row"><button type="button" data-own-background>Use my own picture</button></div>
      <label class="field" data-background-field>Background size
        <select data-fit>
          <option value="fill">Fill the screen</option>
          <option value="fit">Fit to the screen</option>
          <option value="actual">Actual size (1:1)</option>
          <option value="percent">Percentage</option>
        </select>
      </label>
      <label class="field" data-percent-field>Scale <span class="value" data-percent-text></span>
        <input type="range" data-percent step="5">
      </label>
    </fieldset>
    <fieldset data-security>
      <legend>Security</legend>
      <div class="row"><button type="button" data-forget>Forget password on this device</button></div>
    </fieldset>
    <p class="keys"><kbd>Space</kbd> pause <kbd>Right arrow</kbd> next <kbd>C</kbd> clear <kbd>F</kbd> full screen
      <kbd>O</kbd> options <kbd>Esc</kbd> put back <kbd>Shift</kbd> file name</p>
    <p class="code"><a href="${CODE}" target="_blank" rel="noopener noreferrer">${ICONS.github} PhotoPlay on GitHub</a></p>
  </div>
</aside>`

export class Panel {
  readonly #view: PanelView
  readonly #root = document.createElement('div')
  readonly #panel: HTMLElement
  readonly #button: HTMLButtonElement

  constructor(parent: HTMLElement, view: PanelView) {
    this.#view = view
    this.#root.innerHTML = TEMPLATE
    parent.append(this.#root)
    this.#panel = this.#find('#options')
    this.#button = this.#find('[data-open]')
    this.#label('[data-next]', ICONS.next, 'Next photo')
    this.#label('[data-clear]', ICONS.sweep, 'Clear the desk')
    this.#label('[data-close]', ICONS.close, 'Close options')
    this.#labelFullScreen()
    this.#setLimits()
    this.#listen()
    this.#showButtonOnActivity()
    this.refresh()
  }

  get isOpen(): boolean {
    return !this.#panel.hidden
  }

  open(): void {
    this.refresh()
    this.#panel.hidden = false
    this.#button.setAttribute('aria-expanded', 'true')
  }

  /** False if it was already closed. */
  close(): boolean {
    if (!this.isOpen) return false
    // Let go of the focus, or Space would press a hidden button instead of pausing.
    if (this.#panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    this.#panel.hidden = true
    this.#button.setAttribute('aria-expanded', 'false')
    return true
  }

  toggle(): void {
    if (!this.close()) this.open()
  }

  /** Brings every control up to date with the settings. */
  refresh(): void {
    const { player } = this.#view
    const settings = this.#view.settings()
    const current = this.#view.current()
    const print = this.#library()
    const bordered = print.border.style !== 'none'

    if (player.paused) this.#label('[data-pause]', ICONS.play, 'Play')
    else this.#label('[data-pause]', ICONS.pause, 'Pause')
    const look = THEME_LOOKS[settings.theme]
    this.#label('[data-theme-button]', look.icon, `Theme: ${look.name}`)
    document.documentElement.dataset.theme = settings.theme
    this.#find('[data-empty]').hidden = current !== null || this.#view.folders().length > 0
    this.#find('[data-unlock]').hidden = !this.#view.locked()
    this.#find('[data-security]').hidden = !this.#view.canForget()
    this.#listLibraries(current?.id ?? null)

    this.#set('[data-order]', settings.order)
    this.#set('[data-direction]', settings.back ? 'back' : 'forward')
    this.#find('[data-direction-field]').hidden = settings.order === 'random'
    this.#set('[data-seconds]', settings.seconds)
    this.#find('[data-seconds-text]').textContent = settings.seconds === 1 ? 'second' : `${settings.seconds} seconds`
    this.#find<HTMLInputElement>('[data-names]').checked = settings.showNames

    this.#set('[data-size]', print.size)
    this.#find('[data-size-text]').textContent = `${Math.round(print.size * 100)}% of the screen`
    this.#set('[data-tilt]', settings.tiltDegrees)
    this.#find('[data-tilt-text]').textContent = settings.tiltDegrees === 0 ? 'none' : `up to ${settings.tiltDegrees}°`
    this.#set('[data-shadow]', settings.shadow)
    this.#set('[data-border]', print.border.style)
    this.#set('[data-colour-any]', print.border.color)
    this.#set('[data-width]', print.border.width)
    for (const field of this.#all('[data-library-only]')) field.hidden = current === null
    for (const field of this.#all('[data-border-only]')) field.hidden = current === null || !bordered
    for (const swatch of this.#all('[data-colour]')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.colour === print.border.color))
    }
    this.#listBackgrounds(settings.background)
    this.#set('[data-fit]', settings.backgroundFit)
    this.#set('[data-percent]', settings.backgroundPercent)
    this.#find('[data-percent-text]').textContent = `${settings.backgroundPercent}% of actual size`
    this.#find('[data-percent-field]').hidden = settings.backgroundFit !== 'percent' || this.#view.backgrounds().length === 0
    this.#drawPreview(settings, print)
  }

  /** Gives a button its icon, with the words as a tooltip and for screen readers. */
  #label(selector: string, icon: string, text: string): void {
    const button = this.#find(selector)
    // Replacing the icon mid-click would lose the click, so only do it when it changes.
    if (button.title === text) return
    button.innerHTML = icon
    button.ariaLabel = button.title = text
  }

  #labelFullScreen(): void {
    if (document.fullscreenElement) this.#label('[data-full]', ICONS.leaveFullScreen, 'Leave full screen')
    else this.#label('[data-full]', ICONS.fullScreen, 'Full screen')
  }

  #library(): LibrarySettings {
    return librarySettings(this.#view.settings(), this.#view.current() ?? { id: '', defaultBorder: 'even' })
  }

  #listLibraries(current: string | null): void {
    const list = this.#find('[data-libraries]')
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLInputElement).value : null
    const row = ({ id, name }: { id: string; name: string }) => {
      const row = document.createElement('div')
      row.className = 'library'
      const label = document.createElement('label')
      label.className = 'check'
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'library'
      radio.value = id
      radio.checked = id === current
      const text = document.createElement('span')
      text.textContent = name
      label.append(radio, text)
      row.append(label)
      return row
    }
    const folders = this.#view.folders().map((folder) => {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'remove'
      remove.value = `remove ${folder.id}`
      remove.innerHTML = ICONS.close
      remove.ariaLabel = `Remove ${folder.name}`
      remove.title = `Remove ${folder.name} from this list. The photos are not deleted.`
      remove.onclick = () => {
        this.#find('[data-folder]').focus({ preventScroll: true })
        this.#view.onRemoveFolder(folder.id)
      }
      const line = row(folder)
      line.append(remove)
      return line
    })
    list.replaceChildren(...this.#view.libraries().map(row), ...folders)
    // The list has just been rebuilt, so give the keyboard its place back.
    if (focused) [...list.querySelectorAll<HTMLInputElement>('input, button')].find((e) => e.value === focused)?.focus({ preventScroll: true })
  }

  #listBackgrounds(current: string | null): void {
    const options = this.#view.backgrounds()
    const select = this.#find<HTMLSelectElement>('[data-background]')
    select.replaceChildren(...options.map(({ id, name }) => new Option(name, id)))
    select.value = options.some((o) => o.id === current) ? current! : (options[0]?.id ?? '')
    for (const field of this.#all('[data-background-field]')) field.hidden = options.length === 0
  }

  /** A desk in miniature. Its height stands for the shorter side of the screen. */
  #drawPreview(settings: Settings, { size, border }: LibrarySettings): void {
    const preview = this.#find('[data-preview]')
    const height = 132
    const shapes = [{ w: 3, h: 2 }, { w: 2, h: 3 }]
    const tilts = [-settings.tiltDegrees, settings.tiltDegrees * 0.6]
    ;[...preview.children].forEach((child, i) => {
      const { print, image } = printLayout(shapes[i], size * height, border)
      const edge = child as HTMLElement
      const unit = settings.shadow * height
      Object.assign(edge.style, {
        width: `${print.w}px`,
        height: `${print.h}px`,
        background: border.color,
        transform: `rotate(${tilts[i]}deg)`,
        filter: unit ? `drop-shadow(${unit * 0.02}px ${unit * 0.02}px ${unit * 0.02}px rgb(0 0 0 / 0.6))` : 'none',
      })
      Object.assign((edge.firstElementChild as HTMLElement).style, {
        left: `${image.x}px`,
        top: `${image.y}px`,
        width: `${image.w}px`,
        height: `${image.h}px`,
      })
    })
  }

  #setLimits(): void {
    const ranges = {
      '[data-seconds]': LIMITS.seconds,
      '[data-size]': LIMITS.size,
      '[data-percent]': LIMITS.backgroundPercent,
      '[data-tilt]': LIMITS.tiltDegrees,
      '[data-shadow]': LIMITS.shadow,
      '[data-width]': LIMITS.borderWidth,
    }
    for (const [selector, { min, max }] of Object.entries(ranges)) {
      const input = this.#find<HTMLInputElement>(selector)
      input.min = String(min)
      input.max = String(max)
    }
    // iPhones have no full screen for web pages.
    this.#find('[data-full]').hidden = !document.fullscreenEnabled
  }

  #listen(): void {
    const click = (selector: string, action: () => void) => this.#find(selector).addEventListener('click', action)
    const input = (selector: string, change: (value: string) => Partial<Settings>) =>
      this.#find<HTMLInputElement>(selector).addEventListener('input', (e) =>
        this.#change({ ...this.#view.settings(), ...change((e.target as HTMLInputElement).value) }),
      )
    const border = (change: Partial<Border>) => this.#changeLibrary({ border: { ...this.#library().border, ...change } })

    click('[data-open]', () => this.toggle())
    this.#find('[data-close]').addEventListener('click', (e) => {
      this.close()
      // Someone using the keyboard, not the mouse, needs somewhere to carry on from.
      if (e.detail === 0) this.#button.focus({ preventScroll: true })
    })
    click('[data-pause]', () => {
      this.#view.player.togglePause()
      this.refresh()
    })
    click('[data-theme-button]', () => {
      const settings = this.#view.settings()
      const theme = THEMES[(THEMES.indexOf(settings.theme) + 1) % THEMES.length]
      this.#change({ ...settings, theme })
    })
    click('[data-next]', () => this.#view.player.skip())
    click('[data-clear]', () => this.#view.onClear())
    click('[data-full]', () => toggleFullScreen())
    document.addEventListener('fullscreenchange', () => this.#labelFullScreen())
    click('[data-folder]', () => this.#view.onAddFolder())
    click('[data-unlock]', () => this.#view.onUnlock())
    click('[data-forget]', () => this.#view.onForget())
    click('[data-own-background]', () => this.#pickBackground())

    this.#find('[data-libraries]').addEventListener('change', (e) =>
      this.#view.onLibrary((e.target as HTMLInputElement).value),
    )
    input('[data-order]', (v) => ({ order: v as OrderBy }))
    input('[data-direction]', (v) => ({ back: v === 'back' }))
    input('[data-seconds]', (v) => ({ seconds: Number(v) }))
    input('[data-tilt]', (v) => ({ tiltDegrees: Number(v) }))
    input('[data-shadow]', (v) => ({ shadow: Number(v) }))
    input('[data-background]', (v) => ({ background: v }))
    input('[data-fit]', (v) => ({ backgroundFit: v as BackgroundFit }))
    input('[data-percent]', (v) => ({ backgroundPercent: Number(v) }))
    input('[data-names]', () => ({ showNames: this.#find<HTMLInputElement>('[data-names]').checked }))
    const library = (selector: string, action: (value: string) => void) =>
      this.#find(selector).addEventListener('input', (e) => action((e.target as HTMLInputElement).value))
    library('[data-size]', (v) => this.#changeLibrary({ size: Number(v) }))
    library('[data-border]', (v) => border({ style: v as Border['style'] }))
    library('[data-colour-any]', (v) => border({ color: v }))
    library('[data-width]', (v) => border({ width: Number(v) }))
    for (const swatch of this.#all('[data-colour]')) {
      swatch.style.background = swatch.dataset.colour!
      swatch.title = swatch.ariaLabel!
      swatch.addEventListener('click', () => border({ color: swatch.dataset.colour! }))
    }
  }

  #change(settings: Settings): void {
    this.#view.onChange(settings)
    this.refresh()
  }

  #changeLibrary(change: Partial<LibrarySettings>): void {
    const current = this.#view.current()
    if (current) this.#change(withLibrary(this.#view.settings(), current, change))
  }

  #pickBackground(): void {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) this.#view.onPickBackground(file)
    }
    input.click()
  }

  /** Keeps the desk clear: the button and the pointer go away when nothing is happening. */
  #showButtonOnActivity(): void {
    let timer = 0
    const wake = () => {
      document.body.classList.remove('idle')
      clearTimeout(timer)
      timer = window.setTimeout(() => document.body.classList.add('idle'), IDLE_MS)
    }
    for (const event of ['pointermove', 'pointerdown', 'focusin']) addEventListener(event, wake)
    wake()
  }

  #set(selector: string, value: string | number): void {
    this.#find<HTMLInputElement>(selector).value = String(value)
  }

  #find<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.#root.querySelector<T>(selector)!
  }

  #all(selector: string): HTMLElement[] {
    return [...this.#root.querySelectorAll<HTMLElement>(selector)]
  }
}

export function toggleFullScreen(): void {
  if (!document.fullscreenEnabled) return
  // Browsers may refuse; the page works the same either way.
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  done.catch(() => {})
}
