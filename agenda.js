// Pitch and Stitch agenda (view: /, edit: /edit/). Needs store.js first.
{
const $ = id => document.getElementById(id);
const list = $('list'), status = $('status');
const items = new Map();      // id -> data
const rows = new Map();       // id -> li element
const pending = new Map();    // "id|field" -> timer
const VIEW = document.body.dataset.mode !== 'edit';
// The attendee page shows plain text, not read-only form fields: some browsers still draw
// number arrows and a focus box on those. A text element here takes .value like a field does.
const asText = el => {
  el.classList.add('v');
  return Object.defineProperty(el, 'value', { get: () => el.textContent, set: v => { el.textContent = v; } });
};
if (VIEW) for (const id of ['title', 'subtitle', 'date', 'loc']) asText($(id));
let db = null, meta = {}, readOnly = VIEW, loaded = false;
const fitNotes = () => { if (VIEW) return; for (const n of document.querySelectorAll('#list .no')) { n.style.height = 'auto'; n.style.height = n.scrollHeight + 2 + 'px'; } };
addEventListener('resize', fitNotes);
function applyMode() {
  const v = readOnly;
  document.body.classList.toggle('view', v);
  for (const i of document.querySelectorAll('header input,header textarea,#list input,#list textarea')) i.readOnly = v || i.dataset.auto === '1';
  fitNotes();
}

const say = (t, err) => { status.textContent = t; status.classList.toggle('err', !!err); };
const pad = n => String(n).padStart(2, '0');
const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : 540; };
const fmt = m => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
const sorted = () => [...items.entries()].map(([id, d]) => ({ id, ...d })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));

function fail(e) {
  console.error(e);
  say('存檔失敗，請重新整理後再試', true);
}

// one write at a time per document
const queues = new Map();
function write(path, fn) {
  const prev = queues.get(path) || Promise.resolve();
  const next = prev.then(() => { say('儲存中…'); return fn(); }).then(() => say('已儲存'), fail);
  queues.set(path, next.catch(() => {}));
  return next;
}
function saveField(id, field, value) {
  const key = id + '|' + field;
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    if (!db || readOnly) return;
    write('items/' + id, () => db.doc('items/' + id).update({ [field]: value }));
  }, 500));
}
function saveMeta(field, value) {
  const key = 'meta|' + field;
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    if (!db || readOnly) return;
    meta = { ...meta, [field]: value };
    write('meta/event', () => db.doc('meta/event').update({ [field]: value }));
  }, 500));
}

function input(cls, field, label, type) {
  const i = VIEW ? asText(document.createElement('div')) : document.createElement('input');
  i.classList.add(cls); i.dataset.f = field;
  if (VIEW) return i;
  i.setAttribute('aria-label', label);
  if (type) { i.type = type; i.min = 0; i.step = 5; i.inputMode = 'numeric'; }
  return i;
}
function btn(txt, cls, label) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = txt; b.setAttribute('aria-label', label);
  return b;
}

function makeRow(id, d) {
  const li = document.createElement('li');
  li.dataset.id = id;
  const h = btn('⋮⋮', 'h', '拖拉調整順序');
  const act = document.createElement('div'); act.className = 'act';
  const up = btn('↑', 'up', '上移'), dn = btn('↓', 'dn', '下移'), del = btn('✕', 'del', '刪除');
  const ins = btn('＋', 'ins', '在下方新增議程'); ins.title = '在下方新增議程';
  ins.onclick = () => add('item', id);
  act.append(ins, up, dn);
  if (!['lunch', 'leather', 'closing'].includes(id)) act.append(del);
  if (d.kind === 'section') {
    li.className = 'row sec';
    li.append(h, input('ti', 'title', '段落名稱'), act);
  } else {
    li.className = 'row';
    const t = document.createElement('div'); t.className = 't';
    t.append(document.createElement('b'), document.createElement('small'));
    const main = document.createElement('div'); main.className = 'main';
    const no = VIEW ? asText(document.createElement('div')) : document.createElement('textarea');
    no.classList.add('no'); no.dataset.f = 'note';
    if (!VIEW) { no.rows = 1; no.setAttribute('aria-label', '備註'); }
    main.append(input('ti', 'title', '議程'), no);
    const own = document.createElement('div'); own.className = 'own';
    own.append(input('ow', 'owner', '負責人'));
    own.firstChild.placeholder = '負責人';
    main.lastChild.placeholder = '備註（選填）';
    const du = document.createElement('div'); du.className = 'du';
    du.append(input('dur', 'duration', '時長（分鐘）', 'number'), document.createTextNode('分'));
    li.append(h, t, main, own, du, act);
  }
  li.addEventListener('input', e => {
    const f = e.target.dataset.f; if (!f) return;
    let v = e.target.value;
    if (f === 'duration') { if (e.target.dataset.auto === '1') return; v = Math.max(0, Math.round(+v || 0)); if (id === 'lunch') v = clampLunch(v); items.set(id, { ...items.get(id), duration: v }); retime(); }
    else { items.set(id, { ...items.get(id), [f]: v }); if (f === 'note') fitNotes(); }
    saveField(id, f, v);
  });
  li.addEventListener('change', e => { if (e.target.dataset.f === 'duration') { e.target.value = items.get(id)?.duration ?? 0; retime(); } });
  up.onclick = () => move(id, -1);
  dn.onclick = () => move(id, 1);
  del.onclick = () => {
    if (!del.classList.contains('sure')) {
      del.classList.add('sure'); del.textContent = '確定刪除';
      setTimeout(() => { del.classList.remove('sure'); del.textContent = '✕'; }, 3000);
      return;
    }
    if (!db || readOnly) return;
    items.delete(id); li.remove(); rows.delete(id); retime();
    write('items/' + id, () => db.doc('items/' + id).delete());
  };
  rows.set(id, li);
  return li;
}

