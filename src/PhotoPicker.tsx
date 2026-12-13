import { useRef, useState, type PointerEvent } from 'react'
import { Camera, ImagePlus, RotateCcw } from 'lucide-react'
import { native } from './native'
import { full, jpeg, preparePhoto, type Crop, type Slot } from './photos'

type Drag = { kind: string; box: Crop; x: number; y: number }
const corners = ['tl', 'tr', 'bl', 'br']

function Cropper({ img, onSave }: {img: HTMLImageElement; onSave: (image: string) => void}) {
  const [crop, setCrop] = useState(full)
  const drag = useRef<Drag | null>(null)
  const [error, setError] = useState('')
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const { kind, x, y, box } = drag.current
    const { width, height } = e.currentTarget.getBoundingClientRect()
    let dx = (e.clientX - x) / width, dy = (e.clientY - y) / height
    if (kind === 'move') {
      dx = Math.max(-box.left, Math.min(dx, 1 - box.right))
      dy = Math.max(-box.top, Math.min(dy, 1 - box.bottom))
      setCrop({ left: box.left + dx, top: box.top + dy, right: box.right + dx, bottom: box.bottom + dy })
    } else {
      const next = { ...box }
      if (kind.includes('l')) next.left = Math.max(0, Math.min(box.right - 0.18, box.left + dx))
      if (kind.includes('t')) next.top = Math.max(0, Math.min(box.bottom - 0.18, box.top + dy))
      if (kind.includes('r')) next.right = Math.min(1, Math.max(box.left + 0.18, box.right + dx))
      if (kind.includes('b')) next.bottom = Math.min(1, Math.max(box.top + 0.18, box.bottom + dy))
      setCrop(next)
    }
  }
  return <>
    <p className="sub">拖动四角裁剪，拖动选区移动。请保留完整的头部或商品轮廓。</p>
    <div className="crop-wrap">
      <div className="cropper" onPointerDown={e => {
        const kind = (e.target as HTMLElement).dataset.drag
        if (!kind) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { kind, box: crop, x: e.clientX, y: e.clientY }
      }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null }}>
        <img src={img.src} alt="待裁剪的照片" draggable="false" />
        <div className="crop-area" data-drag="move" style={{
          left: crop.left * 100 + '%', top: crop.top * 100 + '%',
          right: (1 - crop.right) * 100 + '%', bottom: (1 - crop.bottom) * 100 + '%',
        }}>
          {corners.map(key => <i key={key} className={key} data-drag={key} />)}
        </div>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="actions">
      <button className="secondary" onClick={() => setCrop(full)}><RotateCcw size={17}/>重置</button>
      <button className="primary" onClick={() => {
        try { onSave(jpeg(img, crop)) } catch { setError('图片处理失败，请重新选择') }
      }}>使用照片</button>
    </div>
  </>
}

export function PhotoPicker({ slot, onSave }: {slot: Slot; onSave: (image: string) => void}) {
  const [img, setImg] = useState<HTMLImageElement>()
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const selfie = slot === 'selfie'
  async function select(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    setError('')
    setReading(true)
    try { setImg(await preparePhoto(file)) }
    catch (err) { setError((err as Error).message) }
    finally { setReading(false) }
  }
  if (img) return <Cropper img={img} onSave={onSave}/>
  return <>
    <p className="sub">{selfie ? '选择一张清晰的单人正面照。试上衣请拍到腰部，试裤裙请拍到脚。尽量露出五官，手臂放松，别挡住身体。' : '支持商品图和淘宝、京东、拼多多等平台截图。选图后可裁掉价格、文字和其他商品。'}</p>
    <div className="source-list">
      {[false, true].map(camera => <label className="source" key={String(camera)}>
        {camera ? <Camera/> : <ImagePlus/>}{camera ? '拍照' : '从相册选择'}
        <input type="file" accept="image/*" capture={camera ? (selfie ? 'user' : 'environment') : undefined}
          onChange={e => select(e.currentTarget)} disabled={reading} />
      </label>)}
    </div>
    {native && <p className="note">确认拍照后，原图会自动保存到系统相册「vFitting」。</p>}
    {reading && <p className="sub">正在处理图片…</p>}
    {error && <p role="alert">{error}</p>}
  </>
}
