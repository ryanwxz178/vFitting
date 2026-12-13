import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft, ChevronRight, CircleAlert, Eye, History as Clock, LoaderCircle, Plus,
  RefreshCw, Settings as Gear, ShieldCheck, Sparkles, X,
} from 'lucide-react'
import { type Slot, loadImage, posePhoto } from './photos'
import { generate, providers } from './generate'
import { PhotoPicker } from './PhotoPicker'
import { Preferences } from './Settings'
import { PoseArt, PoseChoices, PoseLibrary, highlights, shortName, type Pose } from './Poses'
import { History, Result } from './History'
import { addLook, readPreferences, type Look } from './storage'
import { post } from './native'
import { validProfile } from './profile'
import './style.css'

const titles = {
  selfie: '上传自拍', garment: '上传服装', example: '试穿示例', poses: '全部姿势', settings: '设置',
  history: '试穿记录', result: '试穿效果', confirm: '确认试穿', progress: '正在生成试穿图', failed: '生成失败', privacy: '照片和数据',
}
type Panel = keyof typeof titles
const slots: Slot[] = ['selfie', 'garment']

function Sheet({ panel, close, back, children }: {panel: Panel; close: () => void; back: boolean; children: ReactNode}) {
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
        {!locked && <button aria-label={back ? '返回' : '关闭'} onClick={close} className="round">{back ? <ArrowLeft/> : <X/>}</button>}
      </header>
      {children}
    </div>
  </dialog>
}

