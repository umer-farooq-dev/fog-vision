/* FogVision app: tabs, languages, camera and offline support. */
(function () {
'use strict';

var $ = function (id) { return document.getElementById(id); };
var all = function (selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); };
var body = document.body;
var video = $('video'), canvas = $('view'), idle = $('idle'), errorEl = $('camera-error'), fpsEl = $('fps');

var STORE = 'fogvision.settings.v1';
var settings = { lang: 'en', preset: 'dense', alerts: true };
try {
  var saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  if (['en', 'ur', 'hi'].indexOf(saved.lang) >= 0) settings.lang = saved.lang;
  if (window.FV.presets.indexOf(saved.preset) >= 0) settings.preset = saved.preset;
  if (typeof saved.alerts === 'boolean') settings.alerts = saved.alerts;
} catch (e) { /* private mode or damaged value: use defaults */ }
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (e) { /* not essential */ }
}

/* ---------- Warnings ---------- */
var alerts = null;

/* ---------- Languages ---------- */
var strings = null, errorKey = '';
function t(key) { return strings ? strings[settings.lang][key] : ''; }
function applyLanguage() {
  document.documentElement.lang = settings.lang;
  document.documentElement.dir = settings.lang === 'ur' ? 'rtl' : 'ltr';
  all('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === settings.lang)); });
  if (!strings) return;
  all('[data-t]').forEach(function (el) { el.textContent = t(el.dataset.t); });
  errorEl.textContent = errorKey ? t(errorKey) : '';
  if (alerts) alerts.relabel();
}
function showError(key) { errorKey = key; errorEl.textContent = key ? t(key) : ''; }
all('[data-lang]').forEach(function (b) {
  b.addEventListener('click', function () { settings.lang = b.dataset.lang; save(); applyLanguage(); });
});
fetch(body.dataset.i18n)
  .then(function (r) { return r.json(); })
  .then(function (json) { strings = json; applyLanguage(); })
  .catch(function () { /* the English text in the page stays */ });
applyLanguage();

/* ---------- Camera and picture ---------- */
var pipeline = null, pipelineFailed = false;
var source = null, stream = null, session = 0, loopId = 0, wakeLock = null;
var view = { preset: settings.preset, compare: false, split: 0.5 };
var frames = 0, fpsSince = 0;

alerts = window.FV.createAlerts({
  data: body.dataset, text: function (key) { return t(key); }, lang: function () { return settings.lang; },
  enabled: function () { return settings.alerts; }, overlay: $('boxes'), status: $('detect-status'), log: $('alert-log')
});
$('alerts-toggle').setAttribute('aria-pressed', String(settings.alerts));
$('alerts-toggle').addEventListener('click', function () {
  settings.alerts = !settings.alerts; save();
  this.setAttribute('aria-pressed', String(settings.alerts));
  if (settings.alerts) alerts.unlock(); else alerts.clear();
});
$('alerts-test').addEventListener('click', function () { alerts.unlock(); alerts.test(); });

function ensurePipeline() {
  if (!pipeline && !pipelineFailed) {
    try { pipeline = window.FV.createPipeline(canvas); } catch (e) { console.error(e); }
    pipelineFailed = !pipeline;
  }
  if (!pipeline) showError('error_webgl');
  return !!pipeline;
}

function draw() {
  if (source) pipeline.render(source, view);
}

/* Look for vehicles in the cleaned picture where that helps; the other modes redraw shapes, so use the camera's own. */
function lookAt(raw) {
  return !view.compare && ['light', 'dense', 'night'].indexOf(view.preset) >= 0 ? canvas : raw;
}

/* One render for each new camera frame, so a 30 fps camera is not processed 60 times a second. */
function runLoop(id) {
  if (id !== loopId || source !== video) return;
  draw();
  alerts.frame(lookAt(video), true, video);  // right after draw(), while the picture is still readable
  frames++;
  var now = performance.now();
  if (now - fpsSince >= 1000) {
    fpsEl.textContent = Math.round(frames * 1000 / (now - fpsSince)) + ' fps';
    frames = 0; fpsSince = now;
  }
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(function () { runLoop(id); });
  else requestAnimationFrame(function () { runLoop(id); });
}

function keepAwake() {
  if (!navigator.wakeLock || document.visibilityState !== 'visible') return;
  navigator.wakeLock.request('screen').then(function (lock) {
    if (source !== video) { lock.release(); return; }
    wakeLock = lock;
  }).catch(function () {});
}

function stopCamera() {
  session++; loopId++;
  if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
  stream = null; video.srcObject = null; source = null;
  if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
  fpsEl.textContent = '';
  alerts.clear();
  idle.hidden = false;
}

var CAMERA_ERRORS = { NotAllowedError: 'error_denied', SecurityError: 'error_denied', NotFoundError: 'error_missing',
  OverconstrainedError: 'error_missing', NotReadableError: 'error_busy', AbortError: 'error_busy' };

function startCamera() {
  showTab('camera');
  alerts.unlock();  // sound is only allowed after a tap
  if (stream) return;
  showError('');
  if (!ensurePipeline()) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { showError('error_https'); return; }
  var mine = ++session;
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
  }).then(function (s) {
    // The user may have left the camera tab while the permission question was open.
    if (mine !== session) { s.getTracks().forEach(function (track) { track.stop(); }); return; }
    stream = s;
    video.srcObject = s;
    return video.play().then(function () {
      if (mine !== session) return;
      source = video;
      canvas.classList.remove('photo'); $('boxes').classList.remove('photo');
      pipeline.reset();
      idle.hidden = true;
      frames = 0; fpsSince = performance.now();
      keepAwake();
      runLoop(++loopId);
    });
  }).catch(function (e) {
    if (mine !== session) return;
    stopCamera();
    showError(CAMERA_ERRORS[e && e.name] || 'error_camera');
  });
}

