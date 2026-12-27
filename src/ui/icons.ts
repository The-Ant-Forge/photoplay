const lines = (shapes: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`
const solid = (shapes: string, size = 24) => `<svg viewBox="0 0 ${size} ${size}" fill="currentColor" aria-hidden="true">${shapes}</svg>`

export const ICONS = {
  pause: solid('<rect x="6" y="4.5" width="4.2" height="15" rx="0.8"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="0.8"/>'),
  play: solid('<path d="M7 4.4v15.2a.8.8 0 0 0 1.2.7l12-7.6a.8.8 0 0 0 0-1.4l-12-7.6a.8.8 0 0 0-1.2.7z"/>'),
  next: solid('<path d="M5 5.2v13.6a.8.8 0 0 0 1.2.7L16 12.7a.8.8 0 0 0 0-1.4L6.2 4.5a.8.8 0 0 0-1.2.7z"/><rect x="17" y="4.5" width="2.6" height="15" rx="0.8"/>'),
  fullScreen: lines(
    '<rect x="8" y="9" width="8" height="6"/><path d="M5.8 6.8 2.5 3.5M2.5 7V3.5H6M18.2 6.8l3.3-3.3M18 3.5h3.5V7M5.8 17.2l-3.3 3.3M2.5 17v3.5H6M18.2 17.2l3.3 3.3M21.5 17v3.5H18"/>',
  ),
  leaveFullScreen: lines(
    '<rect x="8" y="9" width="8" height="6"/><path d="M2.5 3.5l3.3 3.3M2.3 6.8h3.5V3.3M21.5 3.5l-3.3 3.3M21.7 6.8h-3.5V3.3M2.5 20.5l3.3-3.3M2.3 17.2h3.5v3.5M21.5 20.5l-3.3-3.3M21.7 17.2h-3.5v3.5"/>',
  ),
  // A brush over a dustpan, seen from the side.
  sweep: lines('<path d="M17 2v7"/><path d="M13.5 9h7l1 7h-9z" fill="currentColor"/><path d="M8.5 17.5l-6-4.5v7.5h16.5"/>'),
  close: lines('<path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/>'),
  auto: '<b aria-hidden="true">A</b>',
  sun: lines(
    '<circle cx="12" cy="12" r="4.5" fill="currentColor"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>',
  ),
  moon: solid('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>'),
  github: solid(
    '<path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/>',
    16,
  ),
}
