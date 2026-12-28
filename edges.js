// Findet die Kartenkanten im Kamerabild und zieht die Karte gerade.
const Edges = (() => {
  const N = 34;
  function find(src, count = 3, strong = false) {
    const W = 220, H = Math.round(W * src.height / src.width), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data, at = (x, y, k) => d[(y * W + x) * 4 + k];
    // Kantenstärke, einmal für senkrechte und einmal für waagrechte Kanten
    const gx = new Float32Array(W * H), gy = new Float32Array(W * H);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      let a = 0, b = 0;
      for (let k = 0; k < 3; k++) {
        a = Math.max(a, Math.abs(at(x + 1, y, k) + at(x + 1, y - 1, k) + at(x + 1, y + 1, k) - at(x - 1, y, k) - at(x - 1, y - 1, k) - at(x - 1, y + 1, k)));
        b = Math.max(b, Math.abs(at(x, y + 1, k) + at(x - 1, y + 1, k) + at(x + 1, y + 1, k) - at(x, y - 1, k) - at(x - 1, y - 1, k) - at(x + 1, y - 1, k)));
      }
      gx[y * W + x] = a / 3; gy[y * W + x] = b / 3;
    }
    // Beste Geraden je Seite: p = Lage am einen Ende, q = am anderen
    const side = (vertical, far) => {
      const len = vertical ? H : W, span = vertical ? W : H, m = vertical ? gx : gy, max = Math.round(span * .24), tilt = Math.round(len * .075), out = [];
      const other = vertical ? gy : gx;
      for (let p = 2; p < max; p++) for (let q = Math.max(2, p - tilt); q <= Math.min(max, p + tilt); q++) {
        let s = 0;
        for (let i = 0; i < N; i++) {
          const t = .14 + .72 * i / (N - 1), a = Math.round(t * (len - 1)), e = Math.round(p + (q - p) * t), pos = far ? span - 1 - e : e;
          const k = vertical ? a * W + pos : pos * W + a;
          const v = Math.max(0, m[k] - other[k] * .5); s += strong ? .75 * Math.min(1, v / 26) + .25 * Math.min(1, v / 90) : Math.min(1, v / 26);
        }
        out.push([s / N, p, q]);
      }
      out.sort((a, b) => b[0] - a[0]);
      const keep = [];
      for (const o of out) { if (keep.every((k) => Math.abs(k[1] - o[1]) + Math.abs(k[2] - o[2]) > 5)) keep.push(o); if (keep.length >= 7) break; }
      return keep.map(([s, p, q]) => ({ s, p: far ? span - 1 - p : p, q: far ? span - 1 - q : q }));
    };
    const L = side(true, false), R = side(true, true), T = side(false, false), B = side(false, true);
    const cross = (v, h) => { // Schnittpunkt senkrechte/waagrechte Gerade
      const mv = (v.q - v.p) / (H - 1), mh = (h.q - h.p) / (W - 1), x = (v.p + mv * h.p) / (1 - mv * mh); return [x, h.p + mh * x];
    };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), all = [];
    for (const l of L) for (const r of R) for (const t of T) for (const b of B) {
      const q = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
      const w1 = dist(q[0], q[1]), w2 = dist(q[3], q[2]), h1 = dist(q[0], q[3]), h2 = dist(q[1], q[2]), w = (w1 + w2) / 2, h = (h1 + h2) / 2;
      const off = Math.abs(w / h / (63 / 88) - 1), skew = Math.abs(w1 - w2) / w + Math.abs(h1 - h2) / h;
      const twist = Math.abs((l.q - l.p) / H - (r.q - r.p) / H) + Math.abs((t.q - t.p) / W - (b.q - b.p) / W);
      all.push([l.s + r.s + t.s + b.s + .6 * Math.min(l.s, r.s, t.s, b.s) - 9 * Math.max(0, off - .008) - 2.5 * skew - 2 * twist + 1.2 * w / W, q]);
    }
    all.sort((a, b) => b[0] - a[0]);
    const res = [], k = src.width / W;
    for (const [s, q] of all) {
      if (res.every((r) => Math.max(...r.q.map((p, i) => dist(p, q[i]))) > 4)) res.push({ s, q });
      if (res.length >= count) break;
    }
    return res.map(({ s, q }) => ({ s, q: q.map(([x, y]) => [(x + .5) * k, (y + .5) * k]) }));
  }

  function flat(src, q, w) {
    const h = Math.round(w * 88 / 63), sw = src.width, sh = src.height;
    const s = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), img = g.createImageData(w, h), o = img.data;
    // Projektive Abbildung Einheitsquadrat -> Viereck
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1, G = (sx * dy2 - dx2 * sy) / den, K = (dx1 * sy - sx * dy1) / den;
    const a = x1 - x0 + G * x1, b = x3 - x0 + K * x3, e = y1 - y0 + G * y1, f = y3 - y0 + K * y3;
    for (let y = 0, i = 0; y < h; y++) { const v = (y + .5) / h; for (let x = 0; x < w; x++, i += 4) {
      const u = (x + .5) / w, z = G * u + K * v + 1, X = Math.min(sw - 1.001, Math.max(0, (a * u + b * v + x0) / z - .5)), Y = Math.min(sh - 1.001, Math.max(0, (e * u + f * v + y0) / z - .5));
      const ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy, n = (iy * sw + ix) * 4, m = n + sw * 4;
      for (let j = 0; j < 3; j++) o[i + j] = (s[n + j] * (1 - fx) + s[n + 4 + j] * fx) * (1 - fy) + (s[m + j] * (1 - fx) + s[m + 4 + j] * fx) * fy;
      o[i + 3] = 255;
    } }
    g.putImageData(img, 0, 0);
    return c;
  }
  return { find, flat };
})();
