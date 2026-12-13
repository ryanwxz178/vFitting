// Original fitting-room illustrations, drawn from the poses' text descriptions.
// Coordinates describe the shoulders, pelvis, arms (elbows and hands) and legs
// (knees and ankles). Use separate limb layers to show foreshortening.
const white = '#fff', line = '#515154', cloth = '#e5e4e5', dark = '#48484b', shade = '#c2c1c5'
const path = (d, fill = white, width = 1, stroke = line) =>
  '<path d="' + d + '" fill="' + fill + '"' + (width ? ' stroke="' + stroke + '" stroke-width="' + width + '"' : '') + '/>'
const detail = (d, w = .8, stroke = line) => path(d, 'none', w, stroke)
const g = (x, y, angle, el) => '<g transform="translate(' + x + ' ' + y + ') rotate(' + angle + ')">' + el + '</g>'
const bearing = (x, y, X, Y) => Math.round(-Math.atan2(X - x, Y - y) * 180 / Math.PI)
function head(angle = 0, mirror = false) {
  const hair = path('M-7 0 C-14 -2 -13 -9 -10 -12 C-7 -15 -5 -14 -3 -13 C2 -14 10 -11 9 -3 Q9 1 5 5Z',dark)
    + detail('M-10 -8Q-8 -12 -6 -12 M-8 -5Q-7 -10 1 -11 M-6 -4Q-2 -9 4 -10',.65,'#aaa9af')
  const face = path('M-4 -2 Q3 -4 5 -9 Q10 -7 8 -2 L10 1 L8 2 Q8 9 4 9 C-2 9 -5 4 -5 1 C-10 -1 -8 -5 -4 -2Z')
    + detail('M2 -3Q4 -4 5 -3 M3 -1L5 -1 M5 4L7 4 M-6 0L-5 1', .75)
    + '<circle cx="-5" cy="2" r="1.2" fill="#fff" stroke="#555" stroke-width=".8"/>'
  return '<g transform="scale(' + (mirror ? -1 : 1) + ' 1)">' + g(0,-13,angle,hair + face) + '</g>'
}
function torso([x,y],[X,Y], tilt = 0, back = false) {
  const a = bearing(x,y,X,Y)
  const l = Math.round(Math.hypot(x-X,y-Y))
  // Fitted tank over high-waisted trousers
  const neck = path('M-4 -12 Q-3 -3 -7 -2 L-11 0 Q-3 12 10 0 L5 -3 L4 -11Z')
  const straps = back ? 'M-7 -2 Q0 1 7 -2' : 'M-7 -2 Q0 7 7 -2'
  const top = path(straps + ' L13 0 Q11 9 15 15 Q10 24 12 ' + (l-6) + ' Q2 ' + (l-2) + ' -14 ' + (l-5) + ' Q-10 27 -15 15 Q-11 8 -13 0Z', cloth)
    + path('M-14 15Q-8 14 -4 21L-10 19Q-13 23 -11 29Z', shade, 0)
    + detail('M-10 18Q-6 20 -2 19 M-10 28L-5 26 M10 24L7 23', .62)
  const belt = g(0,l-6,tilt,path('M-13 -3Q1 0 12 -3L15 6Q5 9 -15 6Z','#d1d0d4') + detail('M-13 0Q1 3 12 0 M-4 1L-3 7 M-2 3L0 3',.65))
  const seam = back ? detail('M0 0Q-3 17 1 36M-7 8Q-6 14 -3 16 M10 8Q8 14 5 16',.7,'#8e8e92') : ''
  return g(x,y,a,neck + top + seam + belt)
}
// Close the visible ends of sharply folded elbows and knees.
function folded(x,y,u,v,U,V) {
  const a = bearing(x,y,u,v)
  const b = bearing(u,v,U,V)
  return Math.cos((a-b) * Math.PI/180) < .65
}
function arm([x,y],[u,v,U,V,gesture = '',an = 0],dir = 1) {
  const d = Math.round(Math.hypot(u-x,v-y)), l = Math.round(Math.hypot(U-u,V-v))
  const hand = gestures[gesture] || '<g transform="scale(' + dir + ' 1)">' +
    path('M-2 -2Q-3 2 -2 4L-1 7Q0 9 1 8L2 4Q5 3 3 1L2 -2Z') +
    detail('M0 4L1 7 M2 2L2 4',.58) + '</g>'
  const upper = g(x,y,bearing(x,y,u,v),
    path('M-4 0 Q-2 -5 3 -2 Q6 2 3 ' + d + ' Q0 ' + (d+4) + ' -3 ' + d + ' Q-5 5 -4 0Z'))
  const fore = g(u,v,bearing(u,v,U,V),
    g(0,l,an,hand) + path('M-3 -1 Q-4 5 -2 ' + l + ' L2 ' + l + ' Q5 4 3 -1' + (folded(x,y,u,v,U,V) ? 'Q0 -4 -3 -1' : ''), white)
    + detail('M-3 ' + (l-2) + 'L2 ' + (l-2),1.2))
  return upper + fore
}
function leg([x,y],[u,v,U,V,direction = 1,toe = 0],shadeBack = false) {
  const d = Math.round(Math.hypot(u-x,v-y)), l = Math.round(Math.hypot(U-u,V-v))
  const c = shadeBack ? '#c3c3c9' : '#dedee2'
  const shoe = '<g transform="scale(' + direction + ' 1)">' +
    path('M-5 -3L4 -3Q5 1 11 3Q15 4 14 7L-6 7Q-6 2 -5 -3Z') +
    detail('M-5 5L14 5 M4 3L6 1 M6 4L8 2',.7) + '</g>'
  const upper = g(x,y,bearing(x,y,u,v),
    path('M-8 0Q-8 -8 2 -7Q10 -5 8 7L6 ' + d + ' Q0 ' + (d+5) + ' -6 ' + d + ' C-6 ' + (d-12) + ' -10 16 -8 0Z',c)
      + detail('M-7 9L-3 4 M-4 11L-2 ' + (d-4),.64,'#97969e'))
  const lower = g(u,v,bearing(u,v,U,V),
    g(0,l,toe-bearing(u,v,U,V),shoe) + path('M-6 -1Q-7 6 -6 ' + (l-2) + 'Q0 ' + l + ' 6 ' + (l-2) + ' Q7 4 6 -1' + (folded(x,y,u,v,U,V) ? 'Q0 -6 -6 -1' : ''),c)
      + detail('M-6 0L-2 1 M-5 4L-3 3 M-5 ' + (l-6) + 'L6 ' + (l-6) + ' M-3 6L-3 ' + (l-7),.65,'#97969e'))
  return upper + lower
}
const gestures = {
  V: path('M-2 -1Q-4 1 -3 4L-4 9Q-3 11 -2 9L0 5L2 9Q4 11 4 9L2 4Q5 2 2 -1Z'),
  point: path('M-2 -1Q-4 2 -3 4L-1 4L0 9Q1 11 2 9L3 1L2 -1Z'),
  fist: path('M-2 -2Q-5 1 -3 4Q-1 7 3 5Q5 2 2 -2Z'),
  cat: path('M-2 -1Q-4 1 -4 4L-6 5L-5 7L-2 5L1 6L3 4L5 5L5 3L2 -1Z'),
  flat: path('M-2 -1L-3 7Q-2 10 1 9L3 4L2 -1Z'),
  L: path('M-2 -1L-3 3L-1 4L0 10Q2 12 2 10L2 4L7 3Q8 2 7 1L2 0Z'),
  heart: path('M-2 -1L-3 3L-1 5L0 7L2 7L2 5L4 6L5 5L3 2L2 -1Z'),
}
const handsOnHips = [[22,51,39,65],[80,51,63,65]]
const handsOnHead = [[20,18,40,19],[80,18,60,19]]
const handsBehind = [[29,56,48,72],[73,55,55,72]]
const lowered = [[32,57,32,82],[69,57,69,82]]
const straight = [[42,119,40,164,-1],[60,119,60,164]]
const together = [[45,119,49,164,-1],[57,119,60,164]]
const wide = [[33,119,20,164,-1],[68,119,80,164]]
const crossed = [[59,119,66,164,-1],[51,119,45,164]]
const knee = [[43,116,25,102,-1],[57,116,75,102]]
const halfKnee = [[44,116,15,109,-1],[89,74,87,116]]
const ducks = [[32,99,15,76,-1],[68,99,85,76]]
const sides = [[75,91,107,85],[88,89,119,79]]
const sitting = [[27,83,66,96],[88,50,99,90]]
const splay = [[28,59,31,98,-1],[72,59,69,98]]
const push = [[23,51,12,75],[78,51,91,75]]
const up = [[36,5,47,-18],[64,5,53,-18]]
const kneesUp = [[72,52,94,88],[84,51,109,86]]
const sit = { h:[53,76], legs:kneesUp }
const recline = { s:[32,37], h:[53,76], legs:kneesUp, a:-14 }
const lay = { s:[32,60], h:[74,80], legs:[[119,86,163,84],[118,90,163,88]], a:-12 }
const crouch = { s:[55,38], h:[47,79], legs:[[69,64,54,99],[86,62,69,99]], a:4, frontLegs:true }
const pose = {
  1: { ...recline, arms:[[13,59,4,79],[62,57,82,53]],legs:[[86,85,131,81],[87,50,113,82]] },
  2: { ...recline, arms:[[15,60,2,79],[57,59,77,70]],legs:[[91,83,135,90],[101,74,146,84]] },
  3: { ...recline,s:[39,32],a:-23,arms:[[20,58,10,78],[51,58,42,78]] },
  4: { ...sit,s:[46,32],m:true,a:15,legs:[[12,55,3,91,-1],[25,57,20,91,-1]],arms:[[13,51,22,62],[46,50,24,55]],frontLegs:true },
  5: { ...sit,legs:sitting,frontLegs:true,arms:[[16,30,39,16],[86,49,73,63]],a:11 },
  6: { ...sit,legs:[[89,84,121,99],[97,79,136,91]],arms:handsOnHips },
  7: { ...lay,s:[34,53],arms:[[19,81,41,84],[37,79,60,85]] },
  8: { ...sit,frontLegs:true,arms:handsOnHead,behind:[0,1],legs:[[32,47,22,84,-1],[70,48,79,84]] },
  9: { ...sit,s:[80,45],a:14,arms:[[47,60,22,57],[101,72,114,88]],legs:[[6,71,-27,86,-1],[17,54,-11,85,-1]],m:true },
  10: { ...sit,s:[59,33],legs:[[22,63,52,90],[89,60,69,85]],arms:[[39,58,48,83],[75,58,69,80]],a:17 },
  11: { ...recline,a:-24,behind:[0,1],arms:[[2,27,20,25],[57,22,40,23]] },
  12: { ...sit,legs:[[23,80,53,94],[76,44,87,89]],arms:[[19,59,11,86],[73,45,59,29]],a:9,frontLegs:true },
  13: { ...recline,legs:[[85,52,122,39],[95,58,129,47]],arms:[[17,58,2,77],[52,59,47,78]] },
  14: { ...sit,s:[65,34],legs:[[25,78,63,90],[91,48,85,86]],arms:[[49,58,60,84],[86,60,84,83]],frontLegs:true },
  15: { arms:[[22,53,40,65],[70,56,70,79]],h:[54,75],legs:[[37,119,51,164,-1],[62,119,62,164]],tilt:-5 },
  16: { arms:[[17,14,40,7],[82,16,59,9]],legs:crossed,m:true,a:-9,behind:[0,1] },
  17: { s:[54,31],h:[45,75],m:true,a:-8,back:true,arms:[[34,55,31,80],[68,58,64,81]],legs:[[42,119,37,164,-1],[67,119,52,164,-1]],tilt:5 },
  18: { arms:handsOnHips,legs:straight,a:-3 },
  19: { arms:up,legs:together,a:-10 },
  20: { arms:[[20,25,42,20],lowered[1]],legs:crossed,a:18,behind:[0] },
  21: { arms:[[28,51,49,30],[72,56,63,80]],legs:together,m:true,a:8 },
  22: { arms:handsBehind,legs:crossed,behind:[0,1],a:-20 },
  24: { arms:[[22,46,35,65],[80,47,89,70]],legs:[[33,118,-8,103,-1,-65],[56,118,58,164]],a:-8,s:[54,31] },
  25: { arms:handsOnHips,legs:wide,m:true },
  26: { s:[45,32],h:[56,75],arms:[[30,7,44,-12],[85,50,67,66]],legs:[[33,119,12,164,-1],[61,118,66,164]],tilt:-9,a:12 },
  27: { arms:[[16,32,41,25],[84,32,59,25]],legs:together,behind:[0,1],m:true },
  29: { arms:[[27,53,14,72],[72,54,66,78]],legs:straight,wind:true,a:-9 },
  30: { arms:[[20,12,1,-6],[80,12,99,-6]],legs:[[44,118,47,164,-1,-40],[57,118,59,164,1,40]],a:-12 },
  31: { arms:[[32,56,41,82],[69,56,61,82]],legs:knee },
  32: { arms:handsOnHead,behind:[0,1],legs:knee,m:true },
  33: { arms:[[27,54,38,77],[86,49,88,71]],legs:halfKnee },
  34: { s:[34,34],a:-24,arms:[[14,57,6,80],[64,53,68,76]],legs:knee },
  35: { arms:up,legs:knee,a:-8 },
  36: { arms:[[17,26,41,13],handsOnHips[1]],legs:knee,a:10 },
  37: { arms:[[34,58,42,81],[80,53,91,74]],legs:halfKnee,a:-31 },
  38: { s:[20,43],a:4,arms:[[-2,67,-18,91],[53,56,68,77]],legs:[[21,101,-13,98,-1],[60,112,83,102]] },
  39: { s:[42,32],a:-19,arms:[[13,53,34,65],[78,49,64,68]],legs:knee },
  40: { h:[59,75],arms:[[31,8,44,-13],[81,54,70,77]],legs:[[36,112,12,108,-1],[65,117,84,107]],tilt:-9 },
  41: { legs:ducks,arms:[[31,54,32,78],[70,56,72,78]] },
  42: { legs:ducks,arms:[[30,56,44,81],[70,58,56,81]],a:18 },
  43: { legs:ducks,arms:handsOnHead,behind:[0,1],m:true },
  44: { legs:ducks,arms:push,behind:[0,1],a:-12 },
  45: { legs:sides,arms:[[25,54,12,77],[77,51,84,77]] },
  46: { legs:sides,arms:[[23,55,3,74],[77,42,58,21]],a:12 },
  47: { legs:sides,arms:[up[0],push[1]],a:-12 },
  48: { legs:ducks,arms:[[25,49,47,30],push[1]],m:true },
  49: { ...lay,s:[30,73],arms:[[13,66,-12,60],[20,87,-5,83]],a:-59 },
  50: { ...lay,arms:[[11,76,24,54],[66,78,89,84]],a:-4 },
  51: { ...lay,arms:[[10,80,-10,77],[33,83,8,84]],legs:[[113,88,120,46,1,-165],[122,89,140,47,1,-150]],m:true },
  52: { ...lay,s:[30,71],a:-55,arms:[[33,59,58,67],[61,84,88,88]],legs:[[111,83,157,85],[109,47,138,83]] },
  54: { ...lay,s:[32,67],a:-38,arms:[[0,79,19,61],[64,50,74,72]],legs:[[112,74,155,84],[114,86,158,88]] },
  56: { ...lay,s:[29,74],a:-63,arms:[[28,65,51,71],[60,82,82,89]],legs:[[70,39,73,-4],[84,39,87,-4]],frontLegs:true },
  57: { ...lay,s:[35,65],a:-30,arms:[[3,71,-20,67],[65,57,80,75]] },
  58: { ...lay,s:[33,68],a:-28,arms:[[1,79,24,80],[30,85,2,81]],m:true },
  59: { ...lay,s:[33,64],a:-70,arms:[[10,84,34,88],[58,79,82,83]] },
  61: { ...crouch,arms:[[48,55,66,62],[83,48,87,62]] },
  62: { ...crouch,arms:[[27,63,21,90],[90,52,84,65]] },
  63: { ...crouch,arms:[[31,63,32,89],[75,58,63,35]] },
  64: { ...crouch,arms:[[28,27,44,20],[88,49,86,66]] },
  65: { ...crouch,legs:splay,arms:[[38,64,43,91],[65,66,55,92]] },
  66: { ...crouch,back:true,m:true,arms:[[29,59,32,84],[82,56,91,63]],a:-14 },
  67: { s:[61,50],arms:[[46,78,41,106],[73,78,68,106]],h:[43,85],a:16,legs:[[41,116,29,160,-1],[68,117,54,160]] },
  68: { s:[80,81],h:[42,80],arms:[[73,95,59,124],[79,115,68,136]],legs:[[54,119,42,162,-1],[70,119,59,161]],a:61,behind:[0] },
  69: { s:[67,47],h:[40,81],arms:[[35,57,32,75],[79,71,70,97]],a:-22,legs:straight },
  70: { s:[73,50],h:[39,78],arms:[[50,78,44,101],[83,78,67,103]],legs:[[55,115,36,159,-1],[75,115,63,159]] },
  71: { s:[79,58],h:[40,81],arms:[[66,85,65,112],[93,84,95,111]],legs:straight,a:22 },
  72: { s:[70,47],h:[41,81],arms:[[34,44,12,46],[99,54,113,72]],legs:[[4,108,-36,81,-1],[54,121,56,164]],a:-6 },
  73: { s:[34,39],h:[56,77],arms:[[8,60,3,83],[63,58,71,83]],legs:[[38,118,30,163,-1],[61,119,55,163]],a:-43 },
  74: { s:[14,54],h:[52,80],arms:[[-7,77,-11,102],[28,80,20,105]],legs:[[71,112,29,109,-1],[92,108,54,111]],a:-42 },
  75: { s:[34,39],h:[56,77],arms:[[4,23,-19,15],[41,20,26,0]],legs:straight,a:-33,behind:[1] },
  77: { arms:[[12,33,-11,29],[88,30,114,32]],legs:crossed,m:true,a:-6,tilt:8 },
  78: { legs:knee,m:true,back:true,arms:[[26,53,44,68],[63,56,56,81]],a:-12 },
  79: { ...sit,s:[44,32],arms:[[18,53,5,76],[64,55,80,59]],back:true,m:true },
}
const gesturesOnly = {
  1: [[[22,48,44,43,'heart'],[78,48,56,43,'heart']],-4],
  2: [[[26,12,44,-1,'flat',63],[74,12,56,-1,'flat',-63]],-5],
  3: [[lowered[0],[78,44,67,23,'heart']],9],
  4: [[[26,46,41,31,'V',-34],[74,46,59,31,'V',34]],5],
  5: [[handsOnHips[0],[86,34,88,52,'V',9]],-9,true],
  6: [[[33,48,42,25,'fist'],[67,48,58,25,'fist']],13],
  7: [[[24,20,40,8,'V',-35],[76,20,60,8,'V',35]],10],
  8: [[[20,39,21,19,'cat'],[73,54,56,49,'cat']],-5,true],
  9: [[[19,41,23,20,'cat'],[81,41,77,20,'cat']],5],
  10: [[lowered[0],[69,52,57,31,'point']],-4],
  11: [[handsOnHips[0],[80,36,65,20,'flat',-30]],14],
  12: [[lowered[0],[83,43,66,26,'flat',-22]],-12],
  13: [[[36,52,46,30,'flat',27],[65,52,56,30,'flat',-27]],9],
  14: [[lowered[0],[80,42,64,25,'point',-16]],12],
  15: [[[33,50,47,28,'flat'],[70,50,59,28,'flat']],11],
  16: [[[30,55,47,41,'flat',-42],[70,55,53,41,'flat',42]],-14],
  17: [[[34,58,61,41],[65,54,37,39]],14,true],
  18: [[[21,31,35,18,'L',-42],[79,29,64,19,'L',-58]],8],
  19: [[[21,35,39,22],lowered[1]],-6],
  20: [[[33,47,40,23,'flat'],[67,47,60,23,'flat']],-6],
  21: [[handsOnHips[0],[85,25,65,15,'flat',-17]],-12],
  22: [[handsOnHips[0],[70,50,63,39,'point']],-9],
  23: [[up[0],[74,45,61,28,'flat']],-11],
  24: [[[19,44,25,27,'heart'],[75,52,55,44]],9,true],
  25: [[[24,37,43,20,'flat'],[76,38,59,21,'flat']],9],
}

