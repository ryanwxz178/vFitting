/// <reference path="../../node_modules/onnxruntime-web/types.d.ts" />
// ONNX Runtime 1.21 omits its declarations and runtime assets from package.exports.
import loader from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import binary from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'

const model = '/models/depth-v2-small-int8.onnx'

// One inference per framing worker. Keep the bitmap open for its owner.
export async function webDepth(image: ImageBitmap, width: number, height: number): Promise<Uint8Array> {
  if (width <= 0 || height <= 0 || width % 14 !== 0 || height % 14 !== 0) {
    throw new RangeError('Depth dimensions must be positive multiples of 14')
  }
  const ctx = new OffscreenCanvas(width, height).getContext('2d')
  if (!ctx) throw new Error('Depth canvas unavailable')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  const rgba = ctx.getImageData(0, 0, width, height).data
  const size = width * height
  const rgb = new Float32Array(3 * size)
  for (let i = 0; i < size; i++) {
    rgb[i] = (rgba[i * 4] / 255 - .485) / .229
    rgb[size + i] = (rgba[i * 4 + 1] / 255 - .456) / .224
    rgb[size * 2 + i] = (rgba[i * 4 + 2] / 255 - .406) / .225
  }

  const { env, InferenceSession, Tensor } = await import('onnxruntime-web/wasm')
  env.wasm.numThreads = 1
  env.wasm.proxy = false
  env.wasm.wasmPaths = { mjs: new URL(loader, self.location.href), wasm: new URL(binary, self.location.href) }
  const session = await InferenceSession.create(model, { executionProviders: ['wasm'] })
  try {
    const input = new Tensor('float32', rgb, [1, 3, height, width])
    const { predicted_depth } = await session.run({ pixel_values: input })
    const depth = predicted_depth.data
    if (!(depth instanceof Float32Array) || depth.length !== size) throw new Error('Unexpected depth output')
    let min = Infinity, max = -Infinity
    for (const z of depth) {
      min = Math.min(min, z)
      max = Math.max(max, z)
    }
    if (!Number.isFinite(max - min) || max <= min) throw new Error('No depth variation')
    // The model predicts relative inverse depth. Nearer pixels get larger values.
    const scale = 255 / (max - min)
    return Uint8Array.from(depth, z => Math.round((z - min) * scale))
  } finally {
    await session.release()
  }
}
