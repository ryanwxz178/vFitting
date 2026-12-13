import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeSurface, refineMask, type Joint, type Silhouette } from '../src/volume/mesh.ts'

const width = 96, height = 160
const pixel = (x: number, y: number) => y * width + x

// A front-facing figure with bent arms, two enclosed gaps and separated legs.
// Use MediaPipe indices, normalised coordinates and a modest forward nose offset.
function person(): Silhouette {
  const mask = new Uint8Array(width * height)
  const joints: Joint[] = Array.from({length: 33}, () => ({x: .5, y: .5, z: 0, visibility: 0}))
  function joint(i: number, x: number, y: number, z = 0) {
    joints[i] = {x: x / width, y: y / height, z, visibility: 1}
  }
  function fill(left: number, top: number, right: number, bottom: number) {
    for (let y = top; y <= bottom; y++) mask.fill(255, pixel(left, y), pixel(right, y) + 1)
  }
  joint(0, 48, 20, -.18)
  joint(2, 44, 17)
  joint(5, 52, 17)
  for (const [i,x,y] of [[7,40,20],[11,32,38],[13,23,59],[15,25,77],[19,32,78],
    [23,39,86],[25,38,116],[27,38,146],[31,32,150]]) {
    joint(i, x, y)
    joint(i + 1, width - x, y)
  }
  for (let y = 7; y <= 33; y++) {
    const r = Math.round(10 * Math.sqrt(1 - ((y - 20) / 13) ** 2))
    fill(48 - r, y, 48 + r, y)
  }
  fill(44, 29, 52, 36)
  fill(32, 35, 64, 91)
  fill(20, 36, 76, 44)
  fill(20, 43, 25, 78)
  fill(71, 43, 76, 78)
  fill(23, 75, 73, 80)
  fill(32, 92, 44, 151)
  fill(52, 92, 64, 151)
  return {width, height, mask, joints}
}

test('the front surface preserves photo coordinates and curves toward the viewer', () => {
  const { vertices, center, size, grounded } = makeSurface(person())
  assert.equal(vertices.length, width * height * 8)
  assert.ok(vertices.every(Number.isFinite))
  assert.ok(grounded)
  assert.ok(Math.abs(center[0] - .3) < .01 && Math.abs(center[1] + .5) < .01 && center[2] > 0)
  assert.ok(Math.abs(size[0] - .35) < .01 && Math.abs(size[1] - .9) < .01)
  const z = (x: number, y: number) => vertices[pixel(x, y) * 8 + 2]
  assert.ok(z(48, 54) > z(32, 54) + .02)
  assert.ok(z(48, 20) > z(39, 20) + .01)
  assert.ok(z(38, 120) > z(48, 120) + .01)
  assert.ok(vertices[pixel(36, 54) * 8 + 5] < 0 && vertices[pixel(60, 54) * 8 + 5] > 0)

  for (let i = 0; i < width * height; i++) {
    const [x,y,depth,u,v,nx,ny,nz] = vertices.subarray(i * 8, i * 8 + 8)
    const col = i % width, row = Math.floor(i / width)
    assert.ok(Math.abs(u - col / (width - 1)) < 1e-6 && Math.abs(v - row / (height - 1)) < 1e-6)
    assert.ok(Math.abs(x - u * width / height) < 1e-6 && Math.abs(y + v) < 1e-6)
    assert.ok(depth >= 0 && depth < .25 && nz > 0)
    if (!col || !row || col === width - 1 || row === height - 1) continue
    // Normals are normalised later in the shader. Check their direction against
    // the two actual vertex tangents, including the inverted image Y axis.
    for (const stride of [8, width * 8]) {
      const delta = (k: number) => vertices[i * 8 + stride + k] - vertices[i * 8 - stride + k]
      const dot = nx * delta(0) + ny * delta(1) + nz * delta(2)
      assert.ok(Math.abs(dot) < .01 * Math.hypot(nx,ny,nz) * Math.hypot(delta(0),delta(1),delta(2)))
    }
  }
})

