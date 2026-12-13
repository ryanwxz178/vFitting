export type Joint = { x: number; y: number; z: number; visibility: number }
export type Silhouette = {
  width: number
  height: number
  mask: Uint8Array
  joints: Joint[]
}

// XYZ in image-height units, UV in the source photo and a smooth front normal.
export type Surface = {
  vertices: Float32Array
  indices: Uint32Array
  mask: Uint8Array
  width: number
  height: number
  center: [number, number, number]
  size: [number, number]
  grounded: boolean
}

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(v, b))

// Refine uncertain mask edges using nearby pixels of the same colour. The
// full-resolution photo remains the texture; only the opacity is filtered.
export function refineMask({mask, width, height}: Silhouette, rgba: Uint8ClampedArray) {
  const refined = mask.slice()
  const stride = Math.max(1, Math.round(Math.max(width, height) / 260))
  const radius = stride * 5
  for (let i = 0; i < mask.length; i++) {
    const x = i % width, y = Math.floor(i / width)
    if ((mask[i] === 0 || mask[i] === 255) &&
      mask[i - radius] === mask[i] && mask[i + radius] === mask[i] &&
      mask[i - radius * width] === mask[i] && mask[i + radius * width] === mask[i]) continue
    let total = 0, mass = 0
    for (let dy = -radius; dy <= radius; dy += stride) {
      if (y + dy < 0 || y + dy >= height) continue
      for (let dx = -radius; dx <= radius; dx += stride) {
        if (x + dx < 0 || x + dx >= width) continue
        const j = i + dy * width + dx
        const dr = rgba[i*4] - rgba[j*4]
        const dg = rgba[i*4+1] - rgba[j*4+1]
        const db = rgba[i*4+2] - rgba[j*4+2]
        const diff = (dr*dr + dg*dg + db*db) / 1800
        const weight = 1 / ((1 + diff*diff) * (1 + (dx*dx + dy*dy) / (radius*radius)))
        total += weight
        mass += weight * mask[j]
      }
    }
    let probability = mass / total
    if (probability > 12 && probability < 239) {
      // Local background samples also disambiguate a dark bun, light trousers
      // and narrow gaps that the coarse mask labels with similar confidence.
      let n = 0, red = 0, green = 0, blue = 0, squared = 0
      for (let dy = -radius*3; dy <= radius*3; dy += radius) {
        if (y+dy < 0 || y+dy >= height) continue
        for (let dx = -radius*3; dx <= radius*3; dx += radius) {
          const j = i + dy*width + dx
          if (x+dx < 0 || x+dx >= width || mask[j] > 30) continue
          const r = rgba[j*4], g = rgba[j*4+1], b = rgba[j*4+2]
          red += r
          green += g
          blue += b
          squared += r*r+g*g+b*b
          n++
        }
      }
      if (n >= 4) {
        const variance = (squared - (red*red + green*green + blue*blue)/n) / n
        const gap = (red/n-rgba[i*4])**2 + (green/n-rgba[i*4+1])**2 + (blue/n-rgba[i*4+2])**2
        if (gap > Math.max(6*variance,600)) probability += Math.min(116,probability)
      }
    }
    refined[i] = Math.round(clamp(probability,0,255))
  }
  // Connect uncertain regions to known background only along smooth colour
  // paths. This separates pale trousers from a studio backdrop even inside
  // narrow leg gaps, without using a global colour key.
  const cost = Float32Array.from(mask, a => a < 28 ? 0 : 1)
  function relax(i: number, j: number) {
    if (cost[j] >= cost[i]) return
    const delta = (rgba[i*4]-rgba[j*4])**2 + (rgba[i*4+1]-rgba[j*4+1])**2 + (rgba[i*4+2]-rgba[j*4+2])**2
    cost[i] = Math.min(cost[i], cost[j] + .006 + Math.max(0,delta-8)/100)
  }
  for (const step of [1,-1,1,-1]) {
    let i = step === 1 ? 0 : mask.length-1
    for (let y=0; y<height; y++) {
      for (let x=0; x<width; x++, i+=step) {
        if (cost[i] === 0 || mask[i] > 248) continue
        if (x) relax(i,i-step)
        if (y) relax(i,i-step*width)
      }
    }
  }
  for (let i=0; i<refined.length; i++) {
    const keep = clamp((cost[i]-.26)/.53 + Math.max(0,(refined[i]-204)/65))
    refined[i] = Math.round(Math.min(255, refined[i]*(1 + .22*cost[i]))*keep)
  }
  const matte = refined.slice()
  for (const step of [1,width,1,width]) {
    for (let i=2*width; i<refined.length-2*width; i++) {
      if (i%width < 2 || i%width >= width-2) continue
      matte[i] = (refined[i]*6 + 4*(refined[i+step] + refined[i-step]) +
        refined[i+2*step] + refined[i-2*step])/16
    }
    refined.set(matte)
  }
  return refined
}

