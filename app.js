const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const eur = (n) => n.toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const LANGS = { w: [['DE', 'Deutsch'], ['EN', 'Englisch']], a: [['JP', 'Japanisch'], ['CN', 'Chinesisch'], ['KR', 'Koreanisch']] };
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

let track, running = false, busy = false, ready = false, log, frames, empty, ranked, shot, photo = null, view = { x: 0, y: 0, s: 1, base: 1 };
let tests = store.get('scan-test', []), lang = store.get('scan-lang', { w: 'DE', a: 'JP' });

const say = (title, hint = '', bad = false) => { $('title').textContent = title; $('hint').textContent = hint; $('frame').classList.toggle('bad', bad); };
const fresh = () => { log = Recog.blank(); frames = 0; empty = 0; ranked = -1; };

function tally() {
  const n = tests.length, ok = tests.filter((t) => t.r === 'sofort').length;
  $('tally').textContent = n ? `${ok} von ${n} sofort richtig` : 'Noch keine Karte';
}

// ---------- Kamera ----------
async function camera() {
  if (!navigator.mediaDevices?.getUserMedia) return say('Kamera nicht verfügbar', 'Nimm unten rechts ein Foto.', true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
    track = stream.getVideoTracks()[0];
    $('video').srcObject = stream; await $('video').play();
    $('lamp').hidden = !track.getCapabilities?.().torch;
    return true;
  } catch (e) {
    say('Kein Zugriff auf die Kamera', e.name === 'NotAllowedError' ? 'Erlaube die Kamera und lade die Seite neu, oder nimm ein Foto.' : 'Nimm unten rechts ein Foto.', true);
  }
}
$('lamp').onclick = async () => {
  const on = $('lamp').getAttribute('aria-pressed') !== 'true';
  try { await track.applyConstraints({ advanced: [{ torch: on }] }); $('lamp').setAttribute('aria-pressed', on); } catch { $('lamp').hidden = true; }
};

// Bereich im Rahmen samt etwas Rand holen, damit die Kartenkanten sichtbar sind
const EDGE = .07;
function grab() {
  const f = $('frame').getBoundingClientRect(), c = document.createElement('canvas');
  let src, x, y, k;
  if (photo) { src = photo; k = view.s; x = (f.left - view.x) / k; y = (f.top - view.y) / k; }
  else {
    src = $('video'); const w = src.videoWidth, h = src.videoHeight, W = src.clientWidth, H = src.clientHeight;
    if (!w) return null;
    k = Math.max(W / w, H / h); x = (f.left - (W - w * k) / 2) / k; y = (f.top - (H - h * k) / 2) / k;
  }
  const w = f.width / k, h = f.height / k;
  // jeden Durchgang minimal versetzt lesen, damit sich ein Lesefehler nicht wiederholt
  x += [0, .004, -.004, .003, -.003][frames % 5] * w; y += [0, -.003, .003, .004, -.004][frames % 5] * h;
  const W = Math.min(1100, Math.max(630, Math.round(w))), H = Math.round(W * 88 / 63), mx = W * EDGE, my = H * EDGE;
  c.width = Math.round(W + 2 * mx); c.height = Math.round(H + 2 * my);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#333'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, x - w * EDGE, y - h * EDGE, w * (1 + 2 * EDGE), h * (1 + 2 * EDGE), 0, 0, c.width, c.height);
  return { c, frame: [[mx, my], [mx + W, my], [mx + W, my + H], [mx, my + H]] };
}

