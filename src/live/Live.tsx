import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { CircleOff, LoaderCircle, Pause, Repeat, RotateCcw, Smartphone } from 'lucide-react'
import { native } from '../native'
import { analyzePerson, type LiveScene } from '../person'
import { liveRenderer } from './renderer'
import { motion } from './motion'
import './live.css'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
type Contact = {id:number; x:number; y:number; timer:number; moved:boolean}

type Cache = {src:string; job:AbortController; promise:Promise<LiveScene|undefined>; ready:boolean}
const Session = createContext<{
  openLive: (src:string) => void
  covered: boolean; enabled: boolean; toggle: () => void; cache:RefObject<Cache | undefined>
} | null>(null)

// Keep just the last reconstruction while the photo sheet is open. Switching
// to full screen reuses the geometry, never a second active camera or sensor.
export function LiveSession({covered,openLive,children}:{
  covered:boolean; openLive:(src:string)=>void; children:ReactNode
}) {
  const [enabled,setEnabled]=useState(()=>!reduced())
  const cache=useRef<Cache | undefined>(undefined)
  useEffect(()=>()=>{ cache.current?.job.abort(); cache.current=undefined },[])
  useEffect(()=>{
    if (!enabled && !covered && !cache.current?.ready) {
      cache.current?.job.abort()
      cache.current=undefined
    }
  },[enabled,covered])
  return <Session.Provider value={{covered,openLive,enabled,cache,toggle:()=>setEnabled(v=>!v)}}>
    {children}
  </Session.Provider>
}

// The inline photo can still be processing when the user opens a viewer.
// Share the in-flight worker as well as the final buffers across both modes.
export function useReconstruction() {
  const {cache}=useContext(Session)!
  return useCallback((src:string,image:HTMLImageElement) => {
    if (cache.current?.src===src) return cache.current.promise
    cache.current?.job.abort()
    const job=new AbortController()
    const promise=analyzePerson(image,'scene',job.signal).catch(()=>undefined).then(scene=>{
      if (cache.current?.job===job) {
        if (scene) cache.current.ready=true
        else cache.current=undefined
      }
      return scene
    })
    cache.current={src,job,promise,ready:false}
    return promise
  },[cache])
}

// Keep the bottom of the photo clear. A tap still toggles the effect, while
// a hold on the same control opens the full-screen player.
function LiveSwitch({src,children}:{src:string; children:ReactNode}) {
  const {enabled,toggle,openLive}=useContext(Session)!
  const timer=useRef<number | undefined>(undefined)
  function cancel() {
    window.clearTimeout(timer.current)
    timer.current=undefined
  }
  useEffect(()=>cancel,[src])
  return <button type="button" className="vf-live-switch"
    aria-label={enabled ? '关闭动态效果' : '开启动效'}
    title="长按全屏查看" aria-keyshortcuts="Shift+Enter"
    onContextMenu={e=>e.preventDefault()}
    onPointerDown={e=>{
      if (e.button!==0 || !e.isPrimary) return
      cancel()
      timer.current=window.setTimeout(()=>openLive(src),450)
    }}
    onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
    onKeyDown={e=>{
      if (e.shiftKey && e.key==='Enter') {
        e.preventDefault()
        openLive(src)
      }
    }}
    onClick={toggle}>{children}</button>
}

export function InlineLive({src}:{src:string}) {
  const session=useContext(Session)!
  if (session.covered) return null
  if (!session.enabled) return <LiveSwitch src={src}><CircleOff size={15}/>静态</LiveSwitch>
  return <Live key={src} src={src} inline/>
}

