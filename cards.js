// Gemeinsame Helfer: Preise, Bilder, Links und Namen einer Karte
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const eur = (n) => n.toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const LANGS = { w: [['DE', 'Deutsch'], ['EN', 'Englisch']], a: [['JP', 'Japanisch'], ['CN', 'Chinesisch'], ['KR', 'Koreanisch']] };
const VARIANTS = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse' };
const title = (e) => (e.set.kind === 'a' && e.card[4] ? e.card[4] : e.card[0]);
const sub = (e) => `${e.set.code || e.set.id} ${e.no}` + (e.set.total && /^\d+$/.test(e.no) ? '/' + String(e.set.total).padStart(3, '0') : '');
const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[&.,!?:()]/g, '').trim().replace(/\s+/g, '-');
const ICON = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>', back: '<path d="M15 6l-6 6 6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', down: '<path d="M6 9l6 6 6-6"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.300a4.300 4.300 0 0 1 7.500 2.500C19.500 15.400 12 20 12 20z"/>',
  scan: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><rect x="8.500" y="7" width="7" height="10" rx="1.200"/>',
};
const icon = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

const cache = {};
function details(e) {
  const id = e.set.id + '-' + e.no, get = (l) => fetch(`https://api.tcgdex.net/v2/${l}/cards/${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject()));
  return cache[e.key] ??= get(e.set.kind === 'w' ? 'de' : 'ja').then((d) => d ?? get(e.set.kind === 'w' ? 'en' : 'zh-tw'))
    .then((d) => { const l = lines(d); if (l.length) { Store.data.prices[e.key] = { t: Date.now(), lines: l }; Store.save(); } return d; })
    .catch(() => { delete cache[e.key]; return undefined; });
}
// Preiszeilen je Variante, immer in Euro
function lines(d) {
  const p = d?.pricing?.cardmarket, out = []; if (!p || p.unit && p.unit !== 'EUR') return out;
  const add = (h, v) => { const low = p['low' + h] || 0, week = p['avg7' + h] || 0, month = p['avg30' + h] || 0, mid = week || month || p['avg' + h] || 0; if (low || mid) out.push({ v, low, mid, cap: week || !mid ? 'Schnitt 7 Tage' : month ? 'Schnitt 30 Tage' : 'Schnitt' }); };
  const v = d.variants ?? {};
  add('', !v.normal && v.holo ? 'holo' : 'normal');
  if (p['low-holo'] || p['avg7-holo']) add('-holo', v.reverse || out[0]?.v === 'holo' ? 'reverse' : 'holo');
  return out;
}
const priceOf = (key, variant) => { const l = Store.data.prices[key]?.lines ?? []; return l.find((x) => x.v === variant) ?? null; };
const worth = (c) => { const p = priceOf(c.key, c.variant); return p ? (Store.set.price === 'low' ? p.low || p.mid : p.mid || p.low) : null; };

const found = {};
function picture(e, d, photo) {
  if (d?.image) return Promise.resolve({ url: d.image, cap: 'Aus der Datenbank' });
  const id = e.key + (photo ? '+' : '');
  return found[id] ??= Pictures.find(e, photo).then((o) => o && { url: o.url, cap: o.cap }).catch(() => { delete found[id]; return null; });
}
const img = (url, size) => `<img src="${esc(url)}/${size}.webp" alt="" loading="lazy" draggable="false" onerror="this.remove()">`;
const text = (e) => `<span class="txt">${esc(title(e))}<small>${esc(sub(e))}</small></span>`;
function links(e, l, d) {
  const id = d?.pricing?.cardmarket?.idProduct || e.card[1], n = { DE: 3, EN: 1, JP: 7 }[l];
  const cm = id ? `https://www.cardmarket.com/de/Pokemon/Products?idProduct=${id}${n ? '&language=' + n : ''}` : `https://www.cardmarket.com/de/Pokemon/Products/Search?searchString=${encodeURIComponent(e.set.kind === 'a' && e.card[4] || e.card[0])}`;
  return `<a href="${cm}" target="_blank" rel="noopener">Cardmarket</a>` + (e.set.kind === 'w' && e.set.web ? `<a href="https://www.tcgdex.net/database/${esc(e.set.web)}/${encodeURIComponent(e.no)}-${encodeURIComponent(slug(e.card[4] || e.card[0]))}" target="_blank" rel="noopener">TCGdex</a>` : '');
}
const options = (list, now) => list.map(([v, t]) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(t)}</option>`).join('');
const binders = (now, extra = []) => options([...Store.data.binders.map((b) => [b.id, b.name]), ...extra, ['+', 'Neuer Binder …']], now);

// Kurze Meldung unten, mit bis zu zwei Knöpfen
let toastTimer;
function toast(html, acts = [], ms = 7000) {
  clearTimeout(toastTimer); const t = $('toast');
  t.innerHTML = html + (acts.length ? `<div>${acts.map((a, i) => `<button data-i="${i}">${esc(a[0])}</button>`).join('')}</div>` : ''); t.hidden = false;
  t.onclick = (ev) => { const b = ev.target.closest('button'); if (b) { t.hidden = true; acts[b.dataset.i][1](); } };
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
// Kleines Fenster für Namen und Rückfragen
function ask({ title: head, value, ok, danger, note: hint }) {
  return new Promise((done) => {
    const d = $('dialog'); d.innerHTML = `<form method="dialog"><h2>${esc(head)}</h2>${hint ? `<p>${esc(hint)}</p>` : ''}${value !== undefined ? `<input id="answer" value="${esc(value)}" maxlength="40" autocomplete="off" aria-label="${esc(head)}">` : ''}<div class="acts"><button type="button" class="btn" data-no>Abbrechen</button><button class="btn main${danger ? ' danger' : ''}">${esc(ok)}</button></div></form>`;
    d.querySelector('[data-no]').onclick = () => d.close('no');
    d.onclose = () => { const v = value !== undefined ? $('answer').value.trim() : true; done(d.returnValue === 'no' || d.returnValue === '' && !d.sent ? null : v || null); };
    d.returnValue = ''; d.sent = false; d.querySelector('form').onsubmit = () => { d.sent = true; };
    d.showModal(); if (value !== undefined) $('answer').select();
  });
}
async function newBinder() { const n = await ask({ title: 'Neuer Binder', value: '', ok: 'Anlegen' }); return n ? Store.addBinder(n) : null; }
