import { useEffect, useState } from 'react'
import { loadImage } from './photos'
import { analyzePerson } from './person'
import type { Frame } from './framing'

export function usePoseOrder(selfie: string) {
  const [priority, setPriority] = useState<Frame>()
  const [detecting, setDetecting] = useState(false)
  useEffect(() => {
    setPriority(undefined)
    setDetecting(!!selfie)
    if (!selfie) return

    const job = new AbortController()
    loadImage(selfie).then(image => analyzePerson(image, 'frame', job.signal))
      .catch(() => undefined)
      .then(frame => {
        if (job.signal.aborted) return
        setPriority(frame)
        setDetecting(false)
      })
    return () => job.abort()
  }, [selfie])

  return { priority, detecting, toggle: () => setPriority(priority === 'upper' ? 'full' : 'upper') }
}
