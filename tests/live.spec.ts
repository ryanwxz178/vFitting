import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

const status = '/v1/status'
const inspect = '/model/mobile/chat/completions'
const edit = '/v1/try-on'
const image = 'data:image/jpeg;base64,' + readFileSync('public/images/tryon.jpg').toString('base64')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const test = base.extend<{ calls: string[] }>({
  calls: async ({ page, context, baseURL }, use) => {
    const origin = new URL(baseURL!).origin
    const calls: string[] = []
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await context.route(/^https?:/, route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === origin) {
        if (req.method() === 'GET' && !/^\/(v1|model)\//.test(url.pathname)) return route.continue()
        if (req.method() === 'POST') {
          calls.push(url.pathname)
          switch (url.pathname) {
            case status: return route.fulfill({ json: { ready: true } })
            case inspect: return route.fulfill({ json: {
              text: JSON.stringify({ kind: 'top', framing: 'upper', issue: null }),
            } })
            case edit: return route.fulfill({ json: { image } })
          }
        }
      }
      errors.push(req.method() + ' ' + url.origin + url.pathname)
      return route.abort()
    })
    await use(calls)
    expect(errors).toEqual([])
  },
})

test.use({ serviceWorkers: 'block', reducedMotion: 'no-preference' })

async function expectPhotoControls(page: Page) {
  const preview = button(page, '3D 预览')
  await expect(preview).toBeVisible()
  await expect(page.getByRole('button', { name: '3D Live', exact: true, includeHidden: true })).toHaveCount(0)
  await expect(page.locator('.vf-photo-frame img')).toBeVisible()
  await preview.scrollIntoViewIfNeeded()
  const placement = await preview.evaluate(el => {
    const photo = el.closest('.vf-photo-frame')!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    // Hit-test the former button's center, including any transparent overlay.
    const target = document.elementFromPoint(photo.right - 60, photo.bottom - 32)
    return {
      right: (box.right - photo.left) / photo.width,
      top: (box.top - photo.top) / photo.height,
      hitsPhoto: !!target?.closest('img.example, .result'),
    }
  })
  expect(placement.right).toBeLessThan(1 / 3)
  expect(placement.top).toBeGreaterThan(2 / 3)
  expect(placement.hitsPhoto).toBe(true)
}

async function holdLiveSwitch(page: Page, clockPaused: boolean) {
  await expectPhotoControls(page)
  await page.locator('.vf-live-switch').hover()
  await page.mouse.down()
  try {
    if (clockPaused) await page.clock.runFor(500)
    // Opening on the hold must not depend on the click generated on release.
    await expect(button(page, '返回照片')).toBeVisible()
  } finally {
    await page.mouse.up()
  }
}

async function openLive(page: Page, clockPaused = false) {
  await holdLiveSwitch(page, clockPaused)
  const canvas = page.locator('canvas.vf-live-canvas[data-ready=true]')
  await expect(canvas).toBeVisible({ timeout: 12_000 })
  await expect(page.locator('canvas.vf-volume-canvas')).toHaveCount(0)
  await expect(button(page, '返回照片')).toBeVisible()
  return canvas
}

async function backToPhoto(page: Page, photo: Locator, expected: string) {
  await button(page, '返回照片').click()
  await expect(page.locator('canvas.vf-live-canvas')).toHaveCount(0)
  await expect(photo).toBeVisible()
  expect((await photo.getAttribute('src')) === expected).toBe(true)
  await expectPhotoControls(page)
}

// Sample only the center of the compositor output so changing controls and focus rings don't count as motion.
async function frame(canvas: Locator) {
  const shot = await canvas.screenshot({ scale: 'css' })
  return sharp(shot).resize(128, 160, { fit: 'fill' }).extract({ left: 16, top: 20, width: 96, height: 120 })
    .greyscale().raw().toBuffer()
}

async function changed(canvas: Locator, before: Buffer) {
  const after = await frame(canvas)
  return after.reduce((count, tone, i) => count + Number(Math.abs(tone - before[i]) > 8), 0) / before.length
}

