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
  // 1 = gleiches Bild, 0 = nichts gemeinsam
  function similar(photo, im) {
    const b = thumb(im); let best = -1;
    for (const dx of [-.025, 0, .025]) for (const dy of [-.02, 0, .02]) { const a = thumb(photo, dx, dy); let s = 0; for (let k = 0; k < 3; k++) for (let i = 0; i < a[k].length; i++) s += a[k][i] * b[k][i]; best = Math.max(best, s / 3); }
    return best;
  }
  async function find(e, photo) {
    const { kind, serie, id } = e.set, path = `${serie}/${id}/${e.no}`;
    // 1. dieselbe Karte in einer anderen Sprache
    const same = (kind === 'w' ? ['en', 'fr', 'es', 'it', 'pt'] : ['zh-tw', 'th', 'id', 'ko', 'zh-cn']).map((l) => ({ l, p: path }));
    const cap = (l) => LANG[l] + ' Ausgabe';
    const hits = await Promise.all(same.map((s) => load(BASE + s.l + '/' + s.p)));
    const n = hits.findIndex(Boolean); if (n >= 0) return { url: hits[n].url, cap: cap(same[n].l) };
    if (kind === 'w') return null;
    // 2. dieselbe Zeichnung in einem westlichen Set
    table ??= await (await fetch('data/alt.json?4')).json();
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
  return { find, similar, load };
})();
