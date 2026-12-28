// Erkennung: liest Set-Kürzel und Kartennummer am unteren Kartenrand
// und gleicht beides mit dem Kartenverzeichnis ab. Läuft komplett am Gerät.
const Recog = (() => {
  // Bereiche relativ zur Karte: x, y, Breite, Höhe
  const NUM = [[.16, .945, .16, .034], [.14, .938, .17, .036], [.15, .943, .15, .028]];
  const CODE = [[.05, .938, .115, .034], [.045, .94, .105, .024], [.06, .942, .09, .028]];
  const NUM_OLD = [[.72, .938, .22, .036], [.76, .93, .2, .04], [.7, .925, .25, .03], [.78, .92, .18, .045]]; // ältere Karten: Nummer unten rechts
  const HP = [[.72, .035, .17, .05], [.6, .055, .25, .055]];
  const NAME = [[.18, .035, .5, .05], [.12, .03, .6, .09], [.2, .03, .42, .06]];
  const ENERGY = [.03, .08, .56, .06]; // Energiekarten: Name etwas tiefer
  const PROMO = [[.05, .935, .3, .04], [.05, .925, .3, .035]];
  let worker, db, byTotal, names, promos, lettered;

  async function init(onStep) {
    onStep?.('Kartenverzeichnis laden');
    db = await (await fetch('data/cards.json?9')).json();
    byTotal = {};
    for (const [id, code, total, kind, name, , web, serie] of db.sets) {
      if (!Object.keys(db.cards[kind + id]).length) continue;
      (byTotal[total] ??= []).push({ id, code, total, kind, name, web, serie });
    }
    // Namen (deutsch und englisch) zum Vergleichen, ohne Zusätze wie ex oder VMAX
    names = new Map(); promos = {}; lettered = {};
    for (const [id, code, total, kind, name, , web, serie] of db.sets) {
      const set = { id, code, total, kind, name, web, serie }, list = db.cards[kind + id];
      if (/^(MEP|SVP|MEE|SVE|S-P|SV-P|M-P)$/.test(code)) promos[code] = set;
      if (kind === 'w') for (const [no, card] of Object.entries(list)) if (/^(TG|GG|RC|SV)\d+$/.test(no)) (lettered[no.replace(/([A-Z])0+/, '$1')] ??= []).push({ key: 'w' + id + '-' + no, set, no, card });
      if (kind === 'w') for (const [no, card] of Object.entries(list)) for (const t of new Set([card[0], card[4]])) {
        const n = short(t); if (n.length < 4) continue;
        const basic = /^(MEE|SVE)$/.test(code) || /^Basis-.*Energie$/.test(card[0]); // das Symbol im Namen ist nicht lesbar: "Basis-…-Energie"
        if (basic && t === card[0]) { if (!names.has('basisenergie')) names.set('basisenergie', []); names.get('basisenergie').push({ key: kind + id + '-' + no, set, no, card }); continue; }
        if (basic) continue;
        if (!names.has(n)) names.set(n, []); names.get(n).push({ key: kind + id + '-' + no, set, no, card });
      }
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

  const GALLERY = 'TGRCSV0123456789/', ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-', MARK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-', DIGITS = '0123456789/', TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let mode = '';
  async function ocr(canvas, chars) {
    if (mode !== chars) { await worker.setParameters({ tessedit_char_whitelist: chars }); mode = chars; }
    return (await worker.recognize(canvas)).data.text.replace(/\s+/g, '');
  }
  const letters = (t) => String(t ?? '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
  const short = (t) => letters(String(t ?? '').replace(/[\s-]+(ex|gx|v|vmax|vstar|v-union|lv\.?\s?x|break)$/i, ''));
  // Welcher Kartenname steckt im gelesenen Text? Kleine Lesefehler sind erlaubt.
  // Energiekarten: Art an der Farbe der Fläche erkennen (Farbton in Grad)
  const HUES = { Pflanz: 130, Grass: 130, Feuer: 8, Fire: 8, Wasser: 205, Water: 205, Elektro: 50, Lightning: 50, Psych: 288, Kampf: 26, Fighting: 26 };
  function tint(card) {
    const c = document.createElement('canvas'); c.width = 40; c.height = 40; const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(card, .14 * card.width, .2 * card.height, .72 * card.width, .62 * card.height, 0, 0, 40, 40);
    const d = g.getImageData(0, 0, 40, 40).data; let x = 0, y = 0, sat = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { const [r, v, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, v, b), lo = Math.min(r, v, b), w = hi - lo; if (hi < 60) continue; n++; sat += w / hi; if (!w) continue; const h = (hi === r ? ((v - b) / w + 6) % 6 : hi === v ? (b - r) / w + 2 : (r - v) / w + 4) * Math.PI / 3; x += Math.cos(h) * w; y += Math.sin(h) * w; }
    return { hue: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, sat: n ? sat / n : 0, dark: n / 1600 };
  }
  function suits(e, t) { // 1 = Farbe passt, 0 = unklar, -1 = passt nicht
    if (!t) return 0; const k = Object.keys(HUES).find((n) => e.card.some((x) => typeof x === 'string' && x.includes(n)));
    if (!k) return t.sat < .3 || t.dark < .5 ? 1 : t.sat > .5 ? -1 : 0; // Finsternis und Metall: wenig Farbe
    const off = Math.abs((t.hue - HUES[k] + 540) % 360 - 180); return t.sat < .2 ? -1 : off < 22 ? 1 : off < 45 ? 0 : -1;
  }
  const known = new Map();
  function nameIn(text) {
    const t = letters(text).replace(/(evolves|evolve|volves)f?r?o?m?.*$|(entwickelt|entsteht|ntsteht)(sich)?aus.*$/, ''); if (t.length < 4 || t.length > 34) return null;
    if (known.has(t)) return known.get(t);
    let best = null;
    for (const n of names.keys()) {
      const L = n.length, max = Math.floor(L / 5); if (L - max > t.length || best && L < best.value) continue;
      let p = new Uint8Array(t.length + 1), low = 99;
      for (let i = 1; i <= L; i++) { const r = new Uint8Array(t.length + 1); r[0] = i; for (let j = 1; j <= t.length; j++) r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (n[i - 1] === t[j - 1] ? 0 : 1)); p = r; }
      for (const v of p) low = Math.min(low, v);
      if (low <= max && (low === 0 || L >= 6) && t.length <= L + (L < 5 ? 3 : low ? 9 : 18) && L - 2 * low > (best?.value ?? 2.5)) best = { name: n, value: L - 2 * low, off: low };
    }
    known.set(t, best); return best;
  }
  const letterNo = (t) => {
    // Das T geht beim Lesen oft verloren: "G054G30" ist TG05/TG30, bei Gesamtzahl 70 ist es GG
    const g = t.replace(/[OQ]/g, '0').replace(/S/g, '5').match(/G(\d\d).{1,2}G([37]0)/), k = g && (g[2] === '30' ? 'TG' : 'GG') + +g[1]; if (k && lettered[k]) return [k];
    const m = t.match(/(TG|GG|RC|SV)([0-9OISBZQ]{1,3})\/?(?=\1|T6|TC|7G|[A-Z0-9])/); if (!m) return []; const n = m[1] + m[2].replace(/[OQ]/g, '0').replace(/I/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/^0+/, ''); return lettered[n] ? [n] : []; };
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

  function match(log) {
    const { nums, codes, hp } = log, votes = {}, found = new Map();
    for (const t of nums) for (const [n, w] of numbers(t)) votes[n] = (votes[n] ?? 0) + w;
    // Gelesene Namen zählen, der stärkste gewinnt
    const seen = {}; for (const t of log.names ??= []) { const n = nameIn(t); if (n) seen[n.name] = (seen[n.name] ?? 0) + n.value; }
    const [name, weight] = Object.entries(seen).sort((a, b) => b[1] - a[1])[0] ?? [];
    const add = (e, v) => {
      if (found.has(e.key)) { found.get(e.key).votes = Math.max(found.get(e.key).votes, v); return; }
      const code = Math.max(0, ...codes.map((t) => codeScore(t, e.set.code))), kp = e.card[3];
      const life = hp.length && kp ? (hp.filter((h) => h === kp).length * 3 >= hp.length ? 1 : hp.some((h) => String(h).endsWith(kp) || String(kp).endsWith(h)) ? 0 : -1) : 0;
      const same = name && e.set.kind === 'w' ? (names.get(name).some((x) => x.key === e.key) ? 1 : weight >= 6 ? -1 : 0) : 0;
      if (name === 'basisenergie' && suits(e, log.tint) < 0) return;
      found.set(e.key, { ...e, votes: v, code, life: name === 'basisenergie' ? Math.max(0, suits(e, log.tint)) : life, same });
    };
    for (const [n, v] of Object.entries(votes)) {
      const [a, b] = n.split('/');
      for (const set of byTotal[+b] ?? []) {
        const list = db.cards[set.kind + set.id], no = [a, String(+a), String(+a).padStart(2, '0')].find((k) => list[k]);
        if (no) add({ key: set.kind + set.id + '-' + no, set, no, card: list[no] }, v);
      }
    }
    // Promokarten: Kürzel und Nummer ohne Gesamtzahl
    for (const t of log.promo ??= []) {
      const west = name !== 'basisenergie' && t.match(/(MEP|SVP|MEE|SVE)[A-Z0]{0,3}?(\d{3})(?!\d)/), asia = t.match(/(\d{3})[\/1I]?(SV|S|M)-?P/), hit = west ? [west[1], west[2]] : asia ? [asia[2] + '-P', asia[1]] : null;
      const set = hit && promos[hit[0]], card = set && db.cards[set.kind + set.id][hit[1]];
      if (card) { const key = set.kind + set.id + '-' + hit[1]; add({ key, set, no: hit[1], card }, (found.get(key)?.votes ?? 0) + 1); }
    }
    // Energiekarten: "MEE 013", das Kürzel wird oft leicht verlesen
    if (name === 'basisenergie') { const n = {}; for (const t of log.promo) { const m = t.replace(/O(?=\d\d)/g, '0').match(/([MNWHSV5]{1,2}[EFV][EFB]?)[A-Z]{0,4}?(0[0-2]\d)(?!\d)/); if (m) for (const c of /^(S|5|V)/.test(m[1]) ? ['SVE'] : ['MEE']) n[c + m[2]] = (n[c + m[2]] ?? 0) + 1; }
      for (const [k, v] of Object.entries(n)) { const set = promos[k.slice(0, 3)], no = k.slice(3), card = set && db.cards['w' + set.id][no]; if (card) add({ key: 'w' + set.id + '-' + no, set, no, card }, v); } }
    // Nummern mit Buchstaben, z. B. TG05/TG30 oder GG12/GG70
    const marks = {}; for (const t of log.promo) for (const n of letterNo(t)) marks[n] = (marks[n] ?? 0) + 1;
    for (const [n, v] of Object.entries(marks)) for (const e of lettered[n] ?? []) add(e, v);
    // Karten mit passendem Namen: Nummer darf unvollständig gelesen sein
    if (name) for (const e of names.get(name)) {
      if (found.has(e.key)) continue;
      const no = e.no.replace(/^0+(?=\d)/, ''), full = no + '/' + e.set.total; let v = 0;
      for (const t of nums) {
        if (e.set.total && t.length >= 3 && t.length <= 9) { const x = t.replace(/^0+(?=\d)/, ''); if (Math.abs(x.length - full.length) <= 1 && distance(x, full) <= 1 && full.length > 3) v += .5; else if (t.endsWith('/' + e.set.total)) v += .3; }
      }
      for (const t of log.promo) if (/^\d{3}$/.test(e.no) && t.includes(e.no)) v += .7;
      add(e, Math.min(v, 2));
    }
    const all = [...found.values()].map((e) => ({ ...e, score: Math.min(e.votes, 3) + 3 * e.code + 1.5 * e.life + 3 * e.same })).sort((x, y) => y.score - x.score);
    const [x, y] = all;
    // Kurze Kürzel müssen exakt stimmen, sonst zählt der KP-Wert als zweiter Beweis
    const codeOk = x && x.set.code && x.code >= (x.set.code.length > 3 ? .75 : 1);
    const twin = y && y.same >= x.same && y.votes >= x.votes * .6 && y.life >= x.life; // gleiche Nummer, KP und Name passen auch: Kürzel muss entscheiden
    const sure = !!x && (x.life >= 0 || x.same > 0 && x.votes >= 2) && x.same >= 0 && (x.same > 0 && x.votes >= .9 && !twin
      || x.set.total === 0 && x.votes >= 1 && x.life > 0 && !twin
      || x.votes >= 1.2 && (twin ? (codeOk || x.set.code.length > 3 && x.code >= .6 && x.life > 0) && x.code - y.code >= .3 : x.life > 0 || codeOk));
    const top = Math.max(-9, ...all.map((f) => f.same)), fits = all.filter((f) => f === x || f.same >= Math.min(top, 1) || f.votes >= 1 && f.same >= 0);
    const list = fits.some((f) => f.life > 0) ? fits.filter((f) => f === x || f.life >= 0) : fits; // passt der KP-Wert bei einer Karte, die widersprechenden weglassen
    return { sure, list: list.slice(0, 3), pool: list.slice(0, 90), name: weight >= 5 ? name : null };
  }

  const blank = () => ({ nums: [], codes: [], hp: [], names: [], promo: [] });
  async function read(card, { quick = false, log = blank(), old = false } = {}) {
    for (const [i, local] of [[0, false], [0, true], ...(old ? [[1, false]] : [])]) {
      const t = (await ocr(crop(card, HP[i], 2, 2, { local }), DIGITS)).match(/[1-9]\d?0/g);
      log.hp.push(...(t ?? []).map(Number).filter((v) => v >= 30));
    }
    const left = [[NUM[0], 3, true], [NUM[1], 3, false], [NUM[2], 3, false], [NUM[0], 4, true], [NUM[1], 4, true], [NUM[0], 4, false]];
    const right = [[NUM_OLD[0], 4, true], [NUM_OLD[1], 4, false], [NUM_OLD[2], 4, true], [NUM_OLD[3], 4, false], [NUM_OLD[1], 4, true], [NUM_OLD[0], 4, false]];
    const steps = old ? right : quick ? left : [...left, ...right.slice(0, 3)];
    const reads = old ? [] : [[CODE[0], 7, true], [CODE[0], 7, false], [CODE[1], 7, false], [CODE[1], 7, true], [CODE[2], 7, true]];
    let r = match(log), k = 0;
    for (const [i, [area, scale, local]] of steps.entries()) {
      if (r.sure) break;
      log.nums.push(await ocr(crop(card, area, scale, scale, { local }), DIGITS));
      r = match(log);
      // Kürzel erst lesen, wenn eine Nummer passt
      while (r.list[0]?.votes > .5 && !r.sure && k < reads.length && k <= i + 1) {
        const [a, sx, l] = reads[k++];
        log.codes.push(await ocr(crop(card, a, sx, 4, { local: l, invert: true }), TEXT));
        r = match(log);
      }
      if (i === 5 && r.list.length || i === 3 && r.name) break;
    }
    return { ...r, log };
  }
  // Kamerabild mit Rand: mögliche Kartenlagen der Reihe nach probieren, bis Nummer oder Name lesbar ist
  async function scan(src, frame, { log, turn = 0, all = false } = {}) {
    const w = Math.min(945, Math.max(630, Math.round(frame[1][0] - frame[0][0])));
    const found = Edges.find(src, 5, turn % 2 === 1).map((e) => e.q), tries = [...found.slice(0, 2), frame, ...found.slice(2)];
    const extra = [], quads = () => [...extra, ...tries, ...Edges.find(src, 5, turn % 2 === 0).map((e) => e.q)]; // für den Bildvergleich
    const pick = all ? tries : turn % 2 ? [tries[0], tries[3] ?? frame, tries[4] ?? frame] : tries.slice(0, 3);
    const real = (t) => [...numbers(t).keys()].some((n) => { const [a, b] = n.split('/'); return byTotal[+b] && +a <= +b * 1.9 + 5; });
    let first;
    for (const [i, q] of pick.entries()) {
      const card = Edges.flat(src, q, w); first ??= card;
      const got = []; let side = -1;
      for (const [area, local, old] of [[NUM[0], true, 0], [NUM_OLD[0], false, 1], [NUM[1], false, 0], [NUM_OLD[1], true, 1]]) {
        const t = await ocr(crop(card, area, old ? 4 : 3, old ? 4 : 3, { local }), DIGITS); got.push(t);
        if (real(t)) { side = old; break; }
      }
      // "271/S-P" sieht für die Ziffernerkennung wie "271/5" aus
      const p = side < 0 && got.map((t) => t.match(/^(\d{3})\/[58]\d?$/)).find(Boolean);
      if (p) { log.promo.push(p[1] + '/S-P', p[1] + '/SV-P'); side = 2; }
      // Moderne Nummer gefunden: Kürzel und KP reichen fast immer
      if (side === 0) {
        log.nums.push(...got);
        const r = await read(card, { quick: !all, log });
        if (r.sure) return { ...r, card, quads, w };
      }
      const name = await ocr(crop(card, NAME[(turn + i) % 3], 2, 2, { local: turn % 4 === 3 }), ALPHA); let hit = nameIn(name); if (hit) log.names.push(name);
      if (!hit && side < 0) { const t = await ocr(crop(card, ENERGY, 2, 2), ALPHA); if ((hit = nameIn(t))?.name === 'basisenergie') log.names.push(t); else hit = null; }
      if (hit?.name === 'basisenergie') { // Nummer steht dicht neben dem Kürzel, mehrfach lesen
        log.tint = tint(card);
        for (const area of PROMO) for (const local of [false, true]) for (const invert of [false, true]) log.promo.push(await ocr(crop(card, area, 4, 4, { local, invert }), MARK));
        return { ...match(log), log, card, quads, w };
      }
      if (side === 0) return { ...match(log), log, card, quads, w };
      if (side < 0) {
        const g = await ocr(crop(card, NUM[(turn + i) % 2 * 2], 3, 3), GALLERY);
        if (letterNo(g).length) { log.promo.push(g); side = 2; }
        const t = await ocr(crop(card, PROMO[(turn + i) % 2], 4, 4, { local: turn % 2 === 0 }), MARK);
        if (/(MEP|SVP|MEE|SVE)[A-Z0]{0,3}?\d{3}|\d{3}[\/1I]?(SV|S|M)-?P/.test(t) || letterNo(t).length || hit && /\d{3}/.test(t)) { log.promo.push(t); side = 2; }
      }
      if (side < 0 && !hit) continue;
      log.nums.push(...got);
      const r = match(log);
      if (r.sure) return { ...r, log, card, quads, w };
      // Ohne Gesamtzahl links gelesen: ältere Karten haben die Nummer rechts
      const old = side === 1 || side < 0 && turn % 2 === 0;
      const full = await read(card, { quick: !all, log, old });
      if (full.list.length) return { ...full, card, quads, w };
    }
    // Nichts gefunden: Der obere Rand war falsch (z. B. Hüllennaht). Den Namen in anderen Höhen suchen.
    const [a, b] = tries[0], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), tall = wide * 88 / 63, [, , c, d] = tries[0];
    const slid = (y) => { const at = (p, r, v) => [p[0] + (r[0] - p[0]) * (v - p[1]) / (r[1] - p[1] || 1), v], dy = b[1] - a[1]; return [at(a, d, y), at(b, c, y + dy), at(b, c, y + dy + tall), at(a, d, y + tall)]; };
    if (!match(log).name) for (let k = 0; k < (all ? 10 : 3); k++) {
      const y = src.height * (.02 + .024 * ((turn * 3 + k) % 10)); if (y + tall > src.height * 1.03) continue;
      const q = slid(y), card = Edges.flat(src, q, w), t = await ocr(crop(card, NAME[0], 2, 2, { local: true }), ALPHA), hit = nameIn(t);
      if (!hit || hit.value < 6) continue;
      log.names.push(t); extra.push(...[-.024, -.012, 0, .012, .024].map((o) => slid(y + o * src.height)));
      const near = extra.slice(-5); let r = match(log);
      for (const n of near) { if (r.sure) break; const f = Edges.flat(src, n, w); log.promo.push(await ocr(crop(f, PROMO[0], 4, 4, { local: true }), MARK), await ocr(crop(f, PROMO[0], 4, 4, { invert: true }), MARK)); log.nums.push(await ocr(crop(f, NUM[0], 3, 3, { local: true }), DIGITS)); r = match(log); }
      if (!log.hp.length) for (const n of near.slice(1, 4)) for (const h of (await ocr(crop(Edges.flat(src, n, w), HP[0], 2, 2), DIGITS)).match(/[1-9]\d?0/g) ?? []) if (+h >= 30) log.hp.push(+h);
      return { ...match(log), log, card, quads, w };
    }
    return { ...match(log), log, card: first, quads, w };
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
  return { init, read, scan, search, blank };
})();
