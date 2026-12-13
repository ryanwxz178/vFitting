import type { Frame } from './framing'
import type { Surface } from './volume/mesh'
import { nativeDepth } from './native'

export type LiveScene = Surface & {
  background:Uint8Array
  rear:Float32Array
  source:'native'|'wasm'|'estimate'
}
type Analysis = {frame: Frame; scene: LiveScene}

export function modelSize(width:number,height:number) {
  const scale=24/Math.max(width,height)
  const patches=(side:number)=>14*Math.max(4,Math.round(side*scale))
  return {width:patches(width),height:patches(height)}
}

// One isolated job. Stopping or replacing a photo also releases the WASM heap.
export async function analyzePerson<T extends keyof Analysis>(
  image: HTMLImageElement, mode: T, signal: AbortSignal,
): Promise<Analysis[T] | undefined> {
  signal.throwIfAborted()
  const scale = Math.min(1, 896 / Math.max(image.naturalWidth, image.naturalHeight))
  // MediaPipe requires a 4-byte aligned row for the single-channel segmentation mask.
  const bitmap = await createImageBitmap(image, {
    resizeWidth: Math.max(4,4*Math.round(image.naturalWidth*scale/4)),
    resizeHeight: Math.max(1,Math.round(image.naturalHeight*scale)),
  })
  try {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./framing.worker.ts', import.meta.url), { type: 'module' })
    const timeout = new AbortController()
    const cancelDepth = () => timeout.abort()
    signal.addEventListener('abort',cancelDepth,{once:true})
    let timer = 0
    let stop: () => void = () => {}
    try {
      return await new Promise((resolve, reject) => {
        stop = () => reject(signal.reason)
        timer = window.setTimeout(() => reject(new Error('Detection timeout')), mode==='frame' ? 10000 : 30000)
        signal.addEventListener('abort', stop, { once: true })
        worker.onmessage = ({data}) => resolve(data)
        worker.onerror = worker.onmessageerror = () => reject(new Error('Detection unavailable'))
        const size=modelSize(bitmap.width,bitmap.height)
        worker.postMessage({ image: bitmap, mode, size }, [bitmap])
        // Run the Android depth network concurrently with the segmentation
        // worker. Browsers and older installations use the local WASM build.
        if (mode==='scene') {
          nativeDepth(image,size.width,size.height,timeout.signal).catch(()=>undefined).then(bytes=>{
            if (!timeout.signal.aborted) worker.postMessage({bytes},bytes?[bytes.buffer]:[])
          })
        }
      })
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      signal.removeEventListener('abort',cancelDepth)
      timeout.abort()
      worker.terminate()
    }
  } finally {
    bitmap.close()
  }
}