function figure({
  s, h, arms, legs, tilt = 0, a, m = false,
  frontLegs, behind, wind = false, back,
}) {
  const [x,y] = s, [X,Y] = h
  const t = Math.atan2(x-X,Y-y)
  const drawArm = i => {
    const dir = i ? -1 : 1
    return arm([Math.round(x-13*dir*Math.cos(t)),Math.round(y-13*dir*Math.sin(t)+2)],arms[i],dir)
  }
  const armLayer = backLayer => [0,1].filter(i => behind.includes(i) === backLayer).map(drawArm).join('')
  const pants = legs ? leg([X-7,Y],legs[0],true) + leg([X+7,Y],legs[1]) : ''
  const body = torso(s,h,tilt,back)
  const hair = wind ? g(x,y,0,path('M0 -17C-22 -29 -31 -8 -49 -23Q-43 0 -8 -9Z',dark)
    + detail('M-8 -15Q-32 -10 -41 -16M-13 -16L-28 -18',.7,'#aaa9ad')) : ''
  const lift = Math.abs(t) > .9 ? 14 : 9
  const hx = x + Math.round(Math.sin(t)*lift)
  const hy = y + Math.round((1-Math.cos(t))*lift)
  return hair + armLayer(true) + (frontLegs ? body + pants : pants + body)
    + g(hx,hy,0,head(a,m)) + armLayer(false)
}
function bounds({s,h,arms,legs,wind}) {
  const lean = Math.atan2(s[0]-h[0],h[1]-s[1])
  const headX = s[0] + Math.round(Math.sin(lean) * 14)
  const points = [
    [wind ? s[0]-50 : headX-18,s[1]-29],[headX+18,s[1]],[h[0]-15,h[1]],[h[0]+15,h[1]],
  ]
  for (const [x,y,u,v] of arms) points.push([x-4,y-4],[x+4,y+4],[u-9,v-10],[u+9,v+10])
  for (const [x,y,u,v] of legs || []) points.push([x-6,y-6],[x+6,y+6],[u-15,v-7],[u+15,v+(v===164?14:8)])
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const w = Math.max(...xs) - Math.min(...xs)
  const height = Math.max(...ys) - Math.min(...ys)
  const H = Math.ceil(Math.max(height + 8, (w + 8) * 4 / 3) / 4) * 4
  const W = H * .75
  const left = Math.floor(Math.min(...xs) + (w - W) / 2)
  const top = Math.floor(Math.min(...ys) + (height - H) / 2)
  return [left,top,W,H].join(' ')
}
function poseFor(id) {
  const n = Number(id.slice(-3))
  const [arms,a,m] = gesturesOnly[n] || []
  const upper = id.startsWith('upper80v2_')
  const p = upper ? {arms,a,m} : pose[n]
  if (!p || !p.arms) throw new Error('Missing illustration for ' + id)
  return {s:[50,31], h:[50,75], behind:[], frontLegs:false, back:false, upper, a:6, ...p}
}

// Full-body coordinates for the local renderer. Keep the gesture thumbnails
// cropped as originally drawn, but give them a neutral stance for try-on.
export function rig(id) {
  const {s,h,arms,legs=straight,behind,frontLegs,back,upper,a} = poseFor(id)
  return {
    s, h,
    arms: arms.map(coords => coords.slice(0,4)),
    hands: arms.map(([, , , , gesture = '', angle = 0]) => [gesture, angle]),
    legs: legs.map(([x,y,u,v,direction=1,angle=0]) => [x,y,u,v,direction,angle]),
    behind, frontLegs, back, upper, a,
  }
}

export function illustrate(id) {
  const p = poseFor(id)
  return '<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1024" viewBox="' + bounds(p)
    + '" stroke-linecap="round" stroke-linejoin="round">' + figure(p) + '</svg>\n'
}
