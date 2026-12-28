// Fehlt das Kartenbild, dasselbe Bild aus einer anderen Sprache suchen.
const Pictures = (() => {
  const BASE = 'https://assets.tcgdex.net/';
  const LANG = { ja: 'Japanische', 'zh-tw': 'Chinesische', th: 'Thailändische', id: 'Indonesische', ko: 'Koreanische', 'zh-cn': 'Chinesische', de: 'Deutsche', en: 'Englische', fr: 'Französische', es: 'Spanische', it: 'Italienische', pt: 'Portugiesische' };
  let table;
  // Erst mit Freigabe zum Vergleichen laden, sonst nur zum Anzeigen
  const load = (url, cors = true) => new Promise((ok) => {
    const im = new Image(); if (cors) im.crossOrigin = 'anonymous';
    im.onload = () => ok({ im, url, cors }); im.onerror = () => (cors ? load(url, false).then(ok) : ok(null)); im.src = url + '/low.webp';
  });
  function thumb(src, dx = 0, dy = 0) {
    const W = 28, H = 39, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }), w = src.naturalWidth || src.width, h = src.naturalHeight || src.height; g.imageSmoothingQuality = 'high';
    // schrittweise verkleinern, sonst rauscht das Ergebnis
    const m = document.createElement('canvas'); m.width = W * 4; m.height = H * 4; const n = m.getContext('2d'); n.imageSmoothingQuality = 'high'; n.drawImage(src, 0, 0, m.width, m.height);
    g.drawImage(m, (.05 + dx) * m.width, (.05 + dy) * m.height, .9 * m.width, .9 * m.height, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data, out = [];
    for (let k = 0; k < 3; k++) {
      const v = new Float32Array(W * H), R = 5; let q = 0;
      // Helligkeit der Umgebung abziehen: Schatten und Spiegelungen stören dann weniger
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let s = 0, n = 0; for (let b = Math.max(0, y - R); b <= Math.min(H - 1, y + R); b++) for (let a = Math.max(0, x - R); a <= Math.min(W - 1, x + R); a++) { s += d[(b * W + a) * 4 + k]; n++; }
        const o = Math.max(-45, Math.min(45, d[(y * W + x) * 4 + k] - s / n)); v[y * W + x] = o; q += o * o;
      } q = Math.sqrt(q) || 1; for (let i = 0; i < v.length; i++) v[i] /= q; out.push(v);
    }
    return out;
  }
  const shifts = (photo) => [-.025, 0, .025].flatMap((dx) => [-.02, 0, .02].map((dy) => thumb(photo, dx, dy)));
  // Ganze Karte und Bildbereich (oben) je zur Hälfte: Karten desselben Pokémon haben oft denselben Aufbau
  const dot = (a, b) => {
    let s = 0, t = 0;
    for (let k = 0; k < 3; k++) { let x = 0, y = 0, z = 0; for (let i = 0; i < a[k].length; i++) { const m = a[k][i] * b[k][i]; s += m; if (i >= 28 * 5 && i < 28 * 20) { x += m; y += a[k][i] ** 2; z += b[k][i] ** 2; } } t += x / Math.sqrt(y * z || 1); }
    return (s + t) / 6;
  };
  // 1 = gleiches Bild, 0 = nichts gemeinsam
  const similar = (photo, im) => { const b = thumb(im); return Math.max(...shifts(photo).map((a) => dot(a, b))); };

  // Mögliche Karten nach Ähnlichkeit mit dem Foto ordnen. views: dasselbe Foto, verschieden zugeschnitten
  async function rank(entries, views) {
    table ??= await (await fetch('data/alt.json?16')).json();
    const mine = views.map((v) => shifts(v)), seen = {};
    const get = (url) => (seen[url] ??= Promise.race([load(url), new Promise((r) => setTimeout(() => r(null), 4000))]));
    return (await Promise.all(entries.map(async (e) => {
      const path = `${e.set.serie}/${e.set.id}/${e.no}`;
      const urls = e.set.kind === 'w' ? [['de/' + path, 'en/' + path, ...(table[e.key] ?? []).map((p) => 'ja/' + p.slice(1)), ...(table[e.key] ?? []).map((p) => 'zh-tw/' + p.slice(1))]] : [['ja/' + path, 'zh-tw/' + path], ...(table[e.key] ?? []).filter((p) => p[0] !== '?').slice(0, 3).map((p) => (p[0] === '+' ? ['ja/' + p.slice(1)] : ['de/' + p, 'en/' + p]))];
      let s = null, view = 0;
      for (const group of urls) {
        let hit; for (const u of group) if ((hit = await get(BASE + u))) break;
        if (!hit?.cors) continue;
        const b = (hit.t ??= thumb(hit.im));
        mine.forEach((set, i) => { for (const a of set) { const v = dot(a, b); if (s === null || v > s) { s = v; view = i; } } });
      }
      return { ...e, s, view };
    }))).sort((a, b) => (b.s ?? -1) - (a.s ?? -1));
  }
  // Verglichen wird nur das Innere, der Kartenrand sieht bei allen Karten gleich aus
  function inner(view) {
    const c = document.createElement('canvas'); c.width = 126; c.height = 176;
    c.getContext('2d').drawImage(view, .2 * view.width, .14 * view.height, .6 * view.width, .6 * view.height, 0, 0, 126, 176); return c;
  }
  const steady = (a, b) => { const t = thumb(b); return Math.max(...[-.12, -.06, 0, .06, .12].flatMap((dx) => [-.1, -.05, 0, .05, .1].map((dy) => dot(thumb(a, dx, dy), t)))); };
  // Liegt noch dieselbe Karte vor der Kamera? Kleine Bewegungen sind erlaubt.
  const same = (a, b) => dot(thumb(a), thumb(b)) >= .5 || steady(a, b) >= .3;
  // Hält die Kamera gerade still?
  const still = (a, b) => dot(thumb(a), thumb(b)) >= .55;

  async function find(e, photo) {
    const { kind, serie, id } = e.set, path = `${serie}/${id}/${e.no}`;
    // 1. dieselbe Karte in einer anderen Sprache
    const same = (kind === 'w' ? ['en', 'fr', 'es', 'it', 'pt'] : ['zh-tw', 'th', 'id', 'ko', 'zh-cn']).map((l) => ({ l, p: path }));
    const cap = (l) => LANG[l] + ' Ausgabe';
    const hits = await Promise.all(same.map((s) => load(BASE + s.l + '/' + s.p)));
    const n = hits.findIndex(Boolean); if (n >= 0) return { url: hits[n].url, cap: cap(same[n].l) };
    if (kind === 'w' && !photo) return null; // ohne Foto lässt sich die Zuordnung nicht prüfen
    // 2. dieselbe Zeichnung in einem anderen Set
    table ??= await (await fetch('data/alt.json?16')).json();
    // "+" = asiatisches Set, "?" = nur dieselben Werte, dann entscheidet der Bildvergleich
    const list = await Promise.all((table[e.key] ?? []).map(async (p) => {
      const mark = /^[+?]/.test(p) ? p[0] : '', file = mark ? p.slice(1) : p;
      for (const l of mark === '+' ? ['ja', 'zh-tw'] : ['de', 'en']) { const hit = await load(BASE + l + '/' + file); if (hit) return { ...hit, mark, cap: cap(l) }; }
    }));
    const cards = list.filter(Boolean);
    if (photo) {
      const scored = cards.filter((c) => c.cors).map((c) => ({ ...c, s: similar(photo, c.im) - (c.mark === '?' ? .1 : 0) })).sort((a, b) => b.s - a.s);
      if (scored.length) return scored[0].s >= LIMIT ? scored[0] : null;
    }
    // Ohne Vergleich nur, wenn die Zuordnung eindeutig genug ist: Pokémon oder ein einziger Treffer
    const safe = cards.filter((c) => c.mark !== '?');
    return e.card[3] || safe.length === 1 ? safe[0] ?? null : null;
  }
  const LIMIT = .4;
  return { find, similar, load, rank, inner, steady, same, still };
})();
