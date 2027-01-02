// The owner's statistics. Nothing here is secret: the worker gives data only to the owner's Google account.
// Names, models and places come from strangers' devices: they are only ever put in as text, never as HTML.
'use strict';
const API = 'https://nhacnas.itho.workers.dev/api/admin/stats';
const CLIENT = '813394172048-mn81bvhivheomlm3453on49f5gbp31so.apps.googleusercontent.com';
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
let token = '', data = null;      // the token stays in this page's memory

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k === 'style') Object.assign(e.style, v);
    else e.setAttribute(k, v);
  }
  e.append(...kids.map(k => (k instanceof Node ? k : String(k))));
  return e;
}

// ---- signing in
function show(signedIn, msg = '') {
  $('login').hidden = signedIn;
  for (const id of ['main', 'reload', 'out']) $(id).hidden = !signedIn;
  $('msg').textContent = msg;
  if (!signedIn) { $('info').textContent = 'Cần đăng nhập để xem.'; $('main').replaceChildren(); data = null; ui = null; }
}
function start() {
  if (!window.google?.accounts?.id) {
    if (++start.tries > 50) { show(false, 'Không tải được nút đăng nhập của Google. Thử tắt chặn quảng cáo rồi mở lại trang.'); return; }
    setTimeout(start, 200);
    return;
  }
  google.accounts.id.initialize({ client_id: CLIENT, auto_select: true, callback: (r) => { token = r.credential; load(); } });
  google.accounts.id.renderButton($('gbtn'), { theme: 'filled_blue', size: 'large', locale: 'vi' });
  google.accounts.id.prompt();
}
start.tries = 0;

async function load() {
  if (!token) return;
  $('info').textContent = 'Đang tải...';
  let r;
  try {
    r = await fetch(API, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
  } catch {
    if (data) $('info').textContent = 'Mất kết nối, đang hiện số cũ.'; else show(false, 'Không kết nối được máy chủ.');
    return;
  }
  if (r.status === 401) { token = ''; show(false, 'Phiên đăng nhập đã hết hạn.'); google.accounts.id.prompt(); return; }      // Google's tokens last an hour
  if (r.status === 403) { token = ''; google.accounts.id.disableAutoSelect(); show(false, 'Tài khoản này không có quyền xem. Hãy chọn tài khoản khác.'); return; }
  if (!r.ok) {
    if (data) $('info').textContent = 'Máy chủ chưa trả số liệu, đang hiện số cũ.'; else show(false, 'Máy chủ chưa trả số liệu, thử lại sau ít phút.');
    return;
  }
  data = read(await r.json());
  show(true);
  if (!ui) build();
  draw();
}

// ---- from Redis' lists to rows
const pairs = (a = []) => Array.from({ length: a.length >> 1 }, (_, i) => [a[2 * i], a[2 * i + 1]]);
const ymd = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);          // days are Vietnam's
const dash = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
const ago = (day, n) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10);
const NONE = 'Chưa rõ';
const KIND = { tv: 'TV', tablet: 'Máy tính bảng', phone: 'Điện thoại' };