async function step(final) {
  let view = grab(); if (!view) return;
  busy = true;
  if (!final && Pictures.changed(view.c)) fresh(); // andere Karte: nichts von der vorigen übernehmen
  let r; try { r = await Recog.scan(view.c, view.frame, { log, turn: frames, all: final }); if (final && !r.sure) { frames++; view = grab(); r = await Recog.scan(view.c, view.frame, { log, turn: 1, all: true }); } } catch (e) { busy = false; return say('Das hat nicht geklappt', 'Versuch es noch einmal.', true); }
  const card = r.card; busy = false; frames++;
  if (!final && !running) return;
  if (r.sure) { shot = card; running = false; navigator.vibrate?.(30); return result(r); }
  // Nicht eindeutig: Bilder der möglichen Karten mit dem Foto vergleichen
  if (r.pool?.length && (final || (r.name ? frames % 2 === 1 : frames >= 4))) {
    busy = true; say('Vergleiche die Bilder', '');
    let list = [], quads = []; try { quads = r.quads(); ranked = (ranked + 1) % Math.max(1, Math.ceil(r.pool.length / 30)); r.pool = final ? r.pool : [...r.pool.slice(ranked * 30), ...r.pool.slice(0, ranked * 30)].slice(0, 30); list = await Pictures.rank(r.pool, quads.map((q) => Edges.flat(view.c, q, 126))); } catch {}
    busy = false; if (!final && !running) return;
    window.lastRank = list;
    const [x, y] = list, gap = x?.s - Math.max(0, y?.s ?? 0), clear = x?.s >= .55 && gap >= .1 || x?.s >= .46 && gap >= .2;
    const cut = (e) => Edges.flat(view.c, quads[e.view], r.w), blind = r.pool.filter((e) => list.find((l) => l.key === e.key)?.s == null);
    const stop = (out, img) => { shot = img ?? card; running = false; navigator.vibrate?.(30); return result({ ...r, ...out }); };
    if (clear) return stop({ sure: true, list: list.slice(0, 3) }, cut(x));
    if (x?.s >= .4 && (x.life >= 0 || x.s >= .55)) { if (final || frames >= 3) return stop({ list: [...list.filter((e) => e.s >= .3).slice(0, blind.length ? 1 : 3), ...blind].slice(0, 3) }, cut(x)); }
    // Passt kein Bild, bleiben beim Namen nur Karten ohne Datenbankbild. Ohne Namen sind die Vorschläge dann falsch.
    else {
      const left = r.name || blind.length === list.length ? blind : [];
      if (left.length && (final || frames >= (r.name ? 4 : 6))) return stop({ list: left.slice(0, 3) });
      if (final && r.name) return stop({ list: list.slice(0, 3) });
    }
    if (!final) say('Karte in den Rahmen halten', 'Löst von selbst aus, sobald sie lesbar ist.');
  }
  if (final) { shot = card; return say('Nummer nicht lesbar', 'Näher ran, gerade halten, Spiegelung vermeiden. Oder suche die Karte.', true); }
  if (frames >= 9 || !r.list.length && ++empty >= 4) { fresh(); say('Noch nichts erkannt', 'Etwas näher ran und Spiegelungen vermeiden. Die Nummer unten muss scharf sein.', true); }
}
async function loop() { while (running) { if (!busy) await step(false); await new Promise((r) => setTimeout(r, 120)); } }
function resume() {
  turn++;
  for (const id of ['sheet', 'search', 'log']) $(id).hidden = true;
  fresh();
  if (photo) return say('Foto in den Rahmen schieben', 'Mit dem Finger verschieben, dann auf den Auslöser.');
  if (!track) return;
  say('Karte in den Rahmen halten', 'Löst von selbst aus, sobald die Nummer lesbar ist.');
  if (!running) { running = true; loop(); }
}
$('shoot').onclick = async () => {
  if (!ready) return;
  running = false; say('Prüfe die Karte', '');
  while (busy) await new Promise((r) => setTimeout(r, 50));
  if (photo) fresh();
  await step(true);
  if ($('sheet').hidden && !photo && track) { await new Promise((r) => setTimeout(r, 2500)); if ($('sheet').hidden && $('search').hidden && $('log').hidden && !running) resume(); }
};

// ---------- Foto ----------
$('file').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    photo = $('photo'); photo.width = bmp.width * k; photo.height = bmp.height * k; photo.getContext('2d').drawImage(bmp, 0, 0, photo.width, photo.height);
  } catch { photo = null; return say('Dieses Foto lässt sich nicht öffnen', 'Nimm ein JPG oder PNG.', true); }
  running = false; const f = $('frame').getBoundingClientRect();
  view.base = Math.max(f.width / photo.width, f.height / photo.height); view.s = view.base;
  view.x = f.left + (f.width - photo.width * view.s) / 2; view.y = f.top + (f.height - photo.height * view.s) / 2;
  $('photo').hidden = false; $('video').hidden = true; $('zoomer').hidden = false; $('zoom').max = 700; $('zoom').value = 100; $('lamp').hidden = true; place(); resume();
};
const place = () => { $('photo').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; };
$('zoom').oninput = () => { const f = $('frame').getBoundingClientRect(), cx = f.left + f.width / 2, cy = f.top + f.height / 2, s = view.base * $('zoom').value / 100; view.x = cx - (cx - view.x) * s / view.s; view.y = cy - (cy - view.y) * s / view.s; view.s = s; place(); };
let drag; $('stage').onpointerdown = (e) => { if (photo) { drag = [e.clientX - view.x, e.clientY - view.y]; $('stage').setPointerCapture(e.pointerId); } };
$('stage').onpointermove = (e) => { if (drag) { view.x = e.clientX - drag[0]; view.y = e.clientY - drag[1]; place(); } };
$('stage').onpointerup = $('stage').onpointercancel = () => { drag = null; };
function live() { photo = null; $('photo').hidden = true; $('video').hidden = false; $('zoomer').hidden = true; if (track) $('lamp').hidden = !track.getCapabilities?.().torch; }

