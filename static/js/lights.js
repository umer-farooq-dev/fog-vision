/* Finds pairs of bright lamps (headlights) that the object detector misses in fog and at night.
 * It cannot know that a pair of lights is a vehicle, so the warning only says "lights ahead". */
(function (root) {
'use strict';

var BRIGHT = 195;     // a lamp is at least this bright (0-255)
var STANDS_OUT = 45;  // and this much brighter than what surrounds it, so a white sky does not count

/* gray: brightness of a small frame, w*h. Returns boxes in 0..1 picture coordinates. */
function findLights(gray, w, h) {
  var sum = new Float64Array((w + 1) * (h + 1)), x, y, i;
  for (y = 0; y < h; y++) {
    var row = 0;
    for (x = 0; x < w; x++) { row += gray[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; }
  }
  var R = Math.round(w / 12), mask = new Uint8Array(w * h);
  for (y = 0; y < h; y++) {
    for (x = 0; x < w; x++) {
      if (gray[y * w + x] < BRIGHT) continue;
      var x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      var mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      if (gray[y * w + x] - mean >= STANDS_OUT) mask[y * w + x] = 1;
    }
  }

  var spots = [], stack = [];
  for (i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    mask[i] = 0; stack.push(i);
    var n = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    while (stack.length) {
      var p = stack.pop(), px = p % w, py = (p - px) / w;
      n++; minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      if (px > 0 && mask[p - 1]) { mask[p - 1] = 0; stack.push(p - 1); }
      if (px < w - 1 && mask[p + 1]) { mask[p + 1] = 0; stack.push(p + 1); }
      if (py > 0 && mask[p - w]) { mask[p - w] = 0; stack.push(p - w); }
      if (py < h - 1 && mask[p + w]) { mask[p + w] = 0; stack.push(p + w); }
    }
    var bw = maxX - minX + 1, bh = maxY - minY + 1;
    // Lamps are small and roughly round; long strips are lane paint, signs or tube lights.
    if (n >= 3 && n <= w * h * 0.02 && bw <= bh * 3 && bh <= bw * 3) spots.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2, n: n, w: bw, h: bh });
  }

  var pairs = [];
  for (var a = 0; a < spots.length; a++) {
    for (var b = a + 1; b < spots.length; b++) {
      var l = spots[a], r = spots[b], gap = Math.abs(l.x - r.x), mid = (l.y + r.y) / 2 / h;
      var level = Math.abs(l.y - r.y) <= Math.max(2, gap * 0.12);
      var alike = Math.min(l.n, r.n) / Math.max(l.n, r.n) >= 0.35;
      // Two lamps of one vehicle: level, similar, not too far apart, and not up where street lamps are.
      if (level && alike && gap >= Math.max(l.w, r.w) * 1.2 && gap <= w * 0.35 && mid > 0.3 && mid < 0.85) {
        var left = Math.min(l.x - l.w / 2, r.x - r.w / 2), right = Math.max(l.x + l.w / 2, r.x + r.w / 2);
        var top = Math.min(l.y - l.h / 2, r.y - r.h / 2), bottom = Math.max(l.y + l.h / 2, r.y + r.h / 2);
        pairs.push({ label: 'lights', size: l.n + r.n, x: left / w, y: top / h, w: (right - left) / w, h: (bottom - top) / h });
      }
    }
  }
  pairs.sort(function (p, q) { return q.size - p.size; });
  return pairs.slice(0, 2);
}

root.findLights = findLights;
})(typeof window === 'undefined' ? module.exports : (window.FV = window.FV || {}));