test('示例会自动播放一次，拖动松手回到原位，长按可重播和暂停', async ({ page, calls }) => {
  // Freeze the camera between visual assertions. A software compositor can
  // deliver a screenshot after the entire one-shot animation has finished.
  const now = new Date('2026-12-14T00:00:00Z')
  await page.clock.install({time:now})
  await page.clock.pauseAt(new Date(now.getTime()+1000))
  await page.goto('/')
  await button(page, '查看示例').click()
  await expect(button(page, '关闭动态效果')).toBeVisible()
  const canvas = await openLive(page, true)
  await expect(canvas).toHaveAttribute('data-depth','wasm')
  const pause = button(page, '暂停')
  const replay = button(page, '重播')
  await expect(pause).toBeVisible()
  await page.clock.runFor(32)
  const first = await frame(canvas)
  await page.clock.fastForward(960)
  const side = await frame(canvas)
  expect(await changed(canvas, first)).toBeGreaterThan(.01)
  await page.clock.fastForward(1630)
  expect(await changed(canvas,side)).toBeGreaterThan(.01)
  await page.clock.fastForward(1050)
  await expect(replay).toBeVisible()
  expect(await changed(canvas,first)).toBeLessThan(.003)
  const resting = await frame(canvas)
  await page.clock.resume()

  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x + box.width * .32, y, { steps: 4 })
    await expect.poll(() => changed(canvas, resting)).toBeGreaterThan(.01)
  } finally {
    await page.mouse.up()
  }
  await expect.poll(() => changed(canvas, resting)).toBeLessThan(.003)
  await expect(replay).toBeVisible()

  // The press itself should start a replay, without relying on a click on release.
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await expect(pause).toBeVisible({ timeout: 2_000 })
  } finally {
    await page.mouse.up()
  }
  await expect.poll(() => changed(canvas, resting)).toBeGreaterThan(.01)
  await pause.click()
  await expect(replay).toBeVisible()
  await backToPhoto(page, page.locator('img.example'), '/images/tryon.jpg')
  await expect(button(page, '关闭动态效果')).toBeVisible()
  expect(calls).toEqual([status])
})

test('减少动态时另一张示例保持静止，用户可主动播放，原照和商品图无入口', async ({ page, calls }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const now = new Date('2026-12-14T00:00:00Z')
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now.getTime()+1000))
  await page.goto('/')
  await button(page, '查看示例').click()
  const dialog = page.getByRole('dialog')
  for (const name of ['原照', '商品图']) {
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect(button(page, '3D Live')).toHaveCount(0)
    await expect(dialog.locator('.vf-live-switch')).toHaveCount(0)
  }
  await dialog.getByRole('button', { name: '单手叉腰', exact: true }).click()
  await expect(button(page, '开启动效')).toBeVisible()
  const canvas = await openLive(page, true)
  const replay = button(page, '重播')
  // A normal automatic cycle would also show Replay after about 3.6 seconds.
  await expect(replay).toBeVisible({ timeout: 800 })
  const resting = await frame(canvas)
  await page.clock.fastForward(960)
  expect(await changed(canvas, resting)).toBeLessThan(.003)
  await replay.click()
  await expect(button(page, '暂停')).toBeVisible()
  await page.clock.fastForward(960)
  expect(await changed(canvas, resting)).toBeGreaterThan(.01)
  await backToPhoto(page, dialog.locator('img.example'), '/images/tryon-pose.jpg')
  await expect(button(page, '开启动效')).toBeVisible()
  expect(calls).toEqual([status])
})

test('试穿结果与历史在本地打开 3D Live，退出后保留同一张试穿照', async ({ page, calls }) => {
  await page.addInitScript(() => {
    const profile = { height: '168', weight: '53.5', bust: '84', waist: '65', hips: '91' }
    localStorage.setItem('vf.preferences', JSON.stringify({ profile }))
  })
  await page.goto('/')
  await expect.poll(() => calls).toEqual([status])
  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  const photo = dialog.locator('.result img')
  await expect(photo).toBeVisible()
  await button(page, '原照').click()
  await expect(button(page, '3D Live')).toHaveCount(0)
  await expect(dialog.locator('.vf-live-switch')).toHaveCount(0)
  await button(page, 'AI 试穿').click()
  await openLive(page)
  await backToPhoto(page, photo, image)
  await button(page, '关闭').click()
  await button(page, '试穿记录').click()
  await dialog.locator('.looks button').click()
  await openLive(page)
  await backToPhoto(page, photo, image)
  await button(page, '返回').click()
  await expect(dialog.locator('.looks button')).toHaveCount(1)
  expect(calls).toEqual([status, status, inspect, edit])
})

