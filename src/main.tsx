import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft, ChevronRight, CircleAlert, Eye, History as Clock, LoaderCircle, Plus,
  RefreshCw, Settings as Gear, ShieldCheck, Sparkles, X, ScanLine, Check, Cable, ArrowUpDown,
} from 'lucide-react'
import { type Slot, loadImage, jpeg, full } from './photos'
import { inspect, checkService, edit, type Inspection } from './generate'
import { PhotoPicker } from './PhotoPicker'
import { Preferences } from './Settings'
import { PoseArt, PoseChoices, PoseLibrary, highlights, shortName, type Pose } from './Poses'
import { History, Result } from './History'
import { addLook, installId, readPreferences, type Look } from './storage'
import { native, post } from './native'
import { validProfile } from './profile'
import { prioritize } from './framing'
import { usePoseOrder } from './usePoseOrder'
import { InlineLive, Live, LiveSession } from './live/Live'
import { PreviewButton, Volume, type Viewer } from './volume/Volume'
import './style.css'

const titles = {
  selfie: '上传自拍', garment: '上传服装', example: '试穿示例', poses: '全部姿势', settings: '设置',
  history: '试穿记录', result: '试穿效果', confirm: '确认试穿', progress: '正在生成试穿图', failed: '生成失败', privacy: '照片和数据',
  advice: '照片取景建议', connection: '连接试穿服务', volume: '3D 预览', live: '3D Live',
}
type Panel = keyof typeof titles
const slots: Slot[] = ['selfie', 'garment']
const defaults = { selfie: '/images/selfie.webp', garment: '/images/garment.webp' }
const sampleHints = {
  both: '未上传自拍和服装，将使用默认示例人物和服装。',
  selfie: '未上传自拍，将使用默认示例人物试穿你选的衣服。',
  garment: '未上传服装，将使用默认示例中的红色针织衫。',
}