// ---------- Preise ----------
const cache = {};
function details(e) {
  const id = e.set.id + '-' + e.no;
  return cache[e.key] ??= fetch(`https://api.tcgdex.net/v2/${e.set.kind === 'w' ? 'de' : 'ja'}/cards/${encodeURIComponent(id)}`)
    .then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject()))
    .then((d) => d ?? (e.set.kind === 'w' ? fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(id)}`).then((q) => (q.ok ? q.json() : null)) : null))
    .catch(() => { delete cache[e.key]; return undefined; });
}
function prices(d) {
  if (d === undefined) return '<p>Preis gerade nicht abrufbar. Prüf die Verbindung.</p>';
  const p = d?.pricing?.cardmarket; if (!p) return '<p>Für diese Karte gibt es keinen Preis.</p>';
  const line = (h, label) => {
    const v = (k) => p[k + h] || 0, low = v('low'), week = v('avg7'), month = v('avg30'), mid = week || month || v('avg');
    if (!low && !mid) return '';
    return `<div><span class="kind">${label}</span><span>Ab<strong>${low ? eur(low) : '–'}</strong></span><span>${week ? 'Schnitt 7 Tage' : month ? 'Schnitt 30 Tage' : 'Schnitt'}<strong>${mid ? eur(mid) : '–'}</strong></span></div>`;
  };
  const v = d.variants ?? {}, two = p['low-holo'] || p['avg7-holo'];
  return (line('', !v.normal && v.holo ? 'Holo' : 'Normal') + (two ? line('-holo', v.reverse ? 'Reverse' : 'Holo') : '')) || '<p>Für diese Karte gibt es keinen Preis.</p>';
}
const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[&.,!?:()]/g, '').trim().replace(/\s+/g, '-');
function links(e, d) {
  const id = d?.pricing?.cardmarket?.idProduct || e.card[1], n = { DE: 3, EN: 1, JP: 7 }[lang[e.set.kind]];
  const cm = id ? `https://www.cardmarket.com/de/Pokemon/Products?idProduct=${id}${n ? '&language=' + n : ''}` : `https://www.cardmarket.com/de/Pokemon/Products/Search?searchString=${encodeURIComponent(e.card[0])}`;
  const west = e.set.kind === 'w' && e.set.web;
  return `<a href="${cm}" target="_blank" rel="noopener">Cardmarket</a>` + (west ? `<a href="https://www.tcgdex.net/database/${esc(e.set.web)}/${encodeURIComponent(e.no)}-${encodeURIComponent(slug(e.card[4] || e.card[0]))}" target="_blank" rel="noopener">TCGdex</a>` : '');
}
const title = (e) => (e.set.kind === 'a' && e.card[4] ? e.card[4] : e.card[0]);
const sub = (e) => `${e.set.code || e.set.id} ${e.no}` + (e.set.total ? '/' + String(e.set.total).padStart(3, '0') : '');
const image = (d, size) => (d?.image ? `<img src="${esc(d.image)}/${size}.webp" alt="" onerror="this.remove()">` : null);
const text = (e) => `<span>${esc(e.no)}<br>${e.card[3] ? esc(e.card[3]) + ' KP' : 'ohne KP'}</span>`;

// ---------- Bild aus einer anderen Sprache ----------
const found = {};
function other(e, photo) {
  const id = e.key + (photo ? '+' : '');
  return found[id] ??= Pictures.find(e, photo).catch(() => { delete found[id]; return null; });
}
async function picture(e, d, size, photo) {
  if (d?.image) return { html: image(d, size), cap: 'Aus der Datenbank' };
  const o = await other(e, photo);
  return o ? { html: `<img src="${esc(o.url)}/${size}.webp" alt="">`, cap: o.cap } : null;
}

