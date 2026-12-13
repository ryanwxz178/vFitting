import assert from 'node:assert/strict'
import { test } from 'node:test'
import { path } from '../src/live/motion.ts'

test('Live camera starts and ends at the photo, easing through both sides without jumps', () => {
  const start={x:0,y:0,push:0}
  assert.deepEqual(path(0),start)
  assert.deepEqual(path(1),start)
  assert.deepEqual(path(1.1),start)
  let prev=start
  for(let i=0;i<=360;i++) {
    const point=path(i/360)
    assert.ok(Math.abs(point.x)<=1 && Math.abs(point.y)<=1 && point.push>=0 && point.push<=1)
    assert.ok(Math.hypot(point.x-prev.x,point.y-prev.y,point.push-prev.push)<.025)
    prev=point
  }
  assert.ok(path(.3).x>.9 && path(.7).x<-.9)
  assert.ok(Math.abs(path(.001).x)<.0001 && Math.abs(path(.999).x)<.0001)
})
