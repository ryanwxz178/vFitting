import { expect, test as base, type Page, type Request, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Inspection } from '../src/generate'

const measurements = { 身高: '168', 体重: '53.5', 胸围: '84', 腰围: '65', 臀围: '91' }
const statusPath = '/v1/status'
const inspectPath = '/model/mobile/chat/completions'
const editPath = '/v1/try-on'
const output = readFileSync('docs/screens/home.jpg')
const image = 'data:image/jpeg;base64,' + output.toString('base64')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const album = (page: Page) => page.getByRole('dialog').locator('input[type=file]:not([capture])')
const paths = (calls: Request[]) => calls.map(req => new URL(req.url()).pathname)
const bodyFor = (calls: Request[], path: string) => calls.find(req => new URL(req.url()).pathname === path)!.postDataJSON()

type API = { ready: boolean; inspection: Inspection; calls: Request[] }

const test = base.extend<{ api: API }>({
  api: async ({ context, baseURL, page }, use) => {
    const api: API = { ready: true, inspection: { kind: 'top', framing: 'upper', issue: null }, calls: [] }
    const origin = new URL(baseURL!).origin
    page.on('request', req => { if (req.method() === 'POST') api.calls.push(req) })
    // Only same-origin static GETs are allowed through. Never reach a live proxy or image editor.
    await context.route(/^https?:/, route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) return route.abort()
      if (req.method() === 'POST') {
        switch (url.pathname) {
          case statusPath: return route.fulfill({ json: { ready: api.ready } })
          case inspectPath: return route.fulfill({ json: { text: JSON.stringify(api.inspection) } })
          case editPath: return route.fulfill({ json: { image } })
        }
      }
      if (req.method() !== 'GET' || /^\/(v1|model)\//.test(url.pathname)) return route.abort()
      return route.continue()
    })
    await use(api)
  },
})

