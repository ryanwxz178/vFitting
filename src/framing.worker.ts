import { PoseLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import { classifyFrame } from './framing'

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
self.onmessage = async ({data}: MessageEvent<ImageBitmap>) => {
  try {
    const detector = await PoseLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
      baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1,
      minPoseDetectionConfidence: .4, minPosePresenceConfidence: .4,
    })
    const frame = classifyFrame(detector.detect(data).landmarks[0])
    detector.close()
    self.postMessage(frame)
  } catch {
    self.postMessage(undefined)
  } finally {
    data.close()
  }
}
