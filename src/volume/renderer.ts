import { upload } from './upload'
import type { Surface } from './mesh'
import { orbit,lighting } from './optics'

export type View = { yaw: number; pitch: number; zoom: number; x: number; y: number }
export const front: View = {yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0}
export const limit = (value: number, bound: number) => Math.min(bound, Math.max(-bound, value))

const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec2 uv;
layout(location=2) in vec3 normal;
uniform vec4 projection;
uniform bool stage;
uniform bool cropped;
out vec2 coord;
out vec3 n;
${orbit}
void main() {
  if(stage) {
    vec2 p = vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
    gl_Position = vec4(p,.95,1.);
    coord = (p-projection.zw)/projection.xy;
    n = vec3(0.,0.,1.);
    return;
  }
  vec3 view = camera(point.xy-center.xy,point.z-center.z);
  float w = lens-view.z;
  vec2 screen = view.xy*lens/w;
  if (cropped) screen.y = mix(screen.y,point.y-center.y,smoothstep(.79,1.,uv.y));
  gl_Position = vec4((screen*projection.xy + projection.zw)*w, -view.z*.6, w);
  coord = uv;
  n = turn(normal);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 coord;
in vec3 n;
uniform sampler2D photo;
uniform vec3 center;
uniform float aspect;
uniform float foot;
uniform bool stage;
uniform bool grounded;
${lighting}
out vec4 color;
void main() {
  if(stage) {
    // Project a broad, diffuse shadow onto the studio wall. The light is
    // fixed in world space while the orbit changes its screen position.
    vec2 castShadow = coord - vec2(.065-angles.x*.33,-.027+angles.z*.3);
    vec2 uv = (castShadow+center.xy)*vec2(1./aspect,-1.);
    float falloff = 1.-smoothstep(.39,.51,max(abs(uv.x-.5),abs(uv.y-.5)));
    float a = shadowAt(uv,5.6)*.19*falloff;
    if (grounded) {
      vec2 delta = vec2(coord.x+.12*angles.x, coord.y+foot);
      vec2 ellipse = delta/vec2(.18,.018);
      a *= smoothstep(0.,.33,delta.y);
      a += .24*exp(-dot(ellipse,ellipse));
    }
    color = vec4(vec3(.23,.18,.14)*a,a);
  } else {
    float a = smoothstep(.18,.76,texture(matte,coord).r);
    if (a < .01) discard;
    vec3 albedo = texture(photo,coord).rgb;
    color = vec4(illuminate(albedo,n,1.)*a,a);
  }
}`

export function renderer(gl: WebGL2RenderingContext, mesh: Surface, photo: HTMLImageElement) {
  const {program, figure, dispose} = upload(gl,mesh,photo,vertex,fragment)
  const angles = gl.getUniformLocation(program,'angles')
  const projection = gl.getUniformLocation(program,'projection')
  const stage = gl.getUniformLocation(program,'stage')
  const cropped = -mesh.center[1]+mesh.size[1]*.5>.993 && !mesh.grounded
  gl.uniform3fv(gl.getUniformLocation(program,'center'),mesh.center)
  gl.uniform1f(gl.getUniformLocation(program,'aspect'),mesh.width/mesh.height)
  gl.uniform1f(gl.getUniformLocation(program,'lens'),(mesh.grounded ? 2.05 : 1.75)*Math.max(.76,mesh.size[1]))
  gl.uniform1f(gl.getUniformLocation(program,'foot'),mesh.size[1]*.5)
  gl.uniform1i(gl.getUniformLocation(program,'grounded'),Number(mesh.grounded))
  gl.uniform1i(gl.getUniformLocation(program,'cropped'),Number(cropped))
  if (gl.getError() !== gl.NO_ERROR) throw Error('Texture upload failed')
  return {
    draw(view: View) {
      const {drawingBufferWidth:w, drawingBufferHeight:h} = gl
      if (!w || !h) return
      gl.viewport(0,0,w,h)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const a = view.yaw*Math.PI/180, b = view.pitch*Math.PI/180
      const base = (cropped?1.917:1.845)*Math.min(w/mesh.size[0],h/mesh.size[1])
      const fit = base*view.zoom
      const y = cropped ? Math.min(0,base*mesh.size[1]/(2*h)-1.004) : 0
      gl.uniform4f(angles,Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b))
      gl.uniform4f(projection,fit/w,fit/h,view.x*2,y-view.y*2)
      gl.uniform1i(stage,1)
      gl.bindVertexArray(null)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
      gl.uniform1i(stage,0)
      gl.bindVertexArray(figure)
      gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0)
    },
    dispose,
  }
}