function fill(li, d) {
  for (const i of li.querySelectorAll('[data-f]')) {
    const f = i.dataset.f;
    if (document.activeElement === i || pending.has(li.dataset.id + '|' + f)) continue;
    const v = d[f] ?? (f === 'duration' ? 0 : '');
    if (String(i.value) !== String(v)) i.value = v;
  }
}

// Fixed points of the day. Durations worked out here are shown, not saved, so every viewer gets the same result.
const RULES = { lunch: { from: 720, to: 750, min: 60, max: 75 }, close: 1020, craftMin: 120 };
const clampLunch = d => Math.min(RULES.lunch.max, Math.max(RULES.lunch.min, d));

function plan() {
  const arr = sorted().filter(x => x.kind !== 'section');
  const at = id => arr.findIndex(x => x.id === id);
  const L = at('lunch'), C = at('leather'), E = at('closing');
  const auto = C >= 0 && E > C && L < C;
  let lunch = L >= 0 ? clampLunch(+arr[L].duration || 0) : 0;
  const start = toMin(meta.start || '09:00');
  const walk = craft => {
    let m = start, ready = null;
    const out = arr.map(it => {
      if (it.id === 'lunch') { ready = m; m = Math.max(m, RULES.lunch.from); }
      const d = it.id === 'lunch' ? lunch : it.id === 'leather' && auto ? craft : +it.duration || 0;
      const r = { id: it.id, s: m, d }; m += d; return r;
    });
    return { out, end: m, ready };
  };
  let craft = 0;
  if (auto) {
    craft = RULES.close - walk(0).out[E].s;
    if (craft < RULES.craftMin && L >= 0) {
      const cut = Math.min(lunch - RULES.lunch.min, RULES.craftMin - craft);
      lunch -= cut; craft += cut;
    }
    craft = Math.max(0, craft);
  }
  const r = walk(craft), warn = [];
  if (L >= 0 && r.ready > RULES.lunch.to) warn.push('午餐被推到 ' + fmt(r.ready) + ' 才開始，超過 12:30。請把上午的議程縮短 ' + (r.ready - RULES.lunch.to) + ' 分鐘。');
  if (L >= 0 && r.ready < RULES.lunch.from) warn.push('上午 ' + fmt(r.ready) + ' 就結束，午餐固定 12:00 後開始，中間空了 ' + (RULES.lunch.from - r.ready) + ' 分鐘。');
  if (auto && craft < RULES.craftMin) warn.push('手作課只剩 ' + craft + ' 分鐘，少於 2 小時。請縮短其他議程。');
  if (auto && r.out[E].s > RULES.close) warn.push('議程太滿，Closing 會晚到 ' + fmt(r.out[E].s) + ' 才開始。');
  return { ...r, start, auto, warn };
}

function retime() {
  const p = plan();
  for (const { id, s, d } of p.out) {
    const li = rows.get(id); if (!li) continue;
    li.querySelector('.t b').textContent = d ? fmt(s) + '–' + fmt(s + d) : fmt(s);
    li.querySelector('.t small').textContent = id === 'lunch' ? '12:00–12:30 開始' : id === 'leather' && p.auto ? '時長自動調整' : id === 'closing' && p.auto ? '固定 17:00' : '';
    const du = li.querySelector('.dur');
    if (id === 'leather') { du.dataset.auto = p.auto ? '1' : ''; du.readOnly = p.auto || document.body.classList.contains('view'); }
    if ((id === 'leather' && p.auto) || (id === 'lunch' && document.activeElement !== du)) du.value = d;
  }
  $('endT').textContent = fmt(p.end);
  $('span').textContent = fmt(p.start) + '–' + fmt(p.end);
  $('warn').textContent = p.warn.join('\n');
  $('warn').hidden = !p.warn.length;
}

