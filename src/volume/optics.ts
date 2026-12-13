// World units are fractions of image height. Back-project the original photo
// onto the relief before moving the eye. At zero angle this inverse projection
// exactly cancels perspective, including the tip of the nose and the heels.
export const orbit = `
uniform vec4 angles;
uniform vec3 center;
uniform float lens;
vec3 turn(vec3 p) {
  vec3 r = vec3(angles.y*p.x + angles.x*p.z, p.y, angles.y*p.z - angles.x*p.x);
  return vec3(r.x, angles.w*r.y - angles.z*r.z, angles.z*r.y + angles.w*r.z);
}
vec3 camera(vec2 p, float depth) {
  return turn(vec3(p * (1. - depth/lens), depth));
}`

// Change only the extra side light. Retain the illumination, fabric detail
// and colour in the source at rest. A broad moving key reveals rounded folds
// even on a plain wall where background parallax alone would be invisible.
export const lighting = `
uniform vec4 angles;
uniform sampler2D matte;
float shadowAt(vec2 uv, float lod) {
  vec2 offset = vec2(exp2(lod)) / vec2(textureSize(matte,0)) * .57;
  float core = textureLod(matte,uv,lod).r;
  return .36*core + .16*(
    textureLod(matte,uv + offset,lod).r + textureLod(matte,uv - offset,lod).r +
    textureLod(matte,uv + vec2(offset.x,-offset.y),lod).r +
    textureLod(matte,uv + vec2(-offset.x,offset.y),lod).r);
}
vec3 illuminate(vec3 albedo, vec3 normal, float power) {
  vec3 n = normalize(normal);
  vec3 key = normalize(vec3(-.72 + 1.25*angles.x,.62,.65));
  float light = dot(n,key) - key.z;
  float rim = smoothstep(.19,.63,1.-n.z);
  float highlight = pow(max(0.,dot(n,normalize(key+vec3(0.,0.,1.)))),12.);
  return albedo * (1. + power * (.33*light - .035)) +
    power*(vec3(.032,.029,.026)*highlight + vec3(.115,.106,.094)*rim);
}`
