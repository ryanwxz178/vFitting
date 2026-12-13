import { shapeFromDepth, type DepthMap } from '../depth/field.ts'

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
  hasDepth: boolean
}

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(v, b))

// Refine uncertain mask edges using nearby pixels of the same colour. The
// full-resolution photo remains the texture; only the opacity is filtered.
export function refineMask({mask, width, height, joints}: Silhouette, rgba: Uint8ClampedArray) {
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
  // Between separated legs a pose mask often bridges the top and bottom of
  // the opening. Broaden the search only when we can see background between
  // the knees. Keep the high-confidence outer garment protected elsewhere.
  const gap = new Uint8Array(mask.length)
  if ([23,24,25,26,27,28].every(i=>joints[i].visibility>.55)) {
    const kneeX = Math.round((joints[25].x+joints[26].x)*width/2)
    const kneeY = Math.round((joints[25].y+joints[26].y)*height/2)
    if (kneeX>=0 && kneeX<width && mask[kneeY*width+kneeX]<100) {
      const legX = (side:number, y:number) => {
        const start = y < joints[25+side].y ? 23+side : 25+side
        const a=joints[start], b=joints[start+2]
        return width*(a.x + (b.x-a.x)*clamp((y-a.y)/Math.max(.001,b.y-a.y)))
      }
      const top=Math.max(joints[23].y,joints[24].y)
      const bottom=Math.min(joints[27].y,joints[28].y)
      for (let y=Math.max(0,Math.ceil(top*height));y<Math.min(height,bottom*height);y++) {
        const l=legX(0,y/height), r=legX(1,y/height), inset=Math.abs(l-r)*.1
        gap.fill(1,y*width+Math.round(clamp(Math.min(l,r)+inset,0,width)),y*width+Math.round(clamp(Math.max(l,r)-inset,0,width)))
      }
    }
  }
  const cost = Float32Array.from(mask, a => a < 28 ? 0 : 1)
  function relax(i: number, j: number) {
    if (cost[j] >= cost[i]) return
    const delta = (rgba[i*4]-rgba[j*4])**2 + (rgba[i*4+1]-rgba[j*4+1])**2 + (rgba[i*4+2]-rgba[j*4+2])**2
    cost[i] = Math.min(cost[i], cost[j] + (gap[i] ? .003 + Math.max(0,delta-14)/95 : .006 + Math.max(0,delta-8)/100))
  }
  for (const step of [1,-1,1,-1]) {
    let i = step === 1 ? 0 : mask.length-1
    for (let y=0; y<height; y++) {
      for (let x=0; x<width; x++, i+=step) {
        if (cost[i] === 0 || (!gap[i] && mask[i] > 248)) continue
        if (x) relax(i,i-step)
        if (y) relax(i,i-step*width)
      }
    }
  }
  for (let i=0; i<refined.length; i++) {
    const keep = clamp((cost[i]-.26)/.53 + Math.max(0,(refined[i]-204)/65)*(gap[i] ? clamp((cost[i]-.19)/.3) : 1))
    refined[i] = Math.round(Math.min(255, refined[i]*(1 + .22*cost[i]))*keep)
  }
  extendFabric(refined, rgba, width, height, joints)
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

// The pose mask sometimes ends in the middle of a pale sleeve/trouser leg.
// On a smooth backdrop follow a *connected* colour change for a short distance
// beyond each outside edge. Skip textured scenes and edges at the photo crop.
function extendFabric(mask: Uint8Array, rgba: Uint8ClampedArray, w:number, h:number, joints:Joint[]) {
  const band = Math.round(w*.065)
  const sample = Math.max(4, Math.round(w*.02))
  const edges = new Int32Array(h*2).fill(-1)
  const top = Math.max(2, Math.floor(Math.min(joints[11].y,joints[12].y)*h))
  const bottom = Math.min(h-2, ...[27,28].map(i => joints[i].visibility>.5 ? (joints[i].y+.021)*h : h))
  for (let y=top; y<bottom; y++) for (const step of [-1,1]) {
    const end = y*w + (step === 1 ? w-1 : 0)
    let edge = end
    while (Math.abs(edge-end)<w && mask[edge]<140) edge -= step
    const margin = Math.abs(end-edge)
    if (margin > w-4 || margin < band+sample) continue
    let r=0, g=0, b=0, square=0
    for (let dx=band; dx<band+sample; dx++) {
      const i = (edge+dx*step)*4
      r+=rgba[i]; g+=rgba[i+1]; b+=rgba[i+2]
      square+=rgba[i]**2+rgba[i+1]**2+rgba[i+2]**2
    }
    r/=sample; g/=sample; b/=sample
    if (square/sample-r*r-g*g-b*b > 26) continue
    // A high contrast boundary is already reliable. Avoid absorbing shadows
    // or colour bleed from a saturated garment into its outline.
    const inside = (edge-step*3)*4
    if (Math.abs(rgba[inside+1]-g)>40 || Math.abs((rgba[inside]-rgba[inside+2])-(r-b))>21) continue
    let last = 0
    for (let dx=0; dx<band && dx-last<=2; dx++) {
      let brightness=0, chroma=0
      for (let dy=-2;dy<=2;dy++) {
        const i = (edge+dx*step+dy*w)*4
        brightness+=rgba[i+1]-g
        chroma+=rgba[i]-rgba[i+2]-(r-b)
      }
      if (Math.abs(chroma)>18 || Math.abs(brightness)>38) last=dx
    }
    if (last>1 && last<band-1) edges[2*y+(step+1)/2]=edge-y*w+step*last
  }
  // Require agreement between adjacent rows before extending a contour.
  for (let y=3; y<h-3; y++) for (const step of [-1,1]) {
    const k = 2*y+(step+1)/2
    const votes = [edges[k-4],edges[k-2],edges[k],edges[k+2],edges[k+4]].filter(x=>x>=0).sort((a,b)=>a-b)
    if (votes.length<3) continue
    const x = votes[votes.length>>1]
    const row = y*w
    let start=x
    while (start>=0 && start<w && Math.abs(x-start)<=band && mask[row+start]<200) start-=step
    if (start<0 || start>=w || Math.abs(x-start)>band) continue
    mask.fill(255,row+Math.min(start,x),row+Math.max(start,x)+1)
  }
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
    const fabric = unit * .34 * (1 - Math.exp(-edge / (unit*.24)))
    const depth = .52*z*rim + .56*fabric
    if (hasFace) {
      const r2 = ((x-head.x)/rx)**2 + ((y-head.y)/ry)**2
      if (r2 < 1.85) {
        // Share one shallow surface across both eyes, cheekbones and jaw.
        // Deep eye sockets and a sharp nose cannot be inferred from one view.
        const noseR2 = ((x-nose.x)/(.42*rx))**2 + ((y-nose.y)/(.56*ry))**2
        const face = unit*.235 + rx*(.06*Math.exp(-noseR2)-.11*r2-.06*r2*r2)
        return depth + (face-depth)*clamp((1.85-r2)*1.45)
      }
    }
    return depth
  }}
}

