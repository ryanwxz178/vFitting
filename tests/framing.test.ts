import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { classifyFrame, prioritize, poseFrame } from '../src/framing.ts'

function landmarks(...visible: number[]) {
  return Array.from({length: 33}, (_,i) => ({ x: .5, y: .5, visibility: visible.includes(i) ? .9 : .1 }))
}

test('a waist crop or a face-only photo favors upper gestures, invisible legs do not count', () => {
  assert.equal(classifyFrame(landmarks(0)), 'upper')
  assert.equal(classifyFrame(landmarks(0,11,12,23,24)), 'upper')
  const cropped = landmarks(0,11,12,23,24,25,26,27,28,29,30,31,32)
  for (const p of cropped.slice(27)) p.y = 1.08
  assert.equal(classifyFrame(cropped), 'upper')
  assert.equal(classifyFrame(landmarks(0,11,12,27)), 'upper')
})

test('one visible leg or foot is enough for a full-body or sideways pose', () => {
  assert.equal(classifyFrame(landmarks(0,11,12,23,24,25,26,27,28)), 'full')
  assert.equal(classifyFrame(landmarks(11,26,28)), 'full')
  assert.equal(classifyFrame(landmarks(12,29,31)), 'full')
})

test('no reliable upper-body points means no automatic reordering', () => {
  assert.equal(classifyFrame(), undefined)
  assert.equal(classifyFrame(landmarks(24,25,26,27,28,29)), undefined)
})

test('priority is stable within each frame and leaves the source and references intact', () => {
  const poses = [{id:'full_single_P015'}, {id:'upper80v2_P003'}, {id:'full_single_P017'}, {id:'upper80v2_P001'}]
  const [a,b,c,d] = poses
  const upper = prioritize(poses, 'upper')
  assert.deepEqual(upper, [b,d,a,c])
  assert.equal(upper[0], b)
  assert.deepEqual(prioritize(upper, 'full'), [a,c,b,d])
  assert.equal(prioritize(poses), poses)
  assert.deepEqual(poses.map(poseFrame), ['full','upper','full','upper'])
})

test('the bundled MediaPipe Lite model matches the pinned float16 v1 bytes', () => {
  const file = readFileSync(new URL('../public/models/pose_landmarker_lite.task', import.meta.url))
  assert.equal(createHash('sha256').update(file).digest('hex'), '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')
})