function render() {
  const arr = sorted();
  if (!arr.length) {
    list.innerHTML = '';
    const e = document.createElement('li'); e.className = 'empty';
    e.textContent = loaded ? '目前沒有議程，按「新增議程」開始。' : '載入中…';
    list.append(e);
    retime(); return;
  }
  list.querySelector('.empty')?.remove();
  for (const [id, li] of rows) if (!items.has(id)) { li.remove(); rows.delete(id); }
  let prev = null;
  for (const it of arr) {
    let li = rows.get(it.id);
    if (li && (li.classList.contains('sec') !== (it.kind === 'section'))) { li.remove(); rows.delete(it.id); li = null; }
    if (!li) li = makeRow(it.id, it);
    fill(li, it);
    const want = prev ? prev.nextSibling : list.firstChild;
    if (want !== li && !li.contains(document.activeElement)) list.insertBefore(li, want);
    prev = li;
  }
  retime();
  applyMode();
}

function orderBetween(arr, idx) {
  const a = arr[idx - 1]?.order, b = arr[idx + 1]?.order;
  if (a == null && b == null) return 1000;
  if (a == null) return b - 1000;
  if (b == null) return a + 1000;
  return (a + b) / 2;
}
function setOrder(id, order) {
  items.set(id, { ...items.get(id), order });
  render();
  if (!db || readOnly) return;
  write('items/' + id, () => db.doc('items/' + id).update({ order }));
}
function move(id, dir) {
  const arr = sorted(), i = arr.findIndex(x => x.id === id), j = i + dir;
  if (j < 0 || j >= arr.length) return;
  const [it] = arr.splice(i, 1); arr.splice(j, 0, it);
  setOrder(id, orderBetween(arr, j));
  rows.get(id)?.querySelector(dir < 0 ? '.up' : '.dn')?.focus();
}

function add(kind, afterId) {
  if (!db || readOnly || !loaded) return;
  const arr = sorted();
  let order = arr.length ? (arr[arr.length - 1].order ?? 0) + 1000 : 1000;
  const at = arr.findIndex(x => x.id === afterId);
  if (at >= 0 && at < arr.length - 1) order = ((arr[at].order ?? 0) + (arr[at + 1].order ?? 0)) / 2;
  const ref = db.collection('items').doc();
  const d = kind === 'section' ? { kind, title: '新段落', order } : { kind: 'item', title: '新議程', note: '', owner: '', duration: 15, order };
  items.set(ref.id, d); render();
  const li = rows.get(ref.id); li?.querySelector('.ti')?.focus(); li?.querySelector('.ti')?.select();
  write('items/' + ref.id, () => ref.set(d));
}
if (!VIEW) $('addItem').onclick = () => add('item', 'opening');

for (const [id, f] of [['title', 'title'], ['subtitle', 'subtitle'], ['date', 'date'], ['loc', 'location']])
  $(id).addEventListener('input', e => saveMeta(f, e.target.value));
const fit=()=>{if(VIEW)return;for(const t of [$('title'),$('loc')]){t.style.height='auto';t.style.height=t.scrollHeight+2+'px'}};
$('title').addEventListener('input',fit);$('loc').addEventListener('input',fit);addEventListener('resize',fit);fit();

function applyMeta(m) {
  meta = { ...m };
  for (const [id, f] of [['title', 'title'], ['subtitle', 'subtitle'], ['date', 'date'], ['loc', 'location']]) {
    const el = $(id);
    if (document.activeElement === el || pending.has('meta|' + f)) continue;
    if (m[f] != null && el.value !== m[f]) el.value = m[f];
  }
  if (m.title) document.title = m.title;
  fit();
  retime();
}

// drag to reorder
function initSort() {
  if (VIEW || !window.Sortable) return;
  Sortable.create(list, {
    handle: '.h', animation: 150, filter: '.empty',
    onEnd: ev => {
      if (ev.oldIndex === ev.newIndex) return;
      const id = ev.item.dataset.id;
      const arr = sorted(), i = arr.findIndex(x => x.id === id);
      const [it] = arr.splice(i, 1); arr.splice(ev.newIndex, 0, it);
      setOrder(id, orderBetween(arr, ev.newIndex));
    }
  });
}
initSort();

render();
applyMode();

(async () => {
  const timer = setTimeout(() => say('還沒連上資料，請重新整理，或換手機網路再試', true), 12000);
  try { db = await window.openStore(); } catch (e) { clearTimeout(timer); fail(e); say('連不上資料，請重新整理，或換手機網路再試', true); return; }
  db.collection('items').onSnapshot(snap => {
    if (!snap.metadata.fromCache) { clearTimeout(timer); loaded = true; if (!/儲存/.test(status.textContent)) say(VIEW ? '' : '已同步'); }
    for (const c of snap.docChanges()) {
      if (c.type === 'removed') items.delete(c.doc.id);
      else {
        const local = items.get(c.doc.id) || {};
        const d = { ...c.doc.data() };
        for (const f of Object.keys(d)) if (pending.has(c.doc.id + '|' + f)) d[f] = local[f];
        items.set(c.doc.id, d);
      }
    }
    render();
  }, e => { clearTimeout(timer); fail(e); say('讀不到資料，請重新整理', true); });
  db.doc('meta/event').onSnapshot(s => { if (s.exists) applyMeta(s.data()); }, () => {});
})();
}
