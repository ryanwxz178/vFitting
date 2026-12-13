import { validProfile, type Profile } from './profile'
import type { Box, Layout } from './generate'
import { drawHand } from './hand'
import rigs from './rigs.json'

type Point = [number, number]
type Rig = {
  s: Point; h: Point; a: number; back: boolean; upper: boolean; behind: number[]; frontLegs: boolean
  arms: number[][]; legs: number[][]; hands: [string, number][]
}
type Context = CanvasRenderingContext2D
type Fill = string | CanvasGradient

const clip = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const direction = (a: Point, b: Point) => Math.atan2(a[0] - b[0], b[1] - a[1])
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])

// All joints in the pose catalog are in the same 2D coordinate system as the sketches.
function at(c: Context, point: Point, angle: number, draw: () => void) {
  c.save()
  c.translate(...point)
  c.rotate(angle)
  draw()
  c.restore()
}

function paint(c: Context, d: string, fill: Fill, stroke?: string, width = .2) {
  const shape = new Path2D(d)
  c.fillStyle = fill
  c.fill(shape)
  if (stroke) {
    c.lineWidth = width
    c.strokeStyle = stroke
    c.stroke(shape)
  }
  return shape
}

function line(c: Context, d: string, width: number, color: string) {
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke(new Path2D(d))
}

function folds(c: Context, radius: number) {
  const shade = c.createLinearGradient(-radius, 0, radius, 0)
  for (const [position, color] of [
    [0, '#1f0e093d'], [.14, '#ffffff14'], [.38, '#ffffff0c'],
    [.68, '#26170e08'], [.88, '#25121020'], [1, '#170d115c'],
  ] as const) shade.addColorStop(position, color)
  return shade
}

function sample(img: HTMLImageElement, box: Box): Box {
  const [l, t, r, b] = box
  return [l * img.width / 1000, t * img.height / 1000, (r - l) * img.width / 1000, (b - t) * img.height / 1000]
}

// A model can include a sleeve or a sliver of background in the chest box.
// Find a continuous patch through its centre before mapping that fabric to the body.
function fabricBox(photo: HTMLImageElement, layout: Layout): Box {
  const rect = sample(photo, layout.torso)
  if (layout.kind !== 'top' && layout.kind !== 'dress') return rect
  const side = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(photo,...rect,0,0,side,side)
  const data = ctx.getImageData(0,0,side,side).data
  const rgb = [1,3,5].map(i => parseInt(layout.color.slice(i,i+2),16))
  const match = (x: number, y: number) => {
    const offset = 4*(y*side+x)
    return Math.hypot(data[offset]-rgb[0],data[offset+1]-rgb[1],data[offset+2]-rgb[2]) < 105
  }
  const left: number[] = [], right: number[] = []
  const median = (values: number[]) => values.sort((a,b) => a-b)[Math.floor(values.length/2)]
  for (let y=45; y<103; y+=2) {
    const edge = (step: number) => {
      let misses = 0
      for (let x=64; x>=0 && x<side; x+=step) {
        if (match(x,y)) misses = 0
        else if (++misses > 4) return x-step*4
      }
      return step < 0 ? 0 : side
    }
    const l = edge(-1), r = edge(1)
    if (r - l > 48) { left.push(l); right.push(r) }
  }
  if (left.length < 17) return rect
  const [x,y,w,h] = rect
  const l = median(left), r = median(right)
  let last = side
  for (let row=side-1; row>side*.7; row--) {
    let count = 0
    for (let col=l; col<r; col++) if (match(col,row)) count++
    if (count >= (r-l)*.55) break
    last = row
  }
  return [x + l*w/side, y, w*(r-l)/side, h*last/side]
}

