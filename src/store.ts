/** A small key and value store that, unlike localStorage, can keep folder handles and encryption keys. */
const DATABASE = 'photoplay'
const TABLE = 'values'

export async function remember(key: string, value: unknown): Promise<void> {
  await run('readwrite', (table) => table.put(value, key))
}

export async function recall<T>(key: string): Promise<T | null> {
  return ((await run('readonly', (table) => table.get(key))) as T | undefined) ?? null
}

export async function forget(key: string): Promise<void> {
  await run('readwrite', (table) => table.delete(key))
}

/** Private windows can refuse storage. Nothing here is essential, so that counts as remembering nothing. */
async function run(mode: IDBTransactionMode, action: (table: IDBObjectStore) => IDBRequest): Promise<unknown> {
  try {
    const db = await finished(open())
    try {
      return await finished(action(db.transaction(TABLE, mode).objectStore(TABLE)))
    } finally {
      db.close()
    }
  } catch {
    return undefined
  }
}

function open(): IDBOpenDBRequest {
  const request = indexedDB.open(DATABASE, 1)
  request.onupgradeneeded = () => request.result.createObjectStore(TABLE)
  return request
}

function finished<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