// Upper envelope of shallow cones around the depth samples. Bound the slope
// even across the matte boundary so the last visible triangle cannot turn
// inside out. Extending depth under transparent pixels doesn't extend opacity.
function constrainSlope(z: Float32Array, w:number, h:number, slope:number) {
  for (const step of [1,-1]) {
    let i=step===1 ? 0 : z.length-1
    for (let y=0; y<h; y++) for (let x=0; x<w; x++,i+=step) {
      if (x) z[i]=Math.max(z[i],z[i-step]-slope)
      if (!y) continue
      const above = i-w*step
      z[i]=Math.max(z[i],z[above]-slope)
      if (x) z[i]=Math.max(z[i],z[above-step]-slope*Math.SQRT2)
      if (x+1<w) z[i]=Math.max(z[i],z[above+step]-slope*Math.SQRT2)
    }
  }
}

// Surface is deliberately open at the back. UVs sample only visible material.
export function makeSurface(input: Silhouette, map?:DepthMap, coverage=input.mask): Surface {
  const {width, height, mask, joints} = input
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    joints.length < 33 || width*height !== mask.length || !joints.every(j =>
      [j.x,j.y,j.z,j.visibility].every(Number.isFinite))) throw Error('No pose')
  const scale = Math.min(1, 320 / Math.max(width,height))
  const w = Math.round(width*scale), h = Math.round(height*scale)
  if (Math.min(w,h) < 16) throw Error('Image too narrow')
  const alpha = new Uint8Array(w*h)
  const visible = new Uint8Array(w*h)
  let left=w, right=0, top=h, bottom=0
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      const i = y*w+x
      const pixel=Math.round(y*(height-1)/(h-1))*width + Math.round(x*(width-1)/(w-1))
      alpha[i] = mask[pixel]
      visible[i]=coverage[pixel]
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
  const measured=map && shapeFromDepth(map,d,w,h,body.unit)
  const eyeY=(joints[2].y+joints[5].y)*.5*h
  const eyeX=(joints[2].x+joints[5].x)*.5*w
  const headRadius=clamp(distance(joints[7],joints[8])*w*.72,body.unit*.22,body.unit*.32)
  for (let i=0; i<z.length; i++) if (d[i]) {
    const x=i%w,y=Math.floor(i/w)
    const prior=body.at(x,y,d[i])
    if (!measured) { z[i]=prior; continue }
    // Keep the face coherent and retain fabric relief around the hem. In
    // particular the depth discontinuity at a silhouette is not a real fold.
    const face=clamp(1.7-((x-eyeX)/headRadius)**2-((y-eyeY)/(headRadius*1.35))**2)
    const blend=(.78-.59*face)*clamp(d[i]/(body.unit*.075),.28,1)
    z[i]=prior*1.13*(1-blend)+measured[i]*blend
  }
  constrainSlope(z,w,h,measured ? .61 : .37)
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
    if (x+1<w && y+1<h && (visible[i] || visible[i+1] || visible[i+w] || visible[i+w+1])) {
      faces.set([i,i+w,i+1, i+1,i+w,i+w+1],count)
      count+=6
    }
  }
  return { width, height, mask, vertices, indices:faces.slice(0,count),
    center: [(left+right)/(2*(w-1))*width/height,-(top+bottom)/(2*(h-1)),body.unit*.14/h],
    size: [(right-left)/(w-1)*width/height, (bottom-top)/(h-1)],
    hasDepth:!!measured,
    grounded: bottom < h-1 && [27,28].some(i => joints[i].visibility > .55 && joints[i].y < 1) }
}
