// Ganze Binder-Seite auf einem Foto: Raster finden, neun Karten nacheinander lesen, an dieselben Plätze einstecken
const Page = (() => {
  const box = () => $('page');
  let src, grid, cells = [], into, at, from, job = 0, reading = false; // at: Seite im Binder (0 = erste)
  const top = (t) => `<div class="top"><h2>${t}</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div>`;

  function open(where = {}) {
    from = where.binder ? 'binder' : 'scan'; job++; src = null; cells = []; scanning = running = false; turn++; $('toast').hidden = true;
    if (track) { track.stop(); track = null; }
    into = where.binder ?? (Store.binder(Store.set.target) ? Store.set.target : Store.data.binders[0].id); at = where.page ?? null;
    box().hidden = false; start(); engine().catch(() => {});
  }
  function leave() { job++; src = null; cells = []; box().hidden = true; box().innerHTML = ''; if (from === 'scan') openScan(); else View.binder(into); }

  // ---------- 1. Foto ----------
  const pickers = (a, b) => `<label class="btn main wide">${a}<input type="file" accept="image/*" capture="environment"></label><label class="btn wide">${b}<input type="file" accept="image/*"></label>`;
  function start(msg) {
    box().innerHTML = `${top('Ganze Seite scannen')}<div class="mini" aria-hidden="true">${'<i></i>'.repeat(9)}</div><p class="line">${msg ?? 'Fotografiere eine Seite mit neun Fächern. Leere Fächer sind in Ordnung.'}</p>
      ${pickers('Foto machen', 'Aus der Mediathek')}<ul class="tips"><li>Gerade von oben, die Seite soll das Bild füllen</li><li>Licht von der Seite, damit nichts spiegelt</li><li>Kurz ruhig halten, die kleinen Nummern müssen scharf sein</li></ul>`;
  }
  async function load(file) {
    box().innerHTML = `${top('Ganze Seite scannen')}<p class="line" role="status">Suche die Karten …</p>`; const mine = ++job;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
      src = document.createElement('canvas'); src.width = Math.round(bmp.width * k); src.height = Math.round(bmp.height * k); src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height); bmp.close?.();
    } catch { return start('Dieses Foto lässt sich nicht öffnen. Nimm ein JPG oder PNG.'); }
    await new Promise((r) => setTimeout(r, 30)); if (mine !== job) return;
    grid = Edges.page(src); if (!grid) { const w = src.width, h = src.height; grid = { gx: .15, gy: .1, q: [[.06 * w, .06 * h], [.94 * w, .06 * h], [.94 * w, .94 * h], [.06 * w, .94 * h]] }; }
    adjust();
  }

  // ---------- 2. Raster prüfen ----------
  // Punkt auf der Seite (0 bis 1) -> Punkt im Foto, mit Perspektive
  function map(u, v) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = grid.q, a = x1 - x2, b = x3 - x2, c = y1 - y2, d = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, den = a * d - b * c, G = (sx * d - b * sy) / den, K = (a * sy - sx * c) / den, z = G * u + K * v + 1;
    return [((x1 - x0 + G * x1) * u + (x3 - x0 + K * x3) * v + x0) / z, ((y1 - y0 + G * y1) * u + (y3 - y0 + K * y3) * v + y0) / z];
  }
  function cell(i, m = 0) { // Fach i, m = Rand in Kartenbreiten
    const W = 3 + 2 * grid.gx, H = 3 + 2 * grid.gy, x = (i % 3) * (1 + grid.gx), y = Math.floor(i / 3) * (1 + grid.gy);
    return [[x - m, y - m], [x + 1 + m, y - m], [x + 1 + m, y + 1 + m], [x - m, y + 1 + m]].map(([a, b]) => map(a / W, b / H));
  }
  function adjust() {
    box().innerHTML = `${top('Passt das Raster?')}<p class="note">Liegt jeder Rahmen ungefähr auf einer Karte? Sonst zieh die Ecken zurecht.</p><div class="photo"><canvas></canvas><svg></svg></div><button class="btn main wide" data-read>Karten lesen</button><button class="btn wide" data-again>Anderes Foto</button>`;
    const c = box().querySelector('.photo canvas'), svg = box().querySelector('.photo svg'), k = Math.min(1, 1400 / Math.max(src.width, src.height)); c.width = src.width * k; c.height = src.height * k; c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    svg.setAttribute('viewBox', `0 0 ${src.width} ${src.height}`); const wide = box().querySelector('.photo').clientWidth || 340, px = src.width / wide; // Fotopunkte je Bildschirmpunkt
    const paint = () => { svg.innerHTML = Array.from({ length: 9 }, (_, i) => `<polygon points="${cell(i).map((p) => p.map(Math.round).join()).join(' ')}" stroke-width="${2.5 * px}"/>`).join('') + grid.q.map(([x, y], i) => `<circle data-h="${i}" cx="${x}" cy="${y}" r="${24 * px}" class="hit"/><circle cx="${x}" cy="${y}" r="${10 * px}" class="dot" stroke-width="${3 * px}"/>`).join(''); };
    let held = null; paint();
    svg.onpointerdown = (e) => { const h = e.target.dataset?.h; if (h === undefined) return; const r = svg.getBoundingClientRect(), f = src.width / r.width; held = { h: +h, dx: grid.q[h][0] - (e.clientX - r.left) * f, dy: grid.q[h][1] - (e.clientY - r.top) * f }; svg.setPointerCapture(e.pointerId); };
    svg.onpointermove = (e) => { if (!held) return; const r = svg.getBoundingClientRect(), f = src.width / r.width; grid.q[held.h] = [Math.max(0, Math.min(src.width, (e.clientX - r.left) * f + held.dx)), Math.max(0, Math.min(src.height, (e.clientY - r.top) * f + held.dy))]; paint(); };
    svg.onpointerup = svg.onpointercancel = () => { held = null; };
    box().scrollTop = 0;
  }

  // ---------- 3. Lesen ----------
  // Fach samt Rand gerade ausschneiden, für die Erkennung wie ein Kamerabild
  function cut(i, w, m, jx = 0, jy = 0) {
    const q = cell(i, m), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), x = Math.floor(Math.max(0, Math.min(...xs) - 4)), y = Math.floor(Math.max(0, Math.min(...ys) - 4)), W = Math.ceil(Math.min(src.width, Math.max(...xs) + 4)) - x, H = Math.ceil(Math.min(src.height, Math.max(...ys) + 4)) - y;
    const c = document.createElement('canvas'); c.width = Math.max(2, W); c.height = Math.max(2, H); c.getContext('2d', { willReadFrequently: true }).drawImage(src, -x, -y);
    return Edges.flat(c, q.map(([a, b]) => [a - x + jx * W, b - y + jy * H]), w);
  }
  async function read() {
    const mine = ++job; reading = true; at ??= firstFree();
    cells = Array.from({ length: 9 }, (_, i) => ({ i, state: 'wait', img: cut(i, 360, 0) })); results();
    try { await engine(); } catch { if (mine === job) start('Der Scanner konnte nicht laden. Prüf die Verbindung und versuch es noch einmal.'); return; }
    for (const s of cells) { if (mine !== job) return; if (s.state !== 'wait') continue; s.state = 'read'; tile(s); try { await one(s, mine); } catch { s.state = 'none'; } if (mine !== job) return; tile(s); foot(); }
    reading = false; foot();
  }
  // Leeres Fach: fast einfarbig, Karten haben immer deutliche Unterschiede
  function plain(img) {
    const c = document.createElement('canvas'); c.width = 12; c.height = 16; const g = c.getContext('2d', { willReadFrequently: true }), m = document.createElement('canvas'); m.width = 48; m.height = 64;
    m.getContext('2d').drawImage(img, .12 * img.width, .1 * img.height, .76 * img.width, .8 * img.height, 0, 0, 48, 64); g.drawImage(m, 0, 0, 12, 16);
    const d = g.getImageData(0, 0, 12, 16).data, l = []; for (let i = 0; i < d.length; i += 4) l.push(.3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]);
    const a = l.reduce((x, y) => x + y) / l.length; return Math.sqrt(l.reduce((x, y) => x + (y - a) ** 2, 0) / l.length);
  }
  async function one(s, mine) {
    if ((s.flat = plain(s.img)) < 9) { s.state = 'skip'; return; }
    const log = Recog.blank(), wrong = new Set(), t = Date.now(), M = .07; let r, c, out;
    const side = Math.hypot(cell(s.i)[1][0] - cell(s.i)[0][0], cell(s.i)[1][1] - cell(s.i)[0][1]), w = Math.min(945, Math.max(630, Math.round(side))), full = Math.round(w * (1 + 2 * M));
    for (let n = 0; n < 5 && mine === job; n++) {
      c = cut(s.i, full, M, [0, .004, -.004, .003, -.003][n], [0, -.003, .003, .004, -.004][n]);
      const x = c.width * M / (1 + 2 * M), y = c.height * M / (1 + 2 * M), frame = [[x, y], [c.width - x, y], [c.width - x, c.height - y], [x, c.height - y]];
      r = await judge(await Recog.scan(c, frame, { log, turn: n, all: n > 2 }), c, wrong); if (mine !== job) return;
      if (r.sure) break;
      const last = n === 4 || Date.now() - t > 12000; // nicht ewig an einer Karte hängen
      if (r.pool?.length && (last || (r.name ? n % 2 === 1 : n >= 3))) { out = await decide(r, c, last, n + 1, 0); if (out) break; }
      if (last) break;
    }
    if (mine !== job || s.state !== 'read') return;
    if (out) { r = out.r; r.card = out.img; } r.ms = Date.now() - t; s.r = r;
    if (r.sure) { set(s, r.list[0]); s.how = 'sofort'; s.img = r.card ?? s.img; }
    else if (r.list.length) { s.state = 'ask'; s.list = r.list; } else s.state = 'none';
  }
  function set(s, e) {
    s.state = 'ok'; s.e = e; s.lang ??= Store.set.lang[e.set.kind]; if (!LANGS[e.set.kind].some((l) => l[0] === s.lang)) s.lang = Store.set.lang[e.set.kind];
    details(e).then(() => { if (s.e === e) { tile(s); foot(); } });
  }
  const price = (s) => { const p = s.e && Store.data.prices[s.e.key]?.lines[0]; return p ? (Store.set.price === 'low' ? p.low || p.mid : p.mid || p.low) : null; };

  // ---------- 4. Ergebnis ----------
  const LABEL = { wait: 'Wartet', read: 'Liest …', ask: 'Welche?', none: 'Nichts erkannt', skip: 'Leer' };
  function results() {
    box().innerHTML = `${top('Deine Seite')}<p class="note" id="pstate" role="status"></p><div class="nine">${cells.map((s) => `<button data-i="${s.i}"></button>`).join('')}</div><div class="fields"><label>Binder<select data-into></select></label><label>Seite<select data-at></select></label></div><button class="btn main wide" data-put></button><button class="btn wide" data-again>Anderes Foto</button>`;
    cells.forEach(tile); foot(); box().scrollTop = 0;
  }
  function tile(s) {
    const b = box().querySelector(`.nine [data-i="${s.i}"]`); if (!b) return; const w = price(s);
    b.className = s.state; b.innerHTML = `<span class="pic"></span>${s.state === 'ok' ? `<i class="tag">${w != null ? eur(w) : '–'}</i>` : s.state === 'ask' ? '<i class="tag ask">?</i>' : ''}<b>${s.state === 'ok' ? esc(title(s.e)) : LABEL[s.state]}</b>${s.state === 'ok' ? `<small>${s.lang} · ${esc(sub(s.e))}</small>` : ''}`;
    b.firstElementChild.append(s.img);
  }
  const taken = (p) => Store.inBinder(into).filter((c) => Math.floor(c.slot / 9) === p);
  function firstFree() { let p = 0; while (taken(p).length) p++; return p; }
  function foot() {
    if (!box().querySelector('[data-put]')) return; const ok = cells.filter((s) => s.state === 'ok'), open = cells.filter((s) => s.state === 'ask').length, left = cells.filter((s) => s.state === 'wait' || s.state === 'read').length, sum = ok.reduce((a, s) => a + (price(s) ?? 0), 0);
    $('pstate').textContent = left ? `Karte ${10 - left} von 9 …` : `${ok.length === 1 ? '1 Karte' : ok.length + ' Karten'} erkannt, zusammen ${eur(sum)}.${open ? ` Bei ${open === 1 ? 'einer' : open} brauche ich deine Hilfe: antippen.` : ' Antippen zum Ändern.'}`;
    box().querySelector('[data-into]').innerHTML = binders(into); const n = Math.max(Store.pages(into), at + 1, firstFree() + 1);
    box().querySelector('[data-at]').innerHTML = options(Array.from({ length: n }, (_, p) => [String(p), `Seite ${p + 1}${taken(p).length ? ` (${taken(p).length} belegt)` : p >= Store.pages(into) ? ' (neu)' : ''}`]), String(at));
    const put = box().querySelector('[data-put]'); put.disabled = !!left || !ok.length; put.textContent = left ? 'Liest noch …' : ok.length === 1 ? '1 Karte einstecken' : `${ok.length} Karten einstecken`;
  }

  // Ein Fach ansehen, korrigieren oder auslassen
  function fix(s) {
    const list = s.list ?? s.r?.list ?? [], back = () => { View.close(); if (s.state === 'wait') s.state = 'none'; tile(s); foot(); };
    const paint = () => {
      const e = s.e, rest = list.filter((x) => x.key !== e?.key);
      View.sheet(`<div class="top"><h2>${e ? esc(title(e)) : s.state === 'ask' ? 'Welche ist es?' : 'Karte wählen'}</h2><button class="x" data-x aria-label="Zurück zur Seite">${icon('x')}</button></div>
        <div class="pair"><div><div class="pic" data-shot></div><p class="cap">Dein Bild</p></div>${e ? `<div><div class="pic">${text(e)}</div><p class="cap">${esc(sub(e))}</p></div>` : '<p>Tippe auf die richtige Karte oder such sie.</p>'}</div>
        ${e ? `<div class="seg" role="group" aria-label="Sprache">${LANGS[e.set.kind].map(([c, n]) => `<button data-lang="${c}" aria-label="${n}" aria-pressed="${s.lang === c}">${c}</button>`).join('')}</div><button class="btn main wide" data-x>Passt</button>` : ''}
        ${rest.length ? `<h3>${e ? 'Oder doch eine davon?' : 'Vorschläge'}</h3><div class="three">${rest.map((x) => `<button data-k="${esc(x.key)}"><span class="pic">${text(x)}</span><b>${esc(title(x))}</b>${esc(sub(x))}</button>`).join('')}</div>` : ''}
        <button class="btn wide" data-find>Karte suchen</button>${s.state !== 'skip' ? '<button class="btn wide" data-skip>Fach leer lassen</button>' : ''}`, (b) => {
        const d = b.dataset;
        if ('x' in d) back();
        else if (d.lang) { s.lang = d.lang; Store.set.lang[s.e.set.kind] = d.lang; Store.save(); paint(); }
        else if (d.k) { set(s, list.find((x) => x.key === d.k)); s.how = 'auswahl'; paint(); }
        else if ('skip' in d) { s.state = 'skip'; s.e = null; back(); }
        else if ('find' in d) Mine.find(paint, '', (x) => { set(s, x); s.how = 'gesucht'; paint(); });
      });
      const copy = document.createElement('canvas'); copy.width = s.img.width; copy.height = s.img.height; copy.getContext('2d').drawImage(s.img, 0, 0); $('over').querySelector('[data-shot]').append(copy); $('over').scrollTop = 0;
      const fill = (el, x) => details(x).then((d) => picture(x, d)).then((p) => { if (p && el.isConnected) el.innerHTML = text(x) + img(p.url, 'low'); });
      if (e) fill($('over').querySelectorAll('.pair .pic')[1], e); $('over').querySelectorAll('.three .pic').forEach((el, i) => fill(el, rest[i]));
    };
    paint();
  }

  function put() {
    const ok = cells.filter((s) => s.state === 'ok'), was = new Set(Dex.owned().keys()), done = [], wishes = []; let same = 0, moved = 0;
    const holds = (s) => !!Store.data.cards.find((c) => c.binder === into && c.slot === at * 9 + s.i);
    for (const s of [...ok.filter((s) => !holds(s)), ...ok.filter(holds)]) { // belegte Fächer zuletzt
      const slot = at * 9 + s.i, there = Store.data.cards.find((c) => c.binder === into && c.slot === slot);
      if (there?.key === s.e.key && there.lang === s.lang) { same++; continue; } if (there) moved++;
      const n = Store.data.cards.length; insert(s.e, { binder: into, lang: s.lang, photo: s.img, slot: there ? undefined : slot }); done.push(Store.data.cards[n]); note(s.e, s.how, s.r);
      const w = Mine.wished(s.e.key); if (w) { wishes.push(w); Mine.wish(s.e, false); }
    }
    if (done.length) Store.binder(into).pages = Math.max(Store.pages(into), at + 1); Store.save();
    const fresh = [...Dex.owned().keys()].filter((n) => !was.has(n)), p = at, b = into; Store.set.target = into; from = 'binder'; leave();
    document.querySelectorAll('#binder .page')[p]?.scrollIntoView({ block: 'center' });
    toast(`<p><b>${done.length === 1 ? '1 Karte' : done.length + ' Karten'} eingesteckt</b>${same ? `<span>${same} ${same === 1 ? 'war' : 'waren'} schon da.</span>` : ''}${moved ? `<span>${moved} ${moved === 1 ? 'Fach war' : 'Fächer waren'} belegt, ${moved === 1 ? 'die Karte liegt' : 'die Karten liegen'} im nächsten freien.</span>` : ''}${fresh.length ? `<span class="new">${fresh.length} neu im Pokédex</span>` : ''}${wishes.length ? `<span class="new">${wishes.length} von deiner Wunschliste</span>` : ''}</p>`,
      done.length ? [['Rückgängig', () => { for (const c of done) { Store.remove(c); Store.photo.del(c.id); } for (const w of wishes) Mine.wish(w.e, true, w.pic); View.redraw(); }]] : [], 12000);
  }
  $('page').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('x' in d) leave(); else if ('read' in d) read(); else if ('again' in d) { job++; start(); } else if ('put' in d) put(); else if (d.i) { const s = cells[d.i]; if (s.state !== 'read') { if (s.state === 'wait') s.state = 'none'; fix(s); } }
  };
  $('page').onchange = async (ev) => {
    const t = ev.target; if (t.type === 'file') { const f = t.files[0]; if (f) load(f); return; }
    if ('into' in t.dataset) { const v = t.value === '+' ? (await newBinder())?.id : t.value; if (v) { into = v; at = firstFree(); } foot(); } else if ('at' in t.dataset) at = +t.value;
  };
  return { open };
})();
