import { useEffect, useState } from 'react'
import { loadImage } from './photos'
import type { Frame } from './framing'

export function usePoseOrder(selfie: string) {
  const [priority, setPriority] = useState<Frame>()
  const [detecting, setDetecting] = useState(false)
  useEffect(() => {
    setPriority(undefined)
    setDetecting(!!selfie)
    if (!selfie) return

    let worker: Worker | undefined
    let stopped = false
    const stop = () => {
      stopped = true
      clearTimeout(timer)
      worker?.terminate()
    }
    const finish = (frame?: Frame) => {
      if (stopped) return
      stop()
      setPriority(frame)
      setDetecting(false)
    }
    const timer = setTimeout(() => finish(), 10000)
    async function detect() {
      const image = await loadImage(selfie)
      if (stopped) return
      const scale = Math.min(1, 896 / Math.max(image.naturalWidth, image.naturalHeight))
      const bitmap = await createImageBitmap(image, {
        resizeWidth: Math.round(image.naturalWidth * scale), resizeHeight: Math.round(image.naturalHeight * scale),
      })
      if (stopped) return bitmap.close()
      worker = new Worker(new URL('./framing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({data}: MessageEvent<Frame | undefined>) => finish(data)
      worker.onerror = () => finish()
      worker.postMessage(bitmap, [bitmap])
    }
    detect().catch(() => finish())
    return stop
  }, [selfie])

  return { priority, detecting, toggle: () => setPriority(priority === 'upper' ? 'full' : 'upper') }
}
