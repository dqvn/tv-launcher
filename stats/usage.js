// The owner's statistics. Nothing here is secret: the worker gives data only to the owner's Google account.
// Names, models and places come from strangers' devices: they are only ever put in as text, never as HTML.
'use strict';
const API = 'https://nhacnas.itho.workers.dev/api/admin/stats';
const CLIENT = '813394172048-mn81bvhivheomlm3453on49f5gbp31so.apps.googleusercontent.com';
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
let token = '', data = null, range = 30, month = '';      // the token stays in this page's memory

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
  if (!signedIn) { $('info').textContent = 'Cần đăng nhập để xem.'; $('main').replaceChildren(); data = null; }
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
  draw();
}

// ---- from Redis' lists to rows
const pairs = (a = []) => Array.from({ length: a.length >> 1 }, (_, i) => [a[2 * i], a[2 * i + 1]]);
const ymd = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);          // days are Vietnam's
const dash = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
const ago = (day, n) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10);
const KIND = { tv: 'TV', tablet: 'Máy tính bảng', phone: 'Điện thoại' };

function read(o) {
  const today = ymd(o.at), more = new Map();
  for (const [id, v] of pairs(o.more)) { try { more.set(id, JSON.parse(v)); } catch { /* skip a broken row */ } }
  const devices = pairs(o.flat).map(([id, v]) => {
    const [first, last, days, app, os, kind] = v.split('|'), x = more.get(id) || {};
    return { id: id.slice(0, 8), first: dash(first), last: dash(last), days: +days, app: app || '≤ 1.25', os: os || '?', kind: KIND[kind] || '?', model: x.md || '?',
      cc: x.cc || '', region: x.rg || '', city: x.ct || '', isp: x.sp || '?', ses: x.ss || 0, plays: x.pl || 0, hours: (x.sc || 0) / 3600, votes: x.vt || 0,
      seen: x.lt ? new Date(x.lt * 1000).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) : '' };
  }).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : b.plays - a.plays));
  const count = {};
  for (const [k, v] of pairs(o.days)) { const [d, what] = k.split('|'); (count[dash(d)] ||= {})[what] = +v; }
  const days = [];
  const first = Object.keys(count).sort()[0] || today;
  for (let d = today, i = 0; d >= first && i < 400; d = ago(d, 1), i++) {
    const c = count[d] || {}, b = count[ago(d, 1)] || {};
    const grown = c.upd !== undefined && b.upd !== undefined && c.upd >= b.upd ? c.upd - b.upd : null;
    days.unshift({ d, ...c, opened: grown });
  }
  const albums = Object.fromEntries(Object.entries(o.plays || {}).map(([m, p]) => [m, pairs(p).map(([id, n]) => [o.names[id] || '(chưa rõ tên)', +n]).sort((a, b) => b[1] - a[1])]));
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
function bars(title, sub, rows, max = 10) {
  const top = Math.max(1, ...rows.map(r => r[1]));
  const rest = rows.slice(max), list = rows.slice(0, max);
  return card(title, rest.length ? `${sub} · còn ${fmt(rest.length)} mục nữa` : sub, ...(list.length ? list : [['Chưa có số liệu', 0]]).map(([name, n]) =>
    hint(el('div', { class: 'row' }, el('span', {}, name), el('div', {}, el('i', { style: { width: (n / top) * 100 + '%' } })), el('b', {}, fmt(n))), `${name}: ${fmt(n)}`)));
}
function table(title, sub, heads, rows) {
  const cell = (tag, v, i) => el(tag, { class: heads[i][1] ? 'n' : '', ...(tag === 'td' ? { title: v } : {}) }, v);
  return card(title, sub, el('div', { class: 'scroll', tabindex: '0' }, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h, i) => cell('th', h[0], i)))),
    el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map((v, i) => cell('td', v, i))))))));
}
function tally(list, f) {
  const m = new Map();
  for (const x of list) { const k = f(x); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1]);
}

