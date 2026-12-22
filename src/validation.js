'use strict';

/**
 * Eingaben prüfen. Alles, was vom Browser kommt, gilt als unsicher.
 */

const MAX_EURO = 10_000_000;

/** Fehler mit HTTP-Status – der zentrale Fehler-Handler macht daraus {error: "…"}. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (m) => new HttpError(400, m);
const unauthorized = (m = 'Bitte melde dich an.') => new HttpError(401, m);
const forbidden = (m = 'Dafür fehlen dir die Rechte.') => new HttpError(403, m);
const notFound = (m = 'Nicht gefunden.') => new HttpError(404, m);
const conflict = (m) => new HttpError(409, m);

/** "12,50", "1.234,56" oder 12.5 -> Zahl in Euro (NaN, wenn ungültig) */
function parseEuro(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  let text = value.trim().replace(/\s|€/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, ''); // "1.234" = Tausenderpunkt
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

/** Euro -> ganze Cent. null, wenn ungültig. */
function toCents(value, { allowZero = false } = {}) {
  const n = parseEuro(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_EURO) return null;
  if (n === 0 && !allowZero) return null;
  return Math.round(n * 100 * (1 + Number.EPSILON * 4)); // 1.005 € -> 101 Cent trotz Gleitkomma-Rest
}

function parseId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function cleanText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const validColor = (c) => typeof c === 'string' && COLOR_RE.test(c);

/** Ein einzelnes Emoji (oder kurzes Symbol) für Avatare und Aufgaben. */
function cleanEmoji(value, fallback) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 16 || /[<>"'&\s]/.test(text)) return fallback;
  return text;
}

module.exports = {
  HttpError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  parseEuro,
  toCents,
  parseId,
  cleanText,
  validDate,
  validColor,
  cleanEmoji
};
