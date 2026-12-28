// Scanner und Start der App
let track, running = false, busy = false, ready = false, log, frames, empty, ranked, shot, photo = null, view = { x: 0, y: 0, s: 1, base: 1 };
let just = null, hold = 0, scanning = false, loading = null;

const say = (title, hint = '', bad = false) => { $('title').textContent = title; $('hint').textContent = hint; $('frame').classList.toggle('bad', bad); };
let ref = null, before = null, seen = null, shaky = 0, wrong = new Set(), missing = 0; // ref: Bild der Karte, um die es gerade geht
let began = 0; // seit wann diese Karte ruhig im Bild ist
let fresh = () => { began = 0; log = Recog.blank(); frames = 0; empty = 0; ranked = -1; ref = null; wrong = new Set(); missing = 0; };

// ---------- Kamera ----------
async function camera() {
  if (track?.readyState === 'live') { track.enabled = true; await $('video').play().catch(() => {}); return true; }
  if (!navigator.mediaDevices?.getUserMedia) return say('Kamera nicht verfügbar', 'Nimm unten rechts ein Foto.', true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
    if (!scanning) { stream.getTracks().forEach((t) => t.stop()); return; }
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
  const now = Pictures.inner(view.c), last = before; before = now;
  if (!final) {
    // Andere Karte: nichts von der vorigen übernehmen. Verglichen wird mit dem Bild vom Anfang, sonst fällt langsames Weiterschieben nicht auf.
    if (ref && !Pictures.same(ref, now)) { fresh(); hold = 0; if (just) just.moved = true; say('Karte in den Rahmen halten', 'Kurz ruhig halten.'); }
    // Nach dem Einstecken warten, bis eine andere Karte kommt
    if (hold) { ref ??= now; if (Date.now() - hold < 6000) { busy = false; return; } hold = 0; }
    // In der Bewegung ist nichts lesbar: kurz warten, bis das Bild ruhig ist
    if (last && !Pictures.still(last, now) && ++shaky < 8) { busy = false; return; }
    shaky = 0;
  }
  ref ??= now; seen = now; began ||= Date.now();
  const mine = ref, alive = () => { const v = grab(); return running && ref === mine && (!v || Pictures.same(mine, Pictures.inner(v.c))); };
  let r; try { r = await Recog.scan(view.c, view.frame, { log, turn: frames, all: final, alive: final ? undefined : alive }); if (final && !r.sure) { frames++; view = grab(); r = await Recog.scan(view.c, view.frame, { log, turn: 1, all: true }); } } catch (e) { busy = false; return say('Das hat nicht geklappt', 'Versuch es noch einmal.', true); }
  if (!r) { busy = false; return; }
  r.ms = Date.now() - began;
  r = await judge(r, view.c, wrong);
  const card = r.card; busy = false; frames++;
  if (!final && !running) return;
  if (r.sure) { shot = card; running = false; navigator.vibrate?.(30); return result(r); }
  // Nicht eindeutig: Bilder der möglichen Karten mit dem Foto vergleichen
  if (r.pool?.length && (final || (r.name ? frames % 2 === 1 : frames >= 4))) {
    busy = true; say('Vergleiche die Bilder', '');
    ranked = (ranked + 1) % Math.max(1, Math.ceil(r.pool.length / 30)); const out = await decide(r, view.c, final, frames, ranked);
    busy = false; if (!final && !running) return;
    if (out) { shot = out.img; running = false; navigator.vibrate?.(30); return result(out.r); }
    if (!final) say('Karte in den Rahmen halten', 'Löst von selbst aus, sobald sie lesbar ist.');
  }
  // Nummer mehrfach gelesen, aber keine passende Karte: Sie fehlt im Verzeichnis
  if (r.no && !r.list.length && !r.name && (final || ++missing >= 2)) { shot = card; const no = r.no; fresh(); ref = seen; hold = Date.now(); return say('Karte fehlt im Verzeichnis', `Nummer ${no} kenne ich noch nicht. Such sie über den Namen.`, true); }
  if (final) { shot = card; return say('Nummer nicht lesbar', 'Näher ran, Spiegelung vermeiden oder die Karte suchen.', true); }
  if (frames >= 9 || !r.list.length && ++empty >= 4) { fresh(); say('Noch nichts erkannt', 'Näher ran, bis die Nummer unten scharf ist. Spiegelung vermeiden.', true); }
}
async function judge(r, c, wrong) {
  // Nur Nummer und KP gelesen: Das Bild muss auch passen, sonst ist es eine andere Karte mit derselben Nummer
  if (r.list[0]?.same <= 0 && (r.sure || r.exact.length)) {
    const views = r.quads().slice(0, 6).map((q) => [q, Edges.flat(c, q, 126)]), open = (r.sure ? [r.list[0]] : r.exact).filter((e) => !wrong.has(e.key)).slice(0, 12);
    let l = open.length ? await Pictures.rank(open, views.map((v) => v[1])).catch(() => []) : [];
    for (const e of l) if (e.s !== null && e.s < OTHER) wrong.add(e.key);
    l = l.filter((e) => !wrong.has(e.key)); const [x, y] = l, take = (e) => { r = { ...r, sure: true, list: [e, ...r.list.filter((o) => o.key !== e.key && !wrong.has(o.key))].slice(0, 3), card: e.s ? Edges.flat(c, views[e.view][0], r.w) : r.card }; };
    if (r.sure) { if (!x) r.sure = false; }
    else if (x?.s >= .46 && x.s - Math.max(0, y?.s ?? 0) >= .1) take(x);
    else if (l.length === 1 && x.s === null && x.life > 0) take(x); // alle anderen mit dieser Nummer sind am Bild ausgeschieden
    if (wrong.size) { r.list = r.list.filter((e) => !wrong.has(e.key)); r.pool = r.pool.filter((e) => !wrong.has(e.key)); }
  }
  return r;
}
// Nicht eindeutig gelesen: mögliche Karten am Bild vergleichen. Ergebnis null heißt: weiter lesen.
async function decide(r, c, final, frames, part) {
  let list = [], quads = []; try { quads = r.quads(); r.pool = final ? r.pool : [...r.pool.slice(part * 30), ...r.pool.slice(0, part * 30)].slice(0, 30); list = await Pictures.rank(r.pool, quads.map((q) => Edges.flat(c, q, 126))); } catch {}
      const [x, y] = list, gap = x?.s - Math.max(0, y?.s ?? 0), clear = x?.s >= .55 && gap >= .1 || x?.s >= .46 && gap >= .2;
  const cut = (e) => Edges.flat(c, quads[e.view], r.w), blind = r.pool.filter((e) => list.find((l) => l.key === e.key)?.s == null);
  const stop = (out, img) => ({ r: { ...r, ...out }, img: img ?? r.card });
  // Dasselbe Bild gibt es auch als Promo ohne Datenbankbild: ohne gelesene Nummer nachfragen
  const twins = clear && !x.votes ? blind.filter((e) => e.set.serie === x.set.serie && e.same > 0 && (e.card[3] === x.card[3])) : [];
  if (twins.length) { if (final || frames >= 3) return stop({ list: [x, ...twins].slice(0, 6) }, cut(x)); }
  else if (clear) return stop({ sure: true, list: list.slice(0, 3) }, cut(x));
  else if (x?.s >= .4 && (x.life >= 0 || x.s >= .55)) { if (final || frames >= 3) return stop({ list: [...list.filter((e) => e.s >= .3).slice(0, blind.length ? 1 : 3), ...blind].slice(0, 6) }, cut(x)); }
  // Passt kein Bild, bleiben beim Namen nur Karten ohne Datenbankbild. Ohne Namen sind die Vorschläge dann falsch.
  else {
    const left = r.name || blind.length === list.length ? blind : [];
    if (left.length && (final || frames >= (r.name ? 4 : 6))) return stop({ list: left.slice(0, 6) });
    if (final && r.name) return stop({ list: list.slice(0, 3) });
  }
  return null;
}
const OTHER = .22; // so wenig ähnlich ist nur eine andere Karte
let round = 0;
async function loop() { const mine = ++round; while (running && mine === round) { if (!busy) await step(false); await new Promise((r) => setTimeout(r, 60)); } }
function resume() {
  turn++;
  for (const id of ['sheet', 'search']) $(id).hidden = true;
  if (!scanning || !ready) return;
  fresh();
  if (photo) return say('Foto in den Rahmen schieben', 'Mit dem Finger verschieben, dann auf den Auslöser.');
  if (track?.readyState !== 'live') return;
  say('Karte in den Rahmen halten', 'Löst von selbst aus, sobald sie lesbar ist.');
  if (!running) { running = true; loop(); }
}
$('shoot').onclick = async () => {
  if (!ready) return;
  running = false; say('Prüfe die Karte', '');
  while (busy) await new Promise((r) => setTimeout(r, 50));
  if (photo) fresh();
  await step(true);
  if ($('sheet').hidden && !photo && track) { await new Promise((r) => setTimeout(r, 2500)); if ($('sheet').hidden && $('search').hidden && !running) resume(); }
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
  $('photo').hidden = false; $('video').hidden = true; $('zoomer').hidden = false; $('whole').hidden = true; $('zoom').max = 700; $('zoom').value = 100; $('lamp').hidden = true; place(); resume();
};
const place = () => { $('photo').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; };
$('zoom').oninput = () => { const f = $('frame').getBoundingClientRect(), cx = f.left + f.width / 2, cy = f.top + f.height / 2, s = view.base * $('zoom').value / 100; view.x = cx - (cx - view.x) * s / view.s; view.y = cy - (cy - view.y) * s / view.s; view.s = s; place(); };
let drag; $('stage').onpointerdown = (e) => { if (photo) { drag = [e.clientX - view.x, e.clientY - view.y]; $('stage').setPointerCapture(e.pointerId); } };
$('stage').onpointermove = (e) => { if (drag) { view.x = e.clientX - drag[0]; view.y = e.clientY - drag[1]; place(); } };
$('stage').onpointerup = $('stage').onpointercancel = () => { drag = null; };
function live() { photo = null; $('photo').hidden = true; $('video').hidden = false; $('zoomer').hidden = true; $('whole').hidden = false; if (track) $('lamp').hidden = !track.getCapabilities?.().torch; }

// ---------- Einstecken ----------
$('target').onchange = async () => {
  const v = $('target').value;
  if (v === '+') { const b = await newBinder(); if (b) Store.set.target = b.id; } else Store.set.target = v;
  Store.save(); targets();
};
function targets() { $('target').innerHTML = binders(Store.set.target, [['-', 'Nur Preis ansehen']]); }

const small = (c) => { const k = document.createElement('canvas'); k.width = 480; k.height = Math.round(480 * 88 / 63); k.getContext('2d').drawImage(c, 0, 0, k.width, k.height); return k.toDataURL('image/jpeg', .82); };
const entry = (e) => ({ key: e.key, no: e.no, set: e.set, card: e.card });
// Karte speichern. Preis und Bild kommen nach, das eigene Foto bleibt nur, wenn es kein anderes Bild gibt.
async function insert(e, { binder, lang, variant, photo, pic, slot }) {
  const c = Store.addCard({ key: e.key, e: entry(e), binder, lang, variant: variant ?? Store.data.prices[e.key]?.lines[0]?.v ?? 'normal', pic: pic?.url ?? '', ...(slot >= 0 ? { slot } : {}) });
  if (!pic && photo) await Store.photo.put(c.id, small(photo)).catch(() => {});
  const d = await details(e);
  if (!variant && d) c.variant = lines(d)[0]?.v ?? c.variant;
  if (!c.pic) { const p = d === undefined ? null : await picture(e, d, photo); if (p) { c.pic = p.url; Store.photo.del(c.id); } }
  Store.save(); View.redraw(); return c;
}
function note(e, how, r) {
  Store.data.log.push({ n: title(e), s: sub(e), l: Store.set.lang[e.set.kind], r: how, ms: r?.ms, read: r?.log ? [[...new Set(r.log.names)].slice(0, 2), [...new Set(r.log.nums)].slice(0, 6), [...new Set(r.log.codes)].slice(0, 4)].map((x) => x.join(' ')).join(' | ') : '' });
  Store.data.log = Store.data.log.slice(-300); Store.save();
}
function added(c, wait) {
  const first = Dex.news(c).map((n) => `<span class="new">Neu im Pokédex: Nr. ${Dex.no(n)} ${esc(Dex.name(n))}</span>`).join('') + (Mine.wished(c.key) ? '<span class="new">War auf deiner Wunschliste</span>' : '');
  const wish = Mine.wished(c.key); if (wish) Mine.wish(c.e, false);
  const paint = () => { const w = worth(c); return `<p><b>${esc(title(c.e))}</b><span>${c.lang} · ${VARIANTS[c.variant]}${w != null ? ' · ' + eur(w) : ''}</span><span>In „${esc(Store.binder(c.binder)?.name)}“</span>${first}</p>`; };
  const acts = [['Ändern', () => { running = false; View.detail(c, next); }], ['Rückgängig', () => { Store.remove(c); Store.photo.del(c.id); if (wish) Mine.wish(wish.e, true, wish.pic); just = null; }]];
  const t = turn; toast(paint(), acts, 12000);
  wait?.then(() => { if (!$('toast').hidden && $('toast').textContent.includes(title(c.e)) && Store.card(c.id)) toast(paint(), acts, 9000); });
}
// Weiter scannen, aber dieselbe Karte nicht sofort noch einmal lesen
function next() { hold = Date.now(); const was = seen; resume(); ref = was; if (running) say('Fertig, nächste Karte', ''); }
// Fertig: Haken auf der Karte, dann fliegt sie nach oben in den gewählten Binder
let doneTimer;
function celebrate(photo) {
  const d = $('done'), fly = d.firstElementChild, f = $('frame').getBoundingClientRect(), p = document.querySelector('.pick').getBoundingClientRect();
  clearTimeout(doneTimer); d.hidden = true; fly.textContent = '';
  if (photo) { const c = document.createElement('canvas'); c.width = 380; c.height = Math.round(380 * 88 / 63); c.getContext('2d').drawImage(photo, 0, 0, c.width, c.height); fly.append(c); }
  Object.assign(d.style, { left: f.left + 'px', top: f.top + 'px', width: f.width + 'px', height: f.height + 'px' });
  d.style.setProperty('--dx', p.left + p.width / 2 - f.left - f.width / 2 + 'px'); d.style.setProperty('--dy', p.top + p.height / 2 - f.top - f.height / 2 + 'px');
  void d.offsetWidth; d.hidden = false; $('frame').classList.add('good');
  const pill = document.querySelector('.pick'); pill.classList.remove('got'); void pill.offsetWidth; pill.classList.add('got');
  doneTimer = setTimeout(() => { d.hidden = true; fly.textContent = ''; $('frame').classList.remove('good'); pill.classList.remove('got'); }, 1250);
}
function quick(e, r) {
  if (just?.key === e.key) {
    if (just.moved) toast(`<p><b>${esc(title(e))}</b><span>Ist schon eingesteckt.</span></p>`, [['Noch eine einstecken', () => { just = null; quick(e, r); }]], 6000);
    if (just) { just.moved = false; return next(); }
  }
  just = { key: e.key, moved: false }; const n = Store.data.cards.length;
  const wait = insert(e, { binder: Store.set.target, lang: Store.set.lang[e.set.kind], photo: shot });
  added(Store.data.cards[n], wait); note(e, 'sofort', r); next(); celebrate(shot);
}

// ---------- Ergebnis ----------
let pending = null, turn = 0;
function show(html) { $('sheet').innerHTML = html; $('sheet').hidden = false; $('sheet').scrollTop = 0; $('sheet').querySelector('[data-shot]')?.append(shot ?? ''); }
function result(r) {
  if (r.sure && Store.set.quick && Store.binder(Store.set.target) && !photo) return quick(r.list[0], r);
  if (r.sure && !photo && just?.key === r.list[0].key && !just.moved) return next();
  $('toast').hidden = true;
  return r.sure ? card(r.list[0], 'sofort', r) : r.list.length === 1 ? card(r.list[0], 'auswahl', r, 'Ist es diese?') : choose(r);
}
function choose(r) {
  turn++;
  show(`<div class="top"><h2>Welche ist es?</h2><button class="x" data-back aria-label="Weiter scannen">${icon('x')}</button></div>
    <div class="pair"><div class="pic" data-shot></div><p>${r.missed ? 'Vielleicht eine davon?' : 'Nicht ganz sicher.'}<br>Tippe auf die richtige Karte.</p></div>
    <div class="three">${r.list.map((e, i) => `<button data-i="${i}"><span class="pic" id="o${i}">${text(e)}</span><b>${esc(title(e))}</b>${esc(sub(e))}</button>`).join('')}</div>
    <button class="btn wide" data-none>Keine davon</button>`);
  r.list.forEach(async (e, i) => { const p = await picture(e, await details(e)); if (p && $('o' + i)) $('o' + i).innerHTML = text(e) + img(p.url, 'low'); });
  $('sheet').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.i) card(r.list[b.dataset.i], 'auswahl', r);
    else if ('none' in b.dataset) { pending = r; openSearch(); } else if ('back' in b.dataset) next();
  };
  $('sheet').onchange = null;
}
async function card(e, how, r, head) {
  const k = e.set.kind, now = ++turn, mine = shot, set = Store.set;
  let d, pic, loaded = false, lang = set.lang[k], variant = null, into = Store.binder(set.target) ? set.target : Store.data.binders[0].id;
  const draw = () => {
    const own = loaded ? lines(d) : Store.data.prices[e.key]?.lines ?? []; if (!own.some((l) => l.v === variant)) variant = own[0]?.v ?? null;
    show(`<div class="top"><h2>${head ?? (how === 'sofort' ? 'Erkannt' : how === 'nachgeschlagen' ? 'Karte' : 'Ausgewählt')}</h2><button class="x" data-back aria-label="Nicht einstecken, weiter scannen">${icon('x')}</button></div>
      ${pic !== null || !shot
        ? `<div class="pair">${shot ? '<div><div class="pic" data-shot></div><p class="cap">Dein Bild</p></div>' : ''}<div><div class="pic">${text(e)}${pic ? img(pic.url, 'high') : ''}</div><p class="cap">${pic ? pic.cap : pic === null ? 'Kein Bild vorhanden' : 'Vergleichsbild'}</p></div></div>`
        : '<div class="solo"><div class="pic" data-shot></div><p class="cap">Dein Bild</p></div>'}
      <div class="name"><span><b>${esc(title(e))}</b><small>${esc(sub(e))} · ${esc(e.set.name)}</small></span></div>
      <div class="seg" role="group" aria-label="Sprache">${LANGS[k].map(([c, n]) => `<button data-lang="${c}" aria-label="${n}" aria-pressed="${lang === c}">${c}</button>`).join('')}</div>
      <div class="price" role="group" aria-label="Variante und Preis">${own.length ? own.map((l) => `<button data-v="${l.v}" aria-pressed="${l.v === variant}"><span class="kind">${VARIANTS[l.v]}</span><span>Ab<strong>${l.low ? eur(l.low) : '–'}</strong></span><span>${l.cap}<strong>${l.mid ? eur(l.mid) : '–'}</strong></span></button>`).join('') : `<p>${!loaded ? 'Preis wird geladen …' : d === undefined ? 'Preis gerade nicht abrufbar. Prüf die Verbindung.' : 'Für diese Karte gibt es keinen Preis.'}</p>`}</div>
      <p class="note">${k === 'a' && lang !== 'JP' ? 'Der Preis gilt für die japanische Ausgabe. ' : ''}Richtwert von Cardmarket, über alle Zustände.</p>
      <div class="links">${links(e, lang, d)}</div>
      <div class="dock"><label>In Binder<select data-into>${binders(into)}</select></label><button class="btn main" data-put>Einstecken</button></div>
      ${r ? '<button class="btn wide" data-wrong>Falsche Karte</button>' : ''}`);
  };
  const again = () => { if (!$('sheet').hidden && now === turn) { const y = $('sheet').scrollTop; draw(); $('sheet').scrollTop = y; } };
  draw();
  $('sheet').onchange = async (ev) => { if (!('into' in ev.target.dataset)) return; const v = ev.target.value; into = v === '+' ? (await newBinder())?.id ?? into : v; again(); };
  $('sheet').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.lang) { lang = set.lang[k] = b.dataset.lang; Store.save(); again(); }
    else if (b.dataset.v) { variant = b.dataset.v; again(); }
    else if ('put' in b.dataset) { const n = Store.data.cards.length, wait = insert(e, { binder: into, lang, variant, photo: mine, pic }); just = { key: e.key, moved: false }; added(Store.data.cards[n], wait); note(e, how, r); next(); celebrate(mine); }
    else if ('wrong' in b.dataset) { const rest = r?.list.filter((x) => x.key !== e.key) ?? []; if (how === 'sofort' && rest.length) choose({ ...r, list: rest, missed: e.key }); else { pending = r; openSearch(); } }
    else if ('back' in b.dataset) { if (how === 'sofort') note(e, how, r); just = { key: e.key, moved: false }; next(); }
  };
  d = await details(e); loaded = true; if (d?.image) pic = await picture(e, d); again();
  if (pic === undefined) { pic = await picture(e, d, mine); again(); }
}

