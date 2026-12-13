import { providers, type Settings } from './generate'
import { validProfile, emptyProfile, type Profile } from './profile'
import { native } from './native'

export function readPreferences(): { profile: Profile; settings: Settings } {
  const defaults: Settings = { provider: 'seedream', model: providers.seedream.model, key: '' }
  try {
    const info = JSON.parse(localStorage.getItem('vf.preferences') || '{}')
    const profile = validProfile(info?.profile) ? info.profile : emptyProfile
    const { provider, model } = info
    if ((provider === 'seedream' || provider === 'gemini') && typeof model === 'string') {
      const stored = JSON.parse((native ? native.getKey() : sessionStorage.getItem('vf.key')) || '{}')
      const key = stored?.provider === provider && typeof stored.key === 'string' ? stored.key : ''
      return { profile, settings: { provider, model, key } }
    }
    return { profile, settings: defaults }
  } catch {
    return { profile: emptyProfile, settings: defaults }
  }
}

export function storePreferences(profile: Profile, { provider, model, key }: Settings) {
  // Associate each key with the selected service to prevent accidental cross-provider use.
  const encoded = key ? JSON.stringify({ provider, key }) : ''
  if (native) {
    if (!native.setKey(encoded)) throw new Error('密钥保存失败')
  } else if (key) sessionStorage.setItem('vf.key', encoded)
  else sessionStorage.removeItem('vf.key')
  localStorage.setItem('vf.preferences', JSON.stringify({ profile, provider, model }))
}

export type Look = { id: number; image: string; pose: string }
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
