import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { generate, providers, type Post, type Provider } from '../src/generate.ts'

const sample = (name: string) => 'data:image/webp;base64,' +
  readFileSync(new URL('../public/images/' + name + '.webp', import.meta.url), 'base64')
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aFcAAAAASUVORK5CYII='
const result = 'data:image/png;base64,' + png
const poseImage = 'data:image/png;base64,' + readFileSync(new URL('../public/icon.png', import.meta.url), 'base64')
const photos = { selfie: sample('selfie'), garment: sample('garment'), poseImage }
const profile = { height: '167', weight: '53.5', bust: '84', waist: '65', hips: '90' }
const key = 'testing-only'
const input = (provider: Provider = 'seedream') => ({
  ...photos, profile, poseName: '双手叉腰', posePrompt: 'hands on hips',
  settings: { provider, model: providers[provider].model, key },
})
const signal = new AbortController().signal
const response = (data: unknown, status = 200) => ({ status, body: JSON.stringify(data) })
const success = response({ data: [{ b64_json: png }] })

test('all five measurements, the selected pose and three images are required before dispatch', async () => {
  const invalid = [
    ...Object.keys(profile).map(k => ({ profile: { ...profile, [k]: '' } })),
    { profile: { ...profile, bust: '-9' } },
    { selfie: '' }, { garment: 'data:image/jpeg;base64,INVALID' }, { poseImage: 'https://example.org/' },
    { poseName: '' }, { settings: { ...input().settings, key: '' } },
    { settings: { ...input('gemini').settings, model: '../other' } },
  ]
  let count = 0
  for (const change of invalid) {
    await assert.rejects(generate({ ...input(), ...change }, async () => { count++; return success }, signal))
  }
  assert.equal(count, 0)
})

test('Seedream sends the three images in order and includes the profile and pose', async () => {
  let request: Parameters<Post> | undefined
  const post: Post = async (...params) => { request = params; return success }
  assert.equal(await generate(input(), post, signal), result)
  assert.ok(request)
  const [url, headers, body, abort] = request
  assert.equal(url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations')
  assert.equal(headers.Authorization, 'Bearer ' + key)
  assert.equal(abort, signal)
  const json = JSON.parse(body)
  assert.deepEqual(json.image, Object.values(photos))
  assert.equal(json.response_format, 'b64_json')
  assert.equal(json.model, providers.seedream.model)
  for (const value of [...Object.values(profile), input().poseName, input().posePrompt]) {
    assert.ok(json.prompt.includes(value))
  }
})

test('Gemini uses the configured model, inline images and the final image instead of a thought', async () => {
  const job = input('gemini')
  job.settings.model = 'custom-1.0'
  let request: Parameters<Post> | undefined
  const parts = [
    { thought: true, inlineData: { data: photos.selfie.split(',')[1] } },
    { text: 'done' }, { inlineData: { data: png, mimeType: 'image/png' } },
  ]
  const post: Post = async (...params) => {
    request = params
    return response({ candidates: [{ content: { parts } }] })
  }
  assert.equal(await generate(job, post, signal), result)
  assert.ok(request)
  const [url, headers, body] = request
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/custom-1.0:generateContent')
  assert.equal(headers['x-goog-api-key'], key)
  const json = JSON.parse(body)
  assert.deepEqual(json.contents[0].parts.slice(1), Object.values(photos).map((url, i) => ({
    inlineData: { mimeType: i === 2 ? 'image/png' : 'image/webp', data: url.split(',')[1] },
  })))
  assert.equal(json.generationConfig.imageConfig.aspectRatio, '3:4')
})

test('failures never retry without images or leak the service message', async () => {
  const leaked = key + ' 身高167cm'
  let count = 0
  const post: Post = async () => { count++; return response({ error: { message: leaked } }, 400) }
  const safeMessage = (error: unknown) => error instanceof Error && !/testing-only|167/.test(error.message)
  await assert.rejects(generate(input(), post, signal), safeMessage)
  assert.equal(count, 1)
  await assert.rejects(generate(input(), async () => { throw new Error(leaked) }, signal), safeMessage)
  await assert.rejects(generate(input(), async () => response({ data: [{ b64_json: 'broken' }] }), signal), /有效图片/)
  const blocked = response({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] })
  await assert.rejects(generate(input('gemini'), async () => blocked, signal), /审核/)
})

test('cancellation prevents dispatch and discards results that race with cancellation', async () => {
  const stop = new AbortController()
  let count = 0
  const post: Post = async () => { count++; stop.abort(); return success }
  await assert.rejects(generate(input(), post, stop.signal), { name: 'AbortError' })
  await assert.rejects(generate(input(), post, stop.signal), { name: 'AbortError' })
  assert.equal(count, 1)
})
