import type { Frame } from './framing'
import type { Surface } from './volume/mesh'

export type LiveScene = Surface & { background: Uint8Array }
type Analysis = {frame: Frame; volume: Surface; live: LiveScene}

// One isolated job. Stopping or replacing a photo also releases the WASM heap.
export async function analyzePerson<T extends keyof Analysis>(
  image: HTMLImageElement, mode: T, signal: AbortSignal,
): Promise<Analysis[T] | undefined> {
  signal.throwIfAborted()
  const scale = Math.min(1, 896 / Math.max(image.naturalWidth, image.naturalHeight))
  const bitmap = await createImageBitmap(image, {
    resizeWidth: Math.round(image.naturalWidth * scale), resizeHeight: Math.round(image.naturalHeight * scale),
  })
  try {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./framing.worker.ts', import.meta.url), { type: 'module' })
    let timer = 0
    let stop: () => void = () => {}
    try {
      return await new Promise((resolve, reject) => {
        stop = () => reject(signal.reason)
        timer = window.setTimeout(() => reject(new Error('Detection timeout')), mode==='frame' ? 10000 : 20000)
        signal.addEventListener('abort', stop, { once: true })
        worker.onmessage = ({data}) => resolve(data)
        worker.onerror = worker.onmessageerror = () => reject(new Error('Detection unavailable'))
        worker.postMessage({ image: bitmap, mode }, [bitmap])
      })
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      worker.terminate()
    }
  } finally {
    bitmap.close()
  }
}
