const foregroundCutoff = 12

// Chamfer distance to the person, in thirds of a pixel. Only a narrow rim
// matters, so saturating at 255 keeps the distance field to one byte per pixel.
function clearance(mask: Uint8Array, w: number, h: number) {
  const d = new Uint8Array(mask.length)
  for (let i=0; i<d.length; i++) d[i] = mask[i] > foregroundCutoff ? 0 : 255
  for (const step of [1,-1]) {
    let i = step === 1 ? 0 : d.length-1
    for (let y=0; y<h; y++) {
      for (let x=0; x<w; x++, i+=step) {
        if (!d[i]) continue
        let r = x ? Math.min(d[i], d[i-step]+3) : d[i]
        if (y) {
          const prev = i-step*w
          r = Math.min(r,d[prev]+3)
          if (x) r = Math.min(r,d[prev-step]+4)
          if (x+1<w) r = Math.min(r,d[prev+step]+4)
        }
        d[i] = r
      }
    }
  }
  return d
}

// On an even studio wall carry stray hairs with the portrait. They often fall
// outside the pose matte and would otherwise remain suspended on the rear
// plane as the head moves. Avoid including scenery in a textured background.
export function includeHair(rgba:Uint8ClampedArray, mask:Uint8Array, w:number, h:number,
  shoulderY:number, shoulderWidth:number) {
  const radius = Math.min(80,Math.round(shoulderWidth*.23))
  const end = Math.min(h,Math.round(shoulderY))*w
  if (radius<5 || end<=0) return mask
  const d = clearance(mask,w,h)
  let n=0, r=0, g=0, b=0, squares=0
  for (let i=0;i<end;i+=7) {
    if (d[i]<radius*2.7) continue
    n++
    r+=rgba[4*i]
    g+=rgba[4*i+1]
    b+=rgba[4*i+2]
    squares+=rgba[4*i]**2+rgba[4*i+1]**2+rgba[4*i+2]**2
  }
  if (n<100 || squares/n - (r*r+g*g+b*b)/(n*n) > 220) return mask
  const result=mask.slice()
  for (let i=0;i<end;i++) {
    const reach=Math.min(radius,(end-i)/w)
    if (d[i]>reach*3) continue
    const opacity=Math.min(1,(1-d[i]/(reach*3))*2.4)
    result[i]=Math.max(mask[i],Math.round(opacity*255))
  }
  return result
}

// includeHair deliberately overfills the silhouette to erase loose strands on
// the rear plane. Use that region as a search area, never as the visible matte.
export function hairMatte(rgba:Uint8ClampedArray, mask:Uint8Array, expanded:Uint8Array,
  background:Uint8Array, width:number):Uint8Array {
  if (expanded===mask) return mask // patterned scene or no room to sample a wall
  let end=mask.length
  while (end && expanded[end-1]===mask[end-1]) end--
  if (!end) return mask
  // The expansion tapers to zero at the shoulders. Fade before the collar and
  // protect the face, including highlights that match the wall by coincidence.
  const shoulder=Math.ceil(end/width)
  const top=Math.max(0,Math.floor(mask.findIndex(a=>a>127)/width))
  const span=shoulder-top
  const h=shoulder-Math.floor(span*.09)
  if (span<4 || width<5) return mask
  const outside=new Uint8Array(h*width)
  const delta=new Int16Array(h*width)
  for (let i=0;i<delta.length;i++) {
    outside[i]=mask[i]<160?255:0
    if (!expanded[i]) continue
    const p=i*4
    delta[i]=(background[p]-rgba[p]+2*(background[p+1]-rgba[p+1])+background[p+2]-rgba[p+2]+2)>>2
  }
  const inset=clearance(outside,width,h)
  const edge=Math.max(5,span*.038)*3

  const result=mask.slice()
  for (let y=0;y<h;y++) {
    const weight=Math.min(1,(h-y)/(.14*span))
    for (let x=0;x<width;x++) {
      const i=y*width+x
      if (!expanded[i] || inset[i]>=edge) continue
      const p=i*4
      const r=background[p]-rgba[p], g=background[p+1]-rgba[p+1], b=background[p+2]-rgba[p+2]
      const chroma=Math.max(r,g,b)-Math.min(r,g,b)
      // Suppress compression halos lighter than the surrounding bright wall.
      const contrast=background[p+1]>155 && delta[i]<0 && delta[i]>-30 ? 0 : Math.abs(delta[i])
      // Do not grow skin, jewellery or dyed fabric into the background.
      if (chroma>9+.28*contrast) continue
      // A thin strand can have little contrast after resampling. Reward a
      // narrow ridge crossing the wall, but reject broad illumination changes.
      let ridge=0
      if (x>=2 && x+2<width && y>=2 && y+2<h) {
        const sign=delta[i]<0?-1:1
        ridge=contrast-Math.min(
          Math.max(sign*delta[i-2],sign*delta[i+2]),
          Math.max(sign*delta[i-2*width],sign*delta[i+2*width]))
      }
      const signal=Math.max(0,Math.min(1,(contrast-4)/19,Math.max((contrast-9)/34,(ridge-3)/16)))
      const alpha=Math.min(expanded[i],255*Math.sqrt(signal))
      const blend=weight*Math.min(1,2*(1-inset[i]/edge))
      result[i]=Math.round(mask[i]+blend*(alpha-mask[i]))
    }
  }
  return result
}