// ---------- Suche ----------
function openSearch() { turn++; running = false; $('sheet').hidden = true; $('toast').hidden = true; $('search').hidden = false; $('q').value = ''; $('hits').innerHTML = ''; $('q').focus(); }
$('find').onclick = () => { if (ready) { if (photo) live(); pending = null; shot = null; openSearch(); } };
let hits = [];
$('q').oninput = () => { hits = Recog.search($('q').value); $('hits').innerHTML = hits.map((e, i) => `<button class="row" data-i="${i}"><span>${esc(title(e))}<small>${esc(e.set.name)}</small></span><span>${esc(sub(e))}</span></button>`).join('') || ($('q').value.trim().length > 1 ? '<p class="note">Keine Karte gefunden.</p>' : ''); };
$('hits').onclick = (ev) => { const b = ev.target.closest('button'); if (!b) return; const e = hits[b.dataset.i]; $('search').hidden = true; card(e, pending ? 'gesucht' : 'nachgeschlagen', pending); };
$('search').querySelector('[data-close]').onclick = resume;

// ---------- Scanner öffnen und schließen ----------
const engine = () => (loading ??= Recog.init((t) => { if (scanning) say('Scanner lädt', t + ' …'); }).then(() => { ready = true; $('shoot').disabled = false; }).catch((e) => { loading = null; throw e; }));
$('whole').onclick = () => Page.open();
async function openScan() {
  scanning = true; View.show('scan'); targets(); just = null; hold = 0; if (photo) live();
  const cam = camera();
  if (!ready) {
    say('Scanner lädt', 'Beim ersten Mal dauert es etwas.');
    try { await engine(); } catch { return say('Scanner konnte nicht laden', 'Prüf die Verbindung und öffne den Scanner noch einmal.', true); }
  }
  if (!await cam && scanning && !photo) return say('Kein Zugriff auf die Kamera', 'Erlaube die Kamera und öffne den Scanner noch einmal, oder nimm unten rechts ein Foto.', true);
  if (scanning) resume();
}
let sleep;
function closeScan() {
  scanning = running = false; turn++; $('done').hidden = true; for (const id of ['sheet', 'search', 'toast']) $(id).hidden = true;
  if (track) { track.enabled = false; clearTimeout(sleep); sleep = setTimeout(() => { if (!scanning) { track.stop(); track = null; } }, 60000); }
  const b = Store.binder(Store.set.target); if (just && b) View.binder(b.id); else View.shelf();
}
$('exit').onclick = closeScan;
$('nav').onclick = (ev) => { const go = ev.target.closest('[data-go]')?.dataset.go; if (!go) return; $('toast').hidden = true; if (go === 'scan') { const o = View.open; if (o && Store.set.target !== '-') Store.set.target = o; openScan(); } else View[go](); };
document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (scanning && ready && $('sheet').hidden && $('search').hidden && $('over').hidden) camera().then((ok) => { if (ok || photo) resume(); }); });

// Sichtbare Höhe und der Streifen, den iOS am unteren Rand manchmal auslässt
function measure() {
  const alone = navigator.standalone || matchMedia('(display-mode: standalone)').matches, gap = alone && innerHeight > innerWidth ? screen.height - innerHeight : 0;
  document.documentElement.style.setProperty('--h', innerHeight + 'px');
  document.documentElement.style.setProperty('--gap', (gap > 0 && gap < 110 ? gap : 0) + 'px');
}
addEventListener('resize', measure); addEventListener('pageshow', () => { measure(); setTimeout(measure, 400); }); measure();

(async () => {
  try { await Store.load(); } catch { document.body.innerHTML = '<p style="padding:80px 24px">Dein Browser erlaubt hier keinen Speicher. Öffne die Seite außerhalb des privaten Modus.</p>'; return; }
  Store.onError(() => toast('<p><b>Nicht gespeichert.</b> Der Speicher ist voll oder gesperrt.</p>'));
  fresh = ((f) => () => { if (typeof Recog !== 'undefined') f(); })(fresh);
  View.shelf(); View.refresh();
})();
