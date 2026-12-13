import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

const statusPath = '/v1/status'
const inspectPath = '/model/mobile/chat/completions'
const editPath = '/v1/try-on'
const image = 'data:image/jpeg;base64,' + readFileSync('public/images/tryon.jpg').toString('base64')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const test = base.extend<{ calls: string[] }>({
  calls: async ({ page, context, baseURL }, use) => {
    const origin = new URL(baseURL!).origin
    const calls: string[] = []
    const unexpected: string[] = []
    page.on('pageerror', error => unexpected.push(error.message))
    await context.route(/^https?:/, route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === origin) {
        if (req.method() === 'GET' && !/^\/(v1|model)\//.test(url.pathname)) return route.continue()
        if (req.method() === 'POST') {
          calls.push(url.pathname)
          switch (url.pathname) {
            case statusPath: return route.fulfill({ json: { ready: true } })
            case inspectPath: return route.fulfill({ json: {
              text: JSON.stringify({ kind: 'top', framing: 'upper', issue: null }),
            } })
            case editPath: return route.fulfill({ json: { image } })
          }
        }
      }
      unexpected.push(req.method() + ' ' + url.origin + url.pathname)
      return route.abort()
    })
    await use(calls)
    expect(unexpected).toEqual([])
  },
})

test.use({ serviceWorkers: 'block' })

async function enterPreview(page: Page) {
  await button(page, '3D 预览').click()
  const canvas = page.locator('canvas.vf-volume-canvas[data-ready=true]')
  await expect(canvas).toBeVisible({ timeout: 12_000 })
  await expect(button(page, '返回照片')).toBeVisible()
  await expect.poll(() => value(canvas, 'yaw')).toBe(0)
  await expect.poll(() => value(canvas, 'zoom')).toBe(1)
  return canvas
}

async function returnToPhoto(page: Page, photo: Locator) {
  await button(page, '返回照片').click()
  await expect(page.locator('canvas.vf-volume-canvas')).toHaveCount(0)
  await expect(photo).toBeVisible()
  await expect(button(page, '3D 预览')).toBeVisible()
}

async function value(canvas: Locator, key: 'yaw' | 'zoom') {
  return Number.parseFloat(await canvas.getAttribute('data-' + key) ?? '')
}

// Compare the interior of the rendered canvas, ignoring focus rings and tiny rasterization differences.
async function pixels(canvas: Locator) {
  const shot = await canvas.screenshot({ scale: 'css', animations: 'disabled' })
  return sharp(shot).resize(96, 128, { fit: 'fill' }).extract({ left: 8, top: 8, width: 80, height: 112 })
    .greyscale().raw().toBuffer()
}

test('试穿结果可以切换视角、缩放、拖动和用键盘旋转，历史记录也能本地预览', async ({ page, calls }) => {
  await page.addInitScript(() => {
    const profile = { height: '168', weight: '53.5', bust: '84', waist: '65', hips: '91' }
    localStorage.setItem('vf.preferences', JSON.stringify({ profile }))
  })
  await page.goto('/')
  await expect.poll(() => calls).toEqual([statusPath])
  await button(page, '生成试穿图').click()
  const photo = page.getByRole('dialog').locator('.result img')
  await expect(photo).toBeVisible()
  expect((await photo.getAttribute('src')) === image).toBe(true)
  const canvas = await enterPreview(page)
  await expect(canvas).toHaveAttribute('data-depth','wasm')
  await expect(photo).toBeHidden()
  const front = await pixels(canvas)
  expect(Math.max(...front) - Math.min(...front)).toBeGreaterThan(60)
  await button(page, '左侧视角').click()
  await expect.poll(async () => Math.abs(await value(canvas, 'yaw'))).toBeGreaterThan(0)
  await expect.poll(async () => {
    const side = await pixels(canvas)
    const changed = side.reduce((count, tone, i) => count + Number(Math.abs(tone - front[i]) > 12), 0)
    return changed / front.length
  }).toBeGreaterThan(.02)

  const left = await value(canvas, 'yaw')
  await button(page, '右侧视角').click()
  await expect.poll(async () => left * await value(canvas, 'yaw')).toBeLessThan(0)
  await button(page, '正面视角').click()
  await expect.poll(() => value(canvas, 'yaw')).toBe(0)
  await button(page, '放大视图').click()
  await expect.poll(() => value(canvas, 'zoom')).toBeGreaterThan(1)
  const enlarged = await value(canvas, 'zoom')
  await button(page, '缩小视图').click()
  await expect.poll(() => value(canvas, 'zoom')).toBeLessThan(enlarged)

  await canvas.press('ArrowRight')
  await expect.poll(async () => Math.abs(await value(canvas, 'yaw'))).toBeGreaterThan(0)
  await button(page, '正面视角').click()
  await expect.poll(() => value(canvas, 'yaw')).toBe(0)
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * .4, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .7, y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs(await value(canvas, 'yaw'))).toBeGreaterThan(0)

  await returnToPhoto(page, photo)
  expect((await photo.getAttribute('src')) === image).toBe(true)
  await button(page, '关闭').click()
  await button(page, '试穿记录').click()
  await page.getByRole('dialog').locator('.looks button').click()
  await enterPreview(page)
  await returnToPhoto(page, photo)
  expect((await photo.getAttribute('src')) === image).toBe(true)
  expect(calls).toEqual([statusPath, statusPath, inspectPath, editPath])
})

test('内置试穿示例无需设置身材，也能在照片和 3D 预览间切换', async ({ page, calls }) => {
  await page.goto('/')
  await button(page, '查看示例').click()
  const photo = page.getByRole('dialog').getByRole('img', { name: '原姿势' })
  await expect(photo).toHaveAttribute('src', '/images/tryon.jpg')
  await enterPreview(page)
  await expect(photo).toBeHidden()
  await returnToPhoto(page, photo)
  await expect(photo).toHaveAttribute('src', '/images/tryon.jpg')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '单手叉腰' }).click()
  const canvas = await enterPreview(page)
  await button(page,'自动旋转').click()
  await expect.poll(async () => Math.abs(await value(canvas,'yaw'))).toBeGreaterThan(1)
  await button(page,'暂停').click()
  await button(page,'重置视角').click()
  await expect.poll(() => value(canvas,'yaw')).toBe(0)
  await page.keyboard.press('Escape')
  await expect(dialog.locator('img.example')).toHaveAttribute('src','/images/tryon-pose.jpg')
  await expect(dialog.locator('img.example')).toBeVisible()
  await dialog.getByRole('button',{name:'商品图'}).click()
  await expect(button(page,'3D 预览')).toHaveCount(0)
  expect(calls).toEqual([statusPath])
})

test('设备无法创建 WebGL 上下文时会提示并允许返回示例照片', async ({ page, calls }) => {
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype
    proto.getContext = new Proxy(proto.getContext, {
      apply(target, canvas, args) {
        if (/^(experimental-)?webgl2?$/.test(args[0])) return null
        return Reflect.apply(target, canvas, args)
      },
    })
  })
  await page.goto('/')
  await button(page, '查看示例').click()
  await button(page, '3D 预览').click()
  await expect(page.locator('.vf-volume').getByRole('alert')).toBeVisible()
  await returnToPhoto(page, page.getByRole('dialog').getByRole('img', { name: '原姿势' }))
  expect(calls).toEqual([statusPath])
})