async function blockWebGL(page: Page, fullScreenOnly: boolean) {
  await page.addInitScript(onlyFullScreen => {
    const proto = HTMLCanvasElement.prototype
    proto.getContext = new Proxy(proto.getContext, {
      apply(target, canvas, args) {
        const blocked = !onlyFullScreen || canvas.classList.contains('vf-live-canvas')
        if (blocked && /^(experimental-)?webgl2?$/.test(args[0])) return null
        return Reflect.apply(target, canvas, args)
      },
    })
  }, fullScreenOnly)
}

test('WebGL 不可用时保留原图并隐藏动效开关', async ({ page, calls }) => {
  await blockWebGL(page, false)
  await page.goto('/')
  await button(page, '查看示例').click()
  await expectPhotoControls(page)
  await expect(page.locator('.vf-live-switch')).toHaveCount(0)
  await expect(page.locator('.vf-inline-live[data-ready=true]')).toHaveCount(0)
  await expect(page.locator('img.example')).toHaveAttribute('src', '/images/tryon.jpg')
  expect(calls).toEqual([status])
})

test('内联动效可用但全屏 WebGL 创建失败时保留原图、提示并允许返回', async ({ page, calls }) => {
  await blockWebGL(page, true)
  await page.goto('/')
  await button(page, '查看示例').click()
  await expect(page.locator('.vf-inline-live[data-ready=true]')).toBeVisible({ timeout: 12_000 })
  await holdLiveSwitch(page, false)
  const live = page.locator('.vf-live')
  await expect(live.getByRole('alert')).toBeVisible()
  await expect(live.locator('img')).toBeVisible()
  await expect(live.locator('img')).toHaveAttribute('src', '/images/tryon.jpg')
  await backToPhoto(page, page.locator('img.example'), '/images/tryon.jpg')
  expect(calls).toEqual([status])
})

test('跟随手机采用相对倾斜角，关闭或系统返回时释放监听', async ({page, calls}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    // Stand in for the native WebView bridge, with no network or photo access.
    window.VFNative = {
      post(id) { window.vfReply(id,200,'{"ready":true}') },
      cancel(){}, save(){},
      startLiveTilt() { document.body.dataset.sensors='on';return true },
      stopLiveTilt() { document.body.dataset.sensors='off' },
    }
  })
  await page.goto('/')
  await button(page, '查看示例').click()
  const canvas=await openLive(page)
  const follow=button(page,'跟随手机')
  await expect(follow).toHaveAttribute('aria-pressed','false')
  const original=await frame(canvas)
  await follow.click()
  await expect(page.locator('body')).toHaveAttribute('data-sensors','on')
  await page.evaluate(()=>window.vfLiveTilt?.(1,-.3))
  await expect.poll(()=>changed(canvas,original)).toBeGreaterThan(.01)
  await follow.click()
  await expect(page.locator('body')).toHaveAttribute('data-sensors','off')
  await expect.poll(()=>changed(canvas,original)).toBeLessThan(.003)
  await follow.click()
  await expect(page.locator('body')).toHaveAttribute('data-sensors','on')
  expect(await page.evaluate(()=>window.vfBack?.())).toBe(true)
  await expect(page.locator('body')).toHaveAttribute('data-sensors','off')
  expect(await page.evaluate(()=>typeof window.vfLiveTilt)).toBe('undefined')
  await expect(page.locator('img.example')).toBeVisible()
  expect(calls).toEqual([])
})