// Approximate distance to the nearest silhouette edge. A photo boundary isn't an
// edge of the body: a cropped sweater must keep its volume at the bottom.
function interiorDistance(alpha: Uint8Array, w: number, h: number) {
  const d = Float32Array.from(alpha, a => a < 112 ? 0 : w + h)
  for (const step of [1,-1]) {
    let i = step === 1 ? 0 : d.length - 1
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += step) {
        if (x) d[i] = Math.min(d[i], d[i-step]+1)
        if (y) {
          const prev = i - w*step
          d[i] = Math.min(d[i], d[prev]+1)
          if (x) d[i] = Math.min(d[i], d[prev-step]+Math.SQRT2)
          if (x+1 < w) d[i] = Math.min(d[i], d[prev+step]+Math.SQRT2)
        }
      }
    }
  }
  return d
}

type Point = { x: number; y: number; z: number }
function mid(a: Point, b: Point) {
  return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, z: (a.z+b.z)/2 }
}
function distance(a: Point, b: Point) {
  return Math.hypot(a.x-b.x, a.y-b.y)
}

// Loft elliptical cross-sections along the torso and sweep tapered sections
// along each visible limb. Joint Z is a weak ordering cue, not a measurement.
function anatomy(joints: Joint[], w: number, h: number) {
  const origin = (joints[11].z + joints[12].z) / 2
  const p = joints.map(j => ({x: j.x*w, y: j.y*h, z: (origin-j.z)*w}))
  const shoulders = mid(p[11],p[12]), hips = mid(p[23],p[24])
  const unit = clamp(Math.max(distance(p[11],p[12]), distance(p[7],p[8])*1.85), h*.08, h*.8)
  for (const v of p) v.z = clamp(v.z*.24, -unit*.32, unit*.32)
  shoulders.z = 0
  hips.z = (p[23].z+p[24].z)/2
  const sections: Array<(x:number,y:number) => number> = []
  function sweep(a: Point, b: Point, r0: number, r1: number, depth: number) {
    const dx = b.x-a.x, dy = b.y-a.y, lengthSq = Math.max(1,dx*dx+dy*dy)
    sections.push((x,y) => {
      const axis = ((x-a.x)*dx + (y-a.y)*dy)/lengthSq
      const t = clamp(axis)
      const radius = unit*(r0 + t*(r1-r0))
      const shoulderCap = a === shoulders && axis < 0 ? 4*axis*axis*lengthSq : 0
      const r2 = ((x-a.x-dx*t)**2 + (y-a.y-dy*t)**2 + shoulderCap)/(radius*radius)
      if (r2 >= 1) return 0
      return Math.sqrt(1-r2) * (radius*depth + a.z + (b.z-a.z)*t)
    })
  }
  const waist = mid(shoulders, hips)
  sweep(shoulders,waist,.54,.43,.56)
  sweep(waist,hips,.43,.5,.6)
  for (const side of [0,1]) {
    for (const [from,to,r1,r2] of [[11,13,.165,.13],[13,15,.13,.095],[15,19,.095,.09],
      [23,25,.25,.18],[25,27,.18,.11],[27,31,.11,.1]]) {
      if (joints[from+side].visibility > .4 && joints[to+side].visibility > .25) {
        sweep(p[from+side],p[to+side],r1,r2,1)
      }
    }
  }
  const eye = mid(p[2], p[5])
  const head = mid(eye, mid(p[7],p[8]))
  const rx = clamp(distance(p[7],p[8]) * .7, unit*.22, unit*.32)
  const ry = rx * 1.32
  const nose = p[0]
  const hasFace = joints[0].visibility > .55 && joints[2].visibility > .4 && joints[5].visibility > .4
  return {unit, at(x:number, y:number, edge:number) {
    // Round off the silhouette, including loose fabric beyond the joint model.
    const rim = Math.sqrt(clamp(edge/(unit*.1)))
    let z = 0
    for (const section of sections) z = Math.max(z, section(x,y))
    if (hasFace) {
      const r2 = ((x-head.x)/rx)**2 + ((y-head.y)/ry)**2
      if (r2 < 1) {
        const noseR2 = ((x-nose.x)/(.24*rx))**2 + ((y-nose.y)/(.36*ry))**2
        z = Math.max(z, rx*(.88*Math.sqrt(1-r2)+.15*Math.exp(-noseR2)))
      }
    }
    const fabric = unit * .34 * (1 - Math.exp(-edge / (unit*.24)))
    return .6*z*rim + .65*fabric
  }}
}

