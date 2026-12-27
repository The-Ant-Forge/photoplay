import type { BackgroundFit } from './backdrop.ts'
import type { Border } from './geometry.ts'
import type { OrderBy } from './order.ts'

export type Theme = 'auto' | 'light' | 'dark'
export type LibrarySettings = { size: number; border: Border }
export type Settings = {
  library: string | null
  background: string | null
  backgroundFit: BackgroundFit
  /** Of the picture's actual size. Used only when the fit is 'percent'. */
  backgroundPercent: number
  order: OrderBy
  back: boolean
  seconds: number
  tiltDegrees: number
  shadow: number
  showNames: boolean
  theme: Theme
  perLibrary: Record<string, LibrarySettings>
}
type LibraryKind = { id: string; defaultBorder: Border['style'] }
type Store = Pick<Storage, 'getItem' | 'setItem'>

export const LIMITS = {
  seconds: { min: 1, max: 60 },
  tiltDegrees: { min: 0, max: 45 },
  shadow: { min: 0, max: 1 },
  backgroundPercent: { min: 10, max: 400 },
  size: { min: 0.1, max: 0.8 },
  borderWidth: { min: 0.01, max: 0.1 },
}

const KEY = 'photoplay-settings'
const ORDERS: readonly OrderBy[] = ['name', 'taken', 'modified', 'random']
const FITS: readonly BackgroundFit[] = ['fill', 'fit', 'actual', 'percent']
export const THEMES: readonly Theme[] = ['auto', 'light', 'dark']
const STYLES: readonly Border['style'][] = ['none', 'even', 'polaroid']

export function loadSettings(store: Store | null): Settings {
  let saved: Record<string, unknown> = {}
  try {
    saved = asRecord(JSON.parse(store?.getItem(KEY) ?? '{}'))
  } catch {
    // Blocked or damaged storage: use the usual settings.
  }
  const perLibrary: Settings['perLibrary'] = {}
  for (const [id, value] of Object.entries(asRecord(saved.perLibrary))) perLibrary[id] = readLibrary(value, 'even')
  return {
    library: typeof saved.library === 'string' ? saved.library : null,
    background: typeof saved.background === 'string' ? saved.background : null,
    backgroundFit: oneOf(FITS, saved.backgroundFit, 'fill'),
    backgroundPercent: within(LIMITS.backgroundPercent, saved.backgroundPercent, 100),
    order: oneOf(ORDERS, saved.order, 'taken'),
    back: saved.back === true,
    seconds: within(LIMITS.seconds, saved.seconds, 3),
    tiltDegrees: within(LIMITS.tiltDegrees, saved.tiltDegrees, 12),
    shadow: within(LIMITS.shadow, saved.shadow, 0.4),
    showNames: saved.showNames === true,
    theme: oneOf(THEMES, saved.theme, 'auto'),
    perLibrary,
  }
}

export function saveSettings(store: Store | null, settings: Settings): void {
  try {
    store?.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Private windows can refuse. The settings still apply for this visit.
  }
}

export function librarySettings(settings: Settings, library: LibraryKind): LibrarySettings {
  return settings.perLibrary[library.id] ?? readLibrary({}, library.defaultBorder)
}

export function withLibrary(settings: Settings, library: LibraryKind, change: Partial<LibrarySettings>): Settings {
  const updated = { ...librarySettings(settings, library), ...change }
  return { ...settings, perLibrary: { ...settings.perLibrary, [library.id]: updated } }
}

export function withoutLibrary(settings: Settings, id: string): Settings {
  const { [id]: _, ...perLibrary } = settings.perLibrary
  return { ...settings, perLibrary }
}

function readLibrary(value: unknown, style: Border['style']): LibrarySettings {
  const saved = asRecord(value)
  const border = asRecord(saved.border)
  const color = typeof border.color === 'string' && /^#[0-9a-f]{6}$/i.test(border.color) ? border.color : '#ffffff'
  return {
    size: within(LIMITS.size, saved.size, 0.35),
    border: { style: oneOf(STYLES, border.style, style), color, width: within(LIMITS.borderWidth, border.width, 0.04) },
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function oneOf<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function within(limit: { min: number; max: number }, value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(limit.max, Math.max(limit.min, value))
}
