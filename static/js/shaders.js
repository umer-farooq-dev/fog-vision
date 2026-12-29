/* GLSL shaders from Fog Vision, (c) 2026 Narendra Sisodiya, MIT licence.
 * https://github.com/nsisodiya/fog-vision (see licenses/fog-vision-MIT.txt). Copied unchanged. */
(function () {
'use strict';

var VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p*0.5+0.5; gl_Position = vec4(p,0.0,1.0); }';
var HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 v;\n' +
  'float lum(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }\n';

var FS_ACC = HEAD +
  'uniform sampler2D uFrame, uPrev; uniform float uK;\n' +
  'void main(){ vec3 f = texture2D(uFrame, v).rgb; vec3 a = texture2D(uPrev, v).rgb;\n' +
  '  gl_FragColor = vec4(mix(a, f, uK), 1.0); }';

// 16 bilinear taps at +-1,+-3 source texels -> averages an 8x8 block
var FS_DOWN1 = HEAD +
  'uniform sampler2D uSrc; uniform vec2 uTs;\n' +
  'void main(){ float d = 0.0, l = 0.0;\n' +
  '  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {\n' +
  '    vec2 o = (vec2(float(i), float(j)) - 1.5) * 2.0;\n' +
  '    vec3 c = texture2D(uSrc, v + o*uTs).rgb;\n' +
  '    d += min(c.r, min(c.g, c.b)); l += lum(c); }\n' +
  '  gl_FragColor = vec4(d/16.0, l/16.0, 0.0, 1.0); }';

var FS_DOWN2 = HEAD +
  'uniform sampler2D uSrc, uMean; uniform vec2 uTs;\n' +
  'void main(){ float s = 0.0;\n' +
  '  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {\n' +
  '    vec2 uv = v + (vec2(float(i), float(j)) - 1.5) * 2.0 * uTs;\n' +
  '    s += abs(lum(texture2D(uSrc, uv).rgb) - texture2D(uMean, uv).g); }\n' +
  '  gl_FragColor = vec4(clamp(s/16.0*4.0, 0.0, 1.0), 0.0, 0.0, 1.0); }';

var FS_BLUR = HEAD +
  'uniform sampler2D uSrc; uniform vec2 uDir;\n' +
  'void main(){\n' +
  '  vec4 c = texture2D(uSrc, v) * 0.2270270;\n' +
  '  c += texture2D(uSrc, v + uDir*1.3846) * 0.3162162; c += texture2D(uSrc, v - uDir*1.3846) * 0.3162162;\n' +
  '  c += texture2D(uSrc, v + uDir*3.2308) * 0.0702703; c += texture2D(uSrc, v - uDir*3.2308) * 0.0702703;\n' +
  '  gl_FragColor = c; }';

var FS_FINAL = HEAD +
  'uniform sampler2D uAcc, uRaw, uMean, uDev; uniform vec2 uTs; uniform float uA;\n' +
  'uniform float p_omega, p_cgain, p_flat, p_expo, p_gam, p_dn, p_edge, p_mono;\n' +
  'uniform float uCompare, uSplit, uLineW;\n' +
  'float L(vec2 o){ return lum(texture2D(uAcc, v + o*uTs).rgb); }\n' +
  'void main(){\n' +
  '  if (uCompare > 0.5) {\n' +
  '    if (abs(v.x - uSplit) < uLineW) { gl_FragColor = vec4(1.0); return; }\n' +
  '    if (v.x < uSplit) { gl_FragColor = vec4(texture2D(uRaw, v).rgb, 1.0); return; }\n' +
  '  }\n' +
  '  vec3 c = texture2D(uAcc, v).rgb;\n' +
  '  vec3 I = c;\n' +
  '  if (p_dn > 0.001) {\n' +
  '    vec3 n = texture2D(uAcc, v + vec2( 2.0, 0.0)*uTs).rgb + texture2D(uAcc, v + vec2(-2.0, 0.0)*uTs).rgb\n' +
  '           + texture2D(uAcc, v + vec2( 0.0, 2.0)*uTs).rgb + texture2D(uAcc, v + vec2( 0.0,-2.0)*uTs).rgb\n' +
  '           + texture2D(uAcc, v + vec2( 1.0, 1.0)*uTs).rgb + texture2D(uAcc, v + vec2(-1.0, 1.0)*uTs).rgb\n' +
  '           + texture2D(uAcc, v + vec2( 1.0,-1.0)*uTs).rgb + texture2D(uAcc, v + vec2(-1.0,-1.0)*uTs).rgb;\n' +
  '    I = mix(c, n/8.0, p_dn*0.7);\n' +
  '  }\n' +
  '  float Y = lum(I);\n' +
  '  vec3 chroma = clamp(I / max(Y, 0.02), 0.0, 2.0);\n' +
  '  vec4 m = texture2D(uMean, v);\n' +
  '  float dark = m.r, mean = m.g;\n' +
  '  float dev = texture2D(uDev, v).r / 4.0;\n' +
  '  float t = clamp(1.0 - p_omega*dark/uA, 0.12, 1.0);\n' +
  '  float J = (Y - uA)/t + uA;\n' +
  '  float mJ = (mean - uA)/t + uA;\n' +
  '  float dJ = dev/t;\n' +
  '  float lit = smoothstep(0.025, 0.12, mean);\n' +
  '  float g = mix(1.0, clamp(0.075/(dJ + 0.004), 1.0, p_cgain), lit);\n' +
  '  float mOut = mix(mJ, 0.42, p_flat*lit);\n' +
  '  float Yo = mOut + (J - mJ)*g;\n' +
  '  vec3 K = Yo * mix(vec3(1.0), chroma, 0.45*(1.0 - p_mono));\n' +
  '  K = pow(clamp(K*p_expo, 0.0, 1.0), vec3(p_gam));\n' +
  '  if (p_edge > 0.001) {\n' +
  '    float s = 1.5;\n' +
  '    float tl = L(vec2(-s, s)), tc = L(vec2(0.0, s)), tr = L(vec2(s, s));\n' +
  '    float ml = L(vec2(-s, 0.0)),                       mr = L(vec2(s, 0.0));\n' +
  '    float bl = L(vec2(-s,-s)), bc = L(vec2(0.0,-s)), br = L(vec2(s,-s));\n' +
  '    float gx = (tr + 2.0*mr + br) - (tl + 2.0*ml + bl);\n' +
  '    float gy = (tl + 2.0*tc + tr) - (bl + 2.0*bc + br);\n' +
  '    float mag = length(vec2(gx, gy)) * g;\n' +
  '    float e = smoothstep(0.16, 0.45, mag) * lit;\n' +
  '    K = mix(K, vec3(1.0, 0.82, 0.15), e*p_edge);\n' +
  '  }\n' +
  '  gl_FragColor = vec4(K, 1.0);\n' +
  '}';

// ---------- Cartoon (image abstraction) shaders, run at 1/2 resolution ----------
var TOONHEAD = HEAD +
  // structure tensor (E, F, G) -> unit gradient direction (major eigenvector)
  'vec2 gradDir(vec4 t){ float E = t.r, F = t.g*2.0 - 1.0, G = t.b;\n' +
  '  float d = sqrt((E-G)*(E-G) + 4.0*F*F); float l1 = 0.5*(E + G + d);\n' +
  '  vec2 g = vec2(l1 - G, F); float n = length(g);\n' +
  '  if (n < 1e-4) return E >= G ? vec2(1.0, 0.0) : vec2(0.0, 1.0);\n' +
  '  return g / n; }\n';

var FS_COPY = HEAD + 'uniform sampler2D uSrc; void main(){ gl_FragColor = vec4(texture2D(uSrc, v).rgb, 1.0); }';

// Sobel -> structure tensor. The gradient is stored as unit direction * sqrt(clamped magnitude), so
// E,F,G scale linearly with edge strength and survive 8-bit storage.
var FS_ST = HEAD +
  'uniform sampler2D uSrc; uniform vec2 uTs;\n' +
  'float L(vec2 o){ return lum(texture2D(uSrc, v + o*uTs).rgb); }\n' +
  'void main(){\n' +
  '  float tl = L(vec2(-1.0, 1.0)), tc = L(vec2(0.0, 1.0)), tr = L(vec2(1.0, 1.0));\n' +
  '  float ml = L(vec2(-1.0, 0.0)),                         mr = L(vec2(1.0, 0.0));\n' +
  '  float bl = L(vec2(-1.0,-1.0)), bc = L(vec2(0.0,-1.0)), br = L(vec2(1.0,-1.0));\n' +
  '  vec2 g = vec2((tr + 2.0*mr + br) - (tl + 2.0*ml + bl), (tl + 2.0*tc + tr) - (bl + 2.0*bc + br));\n' +
  '  float m = length(g);\n' +
  '  vec2 u = m > 1e-5 ? g/m * sqrt(clamp(m*4.0, 0.0, 1.0)) : vec2(0.0);\n' +
  '  gl_FragColor = vec4(u.x*u.x, u.x*u.y*0.5 + 0.5, u.y*u.y, 1.0); }';

// Orientation-aligned separable bilateral filter: across edges (uAlong=0), then along them (uAlong=1).
var FS_BILAT = TOONHEAD +
  'uniform sampler2D uSrc, uST; uniform vec2 uTs; uniform float uAlong, uSr;\n' +
  'void main(){\n' +
  '  vec2 g = gradDir(texture2D(uST, v));\n' +
  '  vec2 d = uAlong > 0.5 ? vec2(-g.y, g.x) : g;\n' +
  '  float st = uAlong > 0.5 ? 1.5 : 1.0, sig = uAlong > 0.5 ? 4.0 : 2.0;\n' +
  '  float k = 1.0/(2.0*uSr*uSr);\n' +
  '  vec3 c = texture2D(uSrc, v).rgb, s = c; float ws = 1.0;\n' +
  '  for (int i = 1; i <= 5; i++) {\n' +
  '    float x = float(i)*st; float wsp = exp(-x*x/(2.0*sig*sig));\n' +
  '    vec3 a = texture2D(uSrc, v + d*x*uTs).rgb, b = texture2D(uSrc, v - d*x*uTs).rgb;\n' +
  '    vec3 da = a - c, db = b - c;\n' +
  '    float wa = wsp*exp(-dot(da, da)*k), wb = wsp*exp(-dot(db, db)*k);\n' +
  '    s += a*wa + b*wb; ws += wa + wb; }\n' +
  '  gl_FragColor = vec4(s/ws, 1.0); }';

// R: difference of Gaussians across the edge (outlines). G: bright-ridge detector at two widths (lane paint).
var FS_DOG = TOONHEAD +
  'uniform sampler2D uSrc, uST; uniform vec2 uTs;\n' +
  'float Ls(vec2 o){ return lum(texture2D(uSrc, v + o*uTs).rgb); }\n' +
  'void main(){\n' +
  '  vec2 g = gradDir(texture2D(uST, v));\n' +
  '  float s1 = 0.0, w1 = 0.0, s2 = 0.0, w2 = 0.0;\n' +
  '  for (int i = -5; i <= 5; i++) {\n' +
  '    float x = float(i); float l = Ls(g*x);\n' +
  '    float a = exp(-x*x*0.5), b = exp(-x*x/5.12);\n' +
  '    s1 += l*a; w1 += a; s2 += l*b; w2 += b; }\n' +
  '  float D = s1/w1 - s2/w2;\n' +
  '  float L0 = Ls(vec2(0.0));\n' +
  '  float r1 = min(L0 - Ls(g*2.5), L0 - Ls(-g*2.5));\n' +
  '  float r2 = min(L0 - Ls(g*6.0), L0 - Ls(-g*6.0));\n' +
  '  gl_FragColor = vec4(clamp(D*3.0 + 0.5, 0.0, 1.0), clamp(max(r1, r2)*2.0, 0.0, 1.0), 0.0, 1.0); }';

// Line integral along the edge-tangent flow: joins broken edges into long, smooth, straight strokes.
var FS_FLOW = TOONHEAD +
  'uniform sampler2D uSrc, uST; uniform vec2 uTs;\n' +
  'void main(){\n' +
  '  vec4 acc = texture2D(uSrc, v); float ws = 1.0;\n' +
  '  vec2 g0 = gradDir(texture2D(uST, v)); vec2 t0 = vec2(-g0.y, g0.x);\n' +
  '  for (int s = 0; s < 2; s++) {\n' +
  '    vec2 p = v; vec2 t = s == 0 ? t0 : -t0;\n' +
  '    for (int i = 1; i <= 8; i++) {\n' +
  '      vec2 g = gradDir(texture2D(uST, p)); vec2 t2 = vec2(-g.y, g.x);\n' +
  '      t = dot(t2, t) < 0.0 ? -t2 : t2;\n' +
  '      p += t*uTs;\n' +
  '      float x = float(i); float w = exp(-x*x/18.0);\n' +
  '      acc += texture2D(uSrc, p)*w; ws += w; } }\n' +
  '  gl_FragColor = acc/ws; }';

// Cel shading + ink outlines + lane paint (+ compare split), full resolution, to screen.
var FS_TOON = HEAD +
  'uniform sampler2D uBase, uEdge, uRaw;\n' +
  'uniform float p_levels, p_ink, p_edge, p_mono, uCompare, uSplit, uLineW;\n' +
  'void main(){\n' +
  '  if (uCompare > 0.5) {\n' +
  '    if (abs(v.x - uSplit) < uLineW) { gl_FragColor = vec4(1.0); return; }\n' +
  '    if (v.x < uSplit) { gl_FragColor = vec4(texture2D(uRaw, v).rgb, 1.0); return; }\n' +
  '  }\n' +
  '  vec3 c = texture2D(uBase, v).rgb; float L = lum(c);\n' +
  '  vec3 ch = clamp(c/max(L, 0.02), 0.0, 2.0);\n' +
  '  float f = L*p_levels;\n' +
  '  float Lq = (floor(f) + smoothstep(0.3, 0.7, fract(f)))/p_levels;\n' +
  '  vec3 col = Lq*mix(vec3(1.0), ch, 0.85*(1.0 - p_mono));\n' +
  '  vec4 e = texture2D(uEdge, v);\n' +
  '  float D = (e.r - 0.5)/3.0, R = e.g*0.5;\n' +
  '  float ink = 1.0 - smoothstep(-0.025, -0.006, D);\n' +
  '  col = mix(col, vec3(0.02, 0.02, 0.03), ink*p_ink);\n' +
  '  float lane = smoothstep(0.03, 0.08, R);\n' +
  '  col = mix(col, vec3(1.0, 0.85, 0.2), lane*p_edge);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }';

window.FV = window.FV || {};
window.FV.shaders = { VS: VS, acc: FS_ACC, down1: FS_DOWN1, down2: FS_DOWN2, blur: FS_BLUR, fin: FS_FINAL,
  copy: FS_COPY, st: FS_ST, bilat: FS_BILAT, dog: FS_DOG, flow: FS_FLOW, toon: FS_TOON };
})();
