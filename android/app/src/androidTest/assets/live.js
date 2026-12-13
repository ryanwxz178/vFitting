// Execute once after React has mounted. The runner polls this state machine, so
// a non-visible WebView does not depend on animation frames or browser timers.
(() => {
  const q = selector => document.querySelector(selector)
  const values = {height:'166', weight:'56', bust:'86', waist:'66', hips:'90'}
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  let step = 'settings', slot = 'selfie', continued = false, error = ''
  function click(selector, next) {
    const button = q(selector)
    if (button && !button.disabled) {
      step = next
      button.click()
    }
  }
  async function select(input, name) {
    const response = await fetch('/images/' + name + '.webp')
    if (!response.ok) throw Error()
    const files = new DataTransfer()
    files.items.add(new File([await response.blob()], name + '.webp', {type:'image/webp'}))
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
          click('.sheet-settings button[type=submit]','open')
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
            step = slot === 'selfie' ? 'open' : 'pose'
            slot = 'garment'
          }
          break
        case 'pose':
          click('.strip [aria-label="单手叉腰"]','selected')
          break
        case 'selected':
          if (q('.strip [aria-label="单手叉腰"][aria-pressed=true]')) click('.generate .primary','confirm')
          break
        case 'confirm':
          if (q('.sheet-confirm h3')?.textContent.includes('单手叉腰')) click('.sheet-confirm .primary','running')
          break
        case 'running': {
          if (!continued && q('.sheet-advice .secondary')) {
            continued = true
            click('.sheet-advice .secondary','running')
            return 'continuing close-up'
          }
          const output = q('.sheet-result .result img')
          if (output && output.complete && output.naturalWidth) {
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
