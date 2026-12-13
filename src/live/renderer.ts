import type { LiveScene } from '../person'
import { upload } from '../volume/upload'

// Back-project the original UVs onto the subject, the rear plane and (for a
// full-length photo) the floor. Use an off-axis perspective camera to keep the
// framing exact at rest and change the relative positions with depth.
const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec2 uv;
uniform bool rear;
uniform bool grounded;
uniform vec3 eye;
out vec2 coord;
void main() {
  const float distanceToPlane = 1.45;
  float z;
  if (rear) {
    int row = gl_VertexID / 2;
    // Overscan only the inpainted rear layer. A mirrored border lets the
    // camera travel without zooming through the top of a head or the shoes.
    coord = vec2(float(gl_VertexID % 2)*1.08-.04, row == 1 ? .72 : float(row)*.54-.04);
    z = (grounded && row == 2) ? .015 : -.132;
  } else {
    coord = uv;
    z = min(.27, .071 + point.z);
    if (grounded) z = mix(z, .045, smoothstep(.70, 1., uv.y));
  }
  vec2 frame = coord*2. - 1.;
  vec2 world = frame*(distanceToPlane-z);
  // A photo cropped at a sleeve or hem has no texture beyond its border.
  // Ease the baseline there so the edge always projects outside the viewport.
  vec2 baseline = rear ? eye.xy : eye.xy * (1. - smoothstep(vec2(.74), vec2(1.), abs(frame)));
  float w = distanceToPlane-z-eye.z;
  vec2 projected = world + baseline*(2.*z);
  gl_Position = vec4(projected*vec2(1.,-1.), -z, w);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 coord;
uniform bool rear;
uniform sampler2D photo;
uniform sampler2D matte;
uniform sampler2D backdrop;
uniform float strength;
out vec4 color;
void main() {
  vec3 original = texture(photo,coord).rgb;
  if (rear) {
    vec2 reflected = 1. - abs(1. - abs(coord));
    color = vec4(mix(original, texture(backdrop,reflected).rgb, strength),1.);
  } else {
    float a = smoothstep(.18,.78,texture(matte,coord).r);
    if(a < .004) discard;
    color = vec4(original*a,a);
  }
}`

export function liveRenderer(gl: WebGL2RenderingContext, mesh: LiveScene, image: HTMLImageElement) {
  const {program,dispose} = upload(gl,mesh,image,vertex,fragment,mesh.background)
  const rear = gl.getUniformLocation(program,'rear')
  const strength = gl.getUniformLocation(program,'strength')
  const eye = gl.getUniformLocation(program,'eye')
  gl.uniform1i(gl.getUniformLocation(program,'grounded'),Number(mesh.grounded))
  const count = mesh.indices.length
  const headroom = -mesh.center[1] - mesh.size[1]*.5
  const footroom = mesh.grounded ? 1+mesh.center[1]-mesh.size[1]*.5 : 1
  const dolly = Math.min(.068, Math.max(.01, 1.2*Math.min(headroom,footroom)))
  return {
    draw(x:number, y:number, push:number) {
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const amount = Math.min(1, Math.hypot(x,y))
      gl.uniform3f(eye, .22*x, .12*y, dolly*Math.max(.6*amount,push))
      gl.uniform1f(strength, Math.min(1, 15*(amount+push)))
      gl.uniform1i(rear,1)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,6)
      if (!amount && !push) return // exact full-resolution photo
      gl.uniform1i(rear,0)
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0)
    },
    dispose,
  }
}
