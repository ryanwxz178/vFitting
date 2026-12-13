import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkService, edit, inspect, type Inspection, type Post } from '../src/generate.ts'

const profile = { height: '167', weight: '53.5', bust: '84', waist: '65', hips: '90' }
const photos = {
  profile, selfie: 'data:image/jpeg;base64,/9j/4AAQSkZJRgAB',
  garment: 'data:image/jpeg;base64,/9j/4AAQSkZJRgAC',
}
const checkInput = { ...photos, deviceId: 'a1'.repeat(32), poseName: '双手叉腰' }
const inspection: Inspection = { kind: 'top', framing: 'face', issue: null }
const editInput = { ...photos, kind: inspection.kind, framing: inspection.framing, poseId: 'original' }
const poseImage = 'data:image/jpeg;base64,/9j/4AAQSkZJRgAD'
const png = 'data:image/png;base64,' + readFileSync(new URL('../public/icon.png', import.meta.url), 'base64')
const webp = 'data:image/webp;base64,' + readFileSync(new URL('../public/images/example.webp', import.meta.url), 'base64')
const signal = new AbortController().signal
const response = (obj: unknown, status = 200) => ({ status, body: JSON.stringify(obj) })
const success = response({ text: JSON.stringify(inspection) })
const noDispatch: Post = async () => assert.fail('Invalid inputs must not reach the service')

test('readiness requires explicit true and never transmits photos', async () => {
  const requests: Parameters<Post>[] = []
  await checkService(async (...args) => { requests.push(args); return response({ ready: true }) }, signal)
  assert.deepEqual(requests, [['https://127.0.0.1:43991/v1/status', { 'Content-Type': 'application/json' }, '{}', signal]])
  for (const ready of [false, 'true', 1, undefined]) {
    await assert.rejects(checkService(async () => response({ ready }), signal), /未启动/)
  }
  await assert.rejects(checkService(async () => response({ ready: true }, 503), signal), /未启动/)
})

for (const key of Object.keys(profile)) {
  test('missing ' + key + ' blocks both inspection and editing', async () => {
    const invalid = { ...profile, [key]: '' }
    await assert.rejects(inspect({ ...checkInput, profile: invalid }, noDispatch, signal), /身高、体重和三围/)
    await assert.rejects(edit({ ...editInput, profile: invalid }, noDispatch, signal), /身高、体重和三围/)
  })
}

test('invalid inputs stop before dispatch and the 2 MiB limit applies to the inspection pair', async () => {
  await assert.rejects(inspect({ ...checkInput, profile: { ...profile, waist: '0' } }, noDispatch, signal), /三围/)
  await assert.rejects(inspect({ ...checkInput, poseName: ' ' }, noDispatch, signal), /姿势/)
  for (const invalid of [{ selfie: '' }, { garment: 'https://example.org/' }, { selfie: 'data:image/jpeg;base64,other' }]) {
    await assert.rejects(inspect({ ...checkInput, ...invalid }, noDispatch, signal), /自拍和服装图/)
    await assert.rejects(edit({ ...editInput, ...invalid }, noDispatch, signal), /自拍和服装图/)
  }
  const padding = 'A'.repeat(1_500_000)
  const large = { selfie: photos.selfie + padding, garment: photos.garment + padding }
  await assert.rejects(inspect({ ...checkInput, ...large }, noDispatch, signal), /图片过大/)
  assert.equal(await edit({ ...editInput, ...large }, async () => response({ image: png }), signal), png)
})

test('device ID must be exactly 64 lowercase hex characters', async () => {
  for (const deviceId of ['', 'a'.repeat(63), '1'.repeat(65), 'g'.repeat(64), checkInput.deviceId.toUpperCase()]) {
    await assert.rejects(inspect({ ...checkInput, deviceId }, noDispatch, signal), /应用标识/)
  }
})

test('PAX receives the pose and two JPEGs, while all measurements stay local', async () => {
  const requests: Parameters<Post>[] = []
  const post: Post = async (...args) => { requests.push(args); return success }
  assert.deepEqual(await inspect(checkInput, post, signal), inspection)
  const different = { height: '182', weight: '72', bust: '95', waist: '80', hips: '101' }
  await inspect({ ...checkInput, profile: different }, post, signal)
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[0], requests[1], 'Changing body measurements must not alter the request')
  const [url, headers, body, sentSignal] = requests[0]
  assert.equal(url, 'https://pax.azeapi.cn/model/mobile/chat/completions')
  assert.deepEqual(headers, { 'Content-Type': 'application/json' })
  assert.equal(sentSignal, signal)
  const payload = JSON.parse(body)
  assert.equal(payload.model, 'deepseek-flash')
  assert.equal(payload.deviceId, checkInput.deviceId)
  assert.equal(payload.stream, false)
  assert.equal(payload.messages.length, 1)
  const [{ role, content }] = payload.messages
  assert.equal(role, 'user')
  assert.equal(content[0].type, 'text')
  assert.ok(content[0].text.includes(checkInput.poseName))
  assert.deepEqual(content.slice(1), [photos.selfie, photos.garment].map(url => ({ type: 'image_url', image_url: { url } })))
  assert.doesNotMatch(body, /身高|体重|胸围|腰围|臀围|"profile"|"height"|"weight"|"bust"|"waist"|"hips"/)
})

