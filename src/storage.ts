import { validProfile, emptyProfile, type Profile } from './profile'

export function readPreferences(): Profile {
  try {
    sessionStorage.removeItem('vf.key')
    const info = JSON.parse(localStorage.getItem('vf.preferences') || '{}')
    const profile = validProfile(info?.profile) ? info.profile : emptyProfile
    if (info?.provider || info?.model) storePreferences(profile)
    return profile
  } catch {
    return emptyProfile
  }
}

export function storePreferences(profile: Profile) {
  if (validProfile(profile)) localStorage.setItem('vf.preferences', JSON.stringify({profile}))
  else localStorage.removeItem('vf.preferences')
}

// The PAX mobile API uses a stable random installation ID for its daily quota.
export function installId() {
  const key = 'vf.install'
  const cached = localStorage.getItem(key)
  if (cached && /^[a-f0-9]{64}$/.test(cached)) return cached
  const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('')
  localStorage.setItem(key, id)
  return id
}

export type Look = {
  id: number
  image: string
  pose: string
  version?: 2
  sample?: 'both' | 'selfie' | 'garment'
}
const table = 'looks'
function withHistory<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open('vfitting', 1)
    db.onupgradeneeded = () => db.result.createObjectStore(table, { keyPath: 'id' })
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction(table, mode)
      let value: T
      tx.oncomplete = () => resolve(value)
      tx.onabort = () => reject(tx.error)
      action(tx.objectStore(table), result => { value = result })
      db.result.close()
    }
  })
}

export function addLook(look: Look) {
  return withHistory<void>('readwrite', store => {
    store.put(look)
    const keys = store.getAllKeys()
    keys.onsuccess = () => keys.result.slice(0, -12).forEach(key => store.delete(key))
  })
}
export function listLooks() {
  return withHistory<Look[]>('readonly', (store, done) => {
    const req = store.getAll()
    req.onsuccess = () => done(req.result.reverse())
  })
}
export function deleteLook(id: number) {
  return withHistory<void>('readwrite', store => store.delete(id))
}
