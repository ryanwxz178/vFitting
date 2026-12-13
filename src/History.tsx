import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, Images, Shirt, Trash2, ZoomIn, ZoomOut } from 'lucide-react'
import { deleteLook, listLooks, type Look } from './storage'
import { exportImage } from './native'
import { InlineLive } from './live/Live'
import { PreviewButtons, type Viewer } from './volume/Volume'
import './result.css'

function method(look: Look) {
  return look.version === 2 ? 'AI 试穿' : '旧版拼贴'
}

function sourceLabel(look: Look) {
  if (look.sample === 'both') return '默认示例'
  if (look.sample === 'selfie') return '示例人物'
  if (look.sample === 'garment') return '示例服装'
  return method(look)
}

const timestamp = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

export function History({ open }: {open: (look: Look) => void}) {
  const [looks, setLooks] = useState<Look[]>()
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    listLooks().then(list => { if (active) setLooks(list) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [attempt])

  if (error) return <div className="vf-archive-state">
    <p role="alert">读取记录失败，请检查本机存储权限。</p>
    <button type="button" onClick={() => { setError(false); retry(attempt + 1) }}>重新读取</button>
  </div>
  if (!looks) return <div className="vf-archive" role="status" aria-label="正在读取试穿记录">
    <div className="looks"><i/><i/></div>
  </div>
  if (!looks.length) return <div className="vf-archive-state">
    <Images size={36} strokeWidth={1.5} aria-hidden="true"/>
    <h3>还没有试穿记录</h3>
    <p>试穿后，最近 12 张效果图会保存在这里。</p>
  </div>

  return <div className="vf-archive">
    <p>仅在本机保留最近 12 张试穿图</p>
    <div className="looks">
      {looks.map(look => <button key={look.id} type="button" onClick={() => open(look)}>
        <img src={look.image} alt="" loading="lazy" decoding="async"/>
        <strong title={look.pose}>{look.pose}</strong>
        <small>{sourceLabel(look)}<time dateTime={new Date(look.id).toISOString()}>{timestamp.format(look.id)}</time></small>
      </button>)}
    </div>
  </div>
}

function InspectPhoto({ src, alt, live }: {src: string; alt: string; live:boolean}) {
  const [zoom, setZoom] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const center = useRef([.5, .5])
  const drag = useRef<{x: number; y: number; left: number; top: number; moved: boolean} | undefined>(undefined)

  // Keep the tapped fabric detail in view. Native scrolling handles touch panning.
  useLayoutEffect(() => {
    const el = viewport.current!
    el.scrollLeft = zoom ? center.current[0] * el.scrollWidth - el.clientWidth / 2 : 0
    el.scrollTop = zoom ? center.current[1] * el.scrollHeight - el.clientHeight / 2 : 0
  }, [zoom])

  return <div className="vf-inspect">
    <div className="vf-viewport" ref={viewport}>
      <button type="button" className={'result' + (zoom ? ' zoom' : '')}
        aria-label={zoom ? '缩小图片' : '放大图片'} aria-pressed={zoom}
        onClick={e => {
          if (e.detail && drag.current?.moved) return
          const r = e.currentTarget.getBoundingClientRect()
          const icon = r.right - e.clientX < 54 && e.clientY - r.top < 54
          center.current = e.detail && !icon ? [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] : [.5, .5]
          setZoom(!zoom)
        }}
        onPointerDown={e => {
          drag.current = undefined
          if (!zoom || e.pointerType !== 'mouse' || e.button !== 0) return
          const el = viewport.current!
          drag.current = {x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false}
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          const start = drag.current
          if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          const dx = start.x - e.clientX, dy = start.y - e.clientY
          if (!start.moved && Math.hypot(dx, dy) < 4) return
          start.moved = true
          viewport.current!.scrollTo(start.left + dx, start.top + dy)
        }}
        onKeyDown={e => {
          if (!zoom) return
          const step = 54
          const moves: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
          }
          if (moves[e.key]) {
            e.preventDefault()
            viewport.current!.scrollBy(...moves[e.key])
          }
        }}>
        <img src={src} alt={alt} draggable={false}/>
      </button>
    </div>
    {live && !zoom && <InlineLive src={src}/>}
    <span aria-hidden="true">{zoom ? <ZoomOut size={20}/> : <ZoomIn size={20}/>}</span>
  </div>
}

type ResultProps = {
  look: Look
  saved: boolean
  preview: (viewer: Viewer) => void
  onDelete: () => void
  source?: {selfie: string; garment: string}
  onAnother?: () => void
}

export function Result({ look, saved, preview, onDelete, source, onAnother }: ResultProps) {
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [view, setView] = useState<'selfie' | 'tryon' | 'garment'>('tryon')
  const comparison = source?.selfie && source.garment ? source : undefined
  const current = comparison ? view : 'tryon'
  const labels = {selfie: '原照', tryon: method(look), garment: '商品图'}
  const src = current === 'tryon' ? look.image : comparison![current]

  async function run(action: () => Promise<void>) {
    setWorking(true)
    setMessage('')
    try { await action() }
    catch { setMessage('操作失败，请检查本机存储权限和可用空间') }
    finally { setWorking(false) }
  }

  return <div className="vf-result">
    <div className="vf-photo-frame">
      <InspectPhoto key={look.id + current} src={src} live={look.version===2 && current==='tryon' && !deleting}
        alt={current === 'tryon' ? look.pose + '试穿效果' : labels[current]}/>
      {current === 'tryon' && !deleting && !working && <PreviewButtons src={look.image} open={preview}/>}
    </div>
    {comparison && <div className="vf-compare" role="group" aria-label="对比照片">
      {(['selfie', 'tryon', 'garment'] as const).map(key => <button key={key} type="button"
        aria-pressed={current === key} disabled={working || deleting}
        onClick={() => { setView(key); setMessage('') }}>{labels[key]}</button>)}
    </div>}
    <div className="vf-caption">
      <div>
        <h3>{deleting ? '删除这张试穿记录？' : <>{(!comparison || look.sample) && sourceLabel(look) + ' · '}{look.pose}</>}</h3>
        <p role="status">{message || (deleting ? '已保存到相册的图片不受影响。' :
          saved ? '效果仅供参考，尺码请以商品信息为准。' : '未写入本机记录，请先保存试穿图。')}</p>
      </div>
      {saved && !deleting && <button type="button" disabled={working} aria-label="删除" title="删除记录"
        onClick={() => { setView('tryon'); setMessage(''); setDeleting(true) }}>
        <Trash2 size={18}/>
      </button>}
    </div>
    <div className="vf-tools">
      {deleting ? <>
        <button type="button" disabled={working} onClick={() => { setMessage(''); setDeleting(false) }}>取消</button>
        <button type="button" disabled={working}
          onClick={() => run(async () => { await deleteLook(look.id); onDelete() })}>确认删除</button>
      </> : <>
        {onAnother && <button type="button" disabled={working} onClick={onAnother}><Shirt size={18}/>换件衣服</button>}
        <button type="button" disabled={working} onClick={() => run(async () => setMessage(await exportImage(look.image)))}>
          <Download size={18}/>{working ? '保存中…' : current === 'tryon' ? '保存图片' : '保存试穿图'}
        </button>
      </>}
    </div>
  </div>
}