test('triangles have front winding, bounded edges and no bridges across cutouts', () => {
  const {vertices, indices} = makeSurface(person())
  assert.ok(indices.length > 0 && indices.length % 3 === 0)
  const used = new Set(indices)
  for (const x of [23,48,73]) assert.ok(used.has(pixel(x, 60)))
  for (const x of [28,68]) assert.ok(!used.has(pixel(x, 60)))
  assert.ok(!used.has(pixel(48, 120)))
  for (let i = 0; i < indices.length; i += 3) {
    const [a,b,c] = indices.subarray(i, i + 3)
    for (const [p,q] of [[a,b],[b,c],[c,a]]) {
      assert.ok(p < width * height)
      const d = (k: number) => vertices[8*p+k] - vertices[8*q+k]
      assert.ok(Math.hypot(d(0),d(1)) < .01 && Math.abs(d(2)) < .03)
    }
    const x = (p: number) => vertices[8*p], y = (p: number) => vertices[8*p+1]
    assert.ok((x(b)-x(a))*(y(c)-y(a)) > (x(c)-x(a))*(y(b)-y(a)))
  }
})

test('joint depth is bounded and hidden ankles or a cropped hem suppress grounding', () => {
  const input = person()
  const elbow = pixel(23,59) * 8 + 2
  const base = makeSurface(input).vertices[elbow]
  input.joints[13].z = -10
  const near = makeSurface(input).vertices[elbow]
  assert.ok(near > base && near < .15)
  input.joints[13].z = -1e6
  assert.equal(makeSurface(input).vertices[elbow], near)
  input.joints[27].visibility = input.joints[28].visibility = 0
  assert.equal(makeSurface(input).grounded, false)
  const crop = person()
  const hem = makeSurface({...crop, height: 80, mask: crop.mask.slice(0, 80 * width),
    joints: crop.joints.map(j => ({...j, y: j.y * 2}))})
  assert.equal(hem.grounded, false)
  assert.ok(hem.vertices[pixel(48,79)*8+2] > 0)
})

test('large input keeps the full matte but limits geometry to 320 samples per axis', () => {
  const input = person()
  const mask = Uint8Array.from({length: input.mask.length * 9}, (_, i) =>
    input.mask[pixel(Math.floor(i % (3 * width) / 3), Math.floor(i / (9 * width)))])
  const large = makeSurface({...input, mask, width: width * 3, height: height * 3})
  assert.equal(large.vertices.length, 192 * 320 * 8)
  assert.ok(large.indices.every(i => i < 192 * 320))
  assert.deepEqual(large.mask, mask)
  assert.equal(large.width * large.height, mask.length)
})

test('colour refinement preserves fabric and clears uncertain background inside the arm', () => {
  const input = person()
  const rgba = new Uint8ClampedArray(input.mask.length * 4)
  input.mask.forEach((a, i) => rgba.set(a ? [20,50,90,255] : [232,231,235,255], 4*i))
  const cloth = pixel(32,60), gap = pixel(31,60)
  input.mask[cloth] = input.mask[gap] = 135
  const before = input.mask.slice()
  const refined = refineMask(input, rgba)
  assert.deepEqual(input.mask, before)
  // The antialiased boundary should put two equally uncertain samples on
  // opposite sides of the foreground cutoff used to build the surface.
  assert.ok(refined[cloth] >= 112 && refined[gap] < 112 && refined[cloth] - refined[gap] > 40)
  assert.equal(refined[pixel(48,60)], 255)
  assert.ok(refined[pixel(48,120)] < 16)
})

test('empty, implausibly small and malformed inputs cannot produce a mesh', () => {
  const input = person()
  const blank = new Uint8Array(width * height)
  assert.throws(() => makeSurface({...input, mask: blank}), /silhouette/i)
  blank.fill(255, pixel(30,40), pixel(50,42))
  assert.throws(() => makeSurface({...input, mask: blank}), /silhouette/i)
  assert.throws(() => makeSurface({...input, width: 10, mask: blank.slice(0,10 * height)}), /narrow/i)
  assert.throws(() => makeSurface({...input, mask: blank.slice(1)}), /pose/i)
  assert.throws(() => makeSurface({...input, joints: input.joints.slice(0,32)}), /pose/i)
  assert.throws(() => makeSurface({...input, width:95.5, mask:blank.slice(0,95.5*height)}), /pose/i)
  for (const field of ['x','y','z','visibility'] as const) {
    const invalid = person()
    invalid.joints[11][field] = NaN
    assert.throws(() => makeSurface(invalid), /pose/i)
  }
})

