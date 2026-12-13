import assert from 'node:assert/strict'
import { test } from 'node:test'
import { columns, rows, roomDepth, shapeFromDepth, type DepthMap } from '../src/depth/field.ts'

function prediction(width: number, height: number, value: (x: number, y: number) => number): DepthMap {
  const bytes = new Uint8Array(width * height)
  for (let i = 0; i < bytes.length; i++) bytes[i] = value(i % width, Math.floor(i / width))
  return { width, height, bytes }
}

test('inverse depth preserves near, middle and far ordering when resampled onto a larger body grid', () => {
  const w = 61, h = 41, span = 40
  const map = prediction(31, 21, x => x < 10 ? 50 : x < 20 ? 120 : 190)
  const distance = new Float32Array(w * h).fill(4)
  const relief = shapeFromDepth(map, distance, w, h, span)
  assert.ok(relief)
  assert.equal(relief.length, w * h)
  assert.ok(relief.every(Number.isFinite))
  const larger = shapeFromDepth(map, distance, w, h, span * 2)
  assert.ok(larger)
  for (const y of [0, 20, h - 1]) {
    const at = (x: number) => relief[y * w + x]
    assert.ok(at(10) + span * .1 < at(30) && at(30) + span * .1 < at(50))
    for (let x = 0; x < w; x++) {
      assert.ok(Math.abs(larger[y * w + x] - 2 * at(x)) < 1e-5)
      if (x === 0) continue
      // Steps in a coarse network prediction should form smooth ramps without ringing.
      const step = at(x) - at(x - 1)
      assert.ok(step >= -1e-5 && step < span * .08)
    }
  }
})

test('camera pitch is suppressed without flattening a nearer arm', () => {
  const w = 61, h = 41
  const map = prediction(w, h, (x, y) => 70 + 2 * y + (x > 30 ? 50 : 0))
  const z = shapeFromDepth(map, new Float32Array(w * h).fill(5), w, h, 40)
  assert.ok(z)
  const arm = z[20 * w + 50] - z[20 * w + 10]
  assert.ok(arm > 4)
  for (const x of [10, 50]) assert.ok(Math.abs(z[(h - 1) * w + x] - z[x]) < arm * .4)
})

test('unreliable edges, holes and isolated wall measurements cannot dent the subject', () => {
  const w = 51, h = 33
  const distance = new Float32Array(w * h)
  const hole = 16 * w + 36
  for (let y = 0; y < h; y++) distance.fill(5, y * w + 6, y * w + 45)
  distance[hole] = 0
  const map = prediction(w, h, x => x < 25 ? 100 : 160)
  const expected = shapeFromDepth(map, distance, w, h, 32)
  assert.ok(expected)
  assert.ok(Math.abs(expected[hole] - expected[hole + 1]) < 1e-4)
  const noisy = prediction(w, h, (x, y) => distance[y * w + x] ? map.bytes[y * w + x] : (y % 2 ? 0 : 255))
  assert.deepEqual(shapeFromDepth(noisy, distance, w, h, 32), expected)
  const outlier = 16 * w + 15
  noisy.bytes[outlier] = 0
  const clean = shapeFromDepth(noisy, distance, w, h, 32)
  assert.ok(clean)
  assert.ok(Math.abs(clean[outlier] - clean[outlier + 1]) < .01)
})

test('sparse, flat and low-contrast predictions fall back to the anatomical surface', () => {
  const w = 12, h = 10
  const distance = new Float32Array(w * h).fill(2.49)
  const map = prediction(w, h, x => x < 6 ? 80 : 160)
  assert.equal(shapeFromDepth(map, distance, w, h, 10), undefined)
  distance.fill(3, 0, 47)
  assert.equal(shapeFromDepth(map, distance, w, h, 10), undefined)
  distance[47] = 2.5
  assert.ok(shapeFromDepth(map, distance, w, h, 10))
  distance.fill(3)
  for (const range of [0, 5]) {
    const flat = prediction(w, h, x => 100 + (x < 6 ? 0 : range))
    // Two extreme pixels alone should not qualify a nearly uniform map.
    flat.bytes[0] = 0
    flat.bytes[1] = 255
    assert.equal(shapeFromDepth(flat, distance, w, h, 10), undefined)
  }
})

const width = columns + 1, height = rows + 1
// Several model pixels contribute to each vertex of the lower-resolution room mesh.
const roomMap = (value: (x: number, y: number) => number) => prediction(4 * columns + 1, 4 * rows + 1, value)

test('a sloping wall continues behind the person without imprinting foreground depth or soft edges', () => {
  const covered = (x: number) => Math.abs(x - columns / 2) <= 7
  const mask = prediction(width, height, x => covered(x) ? (x % 2 ? 20 : 255) : 0).bytes
  const wall = (person: number) => roomMap(x => covered(Math.round(x / 4)) ? person : 40 + x)
  const z = roomDepth(wall(255), mask, width, height, false)
  assert.equal(z.length, width * height)
  assert.ok(z.every(Number.isFinite))
  assert.deepEqual(roomDepth(wall(0), mask, width, height, false), z)
  for (const y of [0, rows / 2, rows]) {
    const at = (x: number) => z[y * width + x]
    assert.ok(at(columns) - at(0) > .25)
    assert.ok(Math.abs(at(columns / 2) - (at(0) + at(columns)) / 2) < .015)
    for (let x = 1; x <= columns; x++) {
      const step = at(x) - at(x - 1)
      assert.ok(step >= -1e-4 && step < .04)
    }
  }
})

test('missing, undersampled and fully occluded backgrounds yield the same neutral wall', () => {
  const mask = new Uint8Array(width * height)
  const neutral = roomDepth(undefined, mask, width, height, false)
  assert.ok(neutral[0] < 0 && neutral.every(z => z === neutral[0]))
  const sparse = prediction(width, height, x => x % 2 ? 0 : 255)
  assert.deepEqual(roomDepth(sparse, mask, width, height, false), neutral)
  mask.fill(255)
  assert.deepEqual(roomDepth(roomMap(() => 255), mask, width, height, false), neutral)
})

test('grounded scenes keep the floor near the feet even when no background estimate is available', () => {
  const mask = new Uint8Array(width * height)
  for (const map of [undefined, roomMap(() => 0)]) {
    const ground = roomDepth(map, mask, width, height, true)
    const hanging = roomDepth(map, mask, width, height, false)
    for (const x of [0, columns / 2, columns]) {
      assert.ok(ground[x] < -.3)
      assert.ok(ground[rows * width + x] > 0 && hanging[rows * width + x] < -.3)
      for (let y = 1; y <= rows; y++) {
        const step = ground[y * width + x] - ground[(y - 1) * width + x]
        assert.ok(step >= -1e-5 && step < .05)
      }
    }
  }
})