$('photo-button').addEventListener('click', function () { $('photo').click(); });
$('photo').addEventListener('change', function () {
  var file = this.files && this.files[0];
  this.value = '';
  if (!file || !ensurePipeline()) return;
  var url = URL.createObjectURL(file), image = new Image();
  image.onload = function () {
    URL.revokeObjectURL(url);
    stopCamera();
    source = image;
    pipeline.reset();
    idle.hidden = true;
    showError('');
    canvas.classList.add('photo'); $('boxes').classList.add('photo');
    draw();
    alerts.unlock();
    alerts.frame(image, false);  // a still photo: waits for the model, so use the photo itself
  };
  image.onerror = function () { URL.revokeObjectURL(url); showError('error_photo'); };
  image.src = url;
});

/* ---------- Tabs ---------- */
function showTab(name) {
  if (body.dataset.tab === name) return;
  if (body.dataset.tab === 'camera') stopCamera();  // saves battery, and the camera is never on out of sight
  body.dataset.tab = name;
  all('.tab').forEach(function (el) { el.hidden = el.id !== 'tab-' + name; });
  all('[data-go]').forEach(function (b) {
    if (b.dataset.go === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
all('[data-go]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.go); }); });
$('home-start').addEventListener('click', startCamera);
$('camera-start').addEventListener('click', startCamera);
$('stop').addEventListener('click', stopCamera);

/* ---------- Picture controls ---------- */
function markPreset() {
  all('[data-preset]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.preset === view.preset)); });
}
all('[data-preset]').forEach(function (b) {
  b.addEventListener('click', function () {
    view.preset = settings.preset = b.dataset.preset;
    save(); markPreset();
    if (source && source !== video) draw();
  });
});
markPreset();

$('compare').addEventListener('click', function () {
  view.compare = !view.compare;
  this.setAttribute('aria-pressed', String(view.compare));
  if (source && source !== video) draw();
});

function moveSplit(e) {
  if (!view.compare || !canvas.width) return;
  var r = canvas.getBoundingClientRect();
  var width = canvas.width * (canvas.classList.contains('photo') ? Math.min : Math.max)(r.width / canvas.width, r.height / canvas.height);
  view.split = Math.min(1, Math.max(0, (e.clientX - r.left - (r.width - width) / 2) / width));
  if (source && source !== video) draw();
}
canvas.addEventListener('pointerdown', function (e) { canvas.setPointerCapture(e.pointerId); moveSplit(e); });
canvas.addEventListener('pointermove', function (e) { if (e.buttons) moveSplit(e); });

var root = document.documentElement;
if (!root.requestFullscreen) $('fullscreen').hidden = true;
$('fullscreen').addEventListener('click', function () {
  if (document.fullscreenElement) document.exitFullscreen();
  else root.requestFullscreen().catch(function () {});
});

/* ---------- Phone events ---------- */
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && source === video) {
    video.play().catch(function () {});
    keepAwake();
  }
});
canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); setTimeout(function () { location.reload(); }, 500); });

if (body.dataset.offline === '1' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(function (e) { console.warn('Offline mode unavailable', e); });
}
})();
