import { upload } from './upload'
import type { Surface } from './mesh'

export type View = { yaw: number; pitch: number; zoom: number; x: number; y: number }
export const front: View = {yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0}
export const limit = (value: number, bound: number) => Math.min(bound, Math.max(-bound, value))

// A bounded orbit around the subject's centre, with orthographic framing.
// The missing back of a single photograph is never exposed.
const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec2 uv;
layout(location=2) in vec3 normal;
uniform vec3 center;
uniform vec4 projection;
uniform vec4 angles;
out vec2 coord;
out vec3 n;
vec3 turn(vec3 p) {
  vec3 r = vec3(angles.y*p.x + angles.x*p.z, p.y, angles.y*p.z - angles.x*p.x);
  return vec3(r.x, angles.w*r.y - angles.z*r.z, angles.z*r.y + angles.w*r.z);
}
void main() {
  vec3 camera = turn(point - center);
  gl_Position = vec4(camera.xy * projection.xy + projection.zw, -camera.z * 0.55, 1.0);
  coord = uv;
  n = turn(normal);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 coord;
in vec3 n;
uniform sampler2D photo;
uniform sampler2D matte;
out vec4 color;
void main() {
  float a = smoothstep(0.32, 0.64, texture(matte, coord).r);
  if (a < 0.02) discard;
  vec3 albedo = texture(photo, coord).rgb;
  vec3 N = normalize(n);
  float key = max(0.0, dot(N, normalize(vec3(-0.60, 0.68, 0.82))));
  float rim = pow(1.0 - max(N.z, 0.0), 3.0);
  // The garment is already lit in the photo. Use a soft key and rim only.
  vec3 lit = albedo * (0.917 + key * 0.13) + vec3(0.04, 0.038, 0.035) * rim;
  color = vec4(lit * a, a);
}`

export function renderer(gl: WebGL2RenderingContext, mesh: Surface, photo: HTMLImageElement) {
  const {program, dispose} = upload(gl,mesh,photo,vertex,fragment)
  const angles = gl.getUniformLocation(program,'angles')
  const projection = gl.getUniformLocation(program,'projection')
  gl.uniform3fv(gl.getUniformLocation(program,'center'), mesh.center)
  if (gl.getError() !== gl.NO_ERROR) throw Error('Texture upload failed')
  return {
    draw(view: View) {
      const {drawingBufferWidth:w, drawingBufferHeight:h} = gl
      if (!w || !h) return
      gl.viewport(0,0,w,h)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const fit = 1.84 * Math.min(w/mesh.size[0],h/mesh.size[1]) * view.zoom
      const a = view.yaw*Math.PI/180, b = view.pitch*Math.PI/180
      gl.uniform4f(angles,Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b))
      gl.uniform4f(projection,fit/w,fit/h,view.x*2,-view.y*2)
      gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0)
    },
    dispose,
  }
}
