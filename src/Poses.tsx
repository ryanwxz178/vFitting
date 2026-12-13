import { useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import { poseFrame } from './framing'

export type Pose = { id: string; name: string; category: string; thumb: string; reference: string; prompt: string }
const art = [
  [15, '单手叉腰'], [17, '回眸'], [16, '双手撩发'], [12, '坐姿托腮'],
  [22, '双手背后'], [18, '双手叉腰'], [24, '侧身抬腿'], [19, '伸展'],
] as const

export const highlights = art.map(([n]) => 'full_single_P' + String(n).padStart(3, '0'))

// The narrow home cards have room for four Chinese characters. Keep full
// gesture names for accessibility, search, confirmation and the library.
const gestures: Record<string, string> = {
  upper80v2_P001: '胸前比心', upper80v2_P002: '头顶比心', upper80v2_P003: '指尖比心',
  upper80v2_P004: '双剪刀手', upper80v2_P005: '反剪刀手', upper80v2_P006: '握拳贴脸',
}

export function shortName(pose: Pose) {
  return art[highlights.indexOf(pose.id)]?.[1] || pose.name
}

export function PoseArt({ pose }: {pose: Pose}) {
  const index = highlights.indexOf(pose.id)
  if (index === -1) return <img className="sketch" alt="" src={pose.thumb} loading="lazy" />
  return <span className="croquis">
    <img src="/images/poses.webp" alt="" style={{ left: -(index % 4) * 100 + '%', top: index < 4 ? 0 : '-100%' }}/>
  </span>
}

type ChooseProps = { poses: Pose[]; selected?: Pose; choose: (pose: Pose) => void }

export function PoseChoices({ poses, selected, choose, compact }: ChooseProps & { compact?: boolean }) {
  return poses.map(pose => {
    const name = shortName(pose)
    const active = selected?.id === pose.id
    return <button key={pose.id} type="button" aria-label={name} aria-pressed={active}
      className="pose" data-frame={poseFrame(pose)} onClick={() => choose(pose)} title={pose.name}>
      <span className="drawing">
        <PoseArt pose={pose}/>
        {active && <span className="picked"><Check size={12} strokeWidth={3.5}/></span>}
      </span>
      <span className="caption">{compact ? gestures[pose.id] || name : name}</span>
    </button>
  })
}

export function PoseLibrary({ poses, selected, choose }: ChooseProps) {
  const [category, setCategory] = useState('全部')
  const [query, setQuery] = useState('')
  const categories = ['全部', ...new Set(poses.map(p => p.category))]
  const items = poses.filter(p => (category === '全部' || p.category === category) &&
    [p.name, shortName(p), p.category, p.prompt].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <div className="search">
      <Search size={19}/>
      <input type="search" placeholder="搜索姿势，如站姿、托腮" aria-label="搜索姿势" value={query} onChange={e => setQuery(e.target.value)} />
      {query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={18}/></button>}
    </div>
    <div className="categories">
      {categories.map(c => <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>{c}</button>)}
    </div>
    <div className="pose-grid" key={category + query}>
      <PoseChoices poses={items} selected={selected} choose={choose}/>
      {!items.length && <p className="empty">此分类下没有匹配的姿势</p>}
    </div>
  </>
}
