// The network predicts relative inverse depth. Calibrate its scale separately
// for the figure and the room. A shoulder span is a useful local reference
// across selfies and full-length shots. All distances here are in grid pixels.
export type DepthMap = {width:number; height:number; bytes:Uint8Array}
const clamp = (v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v))
const index = (u:number,v:number,w:number,h:number)=>
  Math.round(clamp(u,0,1)*(w-1))+w*Math.round(clamp(v,0,1)*(h-1))

// Propagate only confident samples across missing pixels with a normalised
// Gaussian kernel. A background sample must never pull a cheek towards the wall.
function diffuse(sum:Float32Array, weight:Float32Array, w:number,h:number,passes:number) {
  const tmp = new Float32Array(w*h)
  for (const channel of [sum,weight]) for (let pass=0;pass<passes;pass++) {
    for (let i=0;i<channel.length;i++) {
      const l=i%w===0?i:i-1, r=(i+1)%w===0?i:i+1
      tmp[i]=(channel[l]+2*channel[i]+channel[r])*.25
    }
    for (let i=0;i<channel.length;i++) {
      channel[i]=((tmp[i-w]??tmp[i])+2*tmp[i]+(tmp[i+w]??tmp[i]))*.25
    }
  }
}

export function shapeFromDepth(map: DepthMap, distance:Float32Array, w:number,h:number,span:number) {
  const sum=new Float32Array(w*h), weight=new Float32Array(w*h)
  const samples:number[]=[]
  let rows=0, squared=0, total=0, product=0
  for (let i=0;i<sum.length;i++) {
    if (distance[i]<2.5) continue
    const y=Math.floor(i/w)/(h-1)
    const value=map.bytes[index(i%w/(w-1),y,map.width,map.height)]
    samples.push(value)
    rows+=y
    squared+=y*y
    total+=value
    product+=y*value
    sum[i]=value
    weight[i]=1
  }
  const n=samples.length
  if (n<48) return
  samples.sort((a,b)=>a-b)
  const low=samples[Math.floor(n*.03)], high=samples[Math.floor(n*.97)]
  if (high-low<6) return
  // Remove most of the global camera pitch. Otherwise an image shot from
  // the waist can swing the feet by the width of the whole torso.
  const slope=clamp((product-rows*total/n)/Math.max(1,squared-rows*rows/n),-140,140)*.82
  const scale=clamp(62/(high-low),.55,1.45)
  for (let i=0;i<sum.length;i++) {
    if (!weight[i]) continue
    if (sum[i]<low-16) { sum[i]=weight[i]=0; continue }
    const delta=sum[i]-total/n-slope*(Math.floor(i/w)/(h-1)-rows/n)
    sum[i]=Math.tanh(delta*scale/29)
  }
  diffuse(sum,weight,w,h,6)
  const relief=new Float32Array(sum.length)
  for (let i=0;i<sum.length;i++) {
    relief[i]=span*(.24+.245*sum[i]/Math.max(.003,weight[i]))
  }
  return relief
}

// The backdrop uses its own continuous depth grid. Bridge the hidden area
// from nearby background samples; never reuse the person's depth there.
export const columns=40, rows=56
export function roomDepth(map:DepthMap|undefined, mask:Uint8Array, width:number,height:number,grounded:boolean) {
  const w=columns+1,h=rows+1
  const sum=new Float32Array(w*h), weight=new Float32Array(w*h)
  if (map) {
    for (let y=0;y<map.height;y++) for (let x=0;x<map.width;x++) {
      const u=x/(map.width-1),v=y/(map.height-1)
      if (mask[index(u,v,width,height)]>10) continue
      const i=index(u,v,w,h)
      sum[i]+=map.bytes[y*map.width+x]/255
      weight[i]++
    }
    for (let i=0;i<sum.length;i++) {
      if (weight[i]<4) sum[i]=weight[i]=0
    }
    diffuse(sum,weight,w,h,6)
  }
  const depth=new Float32Array(w*h)
  for (let i=0;i<depth.length;i++) {
    const y=Math.floor(i/w)/rows
    const d=weight[i]>.01 ? sum[i]/weight[i] : .2
    depth[i]=-.49+.54*d
    if (grounded) depth[i]=Math.max(depth[i],-.46+.49*clamp((y-.74)/.26,0,1))
  }
  // Solve the smooth continuation across the missing area while preserving
  // the measured floor and distant surfaces outside the silhouette.
  for (let pass=0;pass<60;pass++) for (let n=0;n<depth.length;n++) {
    const i=pass%2===0?n:depth.length-1-n
    if (weight[i]>.01 || (grounded && i>=depth.length-w)) continue
    const l=i%w===0?i:i-1, r=(i+1)%w===0?i:i+1
    depth[i]=(depth[l]+depth[r]+(depth[i-w]??depth[i])+(depth[i+w]??depth[i]))*.25
  }
  return depth
}
