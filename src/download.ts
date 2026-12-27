/** The connection failed, as opposed to the file being unreadable. */
export class DownloadError extends Error {}
export class MissingError extends DownloadError {}

/** Gives up once nothing has arrived for a while. A slow but steady download may take as long as it needs. */
export async function download(url: string, stallMs = 30_000, cache: RequestCache = 'default'): Promise<Blob> {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const waitAgain = () => {
    clearTimeout(timer)
    timer = setTimeout(() => stop.abort(), stallMs)
  }
  waitAgain()
  try {
    const response = await fetch(url, { signal: stop.signal, cache })
    if (response.status === 404) throw new MissingError(`Not found: ${url}`)
    if (!response.ok) throw new DownloadError(`Download failed: ${response.status}`)
    const pieces: Uint8Array<ArrayBuffer>[] = []
    const reader = response.body?.getReader()
    for (let piece = await reader?.read(); piece?.value; piece = await reader!.read()) {
      pieces.push(piece.value)
      waitAgain()
    }
    return new Blob(pieces, { type: response.headers.get('Content-Type') ?? '' })
  } catch (error) {
    throw error instanceof DownloadError ? error : new DownloadError(`Download failed: ${url}`)
  } finally {
    clearTimeout(timer)
  }
}

/** For the short lists the page needs before it can start. */
export async function downloadList<T>(url: string): Promise<T> {
  return JSON.parse(await (await download(url, 10_000, 'no-cache')).text()) as T
}
