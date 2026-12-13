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
  vec3 lit = albedo * (0.84 + key * 0.23) + vec3(0.04, 0.038, 0.035) * rim;
  color = vec4(lit * a, a);
}`

function compile(gl: WebGL2RenderingContext, kind: number, source: string) {
  const shader = gl.createShader(kind)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    throw Error('Shader unavailable')
  }
  return shader
}

// A viewer owns a single context. No other images, GPU buffers or render loops
// outlive the preview. Static views redraw only on a camera change or resize.
export function renderer(gl: WebGL2RenderingContext, mesh: Surface, photo: HTMLImageElement) {
  const program = gl.createProgram()!
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex],[gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = compile(gl, kind, source)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('WebGL link failed')
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0,0,0,0)
  const vertices = gl.createBuffer()
  const indices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices)
  gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW)
  for (const [i,size,offset] of [[0,3,0],[1,2,3],[2,3,5]]) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, 32, offset*4)
  }
  const textures = ['photo','matte'].map((name,i) => {
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+i)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
    if (i === 0) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,photo)
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,mesh.width,mesh.height,0,gl.RED,gl.UNSIGNED_BYTE,mesh.mask)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform1i(gl.getUniformLocation(program,name),i)
    return texture
  })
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
    dispose() {
      gl.deleteProgram(program)
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
      for (const texture of textures) gl.deleteTexture(texture)
    },
  }
}
