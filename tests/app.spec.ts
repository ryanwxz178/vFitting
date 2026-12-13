import { expect, test, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'

const measurements = { 身高: '168', 体重: '53.5', 胸围: '84', 腰围: '65', 臀围: '91' }
const path = '/model/mobile/chat/completions'
const endpoint = 'https://pax.azeapi.cn' + path
const analysis = { text: JSON.stringify({
  head: [255, 8, 750, 472], face: [320, 105, 680, 452], kind: 'top',
  torso: [220, 145, 770, 655], sleeve: 'long', color: '#c42c30', skin: '#dfab91', bottom: '#65819d',
}) }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const album = (page: Page) => page.getByRole('dialog').locator('input[type=file]:not([capture])')

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context, baseURL, page }) => {
  // All photo analysis replies are mocked locally, including network failures.
  const origin = new URL(baseURL!).origin
  await context.route(url => /^https?:$/.test(url.protocol), route => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() !== 'GET' || url.origin !== origin || url.pathname === path) return route.abort()
    return route.continue()
  })
  await page.goto('/')
  await expect(button(page, '生成试穿图')).toBeVisible()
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
  await button(page, '回眸').click()
}

async function start(page: Page) {
  await button(page, '生成试穿图').click()
  await button(page, '确认生成').click()
}

async function retry(page: Page) {
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('dialog')).not.toContainText(/API Key|密钥|模型设置|Gemini|Seedream/i)
  await button(page, '重新试穿').click()
  await button(page, '确认生成').click()
  await expect(button(page, '保存图片')).toBeVisible()
}

// The analysis response has no output image. Inspect the final JPEG rendered on-device.
async function inspectResult(page: Page, inputs: string[]) {
  const image = page.getByRole('dialog').locator('.result img')
  const result = (await image.getAttribute('src'))!
  expect(result).toMatch(/^data:image\/jpeg;base64,\/9j\//)
  expect(inputs.includes(result)).toBe(false)
  const redFraction = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let red = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.hypot(data[i] - 196, data[i + 1] - 44, data[i + 2] - 48) < 85) red++
    }
    return red * 4 / data.length
  })
  expect(redFraction).toBeGreaterThan(0.01)
  return result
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

test('身材信息缺失或越界时无法保存，也不会发起生成', async ({ page }) => {
  const attempts: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST') attempts.push(request.url())
  })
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
  expect(attempts).toEqual([])
})

test('损坏的自拍文件可在原弹窗内重新选择', async ({ page }) => {
  await button(page, '上传自拍').click()
  await album(page).setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('invalid') })
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无法读取图片')
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('上传、选择姿势、确认生成、下载和重新打开本机试穿记录', async ({ page, baseURL }) => {
  const requests: Route[] = []
  await page.route('**' + path, async route => {
    requests.push(route)
    await route.fulfill({ json: analysis })
  })

  await button(page, '生成试穿图').click()
  await fillProfile(page)
  await page.reload()
  await uploadPhotos(page)
  const photos = await page.locator('.photos .supplied').evaluateAll(nodes => nodes.map(img => img.getAttribute('src')!))
  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  await expect(button(page, '确认生成')).toBeVisible()
  await expect(dialog).not.toContainText(/API Key|密钥|模型设置|Gemini|Seedream/i)
  expect(requests).toHaveLength(0)
  await button(page, '确认生成').click()
  await expect(dialog).toContainText('试穿效果')
  await expect(button(page, '保存图片')).toBeVisible()
  expect(requests).toHaveLength(1)
  const req = requests[0].request()
  expect(req.url()).toBe(new URL(path, baseURL).href)
  expect(req.method()).toBe('POST')
  expect(req.headers()).not.toHaveProperty('authorization')
  const { model, stream, deviceId, messages } = req.postDataJSON()
  expect(model).toBe('deepseek-flash')
  expect(stream).toBe(false)
  expect(deviceId).toMatch(/^[a-f0-9]{64}$/)
  expect(messages[0].role).toBe('user')
  const { content } = messages[0]
  expect(content).toHaveLength(3)
  expect(content[0].type).toBe('text')
  expect(content[0].text).toContain('回眸')
  // The five measurements are used only by the local renderer.
  const payload = JSON.stringify(req.postDataJSON(), (k, v) => ['deviceId', 'url'].includes(k) ? undefined : v)
  expect(payload).not.toMatch(/身高|体重|胸围|腰围|臀围|(?<![\d.])(168|53\.5|84|65|91)(?![\d.])/)
  const refs = [content[1], content[2]].map(item => {
    expect(item.type).toBe('image_url')
    expect(item.image_url.url).toMatch(/^data:image\/jpeg;base64,\/9j\//)
    return item.image_url.url
  })
  expect(new Set(refs).size).toBe(2)
  const result = await inspectResult(page, [...photos, ...refs])

  const downloading = page.waitForEvent('download')
  await button(page, '保存图片').click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.jpe?g$/)
  expect(readFileSync(await download.path()).equals(Buffer.from(result.split(',')[1], 'base64'))).toBe(true)
  await button(page, '关闭').click()
  await page.reload()
  await button(page, '试穿记录').click()
  await expect(dialog.locator('img[src^="data:image/jpeg"]')).toHaveCount(1)
  await expect(dialog).toContainText('回眸')
  expect((await dialog.locator('.looks img').getAttribute('src')) === result).toBe(true)
})

