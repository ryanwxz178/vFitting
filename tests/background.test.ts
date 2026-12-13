import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fillBackground, includeHair } from '../src/live/background.ts'

function frame(w: number, h: number, color: (x: number, y: number) => number[]) {
  const rgba = new Uint8ClampedArray(w*h*4)
  for (let i=0; i<w*h; i++) rgba.set(color(i%w, Math.floor(i/w)), i*4)
  return rgba
}

test('an empty mask makes an independent, byte-identical copy, including alpha', () => {
  const rgba = frame(7,5,(x,y) => [x*10,y*2,x*y,x+y])
  const out = fillBackground(rgba,new Uint8Array(35),7,5)
  assert.deepEqual(out,new Uint8Array(rgba))
  assert.notEqual(out.buffer,rgba.buffer)
})

test('soft edges, a missed fringe and tiny holes cannot imprint the garment on the wall', () => {
  const w = 193, h = 255, mask = new Uint8Array(w*h)
  const wall = [184,165,145,255]
  const rgba = frame(w,h,(x,y) => {
    const d = Math.max(Math.abs(x-96)-41, Math.abs(y-119)-81)
    mask[y*w+x] = d < 0 ? 255 : d === 0 ? 86 : d === 1 ? 20 : 0
    return d <= 2 ? [251,5,7,255] : wall
  })
  mask[124*w+96] = 0
  const original = rgba.slice(), matte = mask.slice()
  const out = fillBackground(rgba,mask,w,h)
  assert.deepEqual(rgba,original)
  assert.deepEqual(mask,matte)
  assert.ok(out.every((v,i) => v === wall[i%4]))
})

test('a tilted two-dimensional lighting gradient continues smoothly through an irregular subject', () => {
  const w = 101, h = 137, mask = new Uint8Array(w*h)
  const expected = frame(w,h,(x,y) => [30+x,12+y,x+y,255])
  const rgba = expected.slice()
  for (let y=12; y<h-15; y++) {
    for (let x=16; x<89; x++) {
      if ((x-50)**2 + .43*(y-69)**2 > 1024 && (x < 42 || x > 60)) continue
      mask[y*w+x] = 255
      rgba.set([0,255,0,255],(y*w+x)*4)
    }
  }
  const out = fillBackground(rgba,mask,w,h)
  let worst = 0
  for (let i=0; i<out.length; i++) worst = Math.max(worst,Math.abs(out[i]-expected[i]))
  assert.ok(worst <= 3, 'largest channel error was ' + worst)
})

test('a cropped subject cannot wrap colors between rows or introduce horizontal bands', () => {
  const w = 127, h = 98, mask = new Uint8Array(w*h)
  const rgba = frame(w,h,(x,y) => {
    if (x < 48) {
      mask[y*w+x] = 255
      return [255,0,255,255]
    }
    const v = x > 96 ? (y%2)*250 : 60 + (y%2)*12
    return [v,v,v,255]
  })
  const out = fillBackground(rgba,mask,w,h)
  let min = 255, max = 0
  for (let y=0; y<h; y++) {
    const v = out[4*(y*w+35)]
    min = Math.min(min,v)
    max = Math.max(max,v)
    assert.ok(v >= 60 && v <= 72)
    const start = 4*(y*w+65), end = 4*(y+1)*w
    assert.deepEqual(out.subarray(start,end),new Uint8Array(rgba.slice(start,end)))
  }
  assert.ok(max-min < 3, 'alternating pixels should fade inward instead of forming stripes')
})

test('no background gives opaque neutral pixels and tiny frames use any available background', () => {
  const rgba = frame(1,7,() => [240,10,70,255])
  const mask = new Uint8Array(7).fill(255)
  const out = fillBackground(rgba,mask,1,7)
  for (let i=0; i<out.length; i+=4) {
    assert.equal(out[i+3],255)
    assert.ok(Math.abs(out[i]-out[i+1]) < 5 && Math.abs(out[i]-out[i+2]) < 5)
  }
  mask[0] = 0
  rgba.set([12,22,32,255])
  const filled = fillBackground(rgba,mask,1,7)
  assert.ok(filled.every((v,i) => v === rgba[i%4]))
  assert.deepEqual(fillBackground(rgba,mask,7,1),filled)
})

test('invalid image and mask dimensions are rejected', () => {
  const pixels = new Uint8ClampedArray(12), mask = new Uint8Array(3)
  assert.throws(() => fillBackground(pixels,mask,1.5,2),RangeError)
  assert.throws(() => fillBackground(pixels,mask,3,2),RangeError)
  assert.throws(() => fillBackground(pixels,mask.slice(1),3,1),RangeError)
})

test('worker-size portrait preserves the visible background and smooth revealed edges', t => {
  const w = 672, h = 896, mask = new Uint8Array(w*h)
  const rgba = new Uint8ClampedArray(w*h*4)
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      const i = y*w+x
      const shirt = x>=180 && x<492 && y>=113 && y<765
      mask[i] = shirt ? 255 : 0
      rgba[i*4] = shirt ? 240 : 50+Math.floor(x/4)
      rgba[i*4+1] = shirt ? 0 : 90+Math.floor(y/8)
      rgba[i*4+2] = shirt ? 40 : 184
      rgba[i*4+3] = 255
    }
  }
  const start = performance.now()
  const out = fillBackground(rgba,mask,w,h)
  t.diagnostic('672x896 fill took ' + (performance.now()-start).toFixed(1) + ' ms')
  assert.equal(out.length,rgba.length)
  const warm = performance.now()
  const repeat = fillBackground(rgba,mask,w,h)
  t.diagnostic('Repeat fill took ' + (performance.now()-warm).toFixed(1) + ' ms')
  assert.deepEqual(out,repeat)
  let error = 0
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      const i = y*w+x
      if (x<160 || x>=512 || y<93 || y>=785) {
        for (let c=0; c<4; c++) if (out[i*4+c] !== rgba[i*4+c]) assert.fail('background changed at ' + i)
      }
      if (x>206 && x<466 && y>139 && y<739) continue
      error = Math.max(error,Math.abs(out[i*4]-50-Math.floor(x/4)),
        Math.abs(out[i*4+1]-90-Math.floor(y/8)),Math.abs(out[i*4+2]-184))
    }
  }
  assert.ok(error<=3,'largest visible edge error was ' + error)
})

test('loose strands move with the face on a plain wall without pulling in a patterned wall', () => {
  const w=200, h=170
  const mask = new Uint8Array(w*h)
  const rgba = frame(w,h,(x,y) => {
    if (x>=76 && x<=124 && y>10 && y<90) mask[y*w+x]=255
    const hair = x===64 && y>30 && y<70
    return mask[y*w+x] || hair ? [40,31,32,255] : [197,195,190,255]
  })
  const matte = includeHair(rgba,mask,w,h,112,115)
  assert.ok(matte[60*w+64]>180)
  assert.equal(matte[60*w+20],0)
  assert.equal(mask[60*w+64],0)
  const filled=fillBackground(rgba,matte,w,h)
  assert.ok(filled[(60*w+64)*4]>190)
  const patterned=frame(w,h,x=>x%2 ? [30,80,10,255] : [255,245,180,255])
  assert.deepEqual(includeHair(patterned,mask,w,h,112,115),mask)
})