function Sheet({ panel, close, back, openLive, children }: {
  panel: Panel; close: () => void; back: boolean; openLive: (src:string) => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const locked = panel === 'progress'
  return <dialog ref={ref} aria-labelledby="dialog-title" className={'sheet sheet-' + panel}
    onCancel={e => { e.preventDefault(); close() }} onClick={e => {
      if (e.target === ref.current && !locked) close()
    }}>
    <div className="sheet-inner">
      <header className="sheet-header">
        <h2 id="dialog-title">{titles[panel]}</h2>
        {panel === 'volume' || panel === 'live' ? <button className="vf-back-photo" onClick={close}><ArrowLeft size={17}/>返回照片</button> :
          !locked && <button aria-label={back ? '返回' : '关闭'} onClick={close} className="round">{back ? <ArrowLeft/> : <X/>}</button>}
      </header>
      <LiveSession openLive={openLive} covered={panel==='live' || panel==='volume'}>{children}</LiveSession>
    </div>
  </dialog>
}

function PhotoTile({ slot, photo, select, clear }: {slot: Slot; photo: string; select: () => void; clear: () => void}) {
  const label = photo ? (slot === 'selfie' ? '更换自拍' : '更换服装') : titles[slot]
  return <div className={'tile ' + slot}>
    <button className="photo-button" aria-label={label} onClick={select}>
      <img src={photo || defaults[slot]} alt="" className={photo ? 'supplied' : ''} />
      {!photo && <span className="tag">示例</span>}
      <span className="upload">{photo ? <RefreshCw size={16}/> : <Plus size={19} strokeWidth={2.4}/>}{label}</span>
    </button>
    {photo && <button className="remove" aria-label={'移除' + label.slice(2)} onClick={clear}><X size={17}/></button>}
  </div>
}

function Tape() {
  return <svg className="tape" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="13.2" cy="11" rx="10.5" ry="5.8"/><ellipse cx="13.2" cy="11" rx="3.6" ry="1.8"/>
    <path d="M2.7 11v9c0 3.3 4.7 6 10.5 6h16v-9.2h-16M23.7 11v5.8M12 17v4m5-4v2.5m5-2.5v4m-15-5.2v3.4"/>
  </svg>
}

const stages = ['连接试穿服务', '检查人物和商品图', '生成写实试穿照', '检查并保存照片'] as const
const issues = {
  multiple: '照片里有多个人。请裁剪到只剩下你自己，或更换单人照。',
  selfie: '看不清五官。请用清晰的正面照，避免逆光、遮脸或裁掉头顶。',
  garment: '无法确认要试穿的衣服。请裁掉店铺界面，完整保留一件商品。',
  blocked: '人物或服装被大面积遮挡。请换一张五官和衣服轮廓清楚的照片。',
}
type Service = 'connecting' | 'ready' | 'offline'
const statusText = {connecting:'检查连接', ready:'Mac 已连接', offline:'连接 Mac'}

function Progress({ stage, hint, cancel }: {stage:number; hint?:string; cancel:()=>void}) {
  const [seconds, update] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => update(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return <div className="progress-body">
    {hint && <p className="note">{hint}</p>}
    <ol>{stages.map((name,i) => <li key={name} className={i < stage ? 'done' : i === stage ? 'current' : ''}>
      {i < stage ? <Check size={18}/> : i === stage ? <LoaderCircle className="spin" size={18}/> : <span/>}{name}
    </li>)}</ol>
    <p className="sub" role="status">已用时 {seconds} 秒。生成通常需要几分钟，请保持手机与 Mac 连接并停留在本页。</p>
    <button className="secondary" onClick={cancel}>取消生成</button>
  </div>
}

function FittingRoom() {
  const [profile, setProfile] = useState(readPreferences)
  const complete = validProfile(profile)
  const [photos, setPhotos] = useState({ selfie: '', garment: '' })
  // Resolve empty slots for this run without turning the examples into user uploads.
  const sample = !photos.selfie && !photos.garment ? 'both' :
    !photos.selfie ? 'selfie' : !photos.garment ? 'garment' : undefined
  const hint = sample && sampleHints[sample]
  const source = { selfie: photos.selfie || defaults.selfie, garment: photos.garment || defaults.garment }
  const [poses, setPoses] = useState<Pose[]>([])
  const { priority, detecting, toggle } = usePoseOrder(photos.selfie)
  const orderedPoses = useMemo(() => prioritize(poses, priority), [poses, priority])
  const [selected, setSelected] = useState<Pose>()
  const [loadError, setLoadError] = useState(false)
  const [panel, show] = useState<Panel>()
  const [look, setLook] = useState<Look>()
  const [viewer, setViewer] = useState<Viewer>()
  const [inHistory, setInHistory] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [notice, notify] = useState('')
  const [service, setService] = useState<Service>('connecting')
  const [stage, setStage] = useState(0)
  const [warning, warn] = useState<Inspection>()
  const [fix, suggest] = useState<Slot>()
  const task = useRef<AbortController | null>(null)
  const probe = useRef<AbortController | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const poseName = selected ? shortName(selected) : '原姿势'

  function connect() {
    if (task.current) return
    probe.current?.abort()
    const check = new AbortController()
    probe.current = check
    setService('connecting')
    const timer = setTimeout(() => check.abort(), 6000)
    checkService(post, check.signal).then(() => {
      if (probe.current === check) setService('ready')
    }).catch(() => {
      if (probe.current === check) setService('offline')
    }).finally(() => clearTimeout(timer))
  }

  useEffect(() => {
    fetch('/poses/index.json').then(r => r.json()).then((data: Pose[]) => {
      const ordered = [...highlights.map(id => data.find(p => p.id === id)!), ...data.filter(p => !highlights.includes(p.id))]
      if (ordered.some(p => !p)) throw new Error()
      setPoses(ordered)
    }).catch(() => setLoadError(true))
    connect()
    const resume = () => { if (!document.hidden) connect() }
    document.addEventListener('visibilitychange',resume)
    return () => {
      document.removeEventListener('visibilitychange',resume)
      probe.current?.abort()
      task.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])

  const back = panel === 'result' && inHistory
  function close() {
    if (viewer) return setViewer(undefined)
    if (panel !== 'progress') show(back ? 'history' : undefined)
  }
  useEffect(() => {
    window.vfBack = () => {
      if (!panel) return false
      close()
      return true
    }
    return () => { delete window.vfBack }
  })

  function prepare() {
    if (!complete) return show('settings')
    if (sample === 'both') return void run()
    show('confirm')
  }

  async function run(agreed?: Inspection) {
    if (task.current || !complete) return
    probe.current?.abort()
    probe.current = null
    const job = new AbortController()
    const {signal} = job
    task.current = job
    setStage(0)
    show('progress')
    suggest(undefined)
    const timer = setTimeout(() => job.abort(new DOMException('超时', 'TimeoutError')), 810000)
    try {
      try {
        await checkService(post, signal)
        setService('ready')
      } catch (e) {
        if (!signal.aborted) setService('offline')
        throw e
      }
      setStage(1)
      const [selfie, garment] = await Promise.all([loadImage(source.selfie), loadImage(source.garment)])
      const report = agreed || await inspect({
        deviceId: installId(), profile, poseName,
        selfie: jpeg(selfie, full, 768, .85), garment: jpeg(garment, full, 768, .85),
      }, post, signal)
      if (report.issue) {
        suggest(report.issue === 'garment' ? 'garment' : report.issue === 'blocked' ? undefined : 'selfie')
        throw new Error(issues[report.issue])
      }
      const {kind,framing} = report
      if (!agreed && sample !== 'both' && (framing === 'face' || (framing === 'upper' && ['pants','dress','skirt','outfit'].includes(kind)))) {
        warn(report)
        show('advice')
        return
      }
      setStage(2)
      const poseImage = selected ? jpeg(await loadImage(selected.reference),full,1024,.94) : undefined
      const image = await edit({
        profile, kind, framing, poseId: selected?.id ?? 'original', poseImage,
        selfie: photos.selfie || jpeg(selfie), garment: photos.garment || jpeg(garment),
      }, post, signal)
      setStage(3)
      const check = await loadImage(image)
      if (Math.min(check.naturalWidth,check.naturalHeight) < 512) throw new Error('返回的图片分辨率过低，请重试')
      if (signal.aborted) throw signal.reason
      const item: Look = {id: Date.now(), image, pose: poseName, version:2, sample}
      setLook(item)
      setInHistory(false)
      setSaved(await addLook(item).then(() => true).catch(() => false))
      show('result')
    } catch (e) {
      if (signal.aborted && signal.reason?.name !== 'TimeoutError') {
        show(undefined)
        notify('已取消生成')
      } else {
        setError(signal.aborted ? '生成超时，请稍后再试' : (e as Error).message)
        show('failed')
      }
    } finally {
      clearTimeout(timer)
      task.current = null
    }
  }

  useEffect(() => {
    if (strip.current) strip.current.scrollLeft = 0
  }, [photos.selfie, priority])

  const featured = orderedPoses.slice(0, 7)
  if (selected && !featured.includes(selected)) featured[featured.length - 1] = selected
  const orderLabel = priority === 'upper' ? '半身优先' : priority === 'full' ? '全身优先' : '默认排序'
  return <>
    <header className="masthead">
      <div className="bar">
        <h1><img src="/mark.svg" alt=""/>vFitting</h1>
        <nav>
          <button aria-label="试穿记录" onClick={() => show('history')}><Clock/><span>试穿记录</span></button>
          <button aria-label="设置" onClick={() => show('settings')}><Gear/><span>设置</span></button>
        </nav>
      </div>
    </header>
    <main>
      <section className="material">
        <div className="heading">
          <h2>试穿照片</h2>
          <button onClick={() => show('example')}><Eye size={17}/>查看示例</button>
        </div>
        <div className="photos">
          {slots.map(slot => <PhotoTile key={slot} slot={slot} photo={photos[slot]} select={() => show(slot)} clear={() => setPhotos({...photos, [slot]: ''})}/>)}
          <span className="join"><Plus size={19} strokeWidth={2.5}/></span>
        </div>
        <p className="selection-tip" id="photo-hint" aria-live="polite">
          {hint || '换衣服可以沿用这张人像，点照片即可更换。'}
          {sample === 'both' && '生成会使用 Mac 账号额度。'}
        </p>
      </section>
      <section className="poses">
        <div className="heading">
          <h2>试穿姿势</h2>
          {!loadError && photos.selfie && <span className="pose-order" aria-live="polite">
            {detecting ? '识别取景中…' :
              <button onClick={toggle} aria-label={orderLabel + '，切换排序'}>{orderLabel}<ArrowUpDown size={13}/></button>}
          </span>}
          {!loadError && <button className="all-poses" onClick={() => show('poses')}>全部姿势<ChevronRight size={16}/></button>}
        </div>
        <div className="strip" ref={strip} data-priority={priority}>
          <button type="button" aria-label="原姿势" className="pose original" aria-pressed={!selected} onClick={() => setSelected(undefined)}>
            <span className="drawing">
              {photos.selfie ? <img src={photos.selfie} alt=""/> : <ScanLine size={33} strokeWidth={1.6}/>}
              {!selected && <span className="picked"><Check size={12} strokeWidth={3}/></span>}
            </span>
            <span className="caption">原姿势</span>
          </button>
          <PoseChoices compact poses={featured} selected={selected} choose={setSelected}/>
        </div>
        {loadError && <p className="selection-tip">姿势库加载失败，仍可保留原姿势试穿。</p>}
      </section>
      <button className="profile" onClick={() => show('settings')}>
        <span className="tape-wrap"><Tape/></span>
        <span className="profile-meta">
          <strong>身材数据</strong>
          <span>{complete ? profile.height + ' cm · ' + profile.weight + ' kg · 三围 ' + [profile.bust,profile.waist,profile.hips].join(' / ') : '试穿前需填写身高、体重和三围'}</span>
        </span>
        <span className={'edit' + (complete ? '' : ' unfilled')}>{complete ? '修改' : '去填写'}<ChevronRight size={17}/></span>
      </button>
      <div className="generate">
        <button className="primary" aria-describedby="photo-hint" onClick={prepare}><Sparkles size={21}/>生成试穿图</button>
        <div className="service-line">
          <button aria-label={statusText[service] + '，刷新服务状态'} className={'connection ' + service} onClick={() => { show('connection'); connect() }}><i/>{statusText[service]}</button>
          <button className="privacy" onClick={() => show('privacy')}><ShieldCheck size={14}/>照片和数据</button>
        </div>
      </div>
    </main>
    {notice && !panel && <div className="toast" role="status">{notice}</div>}

    {panel && <Sheet key={panel} panel={viewer?.mode ?? panel} close={close} back={back}
      openLive={src => setViewer({mode:'live',src})}>
      {viewer?.mode === 'volume' && <Volume src={viewer.src}/>}
      {viewer?.mode === 'live' && <Live src={viewer.src}/>}
      {(panel === 'selfie' || panel === 'garment') && <PhotoPicker slot={panel} onSave={image => {
        setPhotos({...photos, [panel]: image})
        close()
      }}/>}
      {panel === 'example' && <div hidden={!!viewer}><Example preview={setViewer}/></div>}
      {panel === 'settings' && <Preferences saved={profile} onSave={profile => {
        setProfile(profile)
        close()
        notify(validProfile(profile) ? '设置已保存' : '已清除设置')
      }}/>}
      {panel === 'poses' && <PoseLibrary poses={orderedPoses} selected={selected} choose={pose => {
        setSelected(pose)
        close()
        requestAnimationFrame(() => strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block: 'nearest', inline: 'center'}))
      }}/>}
      {panel === 'connection' && <>
        <h3 className="status-title"><Cable size={21}/>{service === 'offline' ? '未连接到 Mac' : statusText[service]}</h3>
        <p className="sub">个人试用版需要通过 USB 连接已配对的 Mac。请保持电脑唤醒、试穿服务运行，并让两台设备都能联网。</p>
        <p className="note">重新插线后，在 Mac 项目目录运行 npm run usb 恢复连接。服务关闭时先运行 npm run studio。</p>
        <button className="primary" disabled={service === 'connecting'} onClick={connect}>重新检查连接</button>
      </>}
      {panel === 'privacy' && <div className="help">
        <h3>保存在本机</h3>
        <p>姿势排序、3D 预览和 3D Live 均在本机完成，不额外上传照片。仅在 3D Live 开启跟随时读取手机倾斜角度，不保存角度、人体关键点或立体网格。</p>
        <p>{native && '拍照原图会自动保存到系统相册「vFitting」，可在相册中删除。'}用于试穿的自拍和商品图仅在本次打开期间使用。身材数据和最近 12 张试穿图保留在本机，可分别在设置和试穿记录中删除。</p>
        <h3>何时发送照片</h3>
        <p>两张照片都没上传时，点「生成试穿图」会直接用默认示例生成。只要有你自己的照片，我们都会先请你确认。</p>
        <p>PAX 的 DeepSeek 接收两张缩略图和姿势名称，检查取景和商品。随机应用标识用于管理额度。</p>
        <p>配对的 Mac 将两张处理后的照片、可选的姿势示意图和大致体型比例交给 OpenAI 的 Codex 生成试穿照。五项原始数值不上传。生成会使用 Mac 账号额度，电脑上的 Codex 也可能保留成图。</p>
        <p>请只上传有权使用的照片。商品截图建议裁掉地址、订单号和其他个人信息。</p>
        <h3>姿势来源</h3>
        <p>姿势列表参考 PoseWear（atuizz/posewear）及 ギア 的 AI Pose Gallery。插画由 vFitting 独立制作。</p>
      </div>}
      {panel === 'confirm' && <>
        <div className="review">
          <img alt={photos.selfie ? '自拍' : '示例人物'} src={source.selfie}/>
          <img alt={photos.garment ? '服装' : '示例服装'} src={source.garment}/>
          {selected && <span className="drawing"><PoseArt pose={selected}/></span>}
        </div>
        {hint && <p className="sub">{hint}</p>}
        <h3>{selected ? '参考动作 · ' + poseName : '保留原姿势和背景'}</h3>
        <p className="sub">{selected ? '改变动作可能影响面部和衣服细节。' : '优先保留人脸、体态和其他穿搭。'}只拍到脸时，身体由 AI 补全。</p>
        <p className="note">PAX 的 DeepSeek 会检查两张缩略图。配对的 Mac 会把照片、姿势和大致体型交给 OpenAI 生成，使用 Mac 账号额度。身材原始数值留在本机。</p>
        <button className="primary" onClick={() => run()}>确认生成</button>
      </>}
      {panel === 'progress' && <Progress stage={stage} hint={hint} cancel={() => task.current?.abort()}/>}
      {panel === 'advice' && warning && <>
        <p className="sub">{warning.framing === 'face' ? '自拍只拍到了头肩，身体和穿着效果需要 AI 补全。建议换一张露出上身的照片。' : '照片里看不到完整的下半身。试穿这件衣服时，建议换成双脚也入镜的全身照。'}</p>
        <div className="actions">
          <button className="secondary" onClick={() => run(warning)}>继续生成</button>
          <button className="primary" onClick={() => show('selfie')}>更换自拍</button>
        </div>
      </>}
      {panel === 'failed' && <>
        <p role="alert"><CircleAlert size={17}/>{error}</p>
        <div className="actions">
          <button className="secondary" onClick={() => fix ? show(fix) : service === 'offline' ? show('connection') : close()}>
            {fix ? (fix === 'garment' ? '更换服装' : '更换自拍') : service === 'offline' ? '连接帮助' : '返回修改'}
          </button>
          <button className="primary" onClick={prepare}>重新试穿</button>
        </div>
      </>}
      {panel === 'history' && <History open={item => {
        setInHistory(true)
        setLook(item)
        setSaved(true)
        show('result')
      }}/>}
      {panel === 'result' && look && <div hidden={!!viewer}>
        <Result look={look} saved={saved} preview={setViewer} onDelete={() => show('history')}
          source={inHistory ? undefined : source} onAnother={inHistory ? undefined : () => show('garment')}/>
      </div>}
    </Sheet>}
  </>
}

function Example({preview}: {preview: (viewer: Viewer) => void}) {
  const [view, select] = useState(1)
  const files = ['selfie.webp','tryon.jpg','tryon-pose.jpg','garment.webp']
  const labels = ['原照','原姿势','单手叉腰','商品图']
  return <>
    <div className="vf-photo-frame">
      <img className="example" src={'/images/' + files[view]} alt={labels[view]}/>
      {(view === 1 || view === 2) && <InlineLive src={'/images/' + files[view]}/>}
      {(view === 1 || view === 2) && <PreviewButton src={'/images/' + files[view]} open={preview}/>}
    </div>
    <div className="vf-compare">{labels.map((label,i) => <button key={label} aria-pressed={i === view} onClick={() => select(i)}>{label}</button>)}</div>
    <p className="note">同一位虚构人物、同一件针织衫。保留原姿势时，更容易对比脸部和衣领。单手叉腰时，画面外的下半身由 AI 补全。</p>
  </>
}

createRoot(document.getElementById('root')!).render(<FittingRoom/>)
