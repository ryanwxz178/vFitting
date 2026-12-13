import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hairMatte, includeHair, fillBackground } from '../src/live/background.ts'

const w=200, h=170
const index=(x:number,y:number)=>y*w+x
const wall=[197,195,190,255]

function portrait() {
  const rgba=new Uint8ClampedArray(w*h*4)
  const mask=new Uint8Array(w*h)
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const i=index(x,y)
    const head=x>=76 && x<=124 && y>=10 && y<=100
    const shirt=y>=108 && x>=53 && x<=147
    const fringe=x>=73 && x<76 && y>=18 && y<=78
    mask[i]=head || shirt || fringe ? 255 : 0
    rgba.set(head ? [52,46,38,255] : wall,4*i)
  }
  const line=(x:number,color:number[])=>{
    for (let y=25;y<=70;y++) rgba.set(color,4*index(x,y))
  }
  line(64,[50,47,41,255])
  line(58,[179,177,172,255])
  line(135,[192,139,115,255])
  line(138,[200,197,193,255])
  rgba.set(wall,4*index(100,56))
  const expanded=includeHair(rgba,mask,w,h,112,115)
  const background=fillBackground(rgba,expanded,w,h)
  return {rgba,mask,expanded,background}
}

test('hair opacity follows strands without capturing wall, skin or a false halo',()=>{
  const {rgba,mask,expanded,background}=portrait()
  const original=mask.slice()
  const fine=hairMatte(rgba,mask,expanded,background,w)
  assert.ok(fine[index(64,35)]>220)
  assert.ok(fine[index(58,35)]>115)
  assert.equal(fine[index(137,35)],0)
  assert.equal(fine[index(138,35)],0)
  assert.equal(fine[index(135,35)],0)
  assert.equal(fine[index(74,35)],0)
  assert.equal(fine[index(100,56)],255)
  assert.deepEqual(fine.subarray(w*105),mask.subarray(w*105))
  assert.ok(fine.every((a,i)=>a<=expanded[i]))
  assert.deepEqual(mask,original)
})

test('skip hair adjustment when the wall is unsuitable for expansion',()=>{
  const {rgba,mask}=portrait()
  for (let i=0;i<mask.length;i++) if (i%2) rgba.set([20,12,16,255],4*i)
  const expanded=includeHair(rgba,mask,w,h,112,115)
  assert.equal(expanded,mask)
  const background=fillBackground(rgba,expanded,w,h)
  assert.deepEqual(hairMatte(rgba,mask,expanded,background,w),mask)
  assert.deepEqual(hairMatte(rgba,mask,expanded.slice(),background,w),mask)
})