// ---------- Ergebnis ----------
function show(html) { $('sheet').innerHTML = html; $('sheet').hidden = false; $('sheet').scrollTop = 0; $('sheet').querySelector('[data-shot]')?.append(shot ?? ''); }
function result(r) { return r.sure ? card(r.list[0], 'sofort', r) : r.list.length === 1 ? card(r.list[0], 'auswahl', r, 'Ist es diese?') : choose(r); }

function choose(r) {
  turn++;
  show(`<div class="top"><h2>Welche ist es?</h2><button class="x" data-back aria-label="Weiter scannen">×</button></div>
    <div class="pair"><div class="pic" data-shot></div><p>${r.missed ? 'Vielleicht eine davon?' : 'Nicht ganz sicher.'}<br>Tippe auf die richtige Karte.</p></div>
    <div class="three">${r.list.map((e, i) => `<button data-i="${i}"><span class="pic" id="o${i}">…</span><b>${esc(title(e))}</b>${esc(sub(e))}</button>`).join('')}</div>
    <button class="btn wide" data-none>Keine davon</button>`);
  r.list.forEach(async (e, i) => { const p = await picture(e, await details(e), 'low'); if ($('o' + i)) $('o' + i).innerHTML = p?.html ?? text(e); });
  $('sheet').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.i) card(r.list[b.dataset.i], 'auswahl', r);
    else if ('none' in b.dataset) { pending = r; openSearch(); } else if ('back' in b.dataset) resume();
  };
}

let pending = null, turn = 0;
async function card(e, how, r, head) {
  const k = e.set.kind, view_ = ++turn;
  const draw = (d, loaded) => {
    show(`<div class="top"><h2>${head ?? (how === 'sofort' ? 'Erkannt' : 'Ausgewählt')}</h2><button class="x" data-back aria-label="Ohne Wertung weiter">×</button></div>
      ${pic !== null || !shot
        ? `<div class="pair">${shot ? '<div><div class="pic" data-shot></div><p class="cap">Dein Bild</p></div>' : ''}<div><div class="pic">${pic ? pic.html : pic === null ? text(e) : '…'}</div><p class="cap">${pic ? pic.cap : pic === null ? 'Kein Bild vorhanden' : 'Vergleichsbild'}</p></div></div>`
        : '<div class="solo"><div class="pic" data-shot></div><p class="cap">Dein Bild</p></div>'}
      <div class="name"><span><b>${esc(title(e))}</b><small>${esc(sub(e))} · ${esc(e.set.name)}</small></span></div>
      <div class="seg" role="group" aria-label="Sprache">${LANGS[k].map(([c, n]) => `<button data-lang="${c}" aria-label="${n}" aria-pressed="${lang[k] === c}">${c}</button>`).join('')}</div>
      <div class="price">${loaded ? prices(d) : '<p>Preis wird geladen …</p>'}</div>
      <p class="note">${k === 'a' && lang.a !== 'JP' ? 'Der Preis gilt für die japanische Ausgabe. ' : ''}Richtwert von Cardmarket, über alle Zustände.</p>
      <div class="links">${links(e, d)}</div>
      <div class="acts"><button class="btn" data-wrong>Falsch</button><button class="btn main" data-right>Richtig, weiter</button></div>`);
  };
  let d, pic, loaded = false; const mine = shot; draw();
  $('sheet').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.lang) { lang[k] = b.dataset.lang; store.set('scan-lang', lang); const y = $('sheet').scrollTop; draw(d, loaded); $('sheet').scrollTop = y; }
    else if ('right' in b.dataset) { note(e, how, r); resume(); }
    else if ('wrong' in b.dataset) { const rest = r?.list.filter((x) => x.key !== e.key) ?? []; if (how === 'sofort' && rest.length) choose({ ...r, list: rest, missed: e.key }); else { pending = r ?? { list: [] }; openSearch(); } }
    else if ('back' in b.dataset) resume();
  };
  const again = () => { if (!$('sheet').hidden && view_ === turn) { const y = $('sheet').scrollTop; draw(d, loaded); $('sheet').scrollTop = y; } };
  d = await details(e); loaded = true;
  if (d?.image) pic = await picture(e, d, 'high');
  again();
  if (pic === undefined) { pic = await picture(e, d, 'high', mine); again(); }
}
function note(e, how, r) {
  tests.push({ k: e.key, n: title(e), s: sub(e), l: lang[e.set.kind], r: how, read: r?.log ? [...new Set(r.log.names)].slice(0, 2).join(' ') + ' | ' + [...new Set(r.log.nums)].slice(0, 6).join(' ') + ' | ' + [...new Set(r.log.codes)].slice(0, 4).join(' ') : '', t: Date.now() });
  store.set('scan-test', tests); tally();
}