// Surface is deliberately open at the back. UVs sample only visible material.
export function makeSurface(input: Silhouette): Surface {
  const {width, height, mask, joints} = input
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    joints.length < 33 || width*height !== mask.length || !joints.every(j =>
      [j.x,j.y,j.z,j.visibility].every(Number.isFinite))) throw Error('No pose')
  const scale = Math.min(1, 320 / Math.max(width,height))
  const w = Math.round(width*scale), h = Math.round(height*scale)
  if (Math.min(w,h) < 16) throw Error('Image too narrow')
  const alpha = new Uint8Array(w*h)
  let left=w, right=0, top=h, bottom=0
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      const i = y*w+x
      alpha[i] = mask[Math.round(y*(height-1)/(h-1))*width + Math.round(x*(width-1)/(w-1))]
      if (alpha[i] < 112) continue
      left=Math.min(left,x)
      right=Math.max(right,x)
      top=Math.min(top,y)
      bottom=Math.max(bottom,y)
    }
  }
  if (bottom-top < h*.15 || right-left < w*.05) throw Error('No silhouette')
  const body = anatomy(joints,w,h)
  const d = interiorDistance(alpha,w,h)
  let z = new Float32Array(w*h)
  let temp = new Float32Array(w*h)
  for (let i=0; i<z.length; i++) if (d[i]) z[i] = body.at(i%w, Math.floor(i/w), d[i])
  // Smooth joints at intersections before estimating the surface normals.
  for (let pass=0; pass<5; pass++) {
    for (let i=0; i<z.length; i++) {
      const x = i%w
      temp[i] = (4*z[i] + (x ? z[i-1] : z[i]) + (x+1 < w ? z[i+1] : z[i]) +
        (z[i-w] ?? z[i]) + (z[i+w] ?? z[i])) / 8
    }
    const swap=z
    z=temp
    temp=swap
  }
  const vertices = new Float32Array(w*h*8)
  const faces = new Uint32Array((w-1)*(h-1)*6)
  let count=0
  for (let i=0; i<w*h; i++) {
    const x=i%w, y=Math.floor(i/w), u=x/(w-1), v=y/(h-1)
    const nx = ((x ? z[i-1] : z[i]) - (x+1<w ? z[i+1] : z[i])) * .5
    const ny = ((z[i+w] ?? z[i]) - (z[i-w] ?? z[i])) * .5
    vertices.set([u*width/height, -v, z[i]/h, u, v, nx, ny, 1], i*8)
    if (x+1<w && y+1<h && (alpha[i] || alpha[i+1] || alpha[i+w] || alpha[i+w+1])) {
      faces.set([i,i+w,i+1, i+1,i+w,i+w+1],count)
      count+=6
    }
  }
  return { width, height, mask, vertices, indices:faces.slice(0,count),
    center: [(left+right)/(2*(w-1))*width/height,-(top+bottom)/(2*(h-1)),body.unit*.14/h],
    size: [(right-left)/(w-1)*width/height, (bottom-top)/(h-1)],
    grounded: bottom < h-1 && [27,28].some(i => joints[i].visibility > .55 && joints[i].y < 1) }
}
