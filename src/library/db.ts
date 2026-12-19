import { openDB, type IDBPDatabase } from 'idb'

/** Single IndexedDB database for the app: `reflow` (v3: books + briefs + dictionary AI cache). */
export const DB_NAME = 'reflow'
export const DB_VERSION = 3

let dbPromise: Promise<IDBPDatabase> | null = null

export function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(database) {
        for (const store of ['books', 'briefs', 'dictionary']) {
          if (!database.objectStoreNames.contains(store)) database.createObjectStore(store)
        }
      },
    })
  }
  return dbPromise
}
