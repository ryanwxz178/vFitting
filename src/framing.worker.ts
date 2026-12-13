import { PoseLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import { classifyFrame } from './framing'
import { makeSurface, refineMask } from './volume/mesh'
import { fillBackground, includeHair, hairMatte } from './live/background'
import { roomDepth, type DepthMap } from './depth/field'
import { webDepth } from './depth/web'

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

type Task = {image: ImageBitmap; mode:'frame'|'scene'; size:Omit<DepthMap,'bytes'>}
let receiveDepth: (value:Uint8Array|undefined)=>void
const nativeResult = new Promise<Uint8Array|undefined>(resolve => {receiveDepth=resolve})

async function predict(image:ImageBitmap,size:Task['size']) {
  const bytes=await nativeResult
  if (bytes) return {map:{...size,bytes},source:'native'}
  try {
    return {map:{...size,bytes:await webDepth(image,size.width,size.height)},source:'wasm'}
  } catch {
    return {map:undefined,source:'estimate'}
  }
}

// One still image per worker. No network service, no camera stream, no saved skeleton.
self.onmessage = async ({data}: MessageEvent<Task|{bytes?:Uint8Array}>) => {
  if (!('image' in data)) return receiveDepth(data.bytes)
  const {image, mode, size} = data
  const surface = mode !== 'frame'
  try {
    const prediction=surface ? predict(image,size) : undefined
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
        if (!context || !prediction) return self.postMessage(undefined)
        context.drawImage(image, 0, 0, width, height)
        const rgba = context.getImageData(0, 0, width, height).data
        input.mask = refineMask(input, rgba)
        const [left,right] = [joints[11],joints[12]]
        const expanded=includeHair(rgba,input.mask,width,height, (left.y+right.y)*height*.5,Math.abs(left.x-right.x)*width)
        const background=fillBackground(rgba,expanded,width,height)
        const {map,source}=await prediction
        const mesh=makeSurface(input,map,expanded)
        mesh.mask=hairMatte(rgba,input.mask,expanded,background,width)
        const rear=roomDepth(map,expanded,width,height,mesh.grounded)
        const transfer=new Set([mesh.mask.buffer,mesh.indices.buffer,mesh.vertices.buffer,
          background.buffer,rear.buffer])
        self.postMessage({...mesh,background,rear,source:mesh.hasDepth ? source : 'estimate'}, {transfer:[...transfer]})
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
