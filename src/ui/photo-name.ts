/** The open photo's file name, shown along the bottom like a subtitle. */
export class PhotoName {
  readonly #box = document.createElement('div')
  #name: string | null = null
  #wanted = false

  constructor(root: HTMLElement) {
    this.#box.className = 'photo-name'
    this.#box.dataset.testid = 'photo-name'
    root.append(this.#box)
    this.#update()
  }

  /** The photo now open, or null. */
  set name(name: string | null) {
    this.#name = name
    this.#update()
  }

  set wanted(wanted: boolean) {
    this.#wanted = wanted
    this.#update()
  }

  #update(): void {
    this.#box.textContent = this.#name
    this.#box.hidden = !this.#wanted || this.#name === null
  }
}

/** Runs when Shift is pressed and released by itself, not as part of a shortcut such as Shift+Tab. */
export function onShiftAlone(action: () => void): void {
  let alone = false
  addEventListener('keydown', (e) => {
    if (e.key !== 'Shift') alone = false
    else if (!e.repeat) alone = true
  })
  addEventListener('pointerdown', () => (alone = false))
  addEventListener('keyup', (e) => {
    if (e.key === 'Shift' && alone) action()
  })
}
