const SHOW_MS = 6000

/** Short messages at the top of the screen that go away by themselves. */
export function createNotice(root: HTMLElement): (text: string) => void {
  const box = document.createElement('div')
  box.className = 'notice'
  box.role = 'status'
  box.hidden = true
  root.append(box)
  let timer = 0
  return (text) => {
    box.textContent = text
    box.hidden = false
    clearTimeout(timer)
    timer = window.setTimeout(() => (box.hidden = true), SHOW_MS)
  }
}
