import type { Surface } from './mesh'

function compile(gl: WebGL2RenderingContext, kind: number, source: string) {
  const shader = gl.createShader(kind)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const reason = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw Error(reason || 'Shader unavailable')
  }
  return shader
}

// A viewer owns a single context. No other images, GPU buffers or render loops
// outlive the preview. Static views redraw only on a camera change or resize.
export function upload(gl: WebGL2RenderingContext, mesh: Surface, photo: HTMLImageElement,
  vertex: string, fragment: string, background?: Uint8Array) {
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
  const figure = gl.createVertexArray()
  gl.bindVertexArray(figure)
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
  const names = background ? ['photo','matte','backdrop'] : ['photo','matte']
  const textures = names.map((name,i) => {
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+i)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
    if (i === 0) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,photo)
    else if (i === 2 && background) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,mesh.width,mesh.height,0,gl.RGBA,gl.UNSIGNED_BYTE,background)
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,mesh.width,mesh.height,0,gl.RED,gl.UNSIGNED_BYTE,mesh.mask)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform1i(gl.getUniformLocation(program,name),i)
    return texture
  })
  if (gl.getError() !== gl.NO_ERROR) throw Error('Texture upload failed')
  return {
    program, figure,
    dispose() {
      gl.deleteVertexArray(figure)
      gl.deleteProgram(program)
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
      for (const texture of textures) gl.deleteTexture(texture)
    },
  }
}