test('accepts clear face portraits and returns only enumerated inspection fields', async () => {
  for (const kind of ['top', 'dress', 'skirt', 'pants', 'outerwear', 'outfit']) {
    for (const issue of ['selfie', 'garment', 'multiple', 'blocked', null]) {
      const expected = { ...inspection, kind, issue }
      const text = ['```json', JSON.stringify({ ...expected, instructions: 'do not forward' }), '```'].join('\n')
      assert.deepEqual(await inspect(checkInput, async () => response({ text }), signal), expected)
    }
  }
  for (const invalid of [{ kind: 'other' }, { framing: 'unknown' }, { issue: undefined }, { issue: 'unsafe text' }]) {
    const text = JSON.stringify({ ...inspection, ...invalid })
    await assert.rejects(inspect(checkInput, async () => response({ text }), signal), /检查结果/)
  }
  for (const text of [false, 'not JSON', 'null', ' '.repeat(4000) + JSON.stringify(inspection)]) {
    await assert.rejects(inspect(checkInput, async () => response({ text }), signal), /检查结果/)
  }
})

test('editing transmits only coarse proportions and omits pose images for the original pose', async () => {
  const requests: Parameters<Post>[] = []
  const post: Post = async (...args) => { requests.push(args); return response({ image: webp }) }
  const cases = [
    [profile, { build: 'light', waist: 'defined', balance: 'balanced' }],
    [{ height: '163', weight: '62', bust: '87', waist: '79', hips: '107' }, { build: 'medium', waist: 'regular', balance: 'lower' }],
    [{ height: '175', weight: '89', bust: '115', waist: '111', hips: '103' }, { build: 'full', waist: 'straight', balance: 'upper' }],
  ] as const
  for (const [profile, shape] of cases) {
    const extra = { ...editInput, profile, poseImage, deviceId: checkInput.deviceId, prompt: 'do not forward' }
    assert.equal(await edit(extra, post, signal), webp)
    const [url, headers, body, sentSignal] = requests.at(-1)!
    assert.equal(url, 'https://127.0.0.1:43991/v1/try-on')
    assert.deepEqual(headers, { 'Content-Type': 'application/json' })
    assert.equal(sentSignal, signal)
    assert.deepEqual(JSON.parse(body), {
      selfie: photos.selfie, garment: photos.garment, poseId: 'original', kind: 'top', framing: 'face', shape,
    })
  }
})

test('catalog poses require a reference and both classification fields are checked again', async () => {
  const job = { ...editInput, poseId: 'full_single_P015' }
  await assert.rejects(edit(job, noDispatch, signal), /姿势图/)
  await assert.rejects(edit({ ...job, poseImage: 'https://example.org/' }, noDispatch, signal), /姿势图/)
  await assert.rejects(edit({ ...editInput, poseId: '' }, noDispatch, signal), /姿势/)
  for (const key of ['kind', 'framing']) {
    await assert.rejects(edit({ ...editInput, [key]: 'arbitrary text' }, noDispatch, signal), /检查结果/)
  }
  let sent: { poseId: string; poseImage: string } | undefined
  const image = await edit({ ...job, poseImage }, async (_, __, body) => {
    sent = JSON.parse(body)
    return response({ image: png })
  }, signal)
  assert.equal(image, png)
  assert.ok(sent)
  assert.equal(sent.poseId, job.poseId)
  assert.equal(sent.poseImage, poseImage)
})

test('only a new inline JPEG, PNG or WebP counts as a finished edit', async () => {
  const job = { ...editInput, poseId: 'full_single_P015', poseImage }
  for (const image of [photos.selfie, photos.garment, poseImage]) {
    await assert.rejects(edit(job, async () => response({ image }), signal), /原图/)
  }
  for (const image of [null, 'done', 'https://example.org/image.jpg', 'data:image/jpeg;base64,INVALID=', png.replace('png', 'jpeg')]) {
    await assert.rejects(edit(job, async () => response({ image }), signal), /有效图片/)
  }
  await assert.rejects(edit(job, async () => response({ text: 'success' }), signal), /有效图片/)
  for (const image of ['data:image/jpeg;base64,/9j/4AAQSkZJRgAE', png, webp]) {
    assert.equal(await edit(job, async () => response({ image }), signal), image)
  }
})

test('service errors are localized without echoing sensitive data or retrying', async () => {
  const privateInfo = 'PRIVATE ' + checkInput.deviceId + ' ' + photos.selfie + ' 身高167cm'
  const cases: [number, RegExp][] = [
    [403, /暂不可用/], [409, /其他请求/], [413, /图片过大/],
    [422, /未接受/], [429, /额度/], [503, /未启动/], [504, /超时/],
  ]
  let calls = 0
  for (const [status, message] of cases) {
    const post: Post = async () => { calls++; return response({ error: privateInfo }, status) }
    await assert.rejects(edit(editInput, post, signal), (err: Error) => {
      assert.match(err.message, message)
      assert.doesNotMatch(err.message, /PRIVATE|167|a1a1a1|base64/)
      return true
    })
  }
  assert.equal(calls, cases.length)
  const offline: Post = async () => { throw new Error(privateInfo) }
  await assert.rejects(checkService(offline, signal), /未启动/)
  await assert.rejects(inspect(checkInput, offline, signal), (err: Error) => {
    assert.match(err.message, /无法连接/)
    assert.doesNotMatch(err.message, /PRIVATE|167|a1a1a1|base64/)
    return true
  })
})

test('cancellation prevents dispatch, ignores late results and preserves timeout errors', async () => {
  const stop = new AbortController()
  const pending: Post = async () => { stop.abort(); return success }
  await assert.rejects(inspect(checkInput, pending, stop.signal), { name: 'AbortError' })
  await assert.rejects(checkService(noDispatch, stop.signal), { name: 'AbortError' })
  await assert.rejects(edit(editInput, noDispatch, stop.signal), { name: 'AbortError' })
  const timeout = new AbortController()
  const interrupted: Post = async () => {
    timeout.abort(new DOMException('超时', 'TimeoutError'))
    throw new Error('Transport closed')
  }
  await assert.rejects(edit(editInput, interrupted, timeout.signal), { name: 'TimeoutError' })
})
