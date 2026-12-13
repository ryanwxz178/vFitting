type Position = {x:number; y:number; push:number}
const front:Position = {x:0, y:0, push:0}
const clamp = (v:number) => Math.max(-1,Math.min(1,v))
const duration = 3600

// A single camera pass with zero velocity at either end. Fit the lateral move
// under one slow push-in so crossing the centre doesn't cause a second zoom.
export function path(t:number):Position {
  if (t<=0 || t>=1) return front
  const a = t*Math.PI, s = Math.sin(a)
  return { x: 1.28*s*Math.sin(2*a), y: -.42*s*s*Math.cos(2*a), push: s*s }
}

function mix(a:Position, b:Position, ratio:number):Position {
  return { x:a.x+(b.x-a.x)*ratio, y:a.y+(b.y-a.y)*ratio, push:a.push+(b.push-a.push)*ratio }
}

export function motion(draw:(x:number,y:number,push:number)=>void, playing:(value:boolean)=>void) {
  let current=front, sensor=front, start=front
  let drag:Position | undefined
  let began:number | undefined
  let previous=0, frame=0, looping=false, paused=false
  function paint() { draw(current.x,current.y,current.push) }
  function wake() {
    if (!frame && !document.hidden) frame=requestAnimationFrame(tick)
  }
  function tick(now:number) {
    frame=0
    const dt = Math.max(1,Math.min(64,now-previous))
    previous=now
    if (began!==undefined) {
      const t = Math.max(0,(now-began)/duration)
      const position = path(t)
      // Keep sensor control during autoplay, including across a loop boundary.
      const shifted={
        x:clamp(position.x+sensor.x*(1-.65*Math.abs(position.x))),
        y:clamp(position.y+sensor.y*(1-.65*Math.abs(position.y))),
        push:position.push,
      }
      current = mix(start,shifted,Math.min(1,t*6))
      if (t>=1) {
        began=looping ? now : undefined
        start=sensor
        if (!looping) playing(false)
      }
      wake()
    } else if (!paused) {
      const target = drag ?? sensor
      current = mix(current,target,1-Math.exp(-dt/(drag ? 45 : 85)))
      if (Math.max(Math.abs(current.x-target.x), Math.abs(current.y-target.y), Math.abs(current.push-target.push)) > .001) wake()
      else current=target
    }
    paint()
  }
  function play() {
    start=current
    drag=undefined
    paused=false
    began=performance.now()
    playing(true)
    wake()
  }
  function pause() {
    began=undefined
    paused=true
    playing(false)
  }
  function reset() {
    pause()
    paused=false
    drag=undefined
    current=sensor=front
    paint()
  }
  return {
    play, pause, reset, paint,
    loop(enabled:boolean) {
      looping=enabled
      if (enabled && began===undefined) play()
    },
    tilt(x:number,y:number) {
      sensor={x:clamp(x),y:clamp(y),push:0}
      if (!paused && !drag) wake()
    },
    move(x:number,y:number) {
      if (!drag) {
        start=current
        began=undefined
        paused=false
        playing(false)
      }
      drag={x:clamp(start.x+x),y:clamp(start.y+y),push:0}
      wake()
    },
    release() { drag=undefined; wake() },
    dispose() { cancelAnimationFrame(frame); frame=0 },
  }
}
