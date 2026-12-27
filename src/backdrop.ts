import type { Rect, Size } from './geometry.ts'

export type BackgroundFit = 'fill' | 'fit' | 'actual' | 'percent'

/** Where the background goes, always in proportion and centred. Sizes are in real screen pixels. */
export function backdropLayout(fit: BackgroundFit, percent: number, picture: Size, screen: Size): Rect & { repeat: boolean } {
  const across = screen.w / picture.w
  const down = screen.h / picture.h
  const scale = { fill: Math.max(across, down), fit: Math.min(across, down), actual: 1, percent: percent / 100 }[fit]
  const w = picture.w * scale
  const h = picture.h * scale
  const covers = w >= screen.w && h >= screen.h
  // A fitted picture is meant to be seen once, whole. Otherwise a small one is a texture for the desk.
  return { x: (screen.w - w) / 2, y: (screen.h - h) / 2, w, h, repeat: fit !== 'fit' && !covers }
}
