import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('仅 Android 显示拍照保存提示，裁剪和相册选图不会重复保存', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const requests: string[] = []
  await page.route(/^https?:/, route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    if (request.method() === 'GET' && !/^\/(v1|model)\//.test(url.pathname)) return route.continue()
    requests.push(url.pathname)
    if (url.pathname === '/v1/status' && request.postData() === '{}')
      return route.fulfill({ json: { ready: true } })
    return route.abort()
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const notice = dialog.getByText(/原图会自动保存到系统相册/)
  await page.goto('/')
  await button('上传自拍').click()
  await expect(notice).toHaveCount(0)
  expect(requests).toEqual(['/v1/status'])

  // Android saves the original before the WebView receives the file.
  await page.addInitScript(() => {
    window.VFNative = {
      post(id, url, _headers, body) {
        const status = url === 'https://127.0.0.1:43991/v1/status' && body === '{}'
        document.body.dataset.check = status ? 'ready' : 'unexpected'
        window.vfReply(id, status ? 200 : 400, JSON.stringify({ ready: status }))
      },
      cancel() {},
      save() { document.body.dataset.saved = 'true' },
    }
  })
  await page.reload()
  for (const [label, source] of [['上传自拍', 'user'], ['上传服装', 'environment']]) {
    await button(label).click()
    await expect(notice).toBeVisible()
    await dialog.locator(`input[capture="${source}"]`).setInputFiles('docs/screens/home.jpg')
    await button('使用照片').click()
    await expect(dialog).toHaveCount(0)
  }
  await button('更换自拍').click()
  await dialog.locator('input[type=file]:not([capture])').setInputFiles('public/images/selfie.webp')
  await button('使用照片').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveAttribute('data-saved', 'true')
  await expect(page.locator('body')).toHaveAttribute('data-check', 'ready')
  expect(requests).toEqual(['/v1/status'])
})
