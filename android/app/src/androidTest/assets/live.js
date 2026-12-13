// Execute once after React has mounted. The runner polls this state machine, so
// a non-visible WebView does not depend on animation frames or browser timers.
(() => {
  const q = selector => document.querySelector(selector)
  const values = {height:'166', weight:'56', bust:'86', waist:'66', hips:'90'}
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  let step = window.vfPosesOnly ? 'open' : 'settings', slot = 'selfie', continued = false, error = ''
  let priority = 'upper'
  function click(selector, next) {
    const button = q(selector)
    if (button && !button.disabled) {
      step = next
      button.click()
    }
  }
  async function select(input, name) {
    const file = window.vfPosesOnly && priority === 'full' ? 'tryon-pose.jpg' : name + '.webp'
    const response = await fetch('/images/' + file)
    if (!response.ok) throw Error()
    const files = new DataTransfer()
    files.items.add(new File([await response.blob()], file, {type:file.endsWith('.jpg') ? 'image/jpeg' : 'image/webp'}))
    input.files = files.files
    input.dispatchEvent(new Event('change', {bubbles:true}))
  }
  window.vfLiveTick = () => {
    try {
      const alert = q('dialog [role=alert]')
      if (alert) return 'failed: ' + alert.textContent.slice(0,120)
      if (error) return 'failed: ' + error
      switch (step) {
        case 'settings':
          click('button.profile','profile')
          break
        case 'profile':
          for (const [id,value] of Object.entries(values)) {
            const input = q('.sheet-settings #' + id)
            if (!input) return step
            if (input.value !== value) {
              setValue.call(input,value)
              input.dispatchEvent(new Event('input',{bubbles:true}))
              return step + ' ' + id
            }
          }
          click('.sheet-settings button[type=submit]',window.vfUseDefaults ? 'defaults' : 'open')
          break
        case 'defaults':
          if (q('dialog')) return step
          if (q('.tile img.supplied') || !q('.selection-tip')?.textContent.includes('默认示例'))
            return 'failed: expected empty uploads and default notice'
          click('.generate .primary','running')
          break
        case 'open':
          if (!q('dialog')) click('.tile.' + slot + ' .photo-button','file')
          break
        case 'file': {
          const input = q('dialog input[type=file]:not([capture])')
          if (input) {
            step = 'crop'
            select(input,slot).catch(() => { error = 'bundled photo unavailable' })
          }
          break
        }
        case 'crop':
          click('dialog .actions .primary','uploaded')
          break
        case 'uploaded':
          if (!q('dialog') && q('.tile.' + slot + ' img.supplied')) {
            if (window.vfPosesOnly) {
              step = 'priority'
              break
            }
            step = slot === 'selfie' ? 'open' : 'pose'
            slot = 'garment'
          }
          break
        case 'priority': {
          const strip = q('.strip')
          if (strip?.dataset.priority !== priority)
            return 'waiting for ' + priority + ' priority, got ' + (strip?.dataset.priority || 'none')
          const [original, ...poses] = strip.querySelectorAll('.pose')
          if (!original?.matches('.original:not([data-frame])')) return 'failed: original pose moved'
          if (!poses.length) return 'waiting for strip poses'
          if (poses.some(button => button.dataset.frame !== priority))
            return 'failed: ' + priority + ' strip ordering'
          click('.poses .heading .all-poses','library')
          return 'strip ' + priority + ' ' + poses.length
        }
        case 'library': {
          if (!q('.pose-grid')) return 'waiting for library'
          const cards = [...document.querySelectorAll('.pose-grid .pose')]
          const frames = cards.map(button => button.dataset.frame)
          const other = priority === 'upper' ? 'full' : 'upper'
          const split = frames.indexOf(other)
          if (frames.length !== 98 || split < 1 || frames.some((frame, i) => frame !== (i < split ? priority : other)))
            return 'failed: ' + priority + ' library ordering (' + split + '/' + cards.length + ')'
          if (priority === 'full') return 'poses:done'
          click('.sheet-poses button[aria-label="关闭"]','open')
          if (step === 'open') priority = 'full'
          return 'library upper ' + split + '/' + cards.length
        }
        case 'pose':
          if (q('.strip [aria-label="单手叉腰"]')) click('.strip [aria-label="单手叉腰"]','selected')
          else click('.poses .heading .all-poses','find-full')
          break
        case 'find-full':
          click('.pose-grid [aria-label="单手叉腰"]','selected')
          break
        case 'selected':
          if (q('.strip [aria-label="单手叉腰"][aria-pressed=true]')) click('.generate .primary','confirm')
          break
        case 'confirm':
          if (q('.sheet-confirm h3')?.textContent.includes('单手叉腰')) click('.sheet-confirm .primary','running')
          break
        case 'running': {
          if (window.vfUseDefaults && q('.sheet-confirm, .sheet-garment, .sheet-selfie, .sheet-advice'))
            return 'failed: unexpected dialog for default generation'
          if (!continued && q('.sheet-advice .secondary')) {
            continued = true
            click('.sheet-advice .secondary','running')
            return 'continuing close-up'
          }
          const output = q('.sheet-result .result img')
          if (output && output.complete && output.naturalWidth) {
            if (window.vfUseDefaults && !q('.vf-caption')?.textContent.includes('默认示例'))
              return 'failed: missing sample result label'
            const prefix = 'data:image/jpeg;base64,'
            if (!output.src.startsWith(prefix)) return 'failed: expected JPEG'
            window.vfLiveImage = output.src.slice(prefix.length)
            return 'done:' + window.vfLiveImage.length
          }
          return 'running ' + (q('.progress-body .current')?.textContent || '')
        }
      }
      return step
    } catch (e) { return 'failed: ' + step + ' ' + e.name }
  }
  return 'ready'
})()