// Extend illumination through the hole at successively finer scales. Averaging
// only trusted colors on the way down prevents clothes leaking into the fill.
function extend(rgb: Float32Array, known: Uint8Array, w: number, h: number) {
  const cw = Math.ceil(w/2), ch = Math.ceil(h/2)
  const small = new Float32Array(3*cw*ch)
  const count = new Uint8Array(cw*ch)
  for (let y=0; y<h; y++) {
    const row = (y>>1)*cw
    for (let x=0; x<w; x++) {
      const i = y*w+x
      if (!known[i]) continue
      const j = row + (x>>1)
      count[j]++
      for (let c=0; c<3; c++) small[3*j+c] += rgb[3*i+c]
    }
  }
  let holes = false
  for (let i=0; i<count.length; i++) {
    if (!count[i]) holes = true
    else if (count[i]>1) for (let c=0; c<3; c++) small[3*i+c] /= count[i]
  }
  // The caller guarantees at least one trusted pixel, even on a cropped frame.
  if (holes) extend(small,count,cw,ch)

  // Bilinear upsampling at pixel centers. Keep the source samples fixed.
  for (let y=0; y<h; y++) {
    const row = (y>>1)*cw
    const adjacent = y%2 ? Math.min(row+cw,(ch-1)*cw) : Math.max(0,row-cw)
    for (let x=0; x<w; x++) {
      const i = y*w+x
      if (known[i]) continue
      const col = x>>1
      const other = x%2 ? Math.min(col+1,cw-1) : Math.max(0,col-1)
      const a = 3*(row+col), b = 3*(row+other), d = 3*(adjacent+col), e = 3*(adjacent+other)
      for (let c=0; c<3; c++) {
        rgb[3*i+c] = (9*small[a+c] + 3*(small[b+c] + small[d+c]) + small[e+c])/16
      }
    }
  }

  // Alternating Laplace sweeps blend the boundary without extending rows
  // across the figure. The final feather already covers the finest levels.
  const passes = Math.min(12, 2*Math.floor(260/Math.min(w,h)))
  for (let pass=0; pass<passes; pass++) {
    const step = pass%2 ? -1 : 1
    let i = step === 1 ? 0 : known.length-1
    for (let y=0; y<h; y++) {
      for (let x=0; x<w; x++, i+=step) {
        if (known[i]) continue
        const a = x ? 3*(i-step) : 3*i
        const b = x+1<w ? 3*(i+step) : 3*i
        const d = y ? 3*(i-w*step) : 3*i
        const e = y+1<h ? 3*(i+w*step) : 3*i
        for (let c=0; c<3; c++) {
          rgb[3*i+c] = (rgb[a+c]+rgb[b+c]+rgb[d+c]+rgb[e+c])*.25
        }
      }
    }
  }
}

export function fillBackground(rgba: Uint8ClampedArray, mask: Uint8Array, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 ||
      width*height !== mask.length || mask.length*4 !== rgba.length) {
    throw new RangeError('Invalid background dimensions')
  }
  const result = new Uint8Array(rgba)
  if (!mask.some(alpha => alpha > foregroundCutoff)) return result
  const distance = clearance(mask,width,height)
  let farthest = 0
  for (let i=0; i<distance.length; i++) farthest = Math.max(farthest,distance[i])
  if (!farthest) {
    // No visible background. Never use the subject as its own backdrop.
    for (let i=0; i<result.length; i+=4) {
      result[i] = result[i+1] = result[i+2] = 236
      result[i+3] = 255
    }
    return result
  }

  // Reject the antialiased fringe and a few extra pixels of hair or fabric.
  // Fade into untouched photography outside that guard. Tight crops get a
  // smaller guard so the most distant visible sample always survives.
  const guard = 3*Math.max(1,Math.round(Math.min(width,height)/100))
  const outer = Math.min(farthest,2*guard)
  const inner = Math.min(guard,outer*.6)
  const known = new Uint8Array(mask.length)
  const rgb = new Float32Array(mask.length*3)
  for (let i=0; i<mask.length; i++) {
    if (distance[i] < outer) continue
    known[i] = 1
    for (let c=0; c<3; c++) rgb[3*i+c] = rgba[4*i+c]
  }
  extend(rgb,known,width,height)
  for (let i=0; i<mask.length; i++) {
    if (known[i]) continue
    const t = Math.max(0,(distance[i]-inner)/(outer-inner))
    const blend = t*t*(3-2*t)
    for (let c=0; c<3; c++) {
      result[4*i+c] = Math.round((1-blend)*rgb[3*i+c] + blend*rgba[4*i+c])
    }
    result[4*i+3] = 255
  }
  return result
}
