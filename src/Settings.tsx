import { useState } from 'react'
import { Check, Eye, EyeOff } from 'lucide-react'
import { providers, type Provider, type Settings } from './generate'
import { emptyProfile, fields, validField, validProfile, type Profile } from './profile'
import { native } from './native'
import { storePreferences } from './storage'

type Props = {
  saved: { profile: Profile; settings: Settings }
  onSave: (profile: Profile, settings: Settings) => void
  requireKey: boolean
}

export function Preferences({ saved, onSave, requireKey }: Props) {
  const [profile, setProfile] = useState(saved.profile)
  const [settings, setSettings] = useState(saved.settings)
  const [submitted, setSubmitted] = useState(false)
  const [show, setShow] = useState(false)
  const [clear, setClear] = useState(false)
  const [error, setError] = useState('')
  const { provider, key, model } = settings

  function save(values: Profile, api: Settings) {
    try {
      storePreferences(values, api)
      onSave(values, api)
    } catch { setError('保存失败，请检查本机存储权限和空间') }
  }

  if (clear) return <>
    <p className="sub">确认清除本机保存的身材数据和生成服务设置？再次试穿时需要重新填写。</p>
    <div className="actions">
      <button className="secondary" onClick={() => setClear(false)}>取消</button>
      <button className="primary" onClick={() => save(emptyProfile, {provider: 'seedream', model: providers.seedream.model, key: ''})}>确认清除</button>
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
    if (requireKey && !key.trim()) return setError('请填写生成服务的 API Key')
    if (key && !/^[!-~]+$/.test(key.trim())) return setError('API Key 格式有误，请核对')
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model.trim())) return setError('请填写有效的模型 ID')
    save(profile, {provider, model: model.trim(), key: key.trim()})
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
    <div className="rule"/>
    <h3>生成服务</h3>
    <div className="services">
      {(Object.keys(providers) as Provider[]).map(p =>
        <button type="button" key={p} aria-pressed={provider === p} onClick={() => {
          if (provider !== p) {
            setShow(false)
            setSettings(p === saved.settings.provider ? saved.settings : {provider: p, model: providers[p].model, key: ''})
          }
        }}>{providers[p].name}{provider === p && <Check size={15}/>}</button>
      )}
    </div>
    <label className="key-label">API Key
      <span className="measure">
        <input autoComplete="off" aria-label="API Key" autoCapitalize="off" spellCheck={false} type={show ? 'text' : 'password'}
          value={key} placeholder={provider === 'seedream' ? '填写火山方舟 API Key' : '填写 Gemini API Key'}
          onChange={e => setSettings({...settings, key: e.target.value})}/>
        <button type="button" aria-label={show ? '隐藏密钥' : '显示密钥'} onClick={() => setShow(!show)}>{show ? <EyeOff/> : <Eye/>}</button>
      </span>
    </label>
    <details>
      <summary>模型设置</summary>
      <label className="key-label">模型 ID<input aria-label="模型 ID" value={model} onChange={e => setSettings({...settings, model: e.target.value})}/></label>
    </details>
    <p className="note">{requireKey ? '生成前需要填写密钥。' : '可先保存身材数据，试穿时需自备密钥。'}{native ? '密钥在本机加密保存。' : '密钥仅在本次标签页会话内保存。'}</p>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="primary">保存设置</button>
    {(validProfile(saved.profile) || saved.settings.key) && <button type="button" className="text-action" onClick={() => setClear(true)}>清除设置</button>}
  </form>
}
