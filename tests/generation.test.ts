import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyze, parseLayout, type Layout, type Post } from '../src/generate.ts'

const profile = { height: '167', weight: '53.5', bust: '84', waist: '65', hips: '90' }
const input = {
  deviceId: 'a1'.repeat(32), profile, poseName: '双手叉腰',
  selfie: 'data:image/jpeg;base64,/9j/4AAQSkZJRgAB',
  garment: 'data:image/jpeg;base64,/9j/4AAQSkZJRgAC',
}
const layout: Layout = {
  head: [255, 8, 750, 472], face: [320, 105, 680, 452], torso: [220, 145, 770, 655],
  kind: 'top', sleeve: 'long', skin: '#dfab91', color: '#c42c30', bottom: '#65819d',
  length: 'long', fit: 'loose',
}
const signal = new AbortController().signal
const response = (value: unknown) => JSON.stringify({ text: JSON.stringify(value) })
const success = { status: 200, body: response(layout) }
const noDispatch: Post = async () => assert.fail('Invalid inputs must not reach the service')

for (const name of Object.keys(profile)) {
  test('missing ' + name + ' blocks photo analysis', async () => {
    const incomplete = { ...input, profile: { ...profile, [name]: '' } }
    await assert.rejects(analyze(incomplete, noDispatch, signal), /身高、体重和三围/)
  })
}

test('out-of-range measurements, missing poses and invalid image inputs stop before dispatch', async () => {
  await assert.rejects(analyze({ ...input, profile: { ...profile, waist: '0' } }, noDispatch, signal), /三围/)
  await assert.rejects(analyze({ ...input, poseName: ' ' }, noDispatch, signal), /姿势/)
  for (const invalid of [{ selfie: '' }, { garment: 'https://example.org/' }, { selfie: 'data:image/jpeg;base64,other' }]) {
    await assert.rejects(analyze({ ...input, ...invalid }, noDispatch, signal), /自拍和服装图/)
  }
  const padding = 'A'.repeat(1_500_000)
  const large = { ...input, selfie: input.selfie + padding, garment: input.garment + padding }
  await assert.rejects(analyze(large, noDispatch, signal), /图片过大/)
})

test('device ID must be exactly 64 lowercase hex characters', async () => {
  for (const deviceId of ['', 'a'.repeat(63), '1'.repeat(65), 'g'.repeat(64), input.deviceId.toUpperCase()]) {
    await assert.rejects(analyze({ ...input, deviceId }, noDispatch, signal), /应用标识/)
  }
})

test('PAX receives the pose and two JPEGs, while all measurements stay local', async () => {
  const requests: Parameters<Post>[] = []
  const post: Post = async (...args) => { requests.push(args); return success }
  assert.deepEqual(await analyze(input, post, signal), layout)
  const different = { height: '182', weight: '72', bust: '95', waist: '80', hips: '101' }
  await analyze({ ...input, profile: different }, post, signal)
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[0], requests[1], 'Changing body measurements must not alter the request')
  const [url, headers, body, sentSignal] = requests[0]
  assert.equal(url, 'https://pax.azeapi.cn/model/mobile/chat/completions')
  assert.deepEqual(headers, { 'Content-Type': 'application/json' })
  assert.equal(sentSignal, signal)
  const payload = JSON.parse(body)
  assert.equal(payload.model, 'deepseek-flash')
  assert.equal(payload.deviceId, input.deviceId)
  assert.equal(payload.stream, false)
  assert.equal(payload.messages.length, 1)
  const [{ role, content }] = payload.messages
  assert.equal(role, 'user')
  assert.equal(content[0].type, 'text')
  assert.ok(content[0].text.includes(input.poseName))
  assert.deepEqual(content.slice(1), [input.selfie, input.garment].map(url => ({ type: 'image_url', image_url: { url } })))
  assert.doesNotMatch(body, /身高|体重|胸围|腰围|臀围|"profile"|"height"|"weight"|"bust"|"waist"|"hips"/)
})

test('layout parser supports JSON, fenced JSON and default garment details', () => {
  assert.deepEqual(parseLayout(success.body), layout)
  const fence = '```'
  for (const lang of ['', 'json', 'JSON']) {
    const text = [fence + lang, JSON.stringify(layout), fence].join('\n')
    assert.deepEqual(parseLayout(JSON.stringify({ text })), layout)
  }
  for (const kind of ['top', 'pants', 'skirt', 'dress']) {
    const body = response({ ...layout, kind, sleeve: '', length: undefined, fit: null })
    assert.deepEqual(parseLayout(body), { ...layout, kind, sleeve: 'none', length: 'midi', fit: 'regular' })
  }
})

test('rejects incomplete data and reports unusable selfie or garment separately', () => {
  const oversized = JSON.stringify({ text: ' '.repeat(4000) + JSON.stringify(layout) })
  for (const body of ['', 'null', '{}', '{"text":"bad JSON"}', oversized]) {
    assert.throws(() => parseLayout(body), /不完整/)
  }
  assert.throws(() => parseLayout(response({ error: 'selfie' })), /单人正面自拍/)
  assert.throws(() => parseLayout(response({ error: 'garment' })), /单件商品/)
})

test('invalid bounding boxes, disjoint face and head, invalid colors or unknown kinds cannot render', () => {
  for (const invalid of [
    { head: null }, { torso: [1, 2, 3] }, { face: [10, '70', 600, 320] },
    { head: [-1, 0, 600, 320] }, { torso: [0, 300, 1000, 1001] },
    { torso: [80, 70, 40, 320] }, { torso: [40, 80, 120, 109] },
    { face: [30, 0, 190, 350] }, { face: [310, 500, 620, 900] },
    { kind: 'other' }, { skin: '#000' }, { color: '#NotHex' }, { bottom: undefined },
  ]) {
    assert.throws(() => parseLayout(response({ ...layout, ...invalid })), /试穿区域/)
  }
})

test('HTTP and transport errors are localized without echoing sensitive data or retrying', async () => {
  const privateInfo = 'PRIVATE ' + input.deviceId + ' ' + input.selfie + ' 身高167cm'
  const cases: [number, RegExp][] = [[403, /暂不可用/], [429, /额度/], [413, /图片过大/], [200, /不完整/]]
  let calls = 0
  for (const [status, message] of cases) {
    const post: Post = async () => { calls++; return { status, body: JSON.stringify({ text: privateInfo }) } }
    await assert.rejects(analyze(input, post, signal), (err: Error) => {
      assert.match(err.message, message)
      assert.doesNotMatch(err.message, /PRIVATE|167|a1a1a1|base64/)
      return true
    })
  }
  assert.equal(calls, cases.length)
  const offline: Post = async () => { throw new Error(privateInfo) }
  await assert.rejects(analyze(input, offline, signal), (err: Error) => {
    assert.match(err.message, /无法连接/)
    assert.doesNotMatch(err.message, /PRIVATE|167|a1a1a1|base64/)
    return true
  })
})

test('cancellation prevents dispatch, ignores late results and preserves timeout errors', async () => {
  const stop = new AbortController()
  const pending: Post = async () => { stop.abort(); return success }
  await assert.rejects(analyze(input, pending, stop.signal), { name: 'AbortError' })
  await assert.rejects(analyze(input, noDispatch, stop.signal), { name: 'AbortError' })
  const timeout = new AbortController()
  const interrupted: Post = async () => {
    timeout.abort(new DOMException('超时', 'TimeoutError'))
    throw new Error('Transport closed')
  }
  await assert.rejects(analyze(input, interrupted, timeout.signal), { name: 'TimeoutError' })
})
