// Meine Karten: alle Karten mit Suche und Doppelten, Fortschritt je Set, Wunschliste
const Mine = (() => {
  let set = null, q = '', timer; // set: gerade geöffnetes Set, z. B. "wxy6"
  const el = () => $('mine'), S = () => Store.set;
  const norm = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const wished = (key) => Store.data.wish.find((w) => w.key === key);
  function wish(e, on, pic) {
    Store.data.wish = Store.data.wish.filter((w) => w.key !== e.key);
    if (on) Store.data.wish.push({ key: e.key, e: { key: e.key, no: e.no, set: e.set, card: e.card }, added: Date.now(), pic: pic || '' });
    Store.save();
  }
  const heart = (on, s = 20) => icon('heart', s).replace('fill="none"', on ? 'fill="currentColor"' : 'fill="none"');
  const seg = (name, list, now) => `<div class="seg" role="group">${list.map(([v, t]) => `<button data-${name}="${v}" aria-pressed="${v === now}">${t}</button>`).join('')}</div>`;
  const order = (a, b) => a.no.localeCompare(b.no, 'de', { numeric: true });

  // ---------- Karten ----------
  // Gleiche Karte in derselben Sprache zählt als doppelt
  function groups() {
    const map = new Map(); for (const c of Store.data.cards) { const k = c.key + c.lang; map.has(k) ? map.get(k).push(c) : map.set(k, [c]); }
    return [...map.values()];
  }
  const SORT = { neu: (a, b) => Math.max(...b.map((c) => c.added)) - Math.max(...a.map((c) => c.added)), wert: (a, b) => (worth(b[0]) ?? -1) - (worth(a[0]) ?? -1), name: (a, b) => title(a[0].e).localeCompare(title(b[0].e), 'de'), set: (a, b) => sub(a[0].e).localeCompare(sub(b[0].e), 'de', { numeric: true }) };
  function cards() {
    const words = norm(q).split(/\s+/).filter(Boolean), all = groups();
    let list = all.filter((g) => { const e = g[0].e, t = norm([title(e), e.card[0], sub(e), e.set.name, g[0].lang, LANGS[e.set.kind].find((l) => l[0] === g[0].lang)?.[1]].join(' ')); return words.every((w) => t.includes(w)); });
    if (S().twice) list = list.filter((g) => g.length > 1);
    list.sort(SORT[S().mineSort] ?? SORT.neu);
    return list.length ? `<div class="dex">${list.map((g) => { const c = g[0], w = worth(c); return `<button data-g="${esc(c.key + c.lang)}" aria-label="${esc(`${title(c.e)}, ${sub(c.e)}, ${c.lang}, ${g.length} Mal`)}">${View.face(c)}${g.length > 1 ? `<i class="count">${g.length}</i>` : ''}<b>${esc(title(c.e))}</b><small>${c.lang}${w != null ? ' · ' + eur(w) : ''}</small></button>`; }).join('')}</div>`
      : `<p class="empty-note" style="margin-top:28px">${!all.length ? 'Noch keine Karte. Scanne deine erste.' : S().twice && !words.length ? 'Du hast keine Karte doppelt.' : 'Keine Karte gefunden.'}</p>`;
  }
  function pageCards() {
    return `<input class="field" data-q type="search" value="${esc(q)}" placeholder="Name, Nummer, Set oder Sprache" autocomplete="off" aria-label="Meine Karten durchsuchen">
      <div class="tools"><button data-twice role="switch" aria-checked="${!!S().twice}">Nur doppelte<i class="switch"></i></button><label class="sort">Sortieren${icon('down', 17)}<select aria-label="Sortieren">${options([['neu', 'Neueste zuerst'], ['wert', 'Nach Wert'], ['name', 'Nach Name'], ['set', 'Nach Set und Nummer']], S().mineSort ?? 'neu')}</select></label></div><div id="found">${cards()}</div>`;
  }
  function copies(g) {
    View.sheet(`<div class="top"><h2>${esc(title(g[0].e))}</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div><p class="note">${esc(sub(g[0].e))} · ${g[0].lang} · ${g.length} Mal vorhanden</p>
      ${g.map((c) => { const w = worth(c); return `<button class="row" data-c="${c.id}"><span>${esc(Store.binder(c.binder)?.name)}<small>Seite ${Math.floor(c.slot / 9) + 1}, Fach ${c.slot % 9 + 1} · ${VARIANTS[c.variant] ?? esc(c.variant)}${c.cond ? ' · ' + esc(c.cond) : ''}</small></span><span>${w != null ? eur(w) : '–'}</span></button>`; }).join('')}`, (b) => {
      if ('x' in b.dataset) { View.close(); show(true); }
      else if (b.dataset.c) View.detail(Store.card(b.dataset.c), () => show(true));
    });
    $('over').scrollTop = 0;
  }

  // ---------- Sets ----------
  const load = () => Recog.data().then(() => true, () => false);
  function progress() {
    const map = new Map();
    for (const c of Store.data.cards) { const k = c.e.set.kind + c.e.set.id; if (!map.has(k)) map.set(k, { k, set: c.e.set, own: new Map(), t: 0 }); const s = map.get(k); s.own.set(c.key, [...(s.own.get(c.key) ?? []), c]); s.t = Math.max(s.t, c.added); }
    for (const s of map.values()) { s.list = Recog.cards(s.k); s.size = Math.max(s.list.length, s.own.size); }
    return map;
  }
  const meter = (a, b) => `<div class="meter" aria-hidden="true"><i style="width:${b ? a / b * 100 : 0}%"></i></div>`;
  function pageSets() {
    const list = [...progress().values()].sort((a, b) => b.own.size / b.size - a.own.size / a.size || b.t - a.t);
    return list.length ? `<div class="sets">${list.map((s) => `<button data-s="${esc(s.k)}"><span><b>${esc(s.set.name)}</b><b>${s.own.size} von ${s.size}</b></span><small>${esc(s.set.code || s.set.id)} · ${s.set.kind === 'a' ? 'Asiatisch' : 'Deutsch / Englisch'}</small>${meter(s.own.size, s.size)}</button>`).join('')}</div>` : '<p class="empty-note" style="margin-top:28px">Sobald du Karten hast, siehst du hier, wie weit deine Sets sind.</p>';
  }
  function pageSet() {
    const s = progress().get(set); if (!s) { set = null; return show(); }
    const how = S().setShow ?? 'all', known = new Set(s.list.map((e) => e.key)), all = [...s.list, ...[...s.own.values()].map((l) => l[0].e).filter((e) => !known.has(e.key))].sort(order);
    const list = all.filter((e) => how === 'all' || (how === 'mine') === s.own.has(e.key));
    el().innerHTML = `<div class="top"><button class="round-up" data-back aria-label="Zurück zu den Sets">${icon('back')}</button><div class="mid"><h1><b>${esc(s.set.name)}</b></h1><p>${esc(s.set.code || s.set.id)}</p></div><span style="width:48px"></span></div>
      <div class="sum"><p><b>Gesammelt</b><b>${s.own.size} von ${s.size}</b></p>${meter(s.own.size, s.size)}<small>Alle Karten im Verzeichnis, auch Sonderkarten</small></div>
      ${seg('how', [['all', 'Alle'], ['mine', 'Meine'], ['miss', 'Fehlende']], how)}
      ${list.length ? `<div class="dex">${list.map((e) => { const l = s.own.get(e.key), w = wished(e.key); return `<button data-e="${esc(e.key)}"${l ? '' : ' class="miss"'} aria-label="${esc(`${title(e)}, Nummer ${e.no}, ${l ? 'vorhanden' : 'fehlt'}${w ? ', auf der Wunschliste' : ''}`)}">${l ? View.face(l[0]) : `<span class="pic empty">${esc(e.no)}</span>`}${l?.length > 1 ? `<i class="count">${l.length}</i>` : ''}${w && !l ? `<i class="count love">${heart(true, 14)}</i>` : ''}<b>${esc(title(e))}</b>${l ? `<small>${esc(e.no)}</small>` : ''}</button>`; }).join('')}</div>` : '<p class="empty-note" style="margin-top:28px">Das Set ist komplett!</p>'}`;
  }

  // ---------- Wunschliste ----------
  function pageWish() {
    const list = [...Store.data.wish].sort((a, b) => b.added - a.added), price = (w) => { const p = Store.data.prices[w.key]?.lines[0]; return p ? (S().price === 'low' ? p.low || p.mid : p.mid || p.low) : null; }, sum = list.reduce((s, w) => s + (price(w) ?? 0), 0);
    return `<button class="btn main wide" data-find>Karte suchen</button>${list.length ? `<p class="line">${list.length === 1 ? '1 Wunsch' : list.length + ' Wünsche'}${sum ? ` · zusammen etwa ${eur(sum)}` : ''}</p>
      <div class="dex">${list.map((w) => `<button data-w="${esc(w.key)}">${w.pic ? View.face(w) : `<span class="pic">${text(w.e)}</span>`}<b>${esc(title(w.e))}</b><small>${price(w) != null ? eur(price(w)) : esc(sub(w.e))}</small></button>`).join('')}</div>` : '<p class="empty-note" style="margin-top:28px">Noch nichts gemerkt. Such eine Karte oder tippe in einem Set auf eine fehlende.</p>'}`;
  }
  async function prices() { // Preise und Bilder der Wünsche nachladen
    const old = Store.data.wish.filter((w) => !w.pic && !w.tried || !(Store.data.prices[w.key]?.t > Date.now() - 864e5)); if (!old.length || !navigator.onLine) return; let n = 0;
    await Promise.all(old.map(async (w) => { const d = await details(w.e); if (d === undefined) return; if (!w.pic) { w.pic = (await picture(w.e, d))?.url ?? ''; w.tried = true; } n++; }));
    if (n) { Store.save(); if (!el().hidden && S().mine === 'wish' && !set && $('over').hidden) show(true, true); }
  }
  // Eine Karte ansehen, die man nicht hat
  function look(e, back) {
    let d, pic = wished(e.key)?.pic ?? '';
    const paint = () => {
      const on = wished(e.key), p = Store.data.prices[e.key]?.lines[0];
      View.sheet(`<div class="top"><h2>${esc(title(e))}</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div>
        <div class="big-card"><span class="pic">${text(e)}${pic ? img(pic, 'high') : ''}</span></div><p class="line">${esc(sub(e))} · ${esc(e.set.name)}</p>
        <button class="btn wide${on ? '' : ' main'}" data-wish><span class="with">${heart(!!on)}${on ? 'Von der Wunschliste nehmen' : 'Auf die Wunschliste'}</span></button>
        <div class="price"><div><span>Niedrigster Preis<strong>${p?.low ? eur(p.low) : '–'}</strong></span><span>${p?.cap ?? 'Schnitt 7 Tage'}<strong>${p?.mid ? eur(p.mid) : '–'}</strong></span></div></div><p class="note">Richtwert von Cardmarket, über alle Zustände.</p>
        <div class="links">${links(e, e.set.kind === 'a' ? 'JP' : 'DE', d)}</div>`, (b) => {
        if ('x' in b.dataset) { View.close(); back(); }
        else if ('wish' in b.dataset) { wish(e, !wished(e.key), pic); paint(); }
      }); View.tilt(); look.now = e.key;
    };
    const again = () => { if (!$('over').hidden && look.now === e.key && $('over').querySelector('[data-wish]')) { const y = $('over').scrollTop; paint(); $('over').scrollTop = y; } };
    paint(); $('over').scrollTop = 0;
    details(e).then(async (r) => { d = r; again(); if (!pic) { pic = (await picture(e, d))?.url ?? ''; const w = wished(e.key); if (w && pic) { w.pic = pic; Store.save(); } again(); } });
  }
  // Suche im ganzen Verzeichnis
  async function find(back, start = '', use) { // use: Karte nur auswählen
    let hits = []; look.now = '';
    View.sheet(`<div class="top"><h2>Karte suchen</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div><input class="field" id="wq" type="search" value="${esc(start)}" placeholder="Name oder Nummer, z. B. 164/172" autocomplete="off" aria-label="Name oder Nummer"><div id="whits"></div>`, (b) => {
      if ('x' in b.dataset) { View.close(); back(); }
      else if (b.dataset.i) { const v = $('wq').value; use ? use(hits[b.dataset.i]) : look(hits[b.dataset.i], () => find(back, v)); }
    });
    const run = () => { hits = Recog.search($('wq').value); $('whits').innerHTML = hits.map((e, i) => `<button class="row" data-i="${i}"><span>${esc(title(e))}<small>${esc(e.set.name)}</small></span><span>${wished(e.key) ? `<i class="mark">${heart(true, 15)}</i> ` : ''}${esc(sub(e))}</span></button>`).join('') || ($('wq').value.trim().length > 1 ? '<p class="note">Keine Karte gefunden.</p>' : ''); };
    if (!start) $('wq').focus(); $('whits').innerHTML = '<p class="note">Verzeichnis lädt …</p>';
    const ok = await load(); if (!$('wq')) return; if (!ok) return void ($('whits').innerHTML = '<p class="note">Das Verzeichnis konnte nicht laden. Prüf die Verbindung.</p>');
    $('wq').oninput = run; run();
  }

  // ---------- Seite ----------
  async function show(keep, quiet) {
    View.away('mine'); const y = keep === true ? el().scrollTop : 0, tab = S().mine ?? 'cards';
    if (set) { pageSet(); if (el().hidden) return; }
    else {
      const total = Store.data.cards.reduce((s, c) => s + (worth(c) ?? 0), 0), n = Store.data.cards.length;
      const paint = (html) => { el().innerHTML = `<div class="top"><h1>Meine <b>Karten</b></h1><p class="right">${n === 1 ? '1 Karte' : n + ' Karten'}<b>${eur(total)}</b></p></div>${seg('tab', [['cards', 'Karten'], ['sets', 'Sets'], ['wish', 'Wunschliste']], tab)}<div class="body">${html}</div>`; };
      if (tab === 'sets') {
        if (!Recog.cards('')) { paint('<p class="empty-note" style="margin-top:28px">Verzeichnis lädt …</p>'); const ok = await load(); if (el().hidden || set || (S().mine ?? 'cards') !== 'sets') return; if (!ok) return paint('<p class="empty-note" style="margin-top:28px">Das Verzeichnis konnte nicht laden. Prüf die Verbindung.</p>'); }
        paint(pageSets());
      } else { paint(tab === 'wish' ? pageWish() : pageCards()); if (tab === 'wish' && !quiet) prices(); }
    }
    el().scrollTop = y; View.fill(el());
  }
  const again = () => show(true);
  $('mine').onclick = (ev) => {
    const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.tab) { S().mine = d.tab; Store.save(); show(); }
    else if (d.how) { S().setShow = d.how; Store.save(); show(true); }
    else if ('twice' in d) { S().twice = !S().twice; Store.save(); show(true); }
    else if (d.g) { const g = groups().find((x) => x[0].key + x[0].lang === d.g); if (g) g.length > 1 ? copies(g) : View.detail(g[0], again); }
    else if (d.s) { set = d.s; show(); }
    else if ('back' in d) { set = null; show(); }
    else if (d.e) { const own = Store.data.cards.filter((c) => c.key === d.e); own.length > 1 ? copies(own) : own.length ? View.detail(own[0], again) : look(Recog.cards(set).find((e) => e.key === d.e), again); }
    else if (d.w) look(wished(d.w).e, again);
    else if ('find' in d) find(again);
  };
  $('mine').oninput = (ev) => { if ('q' in ev.target.dataset) { q = ev.target.value; clearTimeout(timer); timer = setTimeout(() => { if ($('found')) { $('found').innerHTML = cards(); View.fill($('found')); } }, 120); } };
  $('mine').onchange = (ev) => { if (ev.target.tagName === 'SELECT') { S().mineSort = ev.target.value; Store.save(); show(true); } };
  return { show, home: () => { set = null; q = ''; show(); }, wish, wished, find };
})();
View.mine = Mine.home;