test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page, api }) => {
  await page.goto('/')
  await expect(button(page, '生成试穿图')).toBeVisible()
  await expect.poll(() => paths(api.calls)).toEqual([statusPath])
  expect(api.calls[0].postDataJSON()).toEqual({})
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

async function fillProfile(page: Page) {
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toContainText(/API Key|密钥|模型设置|Gemini|Seedream/i)
  await expect(dialog.locator('input')).toHaveCount(5)
  for (const [label, value] of Object.entries(measurements)) {
    await dialog.getByLabel(label, { exact: true }).fill(value)
  }
  await button(page, '保存设置').click()
  await expect(dialog).toHaveCount(0)
}

async function uploadPhotos(page: Page) {
  const dialog = page.getByRole('dialog')
  for (const [label, file] of [['上传自拍', 'selfie'], ['上传服装', 'garment']]) {
    await button(page, label).click()
    await expect(dialog.locator('input[capture]')).toHaveAttribute('capture', file === 'selfie' ? 'user' : 'environment')
    await album(page).setInputFiles('public/images/' + file + '.webp')
    await button(page, '使用照片').click()
    await expect(dialog).toHaveCount(0)
  }
}

async function prepare(page: Page) {
  await button(page, '设置').click()
  await fillProfile(page)
  await uploadPhotos(page)
}

async function chooseFromLibrary(page: Page, name: string) {
  await button(page, '全部姿势').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('搜索姿势').fill(name)
  await dialog.getByRole('button', { name, exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
}

async function start(page: Page) {
  await button(page, '生成试穿图').click()
  await button(page, '确认生成').click()
}

// Resizing and JPEG compression can change the bytes. Compare decoded thumbnails
// so the test still catches a swapped source or a default replacing an upload.
async function expectSamePhoto(page: Page, actual: string, expected: string) {
  if (actual === expected) return
  const difference = await page.evaluate(async ([a, b]) => {
    async function thumbnail(src: string) {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 20
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, 20, 20)
      return ctx.getImageData(0, 0, 20, 20).data
    }
    const [left, right] = await Promise.all([thumbnail(a), thumbnail(b)])
    return left.reduce((sum, byte, i) => sum + Math.abs(byte - right[i]), 0) / left.length
  }, [actual, expected])
  expect(difference).toBeLessThan(8)
}

async function retry(page: Page) {
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await expect(page.getByRole('dialog')).not.toContainText(/API Key|密钥|模型设置|Gemini|Seedream/i)
  await button(page, '重新试穿').click()
  await button(page, '确认生成').click()
  await expect(button(page, '保存图片')).toBeVisible()
}

test('从旧版升级时保留五项身材数据并移除旧模型配置', async ({ page }) => {
  const profile = { height: '168', weight: '53.5', bust: '84', waist: '65', hips: '91' }
  await page.evaluate(profile => {
    localStorage.setItem('vf.preferences', JSON.stringify({ profile, provider: 'seedream', model: 'legacy' }))
    sessionStorage.setItem('vf.key', JSON.stringify({ provider: 'seedream', key: 'test-only' }))
  }, profile)
  await page.reload()
  await button(page, '设置').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('input')).toHaveCount(5)
  for (const [label, value] of Object.entries(measurements)) {
    await expect(dialog.getByLabel(label, { exact: true })).toHaveValue(value)
  }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vf.preferences')!))).toEqual({ profile })
  expect(await page.evaluate(() => sessionStorage.getItem('vf.key'))).toBeNull()
})

test('即便有默认示例，身材信息缺失或越界时也无法保存或生成', async ({ page, api }) => {
  await expect(page.locator('.material .selection-tip')).toContainText('默认示例')
  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toContainText(/API Key|密钥|模型/i)
  for (const [label, value] of Object.entries(measurements)) {
    await button(page, '保存设置').click()
    await expect(dialog.getByRole('alert')).toContainText('请填写' + label)
    const field = dialog.getByLabel(label, { exact: true })
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await field.fill(value)
  }
  await dialog.getByLabel('体重', { exact: true }).fill('0')
  await button(page, '保存设置').click()
  await expect(dialog.getByRole('alert')).toContainText('体重需为')
  expect(await page.evaluate(() => localStorage.getItem('vf.preferences'))).toBeNull()
  expect(paths(api.calls)).toEqual([statusPath])
})

for (const [scenario, uploaded, pose] of [
  ['未上传时用两张默认图直接生成原姿势', null, '原姿势'],
  ['未上传时用两张默认图直接生成所选姿势', null, '回眸'],
  ['只上传自拍时确认后补默认服装', 'selfie', '回眸'],
  ['只上传服装时确认后补默认自拍', 'garment', '原姿势'],
] as const) {
  test(scenario + '，对比和历史标明示例', async ({ page, api }) => {
    const dialog = page.getByRole('dialog')
    const sources = { selfie: '/images/selfie.webp', garment: '/images/garment.webp' }
    await expect(page.locator('.material .selection-tip')).toContainText('默认示例')
    if (uploaded) {
      await button(page, uploaded === 'selfie' ? '上传自拍' : '上传服装').click()
      await album(page).setInputFiles('public/images/tryon-pose.jpg')
      await button(page, '使用照片').click()
      sources[uploaded] = (await page.locator('.photos .supplied').getAttribute('src'))!
    }
    if (pose === '回眸') await chooseFromLibrary(page, pose)
    await expect(button(page, pose)).toHaveAttribute('aria-pressed', 'true')

    // A missing profile must intercept both the direct and confirmation paths.
    await button(page, '生成试穿图').click()
    await expect(dialog.getByLabel('身高', { exact: true })).toBeVisible()
    await fillProfile(page)
    expect(paths(api.calls)).toEqual([statusPath])
    await button(page, '生成试穿图').click()
    if (uploaded) {
      await expect(dialog).toContainText('默认示例')
      await expect(button(page, '确认生成')).toBeVisible()
      expect(paths(api.calls)).toEqual([statusPath])
      await button(page, '确认生成').click()
    }
    await expect(button(page, '保存图片')).toBeVisible()
    await expect(dialog).toContainText('示例')
    expect(paths(api.calls)).toEqual([statusPath, statusPath, inspectPath, editPath])
    const { content } = bodyFor(api.calls, inspectPath).messages[0]
    const edit = bodyFor(api.calls, editPath)
    expect(content[0].text).toContain(pose)
    expect(edit.poseId).toBe(pose === '原姿势' ? 'original' : 'full_single_P017')
    if (pose === '原姿势') expect(edit).not.toHaveProperty('poseImage')
    else expect(edit.poseImage).toMatch(/^data:image\/jpeg;base64,/)
    const result = dialog.locator('.result img')
    for (const [slot, index, tab] of [['selfie', 1, '原照'], ['garment', 2, '商品图']] as const) {
      const preview = content[index].image_url.url
      expect(preview).toMatch(/^data:image\/jpeg;base64,/)
      expect(edit[slot]).toMatch(/^data:image\/jpeg;base64,/)
      await expectSamePhoto(page, preview, sources[slot])
      await expectSamePhoto(page, edit[slot], sources[slot])
      if (slot === uploaded) expect(edit[slot] === sources[slot]).toBe(true)
      await button(page, tab).click()
      await expectSamePhoto(page, (await result.getAttribute('src'))!, sources[slot])
    }
    await button(page, 'AI 试穿').click()
    expect((await result.getAttribute('src')) === image).toBe(true)
    await button(page, '关闭').click()
    await expect(page.locator('.photos .supplied')).toHaveCount(uploaded ? 1 : 0)
    for (const slot of ['selfie', 'garment'] as const) {
      const tile = page.locator('.photos .' + slot + ' img')
      expect((await tile.getAttribute('src')) === sources[slot]).toBe(true)
    }
    await page.reload()
    await button(page, '试穿记录').click()
    await expect(dialog.locator('.looks button')).toHaveCount(1)
    await expect(dialog.locator('.looks button')).toContainText('示例')
    await expect(dialog.locator('.looks button')).toContainText(pose)
    await dialog.locator('.looks button').click()
    await expect(dialog).toContainText('示例')
    await expect(button(page, '原照')).toHaveCount(0)
    await expect(button(page, '商品图')).toHaveCount(0)
    expect((await result.getAttribute('src')) === image).toBe(true)
  })
}

test('损坏的自拍文件可在原弹窗内重新选择', async ({ page }) => {
  await button(page, '上传自拍').click()
  await album(page).setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无法读取图片')
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('上传、选姿势、确认、对比、下载和重新打开本机记录', async ({ page, api, baseURL }) => {
  await button(page, '生成试穿图').click()
  await fillProfile(page)
  await page.reload()
  await uploadPhotos(page)
  await chooseFromLibrary(page, '回眸')
  const photos = await page.locator('.photos .supplied').evaluateAll(nodes => nodes.map(img => img.getAttribute('src')!))
  expect(photos).toHaveLength(2)
  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  await expect(button(page, '确认生成')).toBeVisible()
  await expect(dialog).not.toContainText(/API Key|密钥|模型设置|Gemini|Seedream/i)
  await expect(dialog).not.toContainText('默认示例')
  expect(paths(api.calls)).toEqual([statusPath, statusPath])
  await button(page, '确认生成').click()
  await expect(button(page, '保存图片')).toBeVisible()
  expect(paths(api.calls)).toEqual([statusPath, statusPath, statusPath, inspectPath, editPath])
  for (const req of api.calls) {
    expect(new URL(req.url()).origin).toBe(new URL(baseURL!).origin)
    expect(req.headers()).not.toHaveProperty('authorization')
    if (new URL(req.url()).pathname === statusPath) expect(req.postDataJSON()).toEqual({})
  }

  const analysis = bodyFor(api.calls, inspectPath)
  expect(analysis.model).toBe('deepseek-flash')
  expect(analysis.stream).toBe(false)
  expect(analysis.deviceId).toMatch(/^[a-f0-9]{64}$/)
  expect(analysis.messages[0].role).toBe('user')
  const { content } = analysis.messages[0]
  expect(content).toHaveLength(3)
  expect(content[0].type).toBe('text')
  expect(content[0].text).toContain('回眸')
  const text = JSON.stringify(analysis, (k, v) => ['deviceId', 'url'].includes(k) ? undefined : v)
  expect(text).not.toMatch(/身高|体重|胸围|腰围|臀围|(?<![\d.])(168|53\.5|84|65|91)(?![\d.])/)
  const refs = [content[1], content[2]].map(item => {
    expect(item.type).toBe('image_url')
    expect(item.image_url.url).toMatch(/^data:image\/jpeg;base64,\/9j\//)
    return item.image_url.url
  })
  expect(new Set(refs).size).toBe(2)
  const maxDimensions = await page.evaluate(async (urls: string[]) => Promise.all(urls.map(async url => {
    const img = new Image()
    img.src = url
    await img.decode()
    return Math.max(img.naturalWidth, img.naturalHeight)
  })), refs)
  expect(Math.max(...maxDimensions)).toBeLessThanOrEqual(768)

  const edit = bodyFor(api.calls, editPath)
  expect(Object.keys(edit).sort()).toEqual(['framing', 'garment', 'kind', 'poseId', 'poseImage', 'selfie', 'shape'])
  expect(edit.poseId).toBe('full_single_P017')
  expect(edit.poseImage).toMatch(/^data:image\/(jpeg|png|webp);base64,/)
  expect(edit.kind).toBe('top')
  expect(edit.framing).toBe('upper')
  expect(edit.shape).toEqual({ build: 'light', waist: 'defined', balance: 'lower' })
  expect(edit.selfie === photos[0] && edit.garment === photos[1]).toBe(true)

  const result = dialog.locator('.result img')
  for (const [tab, src] of [['AI 试穿', image], ['原照', photos[0]], ['商品图', photos[1]], ['AI 试穿', image]]) {
    await button(page, tab).click()
    await expect(button(page, tab)).toHaveAttribute('aria-pressed', 'true')
    expect((await result.getAttribute('src')) === src).toBe(true)
  }
  await button(page, '放大图片').click()
  await button(page, '缩小图片').click()
  const downloading = page.waitForEvent('download')
  await button(page, '保存图片').click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.jpe?g$/)
  expect(readFileSync(await download.path()).equals(output)).toBe(true)
  await button(page, '换件衣服').click()
  await expect(album(page)).toHaveCount(1)
  await button(page, '关闭').click()
  await expect(button(page, '更换自拍')).toBeVisible()
  await page.reload()
  await button(page, '试穿记录').click()
  await expect(dialog.locator('.looks img')).toHaveCount(1)
  await expect(dialog).toContainText('回眸')
  await expect(dialog.locator('.looks button')).not.toContainText('示例')
  expect((await dialog.locator('.looks img').getAttribute('src')) === image).toBe(true)
  await dialog.locator('.looks button').click()
  await expect(button(page, '保存图片')).toBeVisible()
  await expect(button(page, '原照')).toHaveCount(0)
  await expect(button(page, '商品图')).toHaveCount(0)
  expect((await result.getAttribute('src')) === image).toBe(true)
})

test('手动刷新连接只发送空的状态请求', async ({ page, api }) => {
  api.ready = false
  await page.reload()
  await expect.poll(() => paths(api.calls)).toEqual([statusPath, statusPath])
  api.ready = true
  await page.getByRole('button', { name: /刷新|重新连接|重试|重新检测/ }).first().click()
  await expect.poll(() => paths(api.calls)).toEqual([statusPath, statusPath, statusPath])
  for (const request of api.calls) expect(request.postDataJSON()).toEqual({})
})

test('编辑服务断开时不发照片，恢复后可以重试', async ({ page, api }) => {
  await prepare(page)
  api.ready = false
  await start(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  expect(paths(api.calls)).toEqual([statusPath, statusPath])
  api.ready = true
  await retry(page)
  const body = bodyFor(api.calls, editPath)
  expect(body.poseId).toBe('original')
  expect(body).not.toHaveProperty('poseImage')
})

test('自拍明显多人时停止，编辑服务没有收到图片', async ({ page, api }) => {
  api.inspection.issue = 'multiple'
  await prepare(page)
  await start(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  expect(paths(api.calls)).toEqual([statusPath, statusPath, inspectPath])
  await expect(button(page, '继续生成')).toHaveCount(0)
})

test('清晰脸部近照可更换，半身照试下装需再次确认', async ({ page, api }) => {
  await prepare(page)
  api.inspection.framing = 'face'
  await start(page)
  await expect(button(page, '继续生成')).toBeVisible()
  expect(paths(api.calls)).not.toContain(editPath)
  await page.getByRole('dialog').getByRole('button', {name:'更换自拍', exact:true}).click()
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  api.inspection = { kind: 'pants', framing: 'upper', issue: null }
  await start(page)
  await expect(button(page, '继续生成')).toBeVisible()
  expect(paths(api.calls)).not.toContain(editPath)
  await button(page, '继续生成').click()
  await expect(button(page, '保存图片')).toBeVisible()
  expect(bodyFor(api.calls, editPath).kind).toBe('pants')
  expect(paths(api.calls).filter(path => path === editPath)).toHaveLength(1)
})

test('浏览器取消会中止编辑，超时可重试', async ({ page, api }) => {
  const edits: Route[] = []
  await page.route('**' + editPath, route => {
    edits.push(route)
    if (edits.length === 1) return // Hold until the user cancels.
    if (edits.length === 2) return route.fulfill({ status: 504, json: { error: 'unavailable' } })
    return route.fulfill({ json: { image } })
  })
  await prepare(page)
  await start(page)
  await expect.poll(() => edits.length).toBe(1)
  const progress = page.getByRole('dialog')
  await expect(progress.getByRole('status')).toContainText('秒')
  await expect(progress.getByRole('button', { name: '取消生成' })).toBeEnabled()
  const aborted = page.waitForEvent('requestfailed', req => new URL(req.url()).pathname === editPath)
  await button(page, '取消生成').click()
  await aborted
  await edits[0].abort()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await start(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('超时')
  await retry(page)
  expect(edits).toHaveLength(3)
  const inspections = api.calls.filter(req => new URL(req.url()).pathname === inspectPath)
  expect(new Set(inspections.map(req => req.postDataJSON().deviceId)).size).toBe(1)
})

test('本机识别半身和全身，切换照片保留手选姿势，移除后恢复初始排序', async ({ page, api }) => {
  test.setTimeout(45_000)
  // Use actual uploads and the on-device classifier. The remote inspection fixture
  // has no role in choosing suggestions, and no photos may leave the device here.
  const strip = page.locator('.strip')
  const poses = strip.locator('.pose')
  await expect(poses.nth(1)).toBeVisible()
  const originalOrder = await poses.evaluateAll(items => items.map(item => item.getAttribute('aria-label')))
  const originalPriority = await strip.getAttribute('data-priority')
  expect(originalOrder[0]).toBe('原姿势')

  async function usePhoto(action: string, file: string, frame: 'upper' | 'full') {
    await button(page, action).click()
    await album(page).setInputFiles('public/images/' + file)
    await button(page, '使用照片').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(strip).toHaveAttribute('data-priority', frame, { timeout: 15_000 })
    await expect(poses.first()).toHaveAttribute('aria-label', '原姿势')
    const suggestions = strip.locator('.pose:not([aria-label="原姿势"]):not([aria-pressed=true])')
    await expect.poll(() => suggestions.evaluateAll(items => [...new Set(items.map(item => item.getAttribute('data-frame')))]))
      .toEqual([frame])
  }

  async function checkLibrary(first: 'upper' | 'full') {
    await button(page, '全部姿势').click()
    const dialog = page.getByRole('dialog')
    const items = dialog.locator('.pose:not([aria-label="原姿势"])')
    await expect(items).toHaveCount(98)
    const upper = Array(25).fill('upper'), full = Array(73).fill('full')
    expect(await items.evaluateAll(list => list.map(item => item.getAttribute('data-frame'))))
      .toEqual(first === 'upper' ? [...upper, ...full] : [...full, ...upper])
    await dialog.getByRole('button', { name: '关闭' }).click()
  }

  await usePhoto('上传自拍', 'selfie.webp', 'upper')
  await expect(button(page, '原姿势')).toHaveAttribute('aria-pressed', 'true')
  await checkLibrary('upper')
  await button(page, '半身优先，切换排序').click()
  await expect(poses.nth(1)).toHaveAttribute('data-frame', 'full')
  await checkLibrary('full')
  await button(page, '全身优先，切换排序').click()
  await chooseFromLibrary(page, '胸前双手比心')

  await usePhoto('更换自拍', 'tryon-pose.jpg', 'full')
  await expect(strip.locator('.pose[aria-pressed=true]')).toHaveCount(1)
  await expect(button(page, '胸前双手比心')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '胸前双手比心')).toHaveAttribute('data-frame', 'upper')
  await checkLibrary('full')

  await button(page, '原姿势').click()
  await expect(poses.nth(1)).toHaveAttribute('data-frame', 'full')
  await button(page, '移除自拍').click()
  await expect(button(page, '上传自拍')).toBeVisible()
  await expect.poll(() => strip.getAttribute('data-priority')).toBe(originalPriority)
  await expect.poll(() => poses.evaluateAll(items => items.map(item => item.getAttribute('aria-label')))).toEqual(originalOrder)
  await expect(button(page, '原姿势')).toHaveAttribute('aria-pressed', 'true')
  expect(paths(api.calls)).toEqual([statusPath])
})

test('本地识别不可用时可手动排序，换衣服不重置，移除自拍后清除优先级', async ({ page, context, api }) => {
  await context.route('**/models/pose_landmarker_lite.task', route => route.abort())
  const strip = page.locator('.strip')
  await button(page, '上传自拍').click()
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  await button(page, '默认排序，切换排序').click()
  await expect(strip).toHaveAttribute('data-priority', 'upper')
  await button(page, '上传服装').click()
  await album(page).setInputFiles('public/images/garment.webp')
  await button(page, '使用照片').click()
  await expect(strip).toHaveAttribute('data-priority', 'upper')
  await button(page, '移除自拍').click()
  await expect(strip).not.toHaveAttribute('data-priority', /.+/)
  await expect(page.locator('.pose-order')).toHaveCount(0)
  expect(paths(api.calls)).toEqual([statusPath])
})

test('识别中移除自拍，不让迟到的结果改变姿势列表', async ({ page, context, api }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const started = page.waitForRequest('**/models/pose_landmarker_lite.task')
  await context.route('**/models/pose_landmarker_lite.task', async route => {
    await held
    await route.continue()
  })
  try {
    await button(page, '上传自拍').click()
    await album(page).setInputFiles('public/images/selfie.webp')
    await button(page, '使用照片').click()
    await started
    await expect(page.locator('.pose-order')).toHaveText('识别取景中…')
    await button(page, '移除自拍').click()
  } finally {
    release()
  }
  await expect(page.locator('.pose-order')).toHaveCount(0)
  await expect(page.locator('.strip')).not.toHaveAttribute('data-priority', /.+/)
  await expect(page.locator('.strip .pose').nth(1)).toHaveAttribute('data-frame', 'full')
  expect(paths(api.calls)).toEqual([statusPath])
})

test('完整姿势库可分类、搜索，并能把非常用姿势带回首页', async ({ page }) => {
  await expect(button(page, '原姿势')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '全部姿势').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.pose:not([aria-label="原姿势"])')).toHaveCount(98)
  const categoriesFit = await dialog.locator('.categories button').evaluateAll(items =>
    items.every(item => item.scrollWidth <= item.clientWidth))
  expect(categoriesFit).toBe(true)
  await dialog.getByRole('button', { name: '站姿', exact: true }).click()
  await expect(dialog.locator('.pose:not([aria-label="原姿势"])')).toHaveCount(14)
  await dialog.getByLabel('搜索姿势').fill('比心')
  await expect(dialog.getByText('此分类下没有匹配的姿势')).toBeVisible()
  await dialog.getByRole('button', { name: '全部', exact: true }).click()
  await button(page, '胸前双手比心').click()
  await expect(button(page, '胸前双手比心')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '胸前双手比心').locator('img')).toHaveJSProperty('complete', true)
  await button(page, '原姿势').click()
  await expect(button(page, '原姿势')).toHaveAttribute('aria-pressed', 'true')
})

test('商品截图可裁剪并移除，确认前不会发送照片', async ({ page, api }) => {
  await button(page, '设置').click()
  await fillProfile(page)
  await button(page, '上传自拍').click()
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  await button(page, '上传服装').click()
  await album(page).setInputFiles('public/images/garment.webp')
  const box = page.locator('.crop-area')
  await expect(box).toBeVisible()
  const bounds = (await box.boundingBox())!
  await page.mouse.move(bounds.x + 8, bounds.y + 8)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 8, bounds.y + bounds.height * 0.3)
  await page.mouse.up()
  expect((await box.boundingBox())!.height).toBeLessThan(0.8 * bounds.height)
  await button(page, '使用照片').click()
  await expect.poll(() => page.locator('.garment img').evaluate((el: HTMLImageElement) => el.naturalHeight / el.naturalWidth)).toBeLessThan(1)
  await button(page, '生成试穿图').click()
  await expect(button(page, '确认生成')).toBeVisible()
  await button(page, '关闭').click()
  await button(page, '移除服装').click()
  await expect(button(page, '上传服装')).toBeVisible()
  expect(paths(api.calls)).toEqual([statusPath])
})

test('Android 模拟接口支持取消、重试、分段返回、保存至相册及删除记录', async ({ page }) => {
  await page.addInitScript(({ image, statusPath, inspectPath, editPath }) => {
    const local = 'https://127.0.0.1:43991'
    let attempt = 0
    let active = ''
    window.VFNative = {
      post(id, url, headers, body) {
        const request = JSON.parse(body)
        if (Object.keys(JSON.parse(headers)).some(h => /authorization|key/i.test(h))) return window.vfReply(id, 400, '')
        if (url === local + statusPath && body === '{}') return window.vfReply(id, 200, '{"ready":true}')
        if (url === 'https://pax.azeapi.cn' + inspectPath && request.model === 'deepseek-flash'
          && request.stream === false && /^[a-f0-9]{64}$/.test(request.deviceId) && request.messages[0].content.length === 3) {
          const text = JSON.stringify({ kind: 'top', framing: 'upper', issue: null })
          return window.vfReply(id, 200, JSON.stringify({ text }))
        }
        if (url !== local + editPath || request.poseId !== 'original' || request.poseImage || request.profile
          || !request.shape || !request.selfie || !request.garment) return window.vfReply(id, 400, '')
        document.body.dataset.attempt = String(++attempt)
        active = id
        if (attempt === 1) return
        if (attempt === 2) return window.vfReply(id, 503, '{}')
        const data = JSON.stringify({ image })
        window.vfReply(id, 200, data.slice(0, 40_000), true)
        window.vfReply(id, 200, data.slice(40_000, 100_000), true)
        window.vfReply(id, 200, data.slice(100_000), false)
      },
      cancel(id) {
        if (id === active) document.body.dataset.cancel = id
        window.vfReply(id, 0, '已取消')
      },
      save(id, data) {
        window.vfReply(id, data === image ? 200 : 0, '')
      },
    }
  }, { image, statusPath, inspectPath, editPath })
  await page.reload()
  await prepare(page)
  await start(page)
  await expect(page.locator('body')).toHaveAttribute('data-attempt', '1')
  await button(page, '取消生成').click()
  await expect(page.locator('body')).toHaveAttribute('data-cancel', /.+/)
  await start(page)
  await retry(page)
  await expect(page.locator('body')).toHaveAttribute('data-attempt', '3')
  await button(page, '保存图片').click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('已保存到相册')
  await button(page, '删除').click()
  await button(page, '确认删除').click()
  await expect(page.getByText('还没有试穿记录')).toBeVisible()
  expect(await page.evaluate(() => window.vfBack?.())).toBe(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, '设置').click()
  await button(page, '清除设置').click()
  await button(page, '确认清除').click()
  await page.reload()
  await button(page, '生成试穿图').click()
  await expect(page.getByLabel('身高', { exact: true })).toHaveValue('')
})