test('at the orbit limits neither side can fold back, pinch a face or stretch a sleeve', () => {
  const input = person()
  input.joints[13].z = -1
  input.joints[14].z = 1
  const {vertices, indices} = makeSurface(input)
  for (const yaw of [-22,22]) for (const pitch of [-10,10]) {
    const a = yaw*Math.PI/180, b = pitch*Math.PI/180
    const project = (i:number) => {
      const [x,y,z] = vertices.subarray(i*8,i*8+3)
      return [x*Math.cos(a)+z*Math.sin(a),y*Math.cos(b)-(z*Math.cos(a)-x*Math.sin(a))*Math.sin(b)]
    }
    for (let i=0; i<indices.length; i+=3) {
      const [u,v,w] = indices.subarray(i,i+3)
      const [x,y] = project(u), [bx,by] = project(v), [cx,cy] = project(w)
      const area = ((bx-x)*(cy-y)-(by-y)*(cx-x))*(width-1)*(height-1)*height/width
      assert.ok(area >= .68 && area <= 1.17, 'projected triangle area ratio '+area)
    }
    const left = project(pixel(44,17))[0] - project(pixel(41,17))[0]
    const right = project(pixel(55,17))[0] - project(pixel(52,17))[0]
    assert.ok(Math.max(left,right)/Math.min(left,right)<1.2)
  }
})

test('a light fabric edge missed by the pose mask can be recovered without taking in the backdrop', () => {
  const input = person()
  const rgba = new Uint8ClampedArray(input.mask.length*4)
  input.mask.forEach((a,i) => rgba.set(a ? [205,199,186,255] : [202,197,191,255], i*4))
  for (let y=99;y<143;y++) input.mask.fill(0,pixel(61,y),pixel(65,y))
  const result = refineMask(input,rgba)
  assert.ok(result[pixel(63,120)]>160)
  assert.ok(result[pixel(66,120)]<80)
})

test('an open stance clears background bridged by the mask while a skirt stays intact', () => {
  const input = person()
  const rgba = new Uint8ClampedArray(input.mask.length*4)
  input.mask.forEach((a,i) => rgba.set(a ? [90,80,20,255] : [190,190,190,255],i*4))
  for (let y=92;y<108;y++) input.mask.fill(255,pixel(45,y),pixel(52,y))
  const gap = refineMask(input,rgba)
  assert.ok(gap[pixel(48,100)]<60)
  for (let y=92;y<140;y++) input.mask.fill(255,pixel(45,y),pixel(52,y))
  const skirt = refineMask(input,rgba)
  assert.equal(skirt[pixel(48,100)],255)
})

test('a nearer sleeve moves relative to the chest, with no inverted triangles at the orbit limits', () => {
  const input = person()
  const bytes = Uint8Array.from(input.mask, (a,i) => !a ? 15 : i%width<29 ? 240 : i%width>67 ? 108 : 170)
  const {vertices,indices,center,size,hasDepth} = makeSurface(input,{width,height,bytes})
  assert.ok(hasDepth)
  const lens = 2.05*Math.max(.76,size[1])
  const project = (i:number,yaw:number,pitch=0) => {
    const a=yaw*Math.PI/180, b=pitch*Math.PI/180
    const z=vertices[8*i+2]-center[2]
    const x=(vertices[8*i]-center[0])*(1-z/lens)
    const y=(vertices[8*i+1]-center[1])*(1-z/lens)
    const depth=z*Math.cos(a)-x*Math.sin(a)
    const zoom=lens/(lens-y*Math.sin(b)-depth*Math.cos(b))
    return [zoom*(x*Math.cos(a)+z*Math.sin(a)),zoom*(y*Math.cos(b)-depth*Math.sin(b))]
  }
  // The same camera path on a translated card would give equal travel.
  const travel = (x:number) => project(pixel(x,60),22)[0]-project(pixel(x,60),-22)[0]
  assert.ok(travel(23)>travel(48)+.007)
  assert.ok(travel(48)>travel(73)+.007)
  for (const yaw of [-22,22]) for (const pitch of [-10,10]) {
    const points = Array.from({length:width*height},(_,i)=>project(i,yaw,pitch))
    for (let i=0;i<indices.length;i+=3) {
      const [x,y]=points[indices[i]], [u,v]=points[indices[i+1]], [s,t]=points[indices[i+2]]
      assert.ok((u-x)*(t-y) > (v-y)*(s-x))
    }
  }
  assert.equal(makeSurface(input,{width,height,bytes:bytes.fill(128)}).hasDepth,false)
})
