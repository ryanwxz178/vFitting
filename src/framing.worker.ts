import { PoseLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import { classifyFrame } from './framing'
import { makeSurface, refineMask } from './volume/mesh'

// Restrict this isolated worker to reading bundled assets, including in web
// preview where Android's CSP is absent. MediaPipe can otherwise POST diagnostics.
const readAsset = self.fetch.bind(self)
self.fetch = (input, init) => {
  const request = new Request(input, init)
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return Promise.reject(new TypeError('Local assets only'))
  }
  return readAsset(request, { redirect: 'error' })
}

// One still image per worker. No network service, no camera stream, no saved skeleton.
self.onmessage = async ({data}: MessageEvent<{image: ImageBitmap; surface: boolean}>) => {
  const {image, surface} = data
  try {
    const detector = await PoseLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
      baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: surface,
      minPoseDetectionConfidence: .4, minPosePresenceConfidence: .4,
    })
    try {
      const result = detector.detect(image)
      try {
        const joints = result.landmarks[0]
        if (!surface) return self.postMessage(classifyFrame(joints))
        const silhouette = result.segmentationMasks?.[0]
        if (!silhouette || !joints) return self.postMessage(undefined)
        const { width, height } = silhouette
        const mask = Uint8Array.from(silhouette.getAsFloat32Array(), v => Math.round(Math.max(0, Math.min(1, v)) * 255))
        const input = { width, height, mask, joints }
        const context = new OffscreenCanvas(width, height).getContext('2d')
        if (context) {
          context.drawImage(image, 0, 0, width, height)
          input.mask = refineMask(input, context.getImageData(0, 0, width, height).data)
        }
        const mesh = makeSurface(input)
        self.postMessage(mesh, { transfer: [mesh.mask.buffer, mesh.indices.buffer, mesh.vertices.buffer] })
      } finally {
        result.close()
      }
    } finally {
      detector.close()
    }
  } catch {
    self.postMessage(undefined)
  } finally {
    image.close()
  }
}
