import { expect, test, type Page, type Request } from '@playwright/test'
import { readFileSync } from 'node:fs'

const measurements = { 身高: '168', 体重: '53.5', 胸围: '84', 腰围: '65', 臀围: '91' }
const fakeKey = 'vfitting-test-only'
const ark = 'https://ark.cn-beijing.volces.com/api/v3/images/generations'
const example = readFileSync('public/images/example.webp')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const album = (page: Page) => page.getByRole('dialog').locator('input[type=file]:not([capture])')

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context, baseURL, page }) => {
  // Deny all external traffic by default. The success test handles Ark locally.
  const origin = new URL(baseURL!).origin
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort())
  await page.goto('/')
  await expect(button(page, '生成试穿图')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('身材信息缺失或越界时无法保存，也不会发起生成', async ({ page }) => {
  const attempts: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST') attempts.push(request.url())
  })
  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('API Key', { exact: true }).fill(fakeKey)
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

test('上传、选择姿势、确认生成、下载和重新打开本机试穿记录', async ({ page }) => {
  const requests: Request[] = []
  await page.route(ark, async route => {
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    requests.push(route.request())
    await route.fulfill({ headers, json: { data: [{ b64_json: example.toString('base64') }] } })
  })

  await button(page, '生成试穿图').click()
  const dialog = page.getByRole('dialog')
  for (const [label, value] of Object.entries(measurements)) {
    await dialog.getByLabel(label, { exact: true }).fill(value)
  }
  await dialog.getByLabel('API Key', { exact: true }).fill(fakeKey)
  await button(page, '保存设置').click()
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(fakeKey)
  await page.reload()
  for (const [label, file] of [['上传自拍', 'selfie'], ['上传服装', 'garment']]) {
    await button(page, label).click()
    await expect(dialog.locator('input[capture]')).toHaveAttribute('capture', file === 'selfie' ? 'user' : 'environment')
    await album(page).setInputFiles('public/images/' + file + '.webp')
    await button(page, '使用照片').click()
    await expect(dialog).toHaveCount(0)
  }

  await button(page, '回眸').click()
  await button(page, '生成试穿图').click()
  await expect(button(page, '确认生成')).toBeVisible()
  expect(requests).toHaveLength(0)
  await button(page, '确认生成').click()
  await expect(dialog).toContainText('试穿效果')
  await expect(button(page, '保存图片')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0].method()).toBe('POST')
  expect(requests[0].headers().authorization).toBe('Bearer ' + fakeKey)
  const { image, prompt } = requests[0].postDataJSON()
  expect(image).toHaveLength(3)
  expect(new Set(image).size).toBe(3)
  for (const ref of image) expect(ref).toMatch(/^data:image\/jpeg;base64,\/9j\//)
  for (const value of [...Object.values(measurements), '回眸']) expect(prompt).toContain(value)

  const downloading = page.waitForEvent('download')
  await button(page, '保存图片').click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.webp$/)
  expect(readFileSync(await download.path()).equals(example)).toBe(true)
  await button(page, '关闭').click()
  await page.reload()
  await button(page, '试穿记录').click()
  await expect(dialog.locator('img[src^="data:image/webp"]')).toHaveCount(1)
  await expect(dialog).toContainText('回眸')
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

test('商品截图可裁剪并移除，未填密钥时不触发付费请求', async ({ page }) => {
  const requests: string[] = []
  page.on('request', req => { if (req.method() === 'POST') requests.push(req.url()) })
  await button(page, '设置').click()
  for (const [label, value] of Object.entries(measurements)) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await button(page, '保存设置').click()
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
  await button(page, '保存设置').click()
  await expect(page.getByRole('alert')).toContainText('请填写生成服务的 API Key')
  await button(page, '关闭').click()
  await button(page, '移除服装').click()
  await expect(button(page, '上传服装')).toBeVisible()
  expect(requests).toEqual([])
})

test('模拟 Android 接口时可取消请求、重试、保存至相册及删除记录', async ({ page }) => {
  await page.addInitScript((image) => {
    let key = ''
    let attempt = 0
    window.VFNative = {
      getKey: () => key,
      setKey(value) { key = value; return true },
      post(id, url, headers, body) {
        if (!url.includes('googleapis.com') || !JSON.parse(headers)['x-goog-api-key'] || JSON.parse(body).contents[0].parts.length !== 4) {
          window.vfReply(id, 400, '')
        } else if (attempt++ === 1) {
          const reply = { candidates: [{ content: { parts: [{ inlineData: { data: image } }] } }] }
          setTimeout(() => window.vfReply(id, 200, JSON.stringify(reply)), 50)
        }
      },
      cancel(id) {
        document.body.dataset.cancel = id
        window.vfReply(id, 0, '已取消')
      },
      save(id, data) {
        window.vfReply(id, data.endsWith(image) ? 200 : 0, '')
      },
    }
  }, example.toString('base64'))
  await page.reload()
  await button(page, '设置').click()
  for (const [label, value] of Object.entries(measurements)) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await page.getByLabel('API Key', { exact: true }).fill(fakeKey)
  await button(page, 'Google Gemini').click()
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('')
  await page.getByLabel('API Key', { exact: true }).fill(fakeKey)
  await button(page, '保存设置').click()
  for (const [label, file] of [['上传自拍', 'selfie'], ['上传服装', 'garment']]) {
    await button(page, label).click()
    await album(page).setInputFiles('public/images/' + file + '.webp')
    await button(page, '使用照片').click()
  }
  await button(page, '生成试穿图').click()
  await button(page, '确认生成').click()
  await button(page, '取消生成').click()
  await expect(page.locator('body')).toHaveAttribute('data-cancel', /.+/)
  await button(page, '生成试穿图').click()
  await button(page, '确认生成').click()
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
  expect(await page.evaluate(() => window.VFNative?.getKey())).toBe('')
  await button(page, '生成试穿图').click()
  await expect(page.getByLabel('身高', { exact: true })).toHaveValue('')
})