function draw() {
  const { devices, days, today, albums, backup } = data;
  const since = (n) => devices.filter(x => x.last > ago(today, n)).length;
  const t = days[days.length - 1] || {}, shown = days.slice(-range), year = today.slice(0, 7);
  const ops = days.filter(x => x.d.startsWith(year)).reduce((a, x) => a + (x.ops || 0), 0);
  const places = devices.filter(x => x.cc), vn = places.filter(x => x.cc === 'VN');
  const country = (() => { const n = new Intl.DisplayNames(['vi'], { type: 'region' }); return (c) => { try { return n.of(c); } catch { return c; } }; })();
  const series = (k, div = 1) => shown.map(x => [x.d, k === 'opened' ? x.opened : (x[k] || 0) / div, x.d.slice(8) + '/' + x.d.slice(5, 7)]);
  month = albums[month] ? month : Object.keys(albums).sort().pop() || '';
  const known = `${fmt(places.length)}/${fmt(devices.length)} máy đã biết`;
  $('info').textContent = `Cập nhật ${new Date(data.at).toLocaleTimeString('vi-VN')} · ngày tính theo giờ Việt Nam`;
  $('main').replaceChildren(
    el('section', { class: 'kpis' },
      kpi('Máy hôm nay', fmt(since(1)), `7 ngày: ${fmt(since(7))} · 30 ngày: ${fmt(since(30))}`),
      kpi('Tất cả các máy', fmt(devices.length), `${fmt(t.new)} máy mới hôm nay`),
      kpi('Phiên hôm nay', fmt(t.ses), `${fmt(t.play)} bài · ${fmt((t.sec || 0) / 3600)} giờ nghe`),
      kpi('Lệnh Redis tháng này', fmt(ops), `${fmt(ops / 5000)}% của 500.000 miễn phí, chưa tính web dqvn`),
      kpi('Backup gần nhất', backup?.done ? dash(backup.day) : backup ? 'Đang chạy' : 'Chưa có', backup ? `${fmt(backup.keys)} key · ${fmt(backup.bytes / 1e6)} MB` : '')),
    el('div', { class: 'filters', role: 'group', 'aria-label': 'Khoảng thời gian' }, ...[7, 30, 90].map(n =>
      el('button', { type: 'button', 'aria-pressed': String(n === range), on: { click: () => { range = n; draw(); } } }, `${n} ngày`))),
    el('div', { class: 'grid' },
      columns('Máy mỗi ngày', 'Máy worker thấy: nghe Drive, Nghe chung', series('dev')),
      columns('Máy mở app mỗi ngày (ước tính)', 'Theo lượt kiểm tra cập nhật trên GitHub, mọi nguồn nhạc', series('opened')),
      columns('Phiên nghe Drive mỗi ngày', 'Im lặng hơn 30 phút thì tính phiên mới', series('ses')),
      columns('Giờ nghe Drive mỗi ngày (ước tính)', 'Tổng của mọi máy', series('sec', 3600)),
      columns('Nghe vào giờ nào', `Số bài theo giờ Việt Nam, ${range} ngày`, Array.from({ length: 24 }, (_, h) => [`${h} giờ`, shown.reduce((a, x) => a + (x['h' + h] || 0), 0), `${h}h`]))),
    el('div', { class: 'grid' },
      bars('Vùng ở Việt Nam', `Số máy · ${known}`, tally(vn, x => x.region || x.city || 'Chưa rõ')),
      bars('Nước', `Số máy · ${known}`, tally(places, x => country(x.cc))),
      bars('Thành phố', `Số máy · ${known}`, tally(places, x => [x.city || '?', x.cc].join(', '))),
      bars('Model máy', 'Số máy', tally(devices, x => (x.model === '?' ? 'Chưa rõ' : x.model))),
      bars('Nhà mạng', 'Số máy', tally(devices, x => (x.isp === '?' ? 'Chưa rõ' : x.isp))),
      bars('Android', 'Số máy', tally(devices, x => x.os.split('.')[0]))),
    el('div', { class: 'filters' }, el('label', { for: 'month' }, 'Album của tháng'), (() => {
      const s = el('select', { id: 'month', on: { change: (e) => { month = e.target.value; draw(); } } }, ...Object.keys(albums).sort().reverse().map(m => el('option', { value: m }, m)));
      s.value = month;
      return s;
    })()),
    bars('Album Drive nghe nhiều', 'Số bài đã phát, tất cả các máy cộng lại', albums[month] || [], 20),
    table('Từng ngày', 'Ngày đầu tiên có số liệu thì chưa đủ cả ngày', [['Ngày'], ['Mở app~', 1], ['Máy', 1], ['Mới', 1], ['Phiên', 1], ['Bài', 1], ['Giờ', 1], ['Xem bảng', 1], ['Đĩa Vàng', 1], ['Nghe chung', 1], ['Redis', 1]],
      [...days].reverse().map(x => [x.d, x.opened === null ? '-' : fmt(x.opened), ...[x.dev, x.new, x.ses, x.play, (x.sec || 0) / 3600, x.brdu, x.vote, x.tick, x.ops].map(fmt)])),
    table('Từng máy', 'Không lưu địa chỉ IP, không lưu máy nào nghe album nào', [['Máy'], ['Model'], ['Loại'], ['Android'], ['App'], ['Nơi'], ['Nhà mạng'], ['Ngày đầu'], ['Ngày cuối'], ['Số ngày', 1], ['Phiên', 1], ['Bài', 1], ['Giờ', 1], ['Đĩa Vàng', 1], ['Bài cuối lúc']],
      devices.slice(0, 1000).map(x => [x.id, x.model, x.kind, x.os, x.app, [x.city, x.region, x.cc].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') || '?', x.isp, x.first, x.last, fmt(x.days), fmt(x.ses), fmt(x.plays), fmt(x.hours), fmt(x.votes), x.seen])));
}

$('reload').addEventListener('click', load);
$('out').addEventListener('click', () => { token = ''; google.accounts.id.disableAutoSelect(); show(false); });
setInterval(() => { if (token && !document.hidden) load(); }, 5 * 60e3);
start();