export function Live({src,inline=false}:{src:string; inline?:boolean}) {
  const reconstruct=useReconstruction()
  const photo = useRef<HTMLImageElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const camera = useRef<ReturnType<typeof motion> | undefined>(undefined)
  const pointer = useRef<Contact | undefined>(undefined)
  const [aspect,setAspect] = useState(.75)
  const [ready,setReady] = useState(false)
  const [error,setError] = useState('')
  const [playing,setPlaying] = useState(false)
  const [loop,setLoop] = useState(false)
  const [tilt,setTilt] = useState(!!native?.startLiveTilt)
  const [follow,setFollow] = useState(tilt && (inline || !reduced()))

  useEffect(() => {
    const el = canvas.current!, image = photo.current ?? new Image()
    if (inline) image.src=src
    const job = new AbortController()
    const gl = el.getContext('webgl2',{alpha:false,antialias:true,depth:true})
    if (!gl) {
      setError('设备暂不支持 3D Live，已保留原图。')
      return
    }
    let scene:ReturnType<typeof liveRenderer> | undefined
    function stopTouch() {
      window.clearTimeout(pointer.current?.timer)
      pointer.current=undefined
    }
    function lost() {
      job.abort()
      stopTouch()
      camera.current?.dispose()
      camera.current=undefined
      setReady(false)
      setError('3D Live 显示中断，请返回照片重新打开。')
    }
    function resize() {
      const scale=Math.min(devicePixelRatio || 1,2.5,1600/Math.max(el.clientWidth,el.clientHeight))
      const ratio=image.naturalWidth/image.naturalHeight || .75
      const h=Math.min(el.clientHeight,el.clientWidth/ratio)*scale
      el.width=Math.max(1,Math.round(h*ratio))
      el.height=Math.max(1,Math.round(h))
      camera.current?.paint()
    }
    function visibility() {
      if (document.hidden) {
        stopTouch()
        camera.current?.reset()
        camera.current?.dispose()
      } else camera.current?.paint()
    }
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    document.addEventListener('visibilitychange',visibility)
    el.addEventListener('webglcontextlost',lost)
    image.decode().then(async () => {
      if (job.signal.aborted) return
      const mesh = await reconstruct(src,image)
      if (job.signal.aborted) return
      if (!mesh) {
        setError('未能分离人物和背景，已保留原图。')
        return
      }
      scene=liveRenderer(gl,mesh,image)
      el.dataset.depth=mesh.source
      camera.current=motion(scene.draw,setPlaying)
      resize()
      setReady(true)
      if ((inline || !reduced()) && !document.hidden) camera.current.play()
    }).catch((reason) => {
      if (import.meta.env.DEV) console.warn(reason)
      if (!job.signal.aborted) setError('暂时无法生成空间效果，请返回照片重试。')
    })
    return () => {
      job.abort()
      stopTouch()
      observer.disconnect()
      document.removeEventListener('visibilitychange',visibility)
      el.removeEventListener('webglcontextlost',lost)
      camera.current?.dispose()
      camera.current=undefined
      scene?.dispose()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  },[src,inline,reconstruct])

  useEffect(() => {
    if (!ready || !follow) return
    function update() {
      if (document.hidden) {
        native?.stopLiveTilt?.()
        return
      }
      window.vfLiveTilt=(x,y) => {
        if (Number.isFinite(x) && Number.isFinite(y)) camera.current?.tilt(x,y)
      }
      if (!native?.startLiveTilt?.()) {
        setTilt(false)
        setFollow(false)
      }
    }
    update()
    document.addEventListener('visibilitychange',update)
    return () => {
      document.removeEventListener('visibilitychange',update)
      native?.stopLiveTilt?.()
      delete window.vfLiveTilt
      camera.current?.tilt(0,0)
    }
  },[ready,follow])

  function down(e:PointerEvent<HTMLCanvasElement>) {
    if (!ready || pointer.current || e.button!==0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const timer=window.setTimeout(() => camera.current?.play(),350)
    pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,timer,moved:false}
  }
  function move(e:PointerEvent<HTMLCanvasElement>) {
    const touch=pointer.current
    if (touch?.id!==e.pointerId) return
    const x=e.clientX-touch.x, y=e.clientY-touch.y
    if (!touch.moved && Math.hypot(x,y)<5) return
    clearTimeout(touch.timer)
    touch.moved=true
    camera.current?.move(3*x/e.currentTarget.clientWidth,3*y/e.currentTarget.clientHeight)
  }
  function release(e:PointerEvent<HTMLCanvasElement>) {
    if (pointer.current?.id!==e.pointerId) return
    clearTimeout(pointer.current.timer)
    if (pointer.current.moved) camera.current?.release()
    pointer.current=undefined
  }
  function toggle() {
    if (playing) camera.current?.pause()
    else camera.current?.play()
  }
  if (inline) return <>
    <canvas className="vf-inline-live" aria-hidden="true" data-ready={ready} data-playing={playing} ref={canvas}/>
    {!error && <LiveSwitch src={src}>
      {ready ? <i className="vf-live-mark" aria-hidden="true"/> : <LoaderCircle className="spin" size={15}/>}LIVE
    </LiveSwitch>}
  </>
  return <section className="vf-live" aria-label="空间试穿照">
    <div className="vf-live-stage">
      <div className="vf-live-photo" style={{'--ratio':aspect} as CSSProperties}>
        <img ref={photo} src={src} alt="试穿效果图" draggable={false}
          onLoad={e => setAspect(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)}/>
        <canvas className="vf-live-canvas" data-ready={ready} ref={canvas} tabIndex={ready?0:-1}
          aria-label="拖动照片查看景深，长按重播，也可使用方向键和空格"
          onPointerDown={down} onPointerMove={move} onPointerUp={release}
          onPointerCancel={release} onLostPointerCapture={release}
          onContextMenu={e=>e.preventDefault()}
          onKeyDown={e=>{
            if (!ready) return
            const arrows:Record<string,[number,number]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}
            if (Object.hasOwn(arrows,e.key)) camera.current?.move(...arrows[e.key])
            else if (e.key===' ' || e.key==='Enter') { if (!e.repeat) toggle() }
            else if (e.key==='Home') camera.current?.reset()
            else return
            e.preventDefault()
          }}
          onKeyUp={e=>{if (e.key.startsWith('Arrow')) camera.current?.release()}}
          onBlur={()=>camera.current?.release()}/>
      </div>
    </div>
    <div className="vf-live-footer">
      {error ? <p role="alert">{error}</p> : !ready ?
        <p role="status"><LoaderCircle size={18} className="spin"/>正在本机估算人物和背景深度…</p> : <>
        <div className="vf-live-tools">
          <button onClick={toggle}>{playing ? <Pause/> : <RotateCcw/>}{playing?'暂停':'重播'}</button>
          <button aria-pressed={loop} onClick={()=>{camera.current?.loop(!loop); setLoop(!loop)}}><Repeat/>循环</button>
          {tilt && <button aria-pressed={follow} onClick={()=>{if (!playing) camera.current?.reset(); setFollow(!follow)}}><Smartphone/>跟随手机</button>}
        </div>
        <p>{canvas.current?.dataset.depth==='estimate' ? '简化预览 · ' : ''}{follow ? '轻轻倾斜手机或拖动照片，长按重播' : '拖动照片查看景深，长按重播'}</p>
      </>}
    </div>
  </section>
}
