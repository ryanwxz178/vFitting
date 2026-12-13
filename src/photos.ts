export type Slot = 'selfie' | 'garment'
export type Crop = { left: number; top: number; right: number; bottom: number }
export const full: Crop = { left: 0, top: 0, right: 1, bottom: 1 }

export async function loadImage(url: string) {
  const img = new Image()
  img.src = url
  try { await img.decode() } catch { throw new Error('无法读取图片，请换用 JPG、PNG 或 WebP') }
  return img
}

export function jpeg(img: HTMLImageElement, box = full, max = 1800) {
  const w = img.naturalWidth * (box.right - box.left)
  const h = img.naturalHeight * (box.bottom - box.top)
  const scale = Math.min(1, max / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const context = canvas.getContext('2d')
  if (!context || !canvas.width || !canvas.height) throw new Error('图片处理失败，请选择其他照片')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(img, img.naturalWidth * box.left, img.naturalHeight * box.top, w, h, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.93)
  if (!url.startsWith('data:image/jpeg;')) throw new Error('图片处理失败，请选择其他照片')
  return url
}

export async function preparePhoto(file: File) {
  if (file.size > 25 * 1024 * 1024) throw new Error('请选择不超过 25 MB 的照片')
  if (!/^image\/(jpeg|jpg|png|webp|heic|heif|avif)$/i.test(file.type)) throw new Error('请上传 JPG、PNG 或 WebP 照片')
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    if (Math.min(img.naturalWidth, img.naturalHeight) < 128) throw new Error('照片过小，请换一张更清晰的图片')
    // Downsample large originals before mounting the interactive crop editor.
    return await loadImage(jpeg(img, full, 2560))
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function posePhoto(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error('无法读取姿势图')
  const source = URL.createObjectURL(await res.blob())
  try { return jpeg(await loadImage(source), full, 1024) }
  finally { URL.revokeObjectURL(source) }
}
