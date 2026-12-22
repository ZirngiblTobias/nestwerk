'use strict';

/** Datumshelfer. Daten sind Strings "YYYY-MM-DD" – direkt vergleich- und sortierbar. */

function todayInTimeZone(timeZone = 'Europe/Berlin', now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${v.year}-${v.month}-${v.day}`;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Ganze Tage von a bis b (b − a). */
function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Montag der Woche, in der `iso` liegt. */
function mondayOf(iso) {
  const weekday = new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = Sonntag
  return addDays(iso, -((weekday + 6) % 7));
}

module.exports = { todayInTimeZone, addDays, daysBetween, mondayOf };