function portrait(ctx: Context, photo: HTMLImageElement, layout: Layout) {
  const [hx, hy, hw, hh] = sample(photo, layout.head)
  const [fx, fy, fw, fh] = sample(photo, layout.face)
  const mid = (fx + fw/2)*.68 + (hx + hw/2)*.32
  const top = Math.max(0, hy - hh*.035)
  const height = Math.min(photo.height - top, Math.max(hy + hh*.98, fy + fh + .018*fh) - top)
  const radius = clip((fw + .31*height) / height * 13, 7.3, 11.4)
  const cut = document.createElement('canvas')
  cut.width = 336
  cut.height = 416
  const mask = cut.getContext('2d', { willReadFrequently:true })!
  const zoom = cut.height / height
  mask.drawImage(photo, cut.width/2 - mid*zoom, -top*zoom, photo.width*zoom, photo.height*zoom)
  // Feather plain backgrounds at the outer edge only. Stop the scan at hair
  // or the protected face region, so similar skin tones remain intact.
  const pixels = mask.getImageData(0,0,cut.width,cut.height)
  const rgba = pixels.data
  for (let y=0; y<cut.height; y++) {
    const row = y * cut.width
    const protect = Math.max(0, 1 - ((y-(fy+fh*.49-top)*zoom)/(fh*.52*zoom))**2)
    const limit = Math.floor(cut.width/2 - .45 * fw * zoom * Math.sqrt(protect))
    for (const step of [-1,1]) {
      const start = (row + (step < 0 ? cut.width-1 : 0))*4
      if (rgba[start+3] === 0) continue
      for (let i=0; i<limit; i++) {
        const index = start + step*i*4
        const diff = Math.max(...[0,1,2].map(k => Math.abs(rgba[index+k] - rgba[start+k])))
        if (diff > 42) break
        rgba[index+3] *= clip((diff - 13) / 29,0,1)
      }
    }
  }
  mask.putImageData(pixels,0,0)
  ctx.save()
  ctx.translate(0,-26)
  ctx.scale(radius,1)
  ctx.clip(new Path2D('M0 0 C-.73 0 -1 4 -1 11 Q-1 16 -.78 19 C-.64 22 -.32 26 0 26 C.32 26 .64 22 .78 19 Q1 16 1 11 C1 4 .73 0 0 0Z'))
  ctx.scale(1/radius,1)
  ctx.drawImage(cut,-10.5,0,21,26)
  ctx.restore()
}

function sneaker(c: Context, ankle: Point, side: number, angle: number) {
  at(c, ankle, angle * Math.PI / 180, () => {
    c.scale(side, 1)
    paint(c, 'M-5 -1 Q-4 -4 0 -2 L4 -3 Q6 1 12 3 Q15 3.5 14 6 L-5 6Z', '#f1eee6', '#7a756c')
    paint(c, 'M-5 4 Q4 5 14 4 L14 6.4 Q6 7 -5 6Z', '#fcfaf6', '#9a978f')
    paint(c, 'M-4 -1 L2 3 L-4 3Z', '#b7b4ad')
    line(c, 'M5 0L3 1 M7 1L4.6 2 M9 2L7 3', .52, '#a29f98')
  })
}

// Dress each segment in its own coordinate system. Fabric samples come from the
// identified product, even on angled upper arms and bent knees.
function segment(c: Context, from: Point, to: Point, r1: number, r2: number, color: string,
  fabric?: HTMLImageElement, src?: Box, opacity = 1, cuff = false) {
  const h = distance(from, to)
  if (h < .2) return
  at(c, from, direction(from, to), () => {
    const path = paint(c, `M${-r1} 0 Q${-r1} ${-r1} 0 ${-r1} Q${r1} ${-r1} ${r1} 0 L${r2} ${h} ` +
      (cuff ? 'Q0 ' + (h + .8) + ' ' + -r2 + ' ' + h : 'Q0 ' + (h + 1.66 * r2) + ' ' + -r2 + ' ' + h) +
      'Z', color)
    c.clip(path)
    const r = Math.max(r1, r2)
    if (fabric && src) {
      c.globalAlpha = opacity
      c.drawImage(fabric, ...src, -r, -r1, 2 * r, h + r1 + r2)
      c.globalAlpha = 1
    }
    c.fillStyle = folds(c, r)
    c.fillRect(-r, -r, 2 * r, h + 2 * r)
    if (cuff) {
      line(c, `M${-r2} ${h-1.5} q${r2} .7 ${2*r2} 0`, .25, '#0003')
      line(c, `M${-r2} ${h-1.2} q${r2} .7 ${2*r2} 0`, .18, '#fff4')
    }
  })
}

