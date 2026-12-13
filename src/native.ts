import type { Post } from './generate'

interface Native {
  post(id: string, url: string, headers: string, body: string): void
  cancel(id: string): void
  save(id: string, dataURL: string): void
  startLiveTilt?(): boolean
  stopLiveTilt?(): void
  depth?(id:string, jpeg:string):void
}

declare global {
  interface Window {
    VFNative?: Native
    vfReply(id: string, status: number, body: string, more?: boolean): void
    vfBack?(): boolean
    vfLiveTilt?(x: number,y: number): void
  }
}

export const native = window.VFNative
const pending = new Map<string, (status: number, body: string, more?: boolean) => void>()
window.vfReply = (id, status, body, more) => pending.get(id)?.(status, body, more)

function request(start: (id: string) => void, signal?: AbortSignal): ReturnType<Post> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const chunks: string[] = []
    const finish = () => {
      chunks.length = 0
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
    pending.set(id, (status, body, more) => {
      // Android sends large responses in order. Earlier clients send a single reply.
      if (more) {
        chunks.push(body)
        return
      }
      if (chunks.length && status !== 0) {
        chunks.push(body)
        body = chunks.join('')
      }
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
  const response = await fetch(new URL(url).pathname, {
    method: 'POST', body, headers: { 'Content-Type': 'application/json' },
    signal, redirect: 'error', credentials: 'omit',
  })
  return { status: response.status, body: await response.text() }
}

// The native model only sees a small in-memory RGB thumbnail. This never
// goes through the Mac service, even if inference fails or is cancelled.
export async function nativeDepth(image: HTMLImageElement, w:number, h:number, signal:AbortSignal) {
  if (!native?.depth) return
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const context=canvas.getContext('2d')
  if (!context) return
  context.imageSmoothingQuality='high'
  context.drawImage(image,0,0,w,h)
  const jpeg=canvas.toDataURL('image/jpeg',.96)
  const {status,body}=await request(id=>native.depth!(id,jpeg),signal)
  if (status!==200) return
  const bytes=atob(body)
  if (bytes.length===w*h) return Uint8Array.from(bytes,c=>c.charCodeAt(0))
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
