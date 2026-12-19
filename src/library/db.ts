import { openDB, type IDBPDatabase } from 'idb'

/** Single IndexedDB database for the app: `reflow` (v2: books + briefs). */
export const DB_NAME = 'reflow'
export const DB_VERSION = 2

let dbPromise: Promise<IDBPDatabase> | null = null

export function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(database) {
        for (const store of ['books', 'briefs']) {
          if (!database.objectStoreNames.contains(store)) database.createObjectStore(store)
        }
      },
    })
  }
  return dbPromise
}
