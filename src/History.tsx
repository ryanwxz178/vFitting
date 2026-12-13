import { useEffect, useState } from 'react'
import { Download, Images, Trash2 } from 'lucide-react'
import { deleteLook, listLooks, type Look } from './storage'
import { exportImage } from './native'

export function History({ open }: {open: (look: Look) => void}) {
  const [looks, setLooks] = useState<Look[]>()
  const [error, setError] = useState(false)
  useEffect(() => { listLooks().then(setLooks).catch(() => setError(true)) }, [])
  if (error) return <p role="alert">无法读取本机记录，请检查存储权限</p>
  if (!looks) return <p>正在读取…</p>
  if (!looks.length) return <div className="empty">
    <Images size={36} strokeWidth={1.4}/><h3>还没有试穿记录</h3>
    <p>生成的试穿图会保存在这里</p>
  </div>
  return <>
    <p className="sub">仅在本机保留最近 12 张试穿图</p>
    <div className="looks">
      {looks.map(look => <button key={look.id} onClick={() => open(look)}>
        <img src={look.image} alt={look.pose}/><span>{look.pose}</span>
        <small>{new Date(look.id).toLocaleDateString('zh-CN')}</small>
      </button>)}
    </div>
  </>
}

export function Result({ look, saved, onDelete }: {look: Look; saved: boolean; onDelete: () => void}) {
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [large, setLarge] = useState(false)

  async function run(action: () => Promise<void>) {
    setWorking(true)
    setMessage('')
    try { await action() }
    catch { setMessage('操作失败，请检查本机存储权限和空间') }
    finally { setWorking(false) }
  }

  return <>
    <button className={'result' + (large ? ' zoom' : '')} onClick={() => setLarge(!large)} aria-label={large ? '缩小图片' : '放大图片'}>
      <img src={look.image} alt={look.pose + '试穿效果'}/>
    </button>
    <p className="note centered" role="status">{message || (deleting ? '确认从本机删除这张试穿图？' : saved ? 'AI 生成效果仅供参考，请以实物为准' : '未写入本机记录，请先保存图片')}</p>
    <div className="actions">{deleting ? <>
      <button className="secondary" onClick={() => setDeleting(false)}>取消</button>
      <button className="primary" disabled={working} onClick={() => run(async () => { await deleteLook(look.id); onDelete() })}>确认删除</button>
    </> : <>
      {saved && <button className="secondary" disabled={working} onClick={() => { setMessage(''); setDeleting(true) }}><Trash2 size={18}/>删除</button>}
      <button className="primary" disabled={working} onClick={() => run(async () => setMessage(await exportImage(look.image)))}><Download size={19}/>保存图片</button>
    </>}</div>
  </>
}