export function renderLook(selfie: HTMLImageElement, product: HTMLImageElement, layout: Layout, profile: Profile, poseId: string) {
  if (!validProfile(profile)) throw new Error('请先填写完整身材数据')
  const rig = (rigs as unknown as Record<string, Rig>)[poseId]
  if (!rig) throw new Error('姿势无法使用，请重新选择')
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1440
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法合成图片，请重新打开应用')
  const c = context
  const { s, h, arms, legs } = rig
  const { kind, sleeve, skin, color, bottom, length, fit } = layout
  const tops = kind === 'top' || kind === 'dress'
  const skirt = kind === 'skirt' || kind === 'dress'
  const height = Number(profile.height)
  // Calibrate silhouette widths relative to stature, bounded for stability on
  // unusual proportions. This is an illustration, not a clothing size predictor.
  const build = clip(Math.sqrt(Number(profile.weight) / 58) * 166 / height, .75, 1.5)
  const ease = fit === 'loose' ? 1.14 : fit === 'fitted' ? .96 : 1.04
  const width = (measure: string) => clip(Number(measure) / height * 28.5, 8, 25)
  const chest = width(profile.bust) * (tops ? ease : 1) * (rig.back ? .83 : 1)
  const waist = width(profile.waist) * (tops ? ease : 1) * (rig.back ? .88 : 1)
  const hip = width(profile.hips) * (tops ? 1 : ease) * (rig.back ? .85 : 1)
  const shoulder = clip(chest * .68 + 3.8, 12, 20) * (rig.back ? .8 : 1)
  const angle = direction(s, h)
  const body = distance(s, h)
  const head: Point = [s[0] + 7 * Math.sin(angle), s[1] - 5 * Math.cos(angle)]
  const [gx, gy, gw, gh] = fabricBox(product, layout)
  const points: Point[] = [head, s, h]
  for (const [x, y, u, v] of [...arms, ...legs]) points.push([x,y],[u,v])
  const minX = Math.min(...points.map(p => p[0])) - 20
  const maxX = Math.max(...points.map(p => p[0])) + 20
  const minY = Math.min(head[1] - 27, ...points.map(p => p[1] - 10))
  const maxY = Math.max(...points.map(p => p[1] + 9))
  const zoom = Math.min(992 / (maxX - minX), 1296 / (maxY - minY))
  const stage = c.createRadialGradient(430,510,130,540,720,970)
  stage.addColorStop(0,'#faf9f6')
  stage.addColorStop(1,'#e6e3de')
  c.fillStyle = stage
  c.fillRect(0,0,1080,1440)
  c.translate(540,720)
  c.scale(zoom,zoom)
  c.translate(-(minX + maxX)/2, -(minY + maxY)/2)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  at(c, [(minX + maxX)/2, maxY-2.5],0,() => {
    c.scale((maxX-minX) * .53, 5)
    const shadow = c.createRadialGradient(0,0,0,0,0,1)
    shadow.addColorStop(0,'#38271638')
    shadow.addColorStop(1,'#38271600')
    c.fillStyle = shadow
    c.fillRect(-1,-1,2,2)
  })

  function drawArm(i: number) {
    const sign = i ? 1 : -1
    const [x,y,u,v] = arms[i]
    const root: Point = [s[0] + sign*shoulder*Math.cos(angle), s[1] + sign*shoulder*Math.sin(angle) + 2]
    const elbow: Point = [x, y], wrist: Point = [u, v]
    const long = tops && sleeve === 'long'
    const clothed = tops ? sleeve !== 'none' : true
    const r = build * (clothed ? 5 : 3.9)
    const armColor = !clothed ? skin : tops ? color : bottom
    const patch: Box = [gx+gw*.21,gy+gh*.19,gw*.19,gh*.43]
    segment(c, root, elbow, r, r * .77, armColor, clothed && tops ? product : undefined, patch, .72, clothed && !long)
    segment(c, elbow, wrist, long ? r * .88 : 3.2*build, long ? r*.64 : 1.86*build,
      long ? color : skin, long ? product : undefined, patch, .72, long)
    drawHand(c, elbow, wrist, -sign, skin, rig.hands[i])
  }

  function drawLegs() {
    for (const i of [0,1]) {
      const [x,y,u,v,side,rotation] = legs[i]
      const root: Point = [h[0] + (i ? 1 : -1)*hip*.47, h[1]]
      const knee: Point = [x,y], ankle: Point = [u,v]
      const pants = kind === 'pants'
      const shorts = pants && length === 'short'
      const cloth = pants ? color : bottom
      const legWidth = clip((hip*.32+1.4*build) * (pants ? ease : 1.06), 5, 12)
      const patchX = gx + gw * (i ? .54 : .08)
      const r = skirt ? 4.2*build : legWidth
      sneaker(c, ankle, side, rotation)
      segment(c, root, knee, hip*.55, r, skirt ? skin : cloth, pants ? product : undefined,
        [patchX, gy+gh*.12, gw*.38, gh*(shorts ? .85 : .43)], .96, shorts)
      segment(c, knee, ankle, shorts || skirt ? 4.4*build : r, shorts || skirt ? 2.8*build : r*.94,
        shorts || skirt ? skin : cloth, pants && !shorts ? product : undefined,
        [patchX, gy+gh*.55, gw*.38, gh*.44], .96, !skirt && !shorts)
      if (!skirt && !shorts) {
        at(c, knee, direction(knee, ankle), () => {
          const d = distance(knee, ankle)
          line(c, `M${-r*.64} 1 L${-r*.62} ${d-2}`, .24, '#ffffff30')
          line(c, `M${r*.65} ${d-6} l${-r} 2`, .32, '#0e0d102f')
        })
      }
    }
  }

  function drawSkirt() {
    const knee: Point = [(legs[0][0]+legs[1][0])/2,(legs[0][1]+legs[1][1])/2]
    const d = (length === 'short' ? .74 : length === 'long' ? 1.9 : 1.27)*clip(distance(h,knee),26,46)
    const hem = hip * (fit === 'fitted' ? 1.06 : 1.55)
    const cut = kind === 'dress' ? .42 : 0
    at(c, h, direction(h,knee), () => {
      const p = paint(c, `M${-hip} -6 L${hip} -6 L${hem} ${d} Q0 ${d+4} ${-hem} ${d} Z`,color)
      c.clip(p)
      c.drawImage(product,gx,gy+gh*cut,gw,gh*(1-cut),-hem,-6,2*hem,d+8)
      c.fillStyle = folds(c,hem)
      c.fillRect(-hem,-6,2*hem,d+8)
    })
  }

  function drawTorso() {
    at(c, s, angle, () => {
      const hem = kind === 'dress' ? body - 1 : !tops ? body - 6 : body + (length === 'short' ? -6 : length === 'long' ? 9 : 0)
      const edge = length === 'short' || !tops ? waist + 1.5 : hip
      const d = `M-5 -3 Q0 4 5 -3 L${shoulder} -2 Q${chest+1} 7 ${chest} 16
        C${chest} 25 ${waist - 1} 29 ${edge} ${hem} Q0 ${hem+2} ${-edge} ${hem}
        C${1-waist} 29 ${-chest} 25 ${-chest} 16 Q${-chest-1} 7 ${-shoulder} -2 Z`
      const shape = paint(c,d,tops ? color : bottom)
      c.clip(shape)
      if (tops) {
        const end = kind === 'dress' ? .45 : .985
        const w = Math.max(shoulder,chest,edge)
        const textureWidth = rig.back ? .32 : .83
        c.drawImage(product,gx+gw*.085,gy+gh*.068,gw*textureWidth,gh*(end-.068),-w,-3,w*2,hem+4)
      }
      c.fillStyle = folds(c,chest)
      c.fillRect(-30,-4,60,hem+6)
      line(c, 'M-6 -2 Q0 6 6 -2', .6, '#381c123a')
      line(c, `M${-edge} ${hem-1} q${edge} 2 ${2*edge} 0`, .26, '#0003')
    })
  }

  for (const i of rig.behind) drawArm(i)
  if (!rig.frontLegs) drawLegs()
  at(c, h, angle, () => {
    const tint = tops && !skirt ? bottom : color
    const p = paint(c, `M${-waist} -9 Q0 -7 ${waist} -9 Q${hip+1} -4 ${hip} 5 Q0 10 ${-hip} 5 Q${-hip-1} -4 ${-waist} -9 Z`,tint)
    c.clip(p)
    if (!tops) c.drawImage(product,gx,gy,gw,gh*.16,-hip,-9,2*hip,17)
    c.fillStyle = folds(c,hip)
    c.fillRect(-hip,-9,2*hip,18)
    line(c, `M${-hip} -5 Q0 -3 ${hip} -5 M0 -4L0 6`, .28, '#ffffff4d')
  })
  if (skirt) drawSkirt()
  segment(c, [head[0], head[1]-4], [s[0], s[1]+1], 4.2, 5.9, skin)
  drawTorso()
  if (rig.frontLegs) {
    drawLegs()
    if (skirt) drawSkirt()
  }
  at(c, head, clip(rig.a, -45, 45) * .012, () => portrait(c,selfie,layout))
  for (const i of [0,1]) if (!rig.behind.includes(i)) drawArm(i)
  return canvas.toDataURL('image/jpeg',.94)
}
