import { useState } from 'react'
import { emptyProfile, fields, validField, validProfile, type Profile } from './profile'
import { storePreferences } from './storage'

type Props = {
  saved: Profile
  onSave: (profile: Profile) => void
}

export function Preferences({ saved, onSave }: Props) {
  const [profile, setProfile] = useState(saved)
  const [submitted, setSubmitted] = useState(false)
  const [clear, setClear] = useState(false)
  const [error, setError] = useState('')

  function save(values: Profile) {
    try {
      storePreferences(values)
      onSave(values)
    } catch { setError('保存失败，请检查本机存储权限和空间') }
  }

  if (clear) return <>
    <p className="sub">确认清除本机保存的身材数据？再次试穿时需要重新填写。</p>
    <div className="actions">
      <button className="secondary" onClick={() => setClear(false)}>取消</button>
      <button className="primary" onClick={() => save(emptyProfile)}>确认清除</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </>

  const invalid = fields.find(field => !validField(field, profile[field.key]))
  return <form onSubmit={e => {
    e.preventDefault()
    setSubmitted(true)
    setError('')
    if (invalid) {
      e.currentTarget.querySelector<HTMLInputElement>('#' + invalid.key)?.focus()
      return
    }
    save(profile)
  }}>
    <h3>身材数据 <span className="required">全部必填</span></h3>
    <div className="fields">
      {fields.map(field => <label key={field.key}>
        {field.label}
        <span className="measure">
          <input id={field.key} type="text" inputMode="decimal" autoComplete="off" maxLength={6} aria-label={field.label}
            aria-invalid={submitted && !validField(field, profile[field.key])}
            placeholder="填写" value={profile[field.key]} onChange={e => {
              const value = e.target.value.replace(/[，,。]/g, '.').trim()
              setProfile({...profile, [field.key]: value})
            }}/>
          <small>{field.unit}</small>
        </span>
      </label>)}
    </div>
    {submitted && invalid && <p role="alert">{profile[invalid.key] ? invalid.label + '需为 ' + invalid.min + '–' + invalid.max + ' ' + invalid.unit + '，最多一位小数' : '请填写' + invalid.label}</p>}
    <p className="note">原始数值只保存在手机。试穿时提供大致体型比例，帮助补全画面中没有拍到的部位。围度请水平测量。</p>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="primary">保存设置</button>
    {validProfile(saved) && <button type="button" className="text-action" onClick={() => setClear(true)}>清除设置</button>}
  </form>
}
