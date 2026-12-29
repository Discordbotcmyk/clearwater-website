function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const $ = (s) => document.querySelector(s);
const mount = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(Boolean));
const field = (text, el) => h('label', { class: 'field' }, h('span', {}, text), el);

async function api(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'khs' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (r.status === 401) { location.href = '/'; return new Promise(() => {}); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Something went wrong (error ${r.status}).`);
  return data;
}

function toast(msg) {
  const t = h('div', { class: 'toast' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3000);
}

const STATUS = {
  present: 'Present', tardy_excused: 'Tardy (Excused)', tardy_unexcused: 'Tardy (Unexcused)',
  absent_unexcused: 'Absent', absent_excused: 'Absent (Excused)',
};
const pct = (n) => (n == null ? 'N/A' : n + '%');
const readImage = (file) => new Promise((done) => {
  if (!file) return done('');
  const r = new FileReader();
  r.onload = () => done(r.result);
  r.readAsDataURL(file);
});
const imageInput = () => h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const COLORS = ['#1d5fd1', '#0b7a75', '#7a3db8', '#c2410c', '#15803d', '#b91c1c', '#0369a1'];
function courseCard(c, href) {
  const banner = h('div', { class: 'banner' }, c.name[0]);
  banner.style.background = COLORS[[...c.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  if (c.banner) { banner.textContent = ''; banner.style.background = `center / cover url(${c.banner})`; }
  return h('a', { class: 'ccard', href },
    banner,
    h('div', { class: 'info' }, h('b', {}, c.name), h('small', {}, `Grade ${c.grade} · Period ${c.period}`), h('br'), h('small', {}, 'Clearwater High School')));
}