test('新成图和历史记录打开即播放 3D Live，关闭动效、对比、放大和全屏时释放内联画布', async ({ page, calls }) => {
  test.setTimeout(60_000)
  // Capture at fixed points in the short, one-shot animation. Software WebGL
  // under load can take longer than a whole cycle to deliver the first shot.
  const now = new Date('2026-12-14T00:00:00Z')
  await page.clock.install({time:now})
  await page.clock.pauseAt(new Date(now.getTime()+1000))
  await page.addInitScript(() => {
    const profile = { height: '168', weight: '53.5', bust: '84', waist: '65', hips: '91' }
    localStorage.setItem('vf.preferences', JSON.stringify({ profile }))
  })
  await page.goto('/')
  await expect.poll(() => calls).toEqual([status])
  await button(page, '生成试穿图').click()
  const photo = page.locator('.vf-result .result img')
  const inline = page.locator('.vf-result canvas.vf-inline-live')
  const off = button(page, '关闭动态效果')
  const ready = () => expect(inline).toHaveAttribute('data-ready', 'true', { timeout: 12_000 })
  async function expectAutoplay() {
    await ready()
    await expect(inline).toBeVisible()
    await expectPhotoControls(page)
    await expect(page.locator('canvas.vf-live-canvas')).toHaveCount(0)
    expect((await photo.getAttribute('src')) === image).toBe(true)
    await expect(inline).toHaveAttribute('data-playing','true')
    await page.clock.runFor(32)
    const first = await frame(inline)
    await page.clock.fastForward(960)
    expect(await changed(inline, first)).toBeGreaterThan(.01)
    await page.clock.fastForward(2700)
    await expect(inline).toHaveAttribute('data-playing','false')
    expect(await changed(inline,first)).toBeLessThan(.003)
  }

  await expectAutoplay()
  await expect(off).toBeVisible()
  const area = (await inline.boundingBox())!
  const toggle = (await off.boundingBox())!
  expect(toggle.x + toggle.width / 2).toBeLessThan(area.x + area.width / 2)
  expect(toggle.y + toggle.height / 2).toBeLessThan(area.y + area.height / 2)
  await off.click()
  await expect(inline).toHaveCount(0)
  await expect(photo).toBeVisible()
  expect((await photo.getAttribute('src')) === image).toBe(true)
  await button(page, '开启动效').click()
  await ready()
  await expect(off).toBeVisible()

  await button(page, '原照').click()
  await expect(inline).toHaveCount(0)
  await expect(photo).toHaveAttribute('src', '/images/selfie.webp')
  await button(page, 'AI 试穿').click()
  await ready()
  const zoom = button(page, '放大图片')
  const box = (await zoom.boundingBox())!
  await zoom.click({ position: { x: box.width - 60, y: box.height - 32 } })
  await expect(inline).toHaveCount(0)
  await expect(button(page, '缩小图片')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '缩小图片').click()
  await ready()

  await openLive(page, true)
  await expect(inline).toHaveCount(0)
  await backToPhoto(page, photo, image)
  await button(page, '关闭').click()
  await expect(inline).toHaveCount(0)
  await button(page, '试穿记录').click()
  await page.getByRole('dialog').locator('.looks button').click()
  await expectAutoplay()
  expect(calls).toEqual([status, status, inspect, edit])
})

test('长按全屏、3D 预览和内联动效复用同一个本机推理任务，切换照片重新估算', async ({page,calls}) => {
  await page.addInitScript(() => {
    let count=0
    window.VFNative = {
      post(id) { window.vfReply(id,200,'{"ready":true}') }, cancel(){}, save(){},
      async depth(id, jpeg) {
        document.body.dataset.inferences=String(++count)
        const image=new Image()
        image.src=jpeg
        await image.decode()
        const w=image.naturalWidth,h=image.naturalHeight
        document.body.dataset.modelInput=w+'x'+h
        const values=Array.from({length:w},(_,x)=>String.fromCharCode(Math.round(255*(1-Math.abs(2*x/w-1)))))
        window.vfReply(id,200,btoa(values.join('').repeat(h)))
      },
    }
  })
  await page.goto('/')
  await button(page,'查看示例').click()
  const body=page.locator('body')
  await expect(body).toHaveAttribute('data-inferences','1')
  const canvas=await openLive(page)
  await expect(body).toHaveAttribute('data-model-input','252x336')
  await expect(canvas).toHaveAttribute('data-depth','native')
  await button(page,'返回照片').click()
  await button(page,'3D 预览').click()
  await expect(page.locator('.vf-volume-canvas')).toHaveAttribute('data-depth','native')
  await expect(body).toHaveAttribute('data-inferences','1')
  await button(page,'返回照片').click()
  await page.getByRole('dialog').getByRole('button',{name:'单手叉腰'}).click()
  await expect(body).toHaveAttribute('data-inferences','2')
  await expect(page.locator('.vf-inline-live')).toHaveAttribute('data-depth','native',{timeout:12000})
  expect(calls).toEqual([])
})
