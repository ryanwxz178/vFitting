import type { Post } from './generate'

interface Native {
  getKey(): string
  setKey(key: string): boolean
  post(id: string, url: string, headers: string, body: string): void
  cancel(id: string): void
  save(id: string, dataURL: string): void
}

declare global {
  interface Window {
    VFNative?: Native
    vfReply(id: string, status: number, body: string): void
    vfBack?(): boolean
  }
}

export const native = window.VFNative
const pending = new Map<string, (status: number, body: string) => void>()
window.vfReply = (id, status, body) => pending.get(id)?.(status, body)

function request(start: (id: string) => void, signal?: AbortSignal): ReturnType<Post> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const finish = () => {
      pending.delete(id)
      signal?.removeEventListener('abort', cancel)
    }
    const cancel = () => {
      finish()
      native?.cancel(id)
      reject(new DOMException('已取消', 'AbortError'))
    }
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel)
    pending.set(id, (status, body) => {
      finish()
      resolve({ status, body })
    })
    try { start(id) } catch (error) {
      finish()
      reject(error)
    }
  })
}

export const post: Post = async (url, headers, body, signal) => {
  if (native) return request(id => native.post(id, url, JSON.stringify(headers), body), signal)
  const response = await fetch(url, { method: 'POST', body, headers, signal, redirect: 'error' })
  return { status: response.status, body: await response.text() }
}

export async function exportImage(dataURL: string) {
  if (native) {
    const { status } = await request(id => native.save(id, dataURL))
    if (status < 200 || status >= 300) throw new Error('无法保存到相册，请检查存储空间')
    return '已保存到相册'
  }
  const a = document.createElement('a')
  a.href = dataURL
  a.download = 'vFitting-' + Date.now() + '.' + dataURL.slice(11, dataURL.indexOf(';'))
  document.body.append(a)
  a.click()
  a.remove()
  return '已开始下载'
}
