// Regal, offener Binder mit Ziehen und Ablegen, Kartendetails, Einstellungen
const View = (() => {
  let open = null, picking = false;
  const plural = (n) => (n === 1 ? '1 Karte' : n + ' Karten');
  const total = (list) => eur(list.reduce((s, c) => s + (worth(c) ?? 0), 0));
  const urls = {};
  async function fill(root) { // eigene Fotos nachladen
    for (const el of root.querySelectorAll('[data-photo]')) { const p = urls[el.dataset.photo] ??= await Store.photo.get(el.dataset.photo); if (p) el.innerHTML = `<img src="${p}" alt="" draggable="false">`; else delete urls[el.dataset.photo]; }
  }
  const face = (c, size = 'low') => (c.pic ? `<span class="pic">${text(c.e)}${img(c.pic, size)}</span>` : `<span class="pic" data-photo="${c.id}">${text(c.e)}</span>`);

  function show(id) {
    for (const s of ['shelf', 'binder', 'dex', 'mine', 'settings', 'scan']) $(s).hidden = s !== id;
    $('nav').hidden = id === 'scan';
    for (const b of $('nav').querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === (id === 'binder' ? 'shelf' : id));
  }
  // ---------- Regal ----------
  function shelf() {
    open = null; show('shelf');
    const alone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    $('shelf').innerHTML = `<div class="top"><h1>Meine <b>Binder</b></h1><button class="round-up" data-new aria-label="Neuen Binder anlegen">${icon('plus', 24)}</button></div>
      ${!alone && Store.set.hint ? `<div class="hint"><p><b>Zuerst auf den Home-Bildschirm legen.</b> In Safari: Teilen, dann „Zum Home-Bildschirm“. Im normalen Safari-Tab kann das iPhone deine Sammlung nach einiger Zeit löschen.</p><button data-hint aria-label="Hinweis schließen">${icon('x', 18)}</button></div>` : ''}
      <div class="shelf">${Store.data.binders.map((b) => { const list = Store.inBinder(b.id), c = list.find((x) => x.id === b.cover) ?? list[0]; return `<button data-b="${b.id}">${c ? face(c) : '<span class="pic"></span>'}<b>${esc(b.name)}</b><small>${plural(list.length)}${list.length ? ' · ' + total(list) : ''}</small></button>`; }).join('')}</div>`;
    fill($('shelf'));
  }
  $('shelf').onclick = async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.b) binder(b.dataset.b);
    else if ('hint' in b.dataset) { Store.set.hint = false; Store.save(); shelf(); }
    else if ('new' in b.dataset) { const n = await newBinder(); if (n) binder(n.id); }
  };

  // ---------- Offener Binder ----------
  function binder(id) { if (open !== id) { picking = false; $('binder').scrollTop = 0; } open = id; show('binder'); draw(); }
  function draw() {
    if (!open || $('binder').hidden) return; const b = Store.binder(open); if (!b) return shelf();
    const list = Store.inBinder(open), bySlot = Object.fromEntries(list.map((c) => [c.slot, c])), infos = Store.set.infos, y = $('binder').scrollTop, front = (list.find((x) => x.id === b.cover) ?? list[0])?.id;
    const slot = (s) => { const c = bySlot[s], w = c && worth(c); return `<div class="slot" data-slot="${s}">${c
      ? `<button data-c="${c.id}" aria-label="${esc(`${picking ? 'Als Titelkarte wählen: ' : ''}${title(c.e)}, ${c.lang}${w != null ? ', ' + eur(w) : ''}, Fach ${s % 9 + 1}`)}">${face(c)}${c.id === front ? `<i class="front">${icon('star', 13)}</i>` : ''}</button>`
      : `<span class="pic empty"></span>`}${infos ? `<p>${c ? `<span>${c.lang}</span><span>${w != null ? eur(w) : '–'}</span>` : '&nbsp;'}</p>` : ''}</div>`; };
    const pages = Store.pages(open);
    $('binder').innerHTML = `<div class="top"><button class="round-up" data-back aria-label="Zurück zu allen Bindern">${icon('back')}</button><div class="mid"><h1><b>${esc(b.name)}</b></h1><p>${plural(list.length)} · ${total(list)}</p></div><button class="round-up" data-more aria-label="Binder bearbeiten">${icon('more')}</button></div>
      <div class="tools">${picking ? '<p role="status">Welche Karte kommt nach vorne?</p><button data-pick class="ice">Abbrechen</button>' : `<button data-pick${list.length ? '' : ' disabled'}>${icon('star', 18)}Titelkarte</button><label class="sort">Ordnen${icon('down', 17)}<select aria-label="Karten automatisch ordnen">${options([['', 'Ordnen'], ['wert', 'Nach Wert'], ['name', 'Nach Name'], ['set', 'Nach Set und Nummer'], ['lang', 'Nach Sprache'], ['gap', 'Lücken schließen']], '')}</select></label><button data-infos role="switch" aria-checked="${infos}">Infos<i class="switch"></i></button>`}</div>
      <div id="pages" class="${picking ? 'picking' : ''}">${Array.from({ length: pages }, (_, p) => `<section class="page" aria-label="Seite ${p + 1}"><div class="grid">${Array.from({ length: 9 }, (_, i) => slot(p * 9 + i)).join('')}</div><h2>Seite ${p + 1}<button data-shoot="${p}" aria-label="Seite ${p + 1} mit einem Foto füllen">${icon('scan', 17)}Seite scannen</button></h2></section>`).join('')}</div>
      ${list.length ? '' : '<p class="empty-note">Noch leer. Scanne deine erste Karte.</p>'}
      <button class="btn wide" data-page>Seite hinzufügen</button>`;
    $('binder').scrollTop = y; fill($('binder'));
  }
  const ORDER = { wert: (a, b) => (worth(b) ?? -1) - (worth(a) ?? -1), name: (a, b) => title(a.e).localeCompare(title(b.e), 'de'), set: (a, b) => (a.e.set.code || a.e.set.id).localeCompare(b.e.set.code || b.e.set.id) || a.e.no.localeCompare(b.e.no, 'de', { numeric: true }), lang: (a, b) => a.lang.localeCompare(b.lang) || (worth(b) ?? 0) - (worth(a) ?? 0), gap: (a, b) => a.slot - b.slot };
  $('binder').onchange = (ev) => {
    const how = ev.target.value; if (!ORDER[how]) return;
    const list = Store.inBinder(open), old = list.map((c) => [c, c.slot]);
    list.sort(ORDER[how]).forEach((c, i) => { c.slot = i; }); Store.save(); draw();
    toast('<p><b>Karten geordnet</b></p>', [['Rückgängig', () => { for (const [c, s] of old) c.slot = s; Store.save(); draw(); }]]);
  };
  $('binder').onclick = async (ev) => {
    if (drag.done) { drag.done = false; return; }
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.c) { const c = Store.card(b.dataset.c); if (picking) { Store.binder(open).cover = c.id; Store.save(); picking = false; draw(); } else detail(c); }
    else if (b.dataset.shoot) Page.open({ binder: open, page: +b.dataset.shoot });
    else if ('back' in b.dataset) shelf();
    else if ('pick' in b.dataset) { picking = !picking; draw(); }
    else if ('infos' in b.dataset) { Store.set.infos = !Store.set.infos; Store.save(); draw(); }
    else if ('page' in b.dataset) { Store.binder(open).pages = Store.pages(open) + 1; Store.save(); draw(); $('binder').scrollTop = 1e6; }
    else if ('more' in b.dataset) more();
  };
  function more() {
    const b = Store.binder(open), n = Store.inBinder(open).length, last = Store.pages(open), empty = last > 1 && !Store.inBinder(open).some((c) => c.slot >= (last - 1) * 9);
    sheet(`<div class="top"><h2>Binder bearbeiten</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div>
      <button class="btn wide" data-name>Umbenennen</button>${empty ? '<button class="btn wide" data-less>Letzte leere Seite entfernen</button>' : ''}<button class="btn wide danger" data-del>Binder löschen</button>`, async (t) => {
      if ('x' in t.dataset) return close();
      if ('name' in t.dataset) { const v = await ask({ title: 'Binder umbenennen', value: b.name, ok: 'Speichern' }); if (v) { b.name = v; Store.save(); } close(); draw(); }
      else if ('less' in t.dataset) { b.pages = last - 1; Store.save(); close(); draw(); }
      else if ('del' in t.dataset && await ask({ title: `„${b.name}“ löschen?`, note: n ? `${plural(n)} darin ${n === 1 ? 'wird' : 'werden'} mitgelöscht. Das lässt sich nicht rückgängig machen.` : 'Der Binder ist leer.', ok: 'Löschen', danger: true })) { Store.removeBinder(b.id); close(); shelf(); }
    });
  }

  // ---------- Ziehen und Ablegen ----------
  // Kurz halten, dann ziehen. Auf einer belegten Stelle tauschen die Karten.
  const drag = { on: false, done: false };
  const pane = $('binder');
  function lift() {
    const r = drag.el.getBoundingClientRect(); drag.on = true; navigator.vibrate?.(15);
    const g = drag.ghost = drag.el.cloneNode(true); g.className = 'ghost'; g.removeAttribute('data-c'); g.querySelector('.front')?.remove();
    Object.assign(g.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' }); document.body.append(g);
    drag.el.classList.add('lifted'); pane.classList.add('dragging'); drag.ox = r.left; drag.oy = r.top; follow(); drag.raf = requestAnimationFrame(tick);
  }
  function follow() {
    drag.ghost.style.transform = `translate(${drag.x - drag.sx}px,${drag.y - drag.sy}px) scale(1.080)`;
    const s = document.elementFromPoint(drag.x, drag.y)?.closest?.('.slot');
    if (s !== drag.over) { drag.over?.classList.remove('aim'); s?.classList.add('aim'); drag.over = s; }
  }
  function tick() { // am oberen und unteren Rand weiterscrollen
    if (!drag.on) return; const top = 110, bottom = innerHeight - 130, v = drag.y < top ? -(top - drag.y) / 6 : drag.y > bottom ? (drag.y - bottom) / 6 : 0;
    if (v) { pane.scrollTop += Math.max(-16, Math.min(16, v)); follow(); }
    drag.raf = requestAnimationFrame(tick);
  }
  function stop(drop) {
    clearTimeout(drag.timer); drag.el && (drag.id = null); if (!drag.on) { drag.el = null; return; }
    cancelAnimationFrame(drag.raf); drag.on = false; drag.done = true; setTimeout(() => { drag.done = false; }, 60);
    drag.ghost.remove(); drag.over?.classList.remove('aim'); pane.classList.remove('dragging'); drag.el.classList.remove('lifted');
    const c = Store.card(drag.el.dataset.c), to = drag.over ? +drag.over.dataset.slot : NaN; drag.over = null; drag.el = null;
    if (drop && c && Number.isInteger(to) && to !== c.slot) { Store.move(c, to); draw(); }
  }
  pane.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('[data-c]'); if (!el || picking || !e.isPrimary || e.button) return;
    stop(false); Object.assign(drag, { el, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, id: e.pointerId, over: null, done: false }); drag.timer = setTimeout(lift, e.pointerType === 'mouse' ? 120 : 230);
  });
  addEventListener('pointermove', (e) => {
    if (!drag.el || e.pointerId !== drag.id) return; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.on) follow(); else if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 9) { clearTimeout(drag.timer); drag.el = null; }
  });
  addEventListener('pointerup', (e) => { if (e.pointerId === drag.id) stop(true); });
  addEventListener('pointercancel', (e) => { if (e.pointerId === drag.id) stop(false); });
  pane.addEventListener('touchmove', (e) => { if (drag.on) e.preventDefault(); }, { passive: false });
  pane.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-c]')) e.preventDefault(); });

  // ---------- Blatt über allem ----------
  function sheet(html, onClick, onChange) { const s = $('over'); s.innerHTML = html; s.hidden = false; s.onclick = (ev) => { const b = ev.target.closest('button'); if (b) onClick(b); }; s.onchange = onChange ?? null; }
  function close() { $('over').hidden = true; $('over').innerHTML = ''; }

  // ---------- Karte im Besitz ----------
  function detail(c, back) {
    const e = c.e, k = e.set.kind;
    const paint = (keep) => {
      const y = $('over').scrollTop, own = Store.data.prices[c.key]?.lines ?? [], p = priceOf(c.key, c.variant), t = Store.data.prices[c.key]?.t, last = Store.pages(c.binder) * 9;
      const slots = Array.from({ length: last }, (_, s) => { const o = Store.data.cards.find((x) => x.binder === c.binder && x.slot === s); return [String(s), `Seite ${Math.floor(s / 9) + 1}, Fach ${s % 9 + 1}${o && o !== c ? ' (' + title(o.e) + ')' : ''}`]; });
      sheet(`<div class="top"><h2>${esc(title(e))}</h2><button class="x" data-x aria-label="Schließen">${icon('x')}</button></div>
        <div class="big-card">${face(c, 'high')}</div>
        <p class="line">${esc(sub(e))} · ${esc(e.set.name)}</p>
        <div class="price"><div><span>Niedrigster Preis<strong>${p?.low ? eur(p.low) : '–'}</strong></span><span>${p?.cap ?? 'Schnitt 7 Tage'}<strong>${p?.mid ? eur(p.mid) : '–'}</strong></span></div></div>
        <p class="note">${k === 'a' && c.lang !== 'JP' ? 'Preis der japanischen Ausgabe. ' : ''}Richtwert von Cardmarket${t ? ' vom ' + new Date(t).toLocaleDateString('de-AT') : ''}, über alle Zustände.</p>
        <div class="fields">
          <label>Binder<select data-f="binder">${binders(c.binder)}</select></label>
          <label>Platz<select data-f="slot">${options(slots, String(c.slot))}</select></label>
          <label>Sprache<select data-f="lang">${options(LANGS[k], c.lang)}</select></label>
          <label>Variante<select data-f="variant">${options([...new Set([...own.map((l) => l.v), c.variant])].map((v) => [v, VARIANTS[v] ?? v]), c.variant)}</select></label>
          <label>Zustand<select data-f="cond">${options([['', 'Nicht angegeben'], ['M', 'Mint'], ['NM', 'Near Mint'], ['EX', 'Excellent'], ['GD', 'Good'], ['LP', 'Light Played'], ['PL', 'Played'], ['PO', 'Poor']], c.cond ?? '')}</select></label>
          <label>Bezahlt in €<input data-f="buy" inputmode="decimal" value="${c.buy != null ? String(c.buy).replace('.', ',') : ''}" placeholder="–"></label>
          ${e.card[3] && (c.dex || !Dex.numbers(c).length) ? `<label class="full">Pokémon<input data-f="dex" value="${esc(c.dex ? Dex.name(c.dex) : '')}" placeholder="Name oder Nummer für den Pokédex" autocomplete="off"></label>` : ''}
          <label class="full">Notiz<input data-f="note" value="${esc(c.note)}" maxlength="200" placeholder="–"></label>
        </div>
        <div class="links">${links(e, c.lang)}</div>
        <button class="btn wide danger" data-del>Aus der Sammlung entfernen</button>`, click, change);
      if (keep) $('over').scrollTop = y; else $('over').scrollTop = 0; fill($('over')); tilt();
    };
    const leave = () => { close(); draw(); back?.(); };
    const click = (b) => {
      if ('x' in b.dataset) leave();
      else if ('del' in b.dataset) { const was = Store.binder(c.binder).cover === c.id; Store.remove(c); leave(); toast(`<p><b>${esc(title(e))}</b> entfernt</p>`, [['Rückgängig', () => { if (!Store.binder(c.binder)) return; if (Store.data.cards.some((x) => x.binder === c.binder && x.slot === c.slot)) c.slot = Store.free(c.binder); Store.data.cards.push(c); if (was) Store.binder(c.binder).cover = c.id; Store.save(); redraw(); }]]); }
    };
    const change = async (ev) => {
      const f = ev.target.dataset.f, v = ev.target.value; if (!f) return;
      if (f === 'binder') { const to = v === '+' ? (await newBinder())?.id : v; if (to) Store.toBinder(c, to); return paint(true); }
      if (f === 'slot') { Store.move(c, +v); return paint(true); }
      if (f === 'buy') { const n = parseFloat(v.replace(/\s|€/g, '').replace(',', '.')); c.buy = Number.isFinite(n) && n >= 0 ? n : null; } else if (f === 'dex') { const n = Dex.parse(v); if (n || !v.trim()) c.dex = n || undefined; else toast('<p>Dieses Pokémon kenne ich nicht. Bitte den deutschen Namen oder die Nummer eingeben.</p>'); return Store.save(), paint(true); } else c[f] = v;
      Store.save(); if (f === 'lang' || f === 'variant') paint(true);
    };
    paint();
    details(e).then(() => { if (!$('over').hidden && $('over').querySelector('.big-card') && $('over').querySelector('h2').textContent === title(e) && document.activeElement?.tagName !== 'INPUT') paint(true); });
  }
  function tilt() {
    const el = $('over').querySelector('.big-card'); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.onpointermove = (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; el.firstElementChild.style.transform = `perspective(900px) rotateY(${(x - .5) * 24}deg) rotateX(${(.5 - y) * 18}deg)`; el.style.setProperty('--x', x * 100 + '%'); el.classList.add('live'); };
    el.onpointerleave = el.onpointerup = el.onpointercancel = () => { el.firstElementChild.style.transform = ''; el.classList.remove('live'); };
  }

  // ---------- Einstellungen ----------
  function settings() {
    open = null; show('settings'); const s = Store.set, seg = (k, list) => `<div class="seg" role="group">${list.map(([v, t]) => `<button data-set="${k}" data-v="${v}" aria-pressed="${String(s[k]) === v}">${t}</button>`).join('')}</div>`;
    const real = Store.data.log.filter((t) => t.r !== 'nachgeschlagen'), ok = real.filter((t) => t.r === 'sofort').length;
    $('settings').innerHTML = `<div class="top"><h1><b>Optionen</b></h1></div>
      <h2>Nach dem Scan</h2>${seg('quick', [['true', 'Direkt einstecken'], ['false', 'Erst zeigen']])}<p class="note">Bei „Direkt einstecken“ landet eine sicher erkannte Karte sofort im gewählten Binder. Ändern kannst du danach alles.</p>
      <h2>Preis auf den Karten</h2>${seg('price', [['mid', 'Schnitt 7 Tage'], ['low', 'Niedrigster']])}
      <h2>Backup</h2><p class="note">${plural(Store.data.cards.length)}, ${total(Store.data.cards)}. ${s.backup ? 'Zuletzt gesichert am ' + new Date(s.backup).toLocaleDateString('de-AT') + '.' : 'Noch nie gesichert.'} Deine Sammlung liegt nur auf diesem Gerät.</p>
      <button class="btn main wide" data-save>Backup speichern</button><label class="btn wide" for="restore">Backup einlesen<input id="restore" type="file" accept=".json,application/json"></label>
      <h2>Scanner</h2><p class="note">${real.length ? `${ok} von ${real.length} Karten sofort richtig erkannt.` : 'Noch keine Karte gescannt.'}</p>${real.length ? '<button class="btn wide" data-log>Scan-Protokoll kopieren</button><button class="btn wide" data-clear>Protokoll leeren</button>' : ''}`;
  }
  $('settings').onclick = async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.set) { Store.set[b.dataset.set] = b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : b.dataset.v; Store.save(); settings(); }
    else if ('save' in b.dataset) {
      const file = new File([await Store.dump()], `Karten-Backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
        Store.set.backup = Date.now(); Store.save(); settings();
      } catch (e) { if (e.name !== 'AbortError') toast('<p>Backup konnte nicht gespeichert werden.</p>'); }
    } else if ('log' in b.dataset) { const t = Store.data.log.map((x) => [x.r, x.ms ? (x.ms / 1000).toFixed(1) + 's' : '', x.n, x.s, x.l, x.read].join('\t')).join('\n'); try { await navigator.clipboard.writeText(t); b.textContent = 'Kopiert'; } catch { b.textContent = 'Kopieren nicht möglich'; } }
    else if ('clear' in b.dataset) { Store.data.log = []; Store.save(); settings(); }
  };
  $('settings').onchange = async (ev) => {
    const file = ev.target.files?.[0]; if (!file) return; ev.target.value = '';
    let f; try { f = Store.check(await file.text()); } catch { return toast('<p>Das ist kein Backup dieser App.</p>'); }
    if (await ask({ title: 'Backup einlesen?', note: `Es enthält ${plural(f.data.cards.length)} in ${f.data.binders.length} Bindern. Deine jetzige Sammlung (${plural(Store.data.cards.length)}) wird ersetzt.`, ok: 'Ersetzen', danger: true })) { await Store.restore(f); for (const k in urls) delete urls[k]; settings(); toast('<p><b>Backup eingelesen</b></p>'); }
  };

  // Preise und Bilder nach einem Tag im Hintergrund erneuern
  async function refresh() {
    const old = Store.data.cards.filter((c) => !c.pic || !(Store.data.prices[c.key]?.t > Date.now() - 864e5)), keys = new Map(old.map((c) => [c.key, c])); if (!keys.size || !navigator.onLine) return;
    const queue = [...keys.values()]; let n = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const c = queue.pop(), d = await details(c.e); if (d === undefined) continue; for (const x of old.filter((o) => o.key === c.key && !o.pic && d?.image)) { x.pic = d.image; Store.photo.del(x.id); } n++; } }));
    if (n) { Store.save(); if (!drag.on) { if (!$('binder').hidden) draw(); else redraw(); } }
  }
  const away = (id) => { open = null; show(id); };
  const redraw = () => { if (!$('dex').hidden && $('over').hidden) return Dex.show(true); if (!$('mine').hidden && $('over').hidden) return Mine.show(true); if (!$('shelf').hidden) shelf(); else if (!$('binder').hidden && !drag.on) draw(); };
  return { away, face, fill, sheet, close, tilt, shelf, binder, settings, detail, show, refresh, redraw, get open() { return open; } };
})();
