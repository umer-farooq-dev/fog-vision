/* Turns detections into boxes, spoken warnings and a "still running" tick.
 * It only ever reports what was found. Finding nothing is silent: it never means the road is clear. */
(function () {
'use strict';

var GROUP = { person: 'person', bicycle: 'bike', motorcycle: 'bike', car: 'vehicle', bus: 'vehicle', truck: 'vehicle',
  dog: 'animal', cow: 'animal', horse: 'animal', sheep: 'animal', lights: 'lights' };
var PRIORITY = ['person', 'animal', 'bike', 'vehicle', 'lights'];
var SPEECH_LANG = { en: 'en-US', ur: 'ur-PK', hi: 'hi-IN' };
var EVERY_MS = 200, REPEAT_MS = 6000, LIGHTS_REPEAT_MS = 10000, LIGHTS_WIDTH = 200, GAP_MS = 2500, TICK_MS = 15000;

/* In front of us (middle of the picture, not only sky), and close if it looks large. */
function inPath(b) { var cx = b.x + b.w / 2; return cx > 0.2 && cx < 0.8 && b.y + b.h > 0.35; }
function isClose(b) { return b.label !== 'lights' && (b.h > 0.3 || b.w > 0.45); }

function createAlerts(options) {
  var worker = null, ready = false, failed = false, busy = false, sentAt = 0, live = false;
  var history = [], said = {}, spokeAt = 0, lastResult = 0, frameId = 0, wanted = 0, audio = null;
  var overlay = options.overlay, ctx = overlay.getContext('2d');
  var small = document.createElement('canvas'), smallCtx = small.getContext('2d', { willReadFrequently: true });
  var lights = [];

  /* Headlights are looked for in the camera's own picture: the fog filter changes how bright things are. */
  function lookForLights(picture, width, height) {
    var w = LIGHTS_WIDTH, h = Math.round(w * height / width);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
    smallCtx.drawImage(picture, 0, 0, w, h);
    var rgba = smallCtx.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    for (var i = 0; i < w * h; i++) gray[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
    return window.FV.findLights(gray, w, h);
  }

  function status(key) { options.status.dataset.key = key; options.status.textContent = key ? options.text(key) : ''; }

  function fail(reason) {
    console.error(reason);
    failed = true; ready = false; busy = false;
    status('detect_failed');
    if (worker) { worker.terminate(); worker = null; }
  }

  function load() {
    if (worker || failed) return;
    status('detect_loading');
    try { worker = new Worker(options.data.worker, { type: 'module' }); } catch (e) { fail(e); return; }
    worker.onerror = function (e) { fail(e.message); };
    worker.onmessage = function (e) {
      if (e.data.failed) { fail(e.data.failed); return; }
      if (e.data.ready) { ready = true; status(''); return; }
      busy = false; lastResult = Date.now();
      if (e.data.id !== wanted) return;
      // Lights only count where the detector has not already named something.
      var alone = lights.filter(function (l) {
        return !e.data.boxes.some(function (b) {
          var cx = l.x + l.w / 2, cy = l.y + l.h / 2;
          return cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h;
        });
      });
      show(e.data.boxes.concat(alone));
    };
    var url = function (path) { return new URL(path, location.href).href; };
    var d = options.data;
    worker.postMessage({ files: { bundle: url(d.bundle), loader: url(d.loader), wasm: url(d.wasm), model: url(d.model), modelGpu: url(d.modelGpu) } });
  }

  function beep(frequency, seconds, volume) {
    if (!audio) return;
    var tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.value = volume;
    tone.connect(gain); gain.connect(audio.destination);
    tone.start(); tone.stop(audio.currentTime + seconds);
  }

  function say(key) {
    if (!window.speechSynthesis) return;
    var u = new SpeechSynthesisUtterance(options.text(key));
    u.lang = SPEECH_LANG[options.lang()];
    u.rate = 1.1;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  function note(key) {
    var item = document.createElement('li');
    item.textContent = new Date().toLocaleTimeString() + '  ' + options.text(key);
    options.log.prepend(item);
    while (options.log.children.length > 8) options.log.lastChild.remove();
  }

  function warn(boxes) {
    var now = Date.now(), found = {};
    boxes.forEach(function (b) {
      var group = GROUP[b.label];
      if (group && inPath(b)) found[group] = found[group] || isClose(b);
    });
    history.push(found);
    if (history.length > 3) history.shift();
    var candidates = PRIORITY.filter(function (g) {
      // On live video, ask for two of the last three looks, so one wrong guess stays silent.
      return g in found && (!live || history.filter(function (h) { return g in h; }).length >= 2);
    });
    candidates.sort(function (a, b) { return (found[b] ? 1 : 0) - (found[a] ? 1 : 0); });
    for (var i = 0; i < candidates.length; i++) {
      var group = candidates[i], close = found[group], last = said[group];
      var nearer = last && close && !last.close;
      if (last && !nearer && now - last.at < (group === 'lights' ? LIGHTS_REPEAT_MS : REPEAT_MS)) continue;
      if (!nearer && now - spokeAt < GAP_MS) continue;
      said[group] = { at: now, close: close }; spokeAt = now;
      var key = 'say_' + group + (close ? '_close' : '');
      beep(close ? 1200 : 800, 0.15, 0.3);
      say(key);
      note(key);
      return;
    }
  }

  function show(boxes) {
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.lineWidth = Math.max(2, overlay.width / 240);
    ctx.font = 'bold ' + Math.max(14, Math.round(overlay.width / 30)) + 'px system-ui, sans-serif';
    boxes.forEach(function (b) {
      var close = inPath(b) && isClose(b);
      ctx.strokeStyle = ctx.fillStyle = close ? '#ff5d4d' : '#ffc247';
      ctx.strokeRect(b.x * overlay.width, b.y * overlay.height, b.w * overlay.width, b.h * overlay.height);
      ctx.fillText(b.label, b.x * overlay.width + 4, Math.max(18, b.y * overlay.height - 6));
    });
    if (options.enabled()) warn(boxes);
  }

  setInterval(function () {
    // The tick proves that warnings are really running, so it needs a recent result.
    if (live && options.enabled() && ready && Date.now() - lastResult < 3000) beep(500, 0.04, 0.08);
    else if (live && options.enabled() && ready && busy && Date.now() - sentAt > 5000) fail('detector stopped answering');
  }, TICK_MS);

  return {
    /* Called for every picture shown; looks at a few of them each second. */
    frame: function (source, isLive, raw) {
      raw = raw || source;
      live = isLive;
      if (!options.enabled()) { if (options.status.dataset.key !== 'detect_off') { status('detect_off'); ctx.clearRect(0, 0, overlay.width, overlay.height); } return; }
      if (options.status.dataset.key === 'detect_off') status('');
      load();
      var now = Date.now();
      if (!ready || busy || (live && now - sentAt < EVERY_MS)) {
        if (!live && !failed) setTimeout(this.frame.bind(this, source, false, raw), 300);
        return;
      }
      var width = source.videoWidth || source.naturalWidth || source.width, height = source.videoHeight || source.naturalHeight || source.height;
      if (!width) return;
      var scale = Math.min(1, 640 / Math.max(width, height));
      busy = true; sentAt = now;
      lights = lookForLights(raw, raw.videoWidth || raw.naturalWidth || raw.width, raw.videoHeight || raw.naturalHeight || raw.height);
      var id = wanted = ++frameId;
      createImageBitmap(source, { resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale) })
        .then(function (bitmap) {
          if (!worker) { bitmap.close(); return; }
          if (overlay.width !== bitmap.width || overlay.height !== bitmap.height) { overlay.width = bitmap.width; overlay.height = bitmap.height; }
          worker.postMessage({ frame: bitmap, id: id }, [bitmap]);
        })
        .catch(function () { busy = false; });
    },
    /* Browsers allow sound only after a tap. */
    unlock: function () {
      var Context = window.AudioContext || window.webkitAudioContext;
      if (!audio && Context) audio = new Context();
      if (audio && audio.state === 'suspended') audio.resume();
    },
    test: function () { beep(800, 0.15, 0.3); say('say_test'); },
    clear: function () {
      live = false; wanted = 0; history = []; said = {};
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      if (!failed) status('');
      if (window.speechSynthesis) speechSynthesis.cancel();
    },
    relabel: function () { status(options.status.dataset.key || ''); }
  };
}

window.FV.createAlerts = createAlerts;
})();