function read(o) {
  const today = ymd(o.at), more = new Map();
  for (const [id, v] of pairs(o.more)) { try { more.set(id, JSON.parse(v)); } catch { /* skip a broken row */ } }
  const devices = pairs(o.flat).map(([id, v]) => {
    const [first, last, days, app, os, kind] = v.split('|'), x = more.get(id) || {};
    return { id: id.slice(0, 8), first: dash(first), last: dash(last), days: +days, app: app || '≤ 1.25', os: os || NONE, android: (os || NONE).split('.')[0], kind: KIND[kind] || NONE, model: x.md || NONE,
      cc: x.cc || NONE, region: x.rg || NONE, city: x.ct || NONE, isp: x.sp || NONE, ses: x.ss || 0, plays: x.pl || 0, hours: (x.sc || 0) / 3600, votes: x.vt || 0, shared: x.sh || 0, tickets: x.tk || 0, at: x.lt || 0 };
  });
  const count = {};
  for (const [k, v] of pairs(o.days)) { const [d, what] = k.split('|'); (count[dash(d)] ||= {})[what] = +v; }
  const days = [];
  const first = Object.keys(count).sort()[0] || today;
  for (let d = today, i = 0; d >= first && i < 400; d = ago(d, 1), i++) {
    const c = count[d] || {}, b = count[ago(d, 1)] || {};
    const grown = c.upd !== undefined && b.upd !== undefined && c.upd >= b.upd ? c.upd - b.upd : null;
    days.unshift({ d, ...c, opened: grown });
  }
  const albums = Object.fromEntries(Object.entries(o.plays || {}).map(([m, p]) => [m, pairs(p).map(([id, n]) => ({ name: o.names[id] || '(chưa rõ tên)', n: +n }))]));
  return { at: o.at, today, devices, days, albums, backup: o.backup };
}

