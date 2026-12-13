import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Box, Orbit, LoaderCircle, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import { useReconstruction } from '../live/Live'
import { loadImage } from '../photos'
import { front, limit, renderer } from './renderer'
import './volume.css'

export type Viewer = {mode:'volume'|'live'; src:string}
export function PreviewButtons({open,src}: {open:(viewer:Viewer)=>void; src:string}) {
  return <div className="vf-preview-actions">
    <button type="button" className="vf-preview" onClick={() => open({mode:'volume',src})}><Box size={17}/>3D 预览</button>
    <button type="button" className="vf-preview" onClick={() => open({mode:'live',src})}><Orbit size={18}/>3D Live</button>
  </div>
}

type Point = {x: number; y: number}
const span = (a: Point,b: Point) => Math.hypot(a.x-b.x,a.y-b.y)
const maxYaw = 22, maxPitch = 10
const presets = [[-17,'左斜','左侧视角'],[0,'正面','正面视角'],[17,'右斜','右侧视角']] as const

export function Volume({src}: {src: string}) {
  const reconstruct = useReconstruction()
  const canvas = useRef<HTMLCanvasElement>(null)
  const camera = useRef(front)
  const scene = useRef<ReturnType<typeof renderer> | undefined>(undefined)
  const pointers = useRef(new Map<number,Point>())
  const [view, update] = useState(front)
  const [playing, play] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    camera.current = view
    scene.current?.draw(view)
  }, [view])

  useEffect(() => {
    const el = canvas.current!
    const job = new AbortController()
    const gl = el.getContext('webgl2', {alpha:true, antialias:true, depth:true})
    if (!gl) {
      setError('这台设备暂不支持 3D 预览，请返回查看照片。')
      return
    }
    function lost() {
      job.abort()
      play(false)
      setReady(false)
      setError('3D 显示已中断，请返回照片重新打开。')
    }
    function resize() {
      const scale = Math.min(window.devicePixelRatio || 1, 2.5, 1600 / Math.max(el.clientWidth,el.clientHeight))
      el.width = Math.max(1, Math.round(el.clientWidth*scale))
      el.height = Math.max(1, Math.round(el.clientHeight*scale))
      scene.current?.draw(camera.current)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    el.addEventListener('webglcontextlost',lost)
    loadImage(src).then(async image => {
      if (job.signal.aborted) return
      const mesh = await reconstruct(src,image)
      if (job.signal.aborted) return
      if (!mesh) {
        setError('未能识别清晰的人物轮廓，请返回查看照片。')
        return
      }
      scene.current = renderer(gl,mesh,image)
      el.dataset.depth=mesh.source
      resize()
      setReady(true)
    }).catch((reason) => {
      if (import.meta.env.DEV) console.warn(reason)
      if (!job.signal.aborted) setError('暂时无法创建 3D 预览，请返回照片重试。')
    })
    return () => {
      job.abort()
      observer.disconnect()
      el.removeEventListener('webglcontextlost',lost)
      scene.current?.dispose()
      scene.current = undefined
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [src,reconstruct])

  useEffect(() => {
    if (!playing) return
    const amplitude = maxYaw
    let phase = Math.asin(camera.current.yaw/amplitude)
    let last = performance.now()
    let id = 0
    function tick(now:number) {
      phase += Math.min(60,now-last) * .00085
      last = now
      update(v => ({...v, yaw: amplitude*Math.sin(phase)}))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing])

  function move(yaw=0, pitch=0, factor=1, dx=0, dy=0) {
    play(false)
    update(v => {
      const zoom = Math.max(1, Math.min(3,v.zoom*factor))
      const bound = (zoom-1)/2
      return {yaw:limit(v.yaw+yaw,maxYaw), pitch:limit(v.pitch+pitch,maxPitch), zoom,
        x: limit(v.x+dx,bound), y: limit(v.y+dy,bound)}
    })
  }
  function reset() {
    play(false)
    update(front)
  }
  function drag(e: PointerEvent<HTMLCanvasElement>) {
    const points = pointers.current
    const prev = points.get(e.pointerId)
    if (!prev) return
    const next = {x:e.clientX,y:e.clientY}
    const dx = (next.x-prev.x) / e.currentTarget.clientWidth
    const dy = (next.y-prev.y) / e.currentTarget.clientHeight
    points.set(e.pointerId,next)
    const other = [...points.values()].find(p => p !== next)
    if (other) move(0,0,span(next,other)/Math.max(1,span(prev,other)),dx/2,dy/2)
    else if (e.shiftKey) move(0,0,1,dx,dy)
    else move(dx*85,dy*50)
  }
  const usable = ready && !error
  return <section className="vf-volume" aria-label="立体试穿图">
    <div className="vf-stage">
      <canvas ref={canvas} tabIndex={usable ? 0 : -1} className="vf-volume-canvas"
        aria-label="拖动或按方向键旋转，双指缩放和平移" data-ready={usable}
        data-yaw={view.yaw.toFixed(1)} data-zoom={view.zoom.toFixed(2)}
        onPointerDown={e => {
          if (!usable || e.button !== 0 || pointers.current.size >= 2) return
          play(false)
          e.currentTarget.setPointerCapture(e.pointerId)
          pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
        }}
        onPointerMove={drag}
        onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
        onKeyDown={e => {
          const keys: Record<string,()=>void> = {
            ArrowLeft:()=>move(-5), ArrowRight:()=>move(5), ArrowUp:()=>move(0,-4), ArrowDown:()=>move(0,4),
            Home:reset, '+':()=>move(0,0,1.25), '-':()=>move(0,0,.8),
          }
          if (Object.hasOwn(keys,e.key)) { e.preventDefault(); keys[e.key]() }
        }}/>
      {error ? <p role="alert">{error}</p> : !ready ? <p role="status">
        <LoaderCircle size={24} className="spin"/>正在本机生成立体预览…
      </p> : <>
        <span className="vf-degree" aria-hidden="true">{view.yaw < -.5 ? '左 ' : view.yaw > .5 ? '右 ' : ''}{Math.abs(Math.round(view.yaw))}°</span>
        <div className="vf-stage-zoom">
          <button aria-label="放大视图" disabled={view.zoom>=3} onClick={() => move(0,0,1.35)}><Plus/></button>
          <button aria-label="缩小视图" disabled={view.zoom<=1} onClick={() => move(0,0,1/1.35)}><Minus/></button>
          <button aria-label="重置视角" onClick={reset}><RotateCcw/></button>
        </div>
      </>}
    </div>
    {usable && <>
      <div className="vf-view-tools">
        <div className="vf-angles" role="group" aria-label="预设视角">
          {presets.map(([angle,name,aria]) => <button key={angle} aria-label={aria}
            aria-pressed={!playing && Math.abs(view.yaw-angle)<.5 && !view.pitch}
            onClick={() => {play(false); update(v => ({...v,yaw:angle,pitch:0}))}}>{name}</button>)}
        </div>
        <button className="vf-orbit" aria-pressed={playing} onClick={() => play(!playing)}>
          {playing ? <Pause size={16}/> : <Play size={16}/>}{playing ? '暂停' : '自动旋转'}
        </button>
      </div>
      <p className="vf-gesture">单指拖动旋转，双指缩放或移动</p>
      <p className="vf-depth-note">{canvas.current?.dataset.depth==='estimate' ? '简化预览' : canvas.current?.dataset.depth==='native' ? '本机深度估算' : '单图深度估算'}，仅支持左右各 {maxYaw}°，不含背面。</p>
    </>}
  </section>
}
