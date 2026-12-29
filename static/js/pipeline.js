/* Fog filter GPU pipeline, adapted from Fog Vision, (c) 2026 Narendra Sisodiya, MIT licence.
 * https://github.com/nsisodiya/fog-vision (see licenses/fog-vision-MIT.txt). */
(function () {
'use strict';

var TOON_OFF = { toon: 0, levels: 5, ink: 0.9, abst: 0.55 };
var PRESETS = {
  light: { omega: 0.60, cgain: 2.5, flat: 0.30, expo: 1.10, gam: 0.95, nr: 0.30, dn: 0.30, edge: 0, mono: 0 },
  dense: { omega: 0.88, cgain: 5, flat: 0.55, expo: 1.25, gam: 0.85, nr: 0.40, dn: 0.55, edge: 0, mono: 0 },
  lane: { omega: 0.88, cgain: 6, flat: 0.60, expo: 1.20, gam: 0.85, nr: 0.45, dn: 0.65, edge: 0.85, mono: 1 },
  night: { omega: 0.30, cgain: 3, flat: 0.70, expo: 1.80, gam: 0.70, nr: 0.50, dn: 0.70, edge: 0, mono: 0 },
  off: { omega: 0, cgain: 1, flat: 0, expo: 1, gam: 1, nr: 0, dn: 0, edge: 0, mono: 0 },
  toon: { omega: 0.88, cgain: 4, flat: 0.60, expo: 1.20, gam: 0.85, nr: 0.60, dn: 0.60, edge: 0.75, mono: 0,
    toon: 1, levels: 5, ink: 0.9, abst: 0.55 }
};
Object.keys(PRESETS).forEach(function (k) { PRESETS[k] = Object.assign({}, TOON_OFF, PRESETS[k]); });

var BUFFERS = ['accA', 'accB', 'mean', 'meanT', 'dev', 'devT', 'enh', 'hA', 'hB', 'st', 'stT', 'e1', 'e2'];
var MAX_SIDE = 1280;

/* Returns null when the phone has no usable WebGL. */
function createPipeline(canvas) {
  var gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false,
    preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  var SH_SRC = window.FV.shaders;

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    var pr = gl.createProgram();
    gl.attachShader(pr, compile(gl.VERTEX_SHADER, SH_SRC.VS));
    gl.attachShader(pr, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(pr, 0, 'p');
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(pr));
    var u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var a = gl.getActiveUniform(pr, i);
      u[a.name] = gl.getUniformLocation(pr, a.name);
    }
    return { pr: pr, u: u };
  }

  var P = {};
  ['acc', 'down1', 'down2', 'blur', 'fin', 'copy', 'st', 'bilat', 'dog', 'flow', 'toon'].forEach(function (k) {
    P[k] = program(SH_SRC[k]);
  });

  var quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  function newTex(w, h) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  }
  function newTarget(w, h) {
    var t = newTex(w, h), f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t: t, f: f, w: w, h: h };
  }

  var frameTex = newTex(0, 0);
  var B = null, W = 0, H = 0, SW = 0, SH = 0, HW = 0, HH = 0;
  var resetAcc = true, airA = -1, frameNo = 0, pix = null;

  function alloc(w, h) {
    if (B) BUFFERS.forEach(function (k) { gl.deleteTexture(B[k].t); gl.deleteFramebuffer(B[k].f); });
    W = w; H = h;
    SW = Math.max(1, Math.ceil(w / 8)); SH = Math.max(1, Math.ceil(h / 8));
    HW = Math.max(1, Math.ceil(w / 2)); HH = Math.max(1, Math.ceil(h / 2));
    B = { accA: newTarget(W, H), accB: newTarget(W, H), mean: newTarget(SW, SH), meanT: newTarget(SW, SH),
      dev: newTarget(SW, SH), devT: newTarget(SW, SH), enh: newTarget(W, H),
      hA: newTarget(HW, HH), hB: newTarget(HW, HH), st: newTarget(HW, HH), stT: newTarget(HW, HH),
      e1: newTarget(HW, HH), e2: newTarget(HW, HH) };
    canvas.width = W; canvas.height = H;
    pix = new Uint8Array(SW * SH * 4);
    resetAcc = true;
  }

  function bindTex(unit, tex, loc) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }
  function target(r) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, r ? r.f : null);
    gl.viewport(0, 0, r ? r.w : W, r ? r.h : H);
  }
  function draw() { gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

  function blur2(a, tmp, passes) {
    gl.useProgram(P.blur.pr);
    for (var pass = 0; pass < (passes || 2); pass++) {
      target(tmp); bindTex(0, a.t, P.blur.u.uSrc); gl.uniform2f(P.blur.u.uDir, 1 / a.w, 0); draw();
      target(a); bindTex(0, tmp.t, P.blur.u.uSrc); gl.uniform2f(P.blur.u.uDir, 0, 1 / a.h); draw();
    }
  }

  function lineWidth() {
    var r = canvas.getBoundingClientRect();
    var fit = canvas.classList.contains('photo') ? Math.min : Math.max;
    var scale = fit((r.width || W) / W, (r.height || H) / H) || 1;
    return Math.max(1, 1.5 / scale) / W;
  }

  function renderToon(p, view) {
    var u;
    gl.useProgram(P.copy.pr); target(B.hA); bindTex(0, B.enh.t, P.copy.u.uSrc); draw();
    u = P.st.u; gl.useProgram(P.st.pr); target(B.st);
    bindTex(0, B.hA.t, u.uSrc); gl.uniform2f(u.uTs, 1 / HW, 1 / HH); draw();
    blur2(B.st, B.stT, 1);
    u = P.bilat.u; gl.useProgram(P.bilat.pr);
    gl.uniform2f(u.uTs, 1 / HW, 1 / HH); gl.uniform1f(u.uSr, 0.03 + 0.22 * p.abst);
    for (var i = 0; i < 3; i++) {
      target(B.hB); bindTex(0, B.hA.t, u.uSrc); bindTex(1, B.st.t, u.uST); gl.uniform1f(u.uAlong, 0); draw();
      target(B.hA); bindTex(0, B.hB.t, u.uSrc); bindTex(1, B.st.t, u.uST); gl.uniform1f(u.uAlong, 1); draw();
    }
    u = P.dog.u; gl.useProgram(P.dog.pr); target(B.e1);
    bindTex(0, B.hA.t, u.uSrc); bindTex(1, B.st.t, u.uST); gl.uniform2f(u.uTs, 1 / HW, 1 / HH); draw();
    u = P.flow.u; gl.useProgram(P.flow.pr); target(B.e2);
    bindTex(0, B.e1.t, u.uSrc); bindTex(1, B.st.t, u.uST); gl.uniform2f(u.uTs, 1 / HW, 1 / HH); draw();
    u = P.toon.u; gl.useProgram(P.toon.pr); target(null);
    bindTex(0, B.hA.t, u.uBase); bindTex(1, B.e2.t, u.uEdge); bindTex(2, frameTex, u.uRaw);
    gl.uniform1f(u.p_levels, Math.max(2, Math.round(p.levels)));
    gl.uniform1f(u.p_ink, p.ink); gl.uniform1f(u.p_edge, p.edge); gl.uniform1f(u.p_mono, p.mono);
    gl.uniform1f(u.uCompare, view.compare ? 1 : 0); gl.uniform1f(u.uSplit, view.split);
    gl.uniform1f(u.uLineW, lineWidth());
    draw();
  }

  /* Haze brightness ("airlight"): the 99.5th percentile of the small mean image, smoothed over time. */
  function estimateAirlight() {
    target(B.mean);
    gl.readPixels(0, 0, SW, SH, gl.RGBA, gl.UNSIGNED_BYTE, pix);
    var hist = new Uint32Array(256), n = SW * SH;
    for (var i = 0; i < n; i++) hist[pix[i * 4 + 1]]++;
    var want = n * 0.995, sum = 0, v = 255;
    for (var k = 0; k < 256; k++) { sum += hist[k]; if (sum >= want) { v = k; break; } }
    var est = Math.max(0.25, v / 255);
    airA = airA < 0 ? est : 0.8 * airA + 0.2 * est;
  }

  /* source: <video> or <img>. view: { preset, compare, split }. Returns false while the source is not ready. */
  function render(source, view) {
    var sw = source.videoWidth || source.naturalWidth || 0, sh = source.videoHeight || source.naturalHeight || 0;
    if (!sw || !sh) return false;
    var scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    var w = Math.max(8, Math.round(sw * scale)), h = Math.max(8, Math.round(sh * scale));
    if (!B || w !== W || h !== H) alloc(w, h);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frameTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    var p = PRESETS[view.preset] || PRESETS.dense;
    // 1. temporal denoise
    gl.useProgram(P.acc.pr);
    target(B.accB);
    bindTex(0, frameTex, P.acc.u.uFrame);
    bindTex(1, B.accA.t, P.acc.u.uPrev);
    gl.uniform1f(P.acc.u.uK, resetAcc ? 1 : 1 - p.nr);
    draw();
    var t = B.accA; B.accA = B.accB; B.accB = t;
    resetAcc = false;
    var acc = B.accA;

    // 2. local dark channel and mean brightness at 1/8 size
    gl.useProgram(P.down1.pr);
    target(B.mean);
    bindTex(0, acc.t, P.down1.u.uSrc);
    gl.uniform2f(P.down1.u.uTs, 1 / W, 1 / H);
    draw();
    blur2(B.mean, B.meanT);

    // 3. local contrast at 1/8 size
    gl.useProgram(P.down2.pr);
    target(B.dev);
    bindTex(0, acc.t, P.down2.u.uSrc);
    bindTex(1, B.mean.t, P.down2.u.uMean);
    gl.uniform2f(P.down2.u.uTs, 1 / W, 1 / H);
    draw();
    blur2(B.dev, B.devT);

    // 4. airlight (reading back from the GPU is slow, so only every 6th frame)
    if (airA < 0 || frameNo % 6 === 0) estimateAirlight();
    frameNo++;

    // 5. dehaze, contrast, tone
    var f = P.fin, toon = p.toon > 0.5;
    gl.useProgram(f.pr);
    target(toon ? B.enh : null);
    bindTex(0, acc.t, f.u.uAcc);
    bindTex(1, frameTex, f.u.uRaw);
    bindTex(2, B.mean.t, f.u.uMean);
    bindTex(3, B.dev.t, f.u.uDev);
    gl.uniform2f(f.u.uTs, 1 / W, 1 / H);
    gl.uniform1f(f.u.uA, airA);
    Object.keys(p).forEach(function (k) { if (f.u['p_' + k]) gl.uniform1f(f.u['p_' + k], p[k]); });
    if (toon) gl.uniform1f(f.u.p_edge, 0);
    gl.uniform1f(f.u.uCompare, view.compare && !toon ? 1 : 0);
    gl.uniform1f(f.u.uSplit, view.split);
    gl.uniform1f(f.u.uLineW, lineWidth());
    draw();
    if (toon) renderToon(p, view);
    return true;
  }

  /* Call when the source changes, so old frames do not bleed into the new one. */
  function reset() { resetAcc = true; airA = -1; }

  return { render: render, reset: reset };
}

window.FV.createPipeline = createPipeline;
window.FV.presets = Object.keys(PRESETS);
})();