// ---- pieces
const tip = el('div', { id: 'tip', hidden: '' });
document.body.append(tip);
function hint(e, text) {
  const at = (x, y) => { tip.textContent = text; tip.hidden = false; tip.style.left = Math.min(x + 12, innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.max(8, y - 38) + 'px'; };
  e.addEventListener('pointermove', (ev) => at(ev.clientX, ev.clientY));
  e.addEventListener('focus', () => { const r = e.getBoundingClientRect(); at(r.left, r.top); });
  for (const n of ['pointerleave', 'blur']) e.addEventListener(n, () => { tip.hidden = true; });
  return e;
}
const kpi = (title, val, sub) => el('div', { class: 'card kpi' }, el('div', { class: 'sub' }, title), el('div', { class: 'val' }, val), el('div', { class: 'sub' }, sub));
function card(title, sub, ...kids) { return el('section', { class: 'card' }, el('h2', {}, title), el('div', { class: 'sub' }, sub), ...kids); }
/** rows: [label, value or null (not known), short label] */
function columns(title, sub, rows) {
  const max = Math.max(1, ...rows.map(r => r[1] || 0)), top = rows.findIndex(r => r[1] === max);
  const cols = rows.map(([label, v], i) => hint(el('div', { class: 'col', tabindex: '0', role: 'img', 'aria-label': `${label}: ${v === null ? 'chưa có số' : fmt(v)}` },
    ...(v && (i === top || i === rows.length - 1 || rows.length <= 10) ? [el('b', {}, fmt(v))] : []),
    ...(v ? [el('i', { style: { height: (v / max) * 88 + '%' } })] : [])), `${label}: ${v === null ? 'chưa có số' : fmt(v)}`));
  const mid = rows[rows.length >> 1];
  return card(title, sub, el('div', { class: 'cols' }, ...cols),
    el('div', { class: 'ticks' }, ...(rows.length > 2 ? [rows[0], mid, rows[rows.length - 1]] : rows).map(r => el('span', {}, r[2] || r[0]))));
}
/** rows: [label, number, value]; a click filters the devices by it, a second click takes the filter away */
function bars(title, sub, rows, key, max = 10) {
  const top = Math.max(1, ...rows.map(r => r[1]));
  let list = rows.slice(0, max);
  const on = rows.find(r => r[2] === filter[key]);
  if (on && !list.includes(on)) list = [...list.slice(0, max - 1), on];
  const rest = rows.length - list.length;
  return card(title, rest > 0 ? `${sub} · còn ${fmt(rest)} mục nữa` : sub, ...(list.length ? list.map(([name, n, v]) =>
    hint(el('button', { type: 'button', class: 'row', 'aria-pressed': String(filter[key] === v), on: { click: () => { set(key, filter[key] === v ? '' : v); } } },
      el('span', {}, name), el('div', {}, el('i', { style: { width: (n / top) * 100 + '%' } })), el('b', {}, fmt(n))), `${name}: ${fmt(n)} máy · bấm để lọc`)) : [el('p', { class: 'sub' }, 'Chưa có số liệu')]));
}

// ---- tables: a click on a heading sorts, a second one turns the order round
const words = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const sorts = { days: ['d', -1], devices: ['last', -1], albums: ['n', -1] };
const LIMIT = 200, open = {};       // rows drawn before "show all"
/** cols: [key, heading, is a number, how to write it] */
function table(name, cols, rows) {
  const [key, dir] = sorts[name], [, , num, said = (v) => v] = cols.find(c => c[0] === key);
  const empty = (v) => v === null || v === undefined || v === '' || v === NONE;
  const sorted = [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (empty(x) || empty(y)) return empty(x) - empty(y);        // what is not known goes last, both ways
    return dir * (num ? x - y : words.compare(said(x), said(y)));
  });
  const shown = open[name] ? sorted : sorted.slice(0, LIMIT);
  const box = $('t-' + name), left = box.querySelector('.scroll')?.scrollLeft || 0, focus = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const sortBy = (k, n) => { sorts[name] = [k, sorts[name][0] === k ? -sorts[name][1] : n ? -1 : 1]; tables[name](); };
  box.replaceChildren(el('div', { class: 'scroll', tabindex: '0' }, el('table', {},
    el('thead', {}, el('tr', {}, ...cols.map(([k, head, n]) => el('th', { class: n ? 'n' : '', 'aria-sort': k === key ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
      el('button', { type: 'button', 'data-key': k, on: { click: () => sortBy(k, n) } }, head, el('span', { 'aria-hidden': 'true' }, k === key ? (dir > 0 ? ' ▲' : ' ▼') : ' ↕')))))),
    el('tbody', {}, ...(shown.length ? shown.map(r => el('tr', {}, ...cols.map(([k, , n, write]) => { const t = write ? write(r[k], r) : n ? fmt(r[k]) : r[k]; return el('td', { class: n ? 'n' : '', title: t }, t); })))
      : [el('tr', {}, el('td', { colspan: cols.length }, 'Không có dòng nào khớp bộ lọc'))])))),
  ...(sorted.length > shown.length ? [el('button', { type: 'button', class: 'more', on: { click: () => { open[name] = true; tables[name](); } } }, `Hiện tất cả ${fmt(sorted.length)} dòng`)] : []));
  box.querySelector('.scroll').scrollLeft = left;
  if (focus) box.querySelector(`[data-key="${focus}"]`)?.focus();
}

// ---- filters
const FILTERS = [['cc', 'Nước'], ['region', 'Tỉnh/vùng'], ['city', 'Thành phố'], ['isp', 'Nhà mạng'], ['model', 'Model'], ['android', 'Android'], ['kind', 'Loại máy'], ['app', 'Bản app']];
const SEEN = [['', 'Mọi lúc'], ['1', 'Dùng hôm nay'], ['7', 'Dùng trong 7 ngày'], ['30', 'Dùng trong 30 ngày'], ['-7', 'Vắng từ 7 ngày'], ['-30', 'Vắng từ 30 ngày'], ['new', 'Máy mới trong 7 ngày']];
const PLAYED = [['', 'Nghe Drive: tất cả'], ['1', 'Đã có số liệu nghe'], ['0', 'Chưa có số liệu nghe']];
const NO_FILTER = { q: '', seen: '', played: '', ...Object.fromEntries(FILTERS.map(f => [f[0], ''])) };
let filter = { ...NO_FILTER }, span = { from: '', to: '', last: 30 }, month = '', find = '', ui = null;
const plain = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();       // "ha noi" finds "Hà Nội"
const has = (text, q) => plain(q).split(/\s+/).every(w => plain(text).includes(w));
const regionName = new Intl.DisplayNames(['vi'], { type: 'region' });
const country = (c) => { try { return c === NONE ? c : regionName.of(c); } catch { return c; } };
const label = (key, v) => (key === 'cc' ? country(v) : v);

/** The devices that pass the filters; `but` = leave that one out, so its own list still shows the other choices */
function chosen(but) {
  const day = (n) => ago(data.today, n);
  return data.devices.filter(x => FILTERS.every(([k]) => k === but || !filter[k] || x[k] === filter[k])
    && (!filter.played || (x.plays > 0) === (filter.played === '1'))
    && (!filter.seen || (filter.seen === 'new' ? x.first > day(7) : +filter.seen > 0 ? x.last > day(+filter.seen) : x.last <= day(-filter.seen)))
    && (!filter.q || has([x.id, x.model, x.kind, x.os, x.app, country(x.cc), x.cc, x.region, x.city, x.isp].join(' '), filter.q)));
}
function tally(list, key) {
  const m = new Map();
  for (const x of list) m.set(x[key], (m.get(x[key]) || 0) + 1);
  return [...m].sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || b[1] - a[1] || words.compare(a[0], b[0])).map(([v, n]) => [label(key, v), n, v]);
}
function set(key, v) { filter[key] = v; drawDevices(); }
function pick(id, text, options, change) {
  const s = el('select', { id, 'aria-label': text, on: { change: (e) => change(e.target.value) } });
  fill(s, options);
  return s;
}
function fill(s, options, value = s.value) { s.replaceChildren(...options.map(([v, t]) => el('option', { value: v }, t))); s.value = value; }

