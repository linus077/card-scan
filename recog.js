// Erkennung: liest Set-Kürzel und Kartennummer am unteren Kartenrand
// und gleicht beides mit dem Kartenverzeichnis ab. Läuft komplett am Gerät.
const Recog = (() => {
  // Bereiche relativ zur Karte: x, y, Breite, Höhe
  const NUM = [[.16, .945, .16, .034], [.14, .938, .17, .036], [.15, .943, .15, .028]];
  const CODE = [[.05, .938, .115, .034], [.045, .94, .105, .024], [.06, .942, .09, .028]];
  const NUM_OLD = [[.72, .938, .22, .036], [.76, .945, .18, .034]]; // ältere Karten: Nummer unten rechts
  const HP = [[.72, .035, .17, .05]];
  let worker, db, byTotal;

  async function init(onStep) {
    onStep?.('Kartenverzeichnis laden');
    db = await (await fetch('data/cards.json')).json();
    byTotal = {};
    for (const [id, code, total, kind, name, , web, serie] of db.sets) {
      if (!Object.keys(db.cards[kind + id]).length) continue;
      (byTotal[total] ??= []).push({ id, code, total, kind, name, web, serie });
    }
    onStep?.('Texterkennung laden');
    const abs = (p) => new URL(p, document.baseURI).href;
    worker = await Tesseract.createWorker('eng', 1, { workerPath: abs('vendor/worker.min.js'), corePath: abs('vendor'), langPath: abs('vendor') });
    await worker.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300' });
    return { cards: Object.values(db.cards).reduce((n, o) => n + Object.keys(o).length, 0), date: db.stand };
  }

  // Ausschnitt vergrößern (sx/sy: Streckung), Graustufen, optional Kontrast oder invertiert, mit Rand
  function crop(card, [x, y, w, h], sx, sy, { local = false, invert = false } = {}) {
    const P = 14, W = Math.round(w * 630 * sx), H = Math.round(h * 880 * sy);
    const c = document.createElement('canvas'); c.width = W + 2 * P; c.height = H + 2 * P;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(card, x * card.width, y * card.height, w * card.width, h * card.height, P, P, W, H);
    const img = g.getImageData(P, P, W, H), d = img.data, n = W * H, L = new Float32Array(n);
    for (let k = 0; k < n; k++) L[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
    if (local) { // Helligkeit gegen die Umgebung (Summenbild), hilft bei Spiegelung und dunklem Grund
      const S = new Float64Array((W + 1) * (H + 1)), R = 9 * sy;
      for (let b = 0; b < H; b++) { let r = 0; for (let a = 0; a < W; a++) { r += L[b * W + a]; S[(b + 1) * (W + 1) + a + 1] = S[b * (W + 1) + a + 1] + r; } }
      for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) {
        const l = Math.max(0, a - R), q = Math.min(W, a + R + 1), t = Math.max(0, b - R), u = Math.min(H, b + R + 1);
        const m = (S[u * (W + 1) + q] - S[t * (W + 1) + q] - S[u * (W + 1) + l] + S[t * (W + 1) + l]) / ((q - l) * (u - t));
        d[(b * W + a) * 4] = 150 + (L[b * W + a] - m) * 2.2;
      }
      for (let k = 0; k < n; k++) L[k] = d[k * 4];
    }
    const hist = [];
    for (let k = 0; k < n; k++) { const v = invert ? 255 - L[k] : L[k]; d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v; if (k % 7 === 0) hist.push(v); }
    hist.sort((a, b) => a - b); const med = hist[hist.length >> 1] | 0;
    g.fillStyle = `rgb(${med},${med},${med})`; g.fillRect(0, 0, c.width, c.height); g.putImageData(img, P, P);
    return c;
  }

  const clean = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
  function distance(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
    return p[b.length];
  }
  // Wie gut steckt das Kürzel im gelesenen Text? 1 = exakt
  function codeScore(text, code) {
    if (!code) return 0;
    const t = clean(text), c = clean(code); let best = 0;
    for (let i = 0; i < t.length; i++) for (const n of [c.length - 1, c.length, c.length + 1]) if (n > 1 && i + n <= t.length) best = Math.max(best, 1 - distance(t.slice(i, i + n), c) / c.length);
    return t.length > c.length + 3 ? best * .75 : best; // langer Text ist meist Rauschen
  }

  const DIGITS = '0123456789/', TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let mode = '';
  async function ocr(canvas, chars) {
    if (mode !== chars) { await worker.setParameters({ tessedit_char_whitelist: chars }); mode = chars; }
    return (await worker.recognize(canvas)).data.text.replace(/\s+/g, '');
  }
  // Mögliche Nummern: sauber "012/034" oder der Schrägstrich als 7 bzw. 1 verlesen
  function numbers(text) {
    const out = new Map();
    for (let i = 0; i + 7 <= text.length; i++) {
      const w = text.slice(i, i + 7), m = w.match(/^(\d{3})([\/71])(\d{3})$/);
      if (m) out.set(m[1] + '/' + m[3], m[2] === '/' ? 1 : .6);
    }
    for (const m of text.matchAll(/(?<!\d)(\d{1,3})\/(\d{2,3})(?!\d)/g)) out.set(m[1].padStart(3, '0') + '/' + m[2].padStart(3, '0'), 1);
    return out;
  }

  function match(nums, codes, hp) {
    const votes = {}, found = [];
    for (const t of nums) for (const [n, w] of numbers(t)) votes[n] = (votes[n] ?? 0) + w;
    for (const [n, v] of Object.entries(votes)) {
      const [a, b] = n.split('/');
      for (const set of byTotal[+b] ?? []) {
        const list = db.cards[set.kind + set.id], no = [a, String(+a), String(+a).padStart(2, '0')].find((k) => list[k]);
        if (!no) continue;
        const card = list[no], code = Math.max(0, ...codes.map((t) => codeScore(t, set.code)));
        const life = hp.length && card[3] ? (hp.filter((h) => h === card[3]).length * 3 >= hp.length ? 1 : -1) : 0;
        found.push({ key: set.kind + set.id + '-' + no, set, no, card, votes: v, code, life, score: Math.min(v, 3) + 3 * code + 1.5 * life });
      }
    }
    found.sort((x, y) => y.score - x.score);
    const [x, y] = found;
    // Kurze Kürzel müssen exakt stimmen, sonst zählt der KP-Wert als zweiter Beweis
    const codeOk = x && x.code >= (x.set.code.length > 3 ? .75 : 1);
    const twin = y && y.votes >= x.votes * .6 && y.life >= x.life; // gleiche Nummer, KP passen auch: Kürzel muss entscheiden
    const sure = !!x && x.votes >= 1.2 && x.life >= 0 && (twin ? (codeOk || x.set.code.length > 3 && x.code >= .6 && x.life > 0) && x.code - y.code >= .3 : x.life > 0 || codeOk);
    const fits = found.some((f) => f.life > 0) ? found.filter((f) => f.life >= 0) : found; // passt der KP-Wert bei einer Karte, die widersprechenden weglassen
    return { sure, list: fits.slice(0, 3) };
  }

  async function read(card, { quick = false, log = { nums: [], codes: [], hp: [] } } = {}) {
    for (const local of [false, true]) {
      const t = (await ocr(crop(card, HP[0], 2, 2, { local }), DIGITS)).match(/[1-9]\d?0/g);
      log.hp.push(...(t ?? []).map(Number).filter((v) => v >= 30));
    }
    const steps = [[NUM[0], 3, true], [NUM[1], 3, false], [NUM[2], 3, false], [NUM[0], 4, true], [NUM[1], 4, true], [NUM[0], 4, false]];
    if (!quick) steps.push([NUM_OLD[0], 3, false], [NUM_OLD[0], 3, true], [NUM_OLD[1], 4, false]);
    const reads = [[CODE[0], 7, true], [CODE[0], 7, false], [CODE[1], 7, false], [CODE[1], 7, true], [CODE[2], 7, true]];
    let r = { sure: false, list: [] }, k = 0;
    for (const [i, [area, scale, local]] of steps.entries()) {
      log.nums.push(await ocr(crop(card, area, scale, scale, { local }), DIGITS));
      r = match(log.nums, log.codes, log.hp);
      // Kürzel erst lesen, wenn eine Nummer passt
      while (r.list.length && !r.sure && k < reads.length && k <= i + 1) {
        const [a, sx, l] = reads[k++];
        log.codes.push(await ocr(crop(card, a, sx, 4, { local: l, invert: true }), TEXT));
        r = match(log.nums, log.codes, log.hp);
      }
      if (r.sure && r.list[0].votes >= 1.2) break;
      if (i === 5 && r.list.length) break;
    }
    return { ...r, log };
  }
  // Kamerabild mit Rand: mögliche Kartenlagen der Reihe nach probieren, bis eine Nummer lesbar ist
  async function scan(src, frame, { log, turn = 0, all = false } = {}) {
    const w = Math.min(945, Math.max(630, Math.round(frame[1][0] - frame[0][0])));
    const found = Edges.find(src, 4).map((e) => e.q), tries = [...found.slice(0, 2), frame, ...found.slice(2)];
    const pick = all ? tries : turn % 2 ? [tries[0], tries[3] ?? frame, tries[4] ?? frame] : tries.slice(0, 3);
    let first;
    for (const q of pick) {
      const card = Edges.flat(src, q, w); first ??= card;
      const got = [];
      for (const [area, local] of [[NUM[0], true], [NUM[1], false], ...(all ? [[NUM[1], true], [NUM_OLD[0], false]] : [])]) {
        const t = await ocr(crop(card, area, 3, 3, { local }), DIGITS); got.push(t);
        if ([...numbers(t).keys()].some((n) => byTotal[+n.split('/')[1]])) { log.nums.push(...got); return { ...(await read(card, { quick: !all, log })), card }; }
      }
    }
    return { ...match(log.nums, log.codes, log.hp), log, card: first };
  }
  const search = (q) => {
    const t = q.trim().toLowerCase(), out = [];
    if (t.length < 2) return out;
    for (const [id, code, total, kind, name, , web, serie] of db.sets) for (const [no, card] of Object.entries(db.cards[kind + id])) {
      if ((card[0] + ' ' + (card[4] ?? '') + ' ' + code + ' ' + no + '/' + total).toLowerCase().includes(t)) out.push({ key: kind + id + '-' + no, set: { id, code, total, kind, name, web, serie }, no, card });
      if (out.length >= 60) return out;
    }
    return out;
  };
  return { init, read, scan, search };
})();
