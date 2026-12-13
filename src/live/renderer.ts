import type { LiveScene } from '../person'
import { columns, rows } from '../depth/field'
import { upload } from '../volume/upload'
import { orbit, lighting } from '../volume/optics'

const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec2 uv;
layout(location=2) in vec3 normal;
uniform bool rear;
uniform highp sampler2D room;
uniform float aspect;
uniform float push;
out vec2 coord;
out vec3 n;
out float wall;
${orbit}
void main() {
  vec2 pivot = center.xy - vec2(.5*aspect,-.5);
  vec3 view;
  n = vec3(0.,0.,1.);
  wall = 0.;
  if (rear) {
    // One extra ring for overscan. Extrapolate the edge depths, never
    // the subject. Mirrored sampling avoids black borders at an oblique view.
    const ivec2 corners[6] = ivec2[6](ivec2(0,0),ivec2(1,0),ivec2(0,1),
      ivec2(0,1),ivec2(1,0),ivec2(1,1));
    ivec2 dim = textureSize(room,0)-1;
    int cell = gl_VertexID/6;
    ivec2 grid = ivec2(cell%(dim.x+2),cell/(dim.x+2)) + corners[gl_VertexID%6] - 1;
    ivec2 edge = clamp(grid,ivec2(0),dim);
    coord = vec2(edge)/vec2(dim) + vec2(grid-edge)*vec2(.55/aspect,.4);
    wall = texelFetch(room,edge,0).r;
    view = camera(coord * vec2(aspect,-1.) - center.xy,wall);
  } else {
    coord = uv;
    view = camera(point.xy-center.xy,point.z-center.z);
    n = turn(normal);
  }
  float w = lens-view.z-push;
  vec2 screen = pivot + view.xy*lens/w;
  if (!rear) {
    // A portrait may end exactly at a sleeve or waist. Keep that cut at
    // the viewport edge, without pinning the rest of the garment to it.
    vec2 border = smoothstep(vec2(.72),vec2(1.),abs(2.*uv-1.));
    screen = mix(screen, point.xy-center.xy+pivot, border);
  }
  gl_Position = vec4(screen*vec2(2./aspect,2.)*w, rear ? .95*w : -view.z*.6, w);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 coord;
in vec3 n;
in float wall;
uniform bool rear;
uniform sampler2D photo;
uniform sampler2D backdrop;
uniform float strength;
${lighting}
out vec4 color;
void main() {
  if (rear) {
    if (strength==0.) {
      color = vec4(texture(photo,coord).rgb,1.);
      return;
    }
    vec2 reflected = 1. - abs(1. - mod(coord,2.));
    vec3 base = texture(backdrop,reflected).rgb;
    float separation = smoothstep(.0,.4,-wall);
    vec2 shadeUV = coord-vec2(.083,.034)*separation;
    float castShadow = shadowAt(shadeUV,3.7 + separation*1.9);
    vec2 delta = coord - vec2(.31,.26);
    float pool = exp(-dot(delta,delta)*3.);
    vec3 lit = base*(1.+strength*(.085*pool-.045-.15*castShadow));
    // Blend out the occlusion fill over the last few pixels of travel.
    // Otherwise the silhouette can flash as the high-res still returns.
    if (strength<.075) lit=mix(texture(photo,coord).rgb,lit,smoothstep(0.,.075,strength));
    color = vec4(lit,1.);
  } else {
    float a = smoothstep(.12,.86,texture(matte,coord).r);
    if (a < .004) discard;
    vec3 albedo = texture(photo,coord).rgb;
    color = vec4(illuminate(albedo,n,.83*strength)*a,a);
  }
}`

export function liveRenderer(gl:WebGL2RenderingContext, mesh:LiveScene, image:HTMLImageElement) {
  const {program,figure,dispose} = upload(gl,mesh,image,vertex,fragment,mesh.background)
  const rear = gl.getUniformLocation(program,'rear')
  const strength = gl.getUniformLocation(program,'strength')
  const angles = gl.getUniformLocation(program,'angles')
  const pushIn = gl.getUniformLocation(program,'push')
  const depth = gl.createTexture()
  gl.activeTexture(gl.TEXTURE3)
  gl.bindTexture(gl.TEXTURE_2D,depth)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,columns+1,rows+1,0,gl.RED,gl.FLOAT,mesh.rear)
  gl.uniform1i(gl.getUniformLocation(program,'room'),3)
  gl.uniform1f(gl.getUniformLocation(program,'aspect'),mesh.width/mesh.height)
  gl.uniform1f(gl.getUniformLocation(program,'lens'),mesh.grounded ? 1.88 : 1.68)
  gl.uniform3fv(gl.getUniformLocation(program,'center'),mesh.center)
  if (gl.getError()!==gl.NO_ERROR) throw Error('Depth texture unavailable')
  const count = mesh.indices.length
  const headroom = -mesh.center[1] - mesh.size[1]*.5
  const footroom = mesh.grounded ? 1+mesh.center[1]-mesh.size[1]*.5 : 1
  const dolly = Math.min(.09, Math.max(.032, 1.4*Math.min(headroom,footroom)))
  return {
    draw(x:number, y:number, push:number) {
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const travel=Math.hypot(x,y)+push
      const amount=travel<.001 ? 0 : Math.min(1,travel)
      const a=amount ? .25*x : 0, b=amount ? .095*y : 0
      gl.uniform4f(angles,Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b))
      gl.uniform1f(pushIn,amount ? dolly*push : 0)
      gl.uniform1f(strength,amount*(2-amount))
      gl.uniform1i(rear,1)
      gl.bindVertexArray(null)
      gl.drawArrays(gl.TRIANGLES,0,(columns+2)*(rows+2)*6)
      if (!amount) return
      gl.uniform1i(rear,0)
      gl.bindVertexArray(figure)
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0)
    },
    dispose() {
      gl.deleteTexture(depth)
      dispose()
    },
  }
}