/** The frame, made once: what one types or picks stays when the numbers are refreshed */
function build() {
  ui = {};
  const text = (id, hintText, change) => el('input', { type: 'search', id, placeholder: hintText, 'aria-label': hintText, on: { input: (e) => change(e.target.value) } });
  const date = (id, name, k) => el('label', {}, name + ' ', el('input', { type: 'date', id, on: { change: (e) => { span = { ...span, last: 0, [k]: e.target.value }; drawDays(); } } }));
  $('main').replaceChildren(
    el('section', { class: 'kpis', id: 'kpis' }),
    el('h2', { class: 'part' }, 'Theo ngày'),
    el('div', { class: 'filters', role: 'group', 'aria-label': 'Khoảng thời gian' }, ...[[7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [9999, 'Tất cả']].map(([n, t]) =>
      el('button', { type: 'button', 'data-last': n, on: { click: () => { span = { from: '', to: '', last: n }; drawDays(); } } }, t)), date('from', 'Từ', 'from'), date('to', 'đến', 'to')),
    el('div', { class: 'grid', id: 'charts' }),
    card('Từng ngày', 'Bấm tiêu đề cột để sắp xếp. Ngày đầu tiên có số liệu thì chưa đủ cả ngày.', el('div', { id: 't-days' })),
    el('h2', { class: 'part' }, 'Từng máy'),
    el('div', { class: 'filters', id: 'devfilters' }, text('q', 'Tìm máy: model, nơi, nhà mạng...', (v) => set('q', v)),
      pick('f-seen', 'Lần dùng cuối', SEEN, (v) => set('seen', v)), pick('f-played', 'Nghe Drive', PLAYED, (v) => set('played', v)),
      ...FILTERS.map(([k, t]) => pick('f-' + k, t, [['', t]], (v) => set(k, v))),
      el('button', { type: 'button', id: 'clear', on: { click: () => { filter = { ...NO_FILTER }; $('q').value = ''; drawDevices(); } } }, 'Xoá bộ lọc')),
    el('p', { class: 'sub', id: 'count', role: 'status' }),
    el('div', { class: 'grid', id: 'bars' }),
    card('Danh sách máy', 'Bấm tiêu đề cột để sắp xếp. Không lưu địa chỉ IP, không lưu máy nào nghe album nào.', el('div', { id: 't-devices' })),
    el('h2', { class: 'part' }, 'Album Drive nghe nhiều'),
    el('div', { class: 'filters' }, pick('month', 'Tháng', [], (v) => { month = v; drawAlbums(); }), text('find', 'Tìm album...', (v) => { find = v; drawAlbums(); })),
    card('Album', 'Số bài đã phát, tất cả các máy cộng lại. Bộ lọc máy không áp dụng cho album.', el('p', { class: 'sub', id: 'albumcount', role: 'status' }), el('div', { id: 't-albums' })));
}

function draw() {
  const { devices, days, today, backup } = data;
  const since = (n) => devices.filter(x => x.last > ago(today, n)).length;
  const t = days[days.length - 1] || {};
  const ops = days.filter(x => x.d.startsWith(today.slice(0, 7))).reduce((a, x) => a + (x.ops || 0), 0);
  $('info').textContent = `Cập nhật ${new Date(data.at).toLocaleTimeString('vi-VN')} · ngày tính theo giờ Việt Nam`;
  $('kpis').replaceChildren(
    kpi('Máy hôm nay', fmt(since(1)), `7 ngày: ${fmt(since(7))} · 30 ngày: ${fmt(since(30))}`),
    kpi('Tất cả các máy', fmt(devices.length), `${fmt(t.new)} máy mới hôm nay`),
    kpi('Phiên hôm nay', fmt(t.ses), `${fmt(t.play)} bài · ${fmt((t.sec || 0) / 3600)} giờ nghe`),
    kpi('Lệnh Redis tháng này', fmt(ops), `${fmt(ops / 5000)}% của 500.000 miễn phí, chưa tính web dqvn`),
    kpi('Backup gần nhất', backup?.done ? dash(backup.day) : backup ? 'Đang chạy' : 'Chưa có', backup ? `${fmt(backup.keys)} key · ${fmt(backup.bytes / 1e6)} MB` : ''));
  const months = Object.keys(data.albums).sort().reverse();
  if (!months.includes(month)) month = months[0] || '';
  fill($('month'), months.map(m => [m, 'Tháng ' + m.slice(5) + '/' + m.slice(0, 4)]), month);
  drawDays(); drawDevices(); drawAlbums();
}
function drawDays() {
  const shown = span.last ? data.days.slice(-span.last) : data.days.filter(x => (!span.from || x.d >= span.from) && (!span.to || x.d <= span.to));
  for (const b of document.querySelectorAll('[data-last]')) b.setAttribute('aria-pressed', String(+b.dataset.last === span.last));
  $('from').value = span.last ? shown[0]?.d || '' : span.from;
  $('to').value = span.last ? data.today : span.to;
  const series = (k, div = 1) => shown.map(x => [x.d, k === 'opened' ? x.opened : (x[k] || 0) / div, x.d.slice(8) + '/' + x.d.slice(5, 7)]);
  $('charts').replaceChildren(...(shown.length ? [
    columns('Máy mỗi ngày', 'Máy worker thấy: nghe Drive, Nghe chung', series('dev')),
    columns('Máy mở app mỗi ngày (ước tính)', 'Theo lượt kiểm tra cập nhật trên GitHub, mọi nguồn nhạc', series('opened')),
    columns('Phiên nghe Drive mỗi ngày', 'Im lặng hơn 30 phút thì tính phiên mới', series('ses')),
    columns('Bài Drive mỗi ngày', 'Số bài bắt đầu phát', series('play')),
    columns('Giờ nghe Drive mỗi ngày (ước tính)', 'Tổng của mọi máy', series('sec', 3600)),
    columns('Nghe vào giờ nào', 'Số bài theo giờ Việt Nam, trong khoảng ngày đã chọn', Array.from({ length: 24 }, (_, h) => [`${h} giờ`, shown.reduce((a, x) => a + (x['h' + h] || 0), 0), `${h}h`]))]
    : [el('p', { class: 'sub' }, 'Không có ngày nào trong khoảng đã chọn')]));
  data.shownDays = shown.map(x => ({ ...x, hours: (x.sec || 0) / 3600 }));
  tables.days();
}
function drawDevices() {
  const list = chosen(), on = Object.values(filter).filter(Boolean).length;
  for (const [k, t] of FILTERS) fill($('f-' + k), [['', `${t}: tất cả`], ...withPicked(k, tally(chosen(k), k)).map(([name, n, v]) => [v, `${name} (${fmt(n)})`])], filter[k]);
  $('f-seen').value = filter.seen; $('f-played').value = filter.played;
  for (const k of ['seen', 'played', ...FILTERS.map(f => f[0])]) $('f-' + k).classList.toggle('on', !!filter[k]);
  $('clear').disabled = !on;
  const sum = (k) => list.reduce((a, x) => a + x[k], 0);
  $('count').textContent = `${fmt(list.length)}/${fmt(data.devices.length)} máy · ${fmt(sum('ses'))} phiên · ${fmt(sum('plays'))} bài · ${fmt(sum('hours'))} giờ nghe Drive`;
  const b = (title, key, only) => bars(title, 'Số máy', tally(chosen(key).filter(only || (() => true)), key), key);
  $('bars').replaceChildren(b('Vùng ở Việt Nam', 'region', x => x.cc === 'VN'), b('Nước', 'cc'), b('Thành phố', 'city'), b('Model máy', 'model'), b('Nhà mạng', 'isp'), b('Android', 'android'));
  data.list = list;
  tables.devices();
}
/** a picked value that no device has any more (after a refresh) stays visible as 0, so that it can be taken away */
const withPicked = (k, rows) => (filter[k] && !rows.some(r => r[2] === filter[k]) ? [...rows, [label(k, filter[k]), 0, filter[k]]] : rows);
function drawAlbums() {
  const all = data.albums[month] || [], list = find.trim() ? all.filter(a => has(a.name, find)) : all;
  $('albumcount').textContent = `${fmt(list.length)}/${fmt(all.length)} album · ${fmt(list.reduce((a, x) => a + x.n, 0))} bài`;
  data.albumList = list;
  tables.albums();
}
const time = (s) => (s ? new Date(s * 1000).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) : '');
const tables = {
  days: () => table('days', [['d', 'Ngày'], ['opened', 'Mở app~', 1, v => (v === null ? '-' : fmt(v))], ['dev', 'Máy', 1], ['new', 'Mới', 1], ['ses', 'Phiên', 1], ['play', 'Bài', 1], ['hours', 'Giờ', 1], ['brdu', 'Xem bảng', 1],
    ['vote', 'Đĩa Vàng', 1], ['share', 'Chia sẻ', 1], ['tick', 'Nghe chung', 1], ['ops', 'Redis', 1]], data.shownDays),
  devices: () => table('devices', [['id', 'Máy'], ['model', 'Model'], ['kind', 'Loại'], ['os', 'Android'], ['app', 'App'], ['cc', 'Nước', 0, country], ['region', 'Tỉnh/vùng'], ['city', 'Thành phố'], ['isp', 'Nhà mạng'], ['first', 'Ngày đầu'], ['last', 'Ngày cuối'],
    ['days', 'Số ngày', 1], ['ses', 'Phiên', 1], ['plays', 'Bài', 1], ['hours', 'Giờ', 1], ['votes', 'Đĩa Vàng', 1], ['shared', 'Chia sẻ', 1], ['tickets', 'Nghe chung', 1], ['at', 'Bài cuối lúc', 1, time]], data.list),
  albums: () => table('albums', [['name', 'Album'], ['n', 'Số bài đã phát', 1]], data.albumList),
};

$('reload').addEventListener('click', load);
$('out').addEventListener('click', () => { token = ''; google.accounts.id.disableAutoSelect(); show(false); });
setInterval(() => { if (token && !document.hidden) load(); }, 5 * 60e3);
start();