function PhotoTile({ slot, photo, select, clear }: {slot: Slot; photo: string; select: () => void; clear: () => void}) {
  const label = photo ? (slot === 'selfie' ? '更换自拍' : '更换服装') : titles[slot]
  return <div className={'tile ' + slot}>
    <button className="photo-button" aria-label={label} onClick={select}>
      <img src={photo || '/images/' + slot + '.webp'} alt="" className={photo ? 'supplied' : ''} />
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

function FittingRoom() {
  const [preferences, setPreferences] = useState(readPreferences)
  const { profile, settings } = preferences
  const complete = validProfile(profile)
  const [photos, setPhotos] = useState({ selfie: '', garment: '' })
  const [poses, setPoses] = useState<Pose[]>([])
  const [selected, setSelected] = useState<Pose>()
  const [loadError, setLoadError] = useState(false)
  const [panel, show] = useState<Panel>()
  const [requireKey, setRequireKey] = useState(false)
  const [look, setLook] = useState<Look>()
  const [inHistory, setInHistory] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [notice, notify] = useState('')
  const task = useRef<AbortController | null>(null)
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch('/poses/index.json').then(r => r.json()).then((data: Pose[]) => {
      const ordered = [...highlights.map(id => data.find(p => p.id === id)!), ...data.filter(p => !highlights.includes(p.id))]
      if (ordered.some(p => !p)) throw new Error()
      setPoses(ordered)
      setSelected(ordered[0])
    }).catch(() => setLoadError(true))
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])

  const back = panel === 'result' && inHistory
  function close() {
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

  function openSettings(needsKey = false) {
    setRequireKey(needsKey)
    show('settings')
  }

  function prepare() {
    if (!complete) return openSettings()
    if (!photos.selfie) return show('selfie')
    if (!photos.garment) return show('garment')
    if (!selected) return notify('请先选择姿势')
    if (!settings.key) return openSettings(true)
    show('confirm')
  }

  async function run() {
    if (task.current || !selected || !complete) return
    const job = new AbortController()
    task.current = job
    show('progress')
    const timer = setTimeout(() => job.abort(new DOMException('超时', 'TimeoutError')), 210000)
    try {
      const poseImage = await posePhoto(selected.reference, job.signal)
      const image = await generate({
        ...photos, profile, settings, poseImage, poseName: selected.name, posePrompt: selected.prompt,
      }, post, job.signal)
      await loadImage(image)
      if (job.signal.aborted) throw job.signal.reason
      const item = {id: Date.now(), image, pose: shortName(selected)}
      setLook(item)
      setInHistory(false)
      setSaved(await addLook(item).then(() => true).catch(() => false))
      show('result')
    } catch (e) {
      if (job.signal.aborted && job.signal.reason?.name !== 'TimeoutError') {
        show(undefined)
        notify('已取消生成')
      } else {
        setError(job.signal.aborted ? '生成超时，请稍后再试' : (e as Error).message)
        show('failed')
      }
    } finally {
      clearTimeout(timer)
      task.current = null
    }
  }

  const featured = poses.slice(0, 8)
  if (selected && !featured.includes(selected)) featured.splice(0, 1, selected)
  return <>
    <header className="masthead">
      <div className="bar">
        <h1><img src="/mark.svg" alt=""/>vFitting</h1>
        <nav>
          <button aria-label="试穿记录" onClick={() => show('history')}><Clock/><span>试穿记录</span></button>
          <button aria-label="设置" onClick={() => openSettings()}><Gear/><span>设置</span></button>
        </nav>
      </div>
    </header>
    <main>
      <section className="material">
        <div className="heading">
          <h2>上传照片</h2>
          <button onClick={() => show('example')}><Eye size={17}/>查看示例</button>
        </div>
        <div className="photos">
          {slots.map(slot => <PhotoTile key={slot} slot={slot} photo={photos[slot]} select={() => show(slot)} clear={() => setPhotos({...photos, [slot]: ''})}/>)}
          <span className="join"><Plus size={19} strokeWidth={2.5}/></span>
        </div>
      </section>
      <section className="poses">
        <div className="heading">
          <h2>选择姿势</h2>
          <button onClick={() => show('poses')}>全部姿势<ChevronRight size={16}/></button>
        </div>
        {loadError ? <button className="secondary" onClick={() => location.reload()}>姿势加载失败，点此重试</button> :
          <div className="strip" ref={strip}>
            <PoseChoices poses={featured} selected={selected} choose={setSelected}/>
          </div>}
      </section>
      <button className="profile" onClick={() => openSettings()}>
        <span className="tape-wrap"><Tape/></span>
        <span className="profile-meta">
          <strong>身材数据</strong>
          <span>{complete ? profile.height + ' cm · ' + profile.weight + ' kg · 三围 ' + [profile.bust,profile.waist,profile.hips].join(' / ') : '试穿前需填写身高、体重和三围'}</span>
        </span>
        <span className={'edit' + (complete ? '' : ' unfilled')}>{complete ? '修改' : '去填写'}<ChevronRight size={17}/></span>
      </button>
      <div className="generate">
        <button className="primary" onClick={prepare}><Sparkles size={21}/>生成试穿图</button>
        <button className="privacy" onClick={() => show('privacy')}><ShieldCheck size={14}/>仅在生成时发送照片和身材数据</button>
      </div>
    </main>
    {notice && !panel && <div className="toast" role="status">{notice}</div>}

    {panel && <Sheet key={panel} panel={panel} close={close} back={back}>
      {(panel === 'selfie' || panel === 'garment') && <PhotoPicker slot={panel} onSave={image => {
        setPhotos({...photos, [panel]: image})
        close()
      }}/>}
      {panel === 'example' && <>
        <img className="example" src="/images/example.webp" alt="示例模特穿红色针织衫，单手叉腰"/>
        <p className="sub">示例自拍搭配红色针织衫，姿势为单手叉腰。请上传自己的照片和商品图，生成专属试穿效果。</p>
        <button className="primary" onClick={close}>知道了</button>
      </>}
      {panel === 'settings' && <Preferences saved={preferences} requireKey={requireKey} onSave={(profile, settings) => {
        setPreferences({profile, settings})
        close()
        notify(validProfile(profile) ? '设置已保存' : '已清除设置')
      }}/>}
      {panel === 'poses' && <PoseLibrary poses={poses} selected={selected} choose={pose => {
        setSelected(pose)
        close()
        requestAnimationFrame(() => strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block: 'nearest', inline: 'center'}))
      }}/>}
      {panel === 'privacy' && <div className="help">
        <h3>保存在本机</h3>
        <p>自拍和商品图仅在本次打开期间使用。身材数据和最近 12 张试穿图保留在本机，可分别在设置和试穿记录中删除。</p>
        <h3>发送给生成服务</h3>
        <p>确认生成时，应用会将处理后的两张照片、所选姿势和五项身材数据直接发给你选择的服务商。请只上传有权使用的照片，并留意服务商的数据政策和计费规则。</p>
        <h3>姿势来源</h3>
        <p>姿势列表参考 PoseWear（atuizz/posewear）及 ギア 的 AI Pose Gallery。插画由 vFitting 独立制作。</p>
      </div>}
      {panel === 'confirm' && selected && <>
        <div className="review">
          <img alt="自拍" src={photos.selfie}/><img alt="服装" src={photos.garment}/>
          <span className="drawing"><PoseArt pose={selected}/></span>
        </div>
        <p className="sub">将自拍、服装图、所选姿势和身材数据发送给 {providers[settings.provider].name} 生成一张试穿图。服务商可能按次收费。</p>
        <button className="primary" onClick={run}>确认生成</button>
      </>}
      {panel === 'progress' && <div className="centered">
        <LoaderCircle className="spin" size={44}/>
        <p className="sub" role="status">请保持应用打开。取消后，服务商仍可能计费。</p>
        <button className="secondary" onClick={() => task.current?.abort()}>取消生成</button>
      </div>}
      {panel === 'failed' && <>
        <p role="alert"><CircleAlert size={17}/>{error}</p>
        <div className="actions">
          <button className="secondary" onClick={() => openSettings(true)}>检查设置</button>
          <button className="primary" onClick={prepare}>重新试穿</button>
        </div>
      </>}
      {panel === 'history' && <History open={item => {
        setInHistory(true)
        setLook(item)
        setSaved(true)
        show('result')
      }}/>}
      {panel === 'result' && look && <Result look={look} saved={saved} onDelete={() => show('history')}/>}
    </Sheet>}
  </>
}

createRoot(document.getElementById('root')!).render(<FittingRoom/>)
