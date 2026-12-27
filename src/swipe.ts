type SwipeTarget = {
  /** Whether a swipe can start now. */
  ready(): boolean
  /** How far the finger has moved sideways, in CSS pixels. */
  drag(dx: number): void
  /** The finger was lifted without a swipe, or the gesture was interrupted. */
  release(): void
  /** 1 for a swipe to the left (onwards), -1 for a swipe to the right (back). */
  swipe(step: 1 | -1): void
}

/** Anything shorter is a tap by an unsteady finger. */
const TAP_SLOP = 10
const SWIPE_DISTANCE = 50

/** Watches for sideways swipes, by finger, pen or mouse. The result says if the latest press was a drag and not a click. */
export function watchSwipes(element: HTMLElement, target: SwipeTarget): () => boolean {
  let start: { id: number; x: number; y: number } | null = null
  let dragged = false

  const stop = () => {
    if (!start) return
    start = null
    target.release()
  }
  element.addEventListener('pointerdown', (e) => {
    // A second finger means a pinch.
    if (!e.isPrimary) return stop()
    dragged = false
    if (e.button === 0 && target.ready()) start = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  // On the window, so a mouse that leaves the page's desk mid-drag is still followed.
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== start?.id) return
    const dx = e.clientX - start.x
    if (Math.hypot(dx, e.clientY - start.y) > TAP_SLOP) dragged = true
    if (dragged) target.drag(dx)
  })
  addEventListener('pointerup', (e) => {
    if (e.pointerId !== start?.id) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy)) return stop()
    start = null
    dragged = true
    target.swipe(dx < 0 ? 1 : -1)
  })
  addEventListener('pointercancel', (e) => {
    if (e.pointerId === start?.id) stop()
  })
  return () => dragged
}
