/** Whether a file name looks like a photo. Hidden files are not photos, whatever their ending. */
export function isPhotoName(name: string): boolean {
  return /^[^.].*\.(jpe?g|png|webp|avif|gif|bmp|heic|heif)$/i.test(name)
}