// ---------- Suche ----------
function openSearch() { turn++; running = false; $('sheet').hidden = true; $('search').hidden = false; $('q').value = ''; $('hits').innerHTML = ''; $('q').focus(); }
$('find').onclick = () => { if (ready) { pending = null; shot = null; openSearch(); } };
let hits = [];
$('q').oninput = () => { hits = Recog.search($('q').value); $('hits').innerHTML = hits.map((e, i) => `<button class="row" data-i="${i}"><span>${esc(title(e))}<small>${esc(e.set.name)}</small></span><span>${esc(sub(e))}</span></button>`).join('') || ($('q').value.trim().length > 1 ? '<p class="note">Keine Karte gefunden.</p>' : ''); };
$('hits').onclick = (ev) => { const b = ev.target.closest('button'); if (!b) return; const e = hits[b.dataset.i]; $('search').hidden = true; card(e, pending ? 'gesucht' : 'nachgeschlagen', pending); };
$('search').querySelector('[data-close]').onclick = resume;

// ---------- Auswertung ----------
$('tally').onclick = () => { running = false; board(); };
function board() {
  const real = tests.filter((t) => t.r !== 'nachgeschlagen'), n = real.length, a = real.filter((t) => t.r === 'sofort').length, b = a + real.filter((t) => t.r === 'auswahl').length;
  const word = { sofort: 'sofort richtig', auswahl: 'unter den Vorschlägen', gesucht: 'nicht erkannt', nachgeschlagen: 'nachgeschlagen' };
  $('log').innerHTML = `<div class="top"><h2>${n} Karten getestet</h2><button class="x" data-close aria-label="Schließen">×</button></div>
    <div class="big"><div>Sofort richtig<strong>${n ? Math.round(a / n * 100) + ' %' : '–'}</strong>Ziel: 90 %</div><div>Unter den Vorschlägen<strong>${n ? Math.round(b / n * 100) + ' %' : '–'}</strong>Ziel: 98 %</div></div>
    ${n ? '<button class="btn main wide" data-copy>Ergebnis kopieren</button>' : '<p>Scanne Karten und tippe auf „Richtig, weiter“ oder „Falsch“. Hier siehst du dann die Trefferquote.</p>'}
    <div style="margin-top:14px">${tests.map((t, i) => `<div class="row"><span>${esc(t.n)}<small>${esc(t.s)} · ${esc(t.l)} · ${word[t.r]}</small></span><button data-del="${i}" aria-label="${esc(t.n)} entfernen">Entfernen</button></div>`).reverse().join('')}</div>`;
  $('log').hidden = false;
}
$('log').onclick = async (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  if ('close' in b.dataset) return resume();
  if (b.dataset.del) { tests.splice(+b.dataset.del, 1); store.set('scan-test', tests); tally(); return board(); }
  if ('copy' in b.dataset) { const text = tests.map((t) => [t.r, t.n, t.s, t.l, t.read].join('\t')).join('\n'); try { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert'; } catch { b.textContent = 'Kopieren nicht möglich'; } }
};

document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (ready && [...document.querySelectorAll('.over')].every((o) => o.hidden)) { $('video').play?.().catch(() => {}); resume(); } });

(async () => {
  tally(); fresh();
  $('find').addEventListener('click', () => { if (photo) live(); });
  const cam = camera();
  try { await Recog.init((t) => say('Scanner lädt', t + ' …')); } catch (e) { return say('Scanner konnte nicht laden', 'Prüf die Verbindung und lade die Seite neu.', true); }
  ready = true; $('shoot').disabled = false;
  if (await cam || photo) resume(); else say('Kein Zugriff auf die Kamera', 'Erlaube die Kamera und lade die Seite neu, oder nimm unten rechts ein Foto.', true);
})();