test('浏览器取消会中止上传，服务报错后可重试', async ({ page }) => {
  const requests: Route[] = []
  await page.route('**' + path, async route => {
    requests.push(route)
    if (requests.length === 1) return // Hold until the user cancels.
    if (requests.length === 2) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
    return route.fulfill({ json: analysis })
  })

  await button(page, '设置').click()
  await fillProfile(page)
  await uploadPhotos(page)
  await start(page)
  await expect.poll(() => requests.length).toBe(1)
  const aborted = page.waitForEvent('requestfailed', req => new URL(req.url()).pathname === path)
  await button(page, '取消生成').click()
  await aborted
  await requests[0].abort()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await start(page)
  await retry(page)
  expect(requests).toHaveLength(3)
  expect(new Set(requests.map(route => route.request().postDataJSON().deviceId)).size).toBe(1)
})

test('完整姿势库可分类、搜索，并能把非常用姿势带回首页', async ({ page }) => {
  await button(page, '全部姿势').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.pose')).toHaveCount(98)
  const categoriesFit = await dialog.locator('.categories button').evaluateAll(items =>
    items.every(item => item.scrollWidth <= item.clientWidth))
  expect(categoriesFit).toBe(true)
  await dialog.getByRole('button', { name: '站姿', exact: true }).click()
  await expect(dialog.locator('.pose')).toHaveCount(14)
  await dialog.getByLabel('搜索姿势').fill('比心')
  await expect(dialog.getByText('此分类下没有匹配的姿势')).toBeVisible()
  await dialog.getByRole('button', { name: '全部', exact: true }).click()
  await button(page, '胸前双手比心').click()
  await expect(button(page, '胸前双手比心')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.strip .sketch')).toHaveJSProperty('complete', true)
})

test('商品截图可裁剪并移除，确认前不会发送照片', async ({ page }) => {
  const requests: string[] = []
  page.on('request', req => { if (req.method() === 'POST') requests.push(req.url()) })
  await button(page, '设置').click()
  await fillProfile(page)
  await button(page, '生成试穿图').click()
  await album(page).setInputFiles('public/images/selfie.webp')
  await button(page, '使用照片').click()
  await button(page, '生成试穿图').click()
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
  expect(requests).toEqual([])
})

test('模拟 Android 接口时可取消请求、重试、保存至相册及删除记录', async ({ page }) => {
  await page.addInitScript(({ endpoint, analysis }) => {
    let attempt = 0
    window.VFNative = {
      post(id, url, headers, body) {
        const { deviceId, model, messages, stream } = JSON.parse(body)
        const content = messages[0].content
        document.body.dataset.attempt = String(++attempt)
        if (url !== endpoint || model !== 'deepseek-flash' || stream !== false || !/^[0-9a-f]{64}$/.test(deviceId)
          || Object.keys(JSON.parse(headers)).some(h => /authorization|key/i.test(h))
          || content.length !== 3 || content[0].type !== 'text'
          || !content[1].image_url.url.startsWith('data:image/jpeg;') || !content[2].image_url.url.startsWith('data:image/jpeg;')) {
          window.vfReply(id, 400, '')
        } else if (attempt === 2) window.vfReply(id, 503, '{}')
        else if (attempt === 3) window.vfReply(id, 200, JSON.stringify(analysis))
      },
      cancel(id) {
        document.body.dataset.cancel = id
        window.vfReply(id, 0, '已取消')
      },
      save(id, data) {
        const saved = data.startsWith('data:image/jpeg;base64,/9j/') && data === document.querySelector<HTMLImageElement>('.result img')?.src
        window.vfReply(id, saved ? 200 : 0, '')
      },
    }
  }, { endpoint, analysis })
  await page.reload()
  await button(page, '设置').click()
  await fillProfile(page)
  await uploadPhotos(page)
  await start(page)
  await expect(page.locator('body')).toHaveAttribute('data-attempt', '1')
  await button(page, '取消生成').click()
  await expect(page.locator('body')).toHaveAttribute('data-cancel', /.+/)
  await start(page)
  await retry(page)
  await expect(page.locator('body')).toHaveAttribute('data-attempt', '3')
  await button(page, '保存图片').click()
  await expect(page.getByRole('status')).toContainText('已保存到相册')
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
