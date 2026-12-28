// Sammlung am Gerät: Binder, Karten, Preise und eigene Fotos (IndexedDB)
const Store = (() => {
  const blank = () => ({ version: 1, binders: [], cards: [], prices: {}, dex: {}, wish: [], log: [], settings: { infos: true, price: 'mid', quick: true, target: '', lang: { w: 'DE', a: 'JP' }, hint: true, backup: 0 } });
  let db, data = blank(), timer, listeners = [];
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const wait = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const box = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);

  async function load() {
    const q = indexedDB.open('karten', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('main'); q.result.createObjectStore('photos'); };
    db = await wait(q);
    const old = await wait(box('main').get('data'));
    if (old) { const b = blank(); data = { ...b, ...old, settings: { ...b.settings, ...old.settings } }; }
    if (!data.binders.length) addBinder('Mein Binder');
    if (data.settings.target !== '-' && !binder(data.settings.target)) data.settings.target = data.binders[0].id;
    navigator.storage?.persist?.().catch(() => {});
  }
  // Speichern gesammelt, beim Verlassen der App sofort
  async function flush() { clearTimeout(timer); timer = 0; if (db) await wait(box('main', 'readwrite').put(data, 'data')); }
  function save() { clearTimeout(timer); timer = setTimeout(() => flush().catch(() => listeners.forEach((f) => f())), 150); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) flush().catch(() => {}); });
  addEventListener('pagehide', () => { if (timer) flush().catch(() => {}); });

  const binder = (b) => data.binders.find((x) => x.id === b);
  const card = (c) => data.cards.find((x) => x.id === c);
  const inBinder = (b) => data.cards.filter((c) => c.binder === b).sort((x, y) => x.slot - y.slot);
  const free = (b) => { const used = new Set(inBinder(b).map((c) => c.slot)); let s = 0; while (used.has(s)) s++; return s; };
  const pages = (b) => Math.max(1, binder(b)?.pages ?? 1, ...inBinder(b).map((c) => Math.floor(c.slot / 9) + 1));
  function addBinder(name) { const b = { id: id(), name, cover: '', pages: 1 }; data.binders.push(b); save(); return b; }
  function addCard(c) { const n = { id: id(), added: Date.now(), slot: free(c.binder), ...c }; data.cards.push(n); save(); return n; }
  // Fach wechseln: liegt dort schon eine Karte, tauschen die beiden
  function move(c, slot) {
    const other = data.cards.find((x) => x.binder === c.binder && x.slot === slot && x !== c);
    if (other) other.slot = c.slot;
    c.slot = slot; save();
  }
  function toBinder(c, b) {
    if (c.binder === b) return;
    const old = binder(c.binder); if (old?.cover === c.id) old.cover = '';
    c.slot = free(b); c.binder = b; save();
  }
  function remove(c) { data.cards = data.cards.filter((x) => x !== c); const b = binder(c.binder); if (b?.cover === c.id) b.cover = ''; save(); }
  function removeBinder(b) { for (const c of inBinder(b)) { data.cards = data.cards.filter((x) => x !== c); photo.del(c.id); } data.binders = data.binders.filter((x) => x.id !== b); if (!data.binders.length) addBinder('Mein Binder'); if (data.settings.target === b) data.settings.target = data.binders[0].id; save(); }

  const photo = {
    get: (c) => wait(box('photos').get(c)).catch(() => null),
    put: (c, v) => wait(box('photos', 'readwrite').put(v, c)),
    del: (c) => wait(box('photos', 'readwrite').delete(c)).catch(() => {}),
  };
  async function dump() {
    const photos = {}; for (const k of await wait(box('photos').getAllKeys())) if (card(k)) photos[k] = await photo.get(k);
    return JSON.stringify({ app: 'karten-binder', saved: new Date().toISOString(), data, photos });
  }
  function check(text) {
    const f = JSON.parse(text), d = f.data;
    if (f.app !== 'karten-binder' || !Array.isArray(d?.binders) || !Array.isArray(d?.cards) || !d.binders.every((b) => b.id && typeof b.name === 'string') || !d.cards.every((c) => c.id && c.key && Number.isInteger(c.slot) && c.e?.set && Array.isArray(c.e.card) && d.binders.some((b) => b.id === c.binder))) throw new Error('Kein Backup');
    return f;
  }
  async function restore(f) {
    const b = blank(); data = { ...b, ...f.data, settings: { ...b.settings, ...f.data.settings } };
    const box2 = box('photos', 'readwrite'); box2.clear(); for (const [k, v] of Object.entries(f.photos ?? {})) if (/^data:image\/(jpeg|png|webp);base64,/.test(v)) box2.put(v, k);
    await flush();
  }
  return { load, save, flush, binder, card, inBinder, free, pages, addBinder, addCard, move, toBinder, remove, removeBinder, photo, dump, check, restore, onError: (f) => listeners.push(f), get data() { return data; }, get set() { return data.settings; } };
})();
