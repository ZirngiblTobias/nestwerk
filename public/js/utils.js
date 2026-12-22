// Allgemeine Helfer: DOM, Geld, Datum, sicheres HTML.

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

// ---------- Geld ----------

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const eur = (cents) => euro.format((Number(cents) || 0) / 100);

/** "12,50", "1.234,56", "12.5" -> Zahl (NaN wenn ungültig) */
export function parseEuro(value) {
  let t = String(value ?? '').trim().replace(/\s|€/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // "2.000" = zweitausend, "0.500" = 0,5
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

export const centsToInput = (c) => (c / 100).toFixed(2).replace('.', ',');

// ---------- Datum ----------

const pad = (n) => String(n).padStart(2, '0');
export const localISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (iso) => new Date(`${iso}T12:00:00`);

export function addDays(iso, n) {
  const d = at(iso);
  d.setDate(d.getDate() + n);
  return localISO(d);
}

export const daysBetween = (a, b) => Math.round((at(b) - at(a)) / 86_400_000);

export const formatDate = (iso, opts = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('de-DE', opts).format(at(iso));

export const formatMonth = (iso) => new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(at(iso));

/** Zeitstempel aus SQLite ("2026-12-04 17:02:11", UTC) -> "vor 5 Min." */
export function timeAgo(sqlTimestamp) {
  const then = new Date(`${sqlTimestamp.replace(' ', 'T')}${sqlTimestamp.endsWith('Z') ? '' : 'Z'}`);
  const s = Math.max(0, (Date.now() - then) / 1000);
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  if (s < 7 * 86400) {
    const d = Math.floor(s / 86400);
    return d === 1 ? 'gestern' : `vor ${d} Tagen`;
  }
  return new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' }).format(then);
}

/** Fälligkeit relativ zu heute: {label, tone} */
export function dueLabel(dueISO, todayISO) {
  const d = daysBetween(todayISO, dueISO);
  if (d < -1) return { label: `seit ${-d} Tagen fällig`, tone: 'bad', group: 'overdue' };
  if (d === -1) return { label: 'seit gestern fällig', tone: 'bad', group: 'overdue' };
  if (d === 0) return { label: 'heute fällig', tone: 'warn', group: 'today' };
  if (d === 1) return { label: 'morgen', tone: '', group: 'soon' };
  if (d < 7) return { label: `in ${d} Tagen`, tone: '', group: 'soon' };
  return { label: formatDate(dueISO, { weekday: 'short', day: 'numeric', month: 'short' }), tone: '', group: 'later' };
}

export const intervalLabel = (days) =>
  ({ 0: 'einmalig', 1: 'täglich', 2: 'alle 2 Tage', 3: 'alle 3 Tage', 7: 'wöchentlich', 14: 'alle 2 Wochen', 30: 'monatlich' })[days] ||
  `alle ${days} Tage`;

// ---------- HTML ----------

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHTML = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

class SafeHTML {
  constructor(v) { this.value = v; }
  toString() { return this.value; }
}
export const raw = (v) => new SafeHTML(v);

/** Template-Tag: alle eingesetzten Werte werden escaped (Schutz vor eingeschleustem Code). */
export function html(strings, ...values) {
  const render = (v) => {
    if (v instanceof SafeHTML) return v.value;
    if (Array.isArray(v)) return v.map(render).join('');
    if (v === null || v === undefined || v === false) return '';
    return escapeHTML(v);
  };
  return raw(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));
}

export function element(markup) {
  const t = document.createElement('template');
  t.innerHTML = String(markup).trim();
  return t.content.firstElementChild;
}

export const icon = (name, cls = '') => raw(`<svg class="${cls}" aria-hidden="true"><use href="/icons.svg#i-${name}"></use></svg>`);

export const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#e4583b');
