// Einkaufsliste: schnell hinzufügen, abhaken, Einkauf als Ausgabe eintragen.

import { $, $$, html, element, icon, timeAgo } from '../utils.js';
import { get, post, patch, del } from '../api.js';
import { nameOf, refresh } from '../state.js';
import { attempt, confirmAction, openSheet, toast } from '../ui.js';
import { expenseSheet } from './finances.js';

export const title = 'Einkauf';
export const fab = null; // Hinzufügen passiert im Eingabefeld oben

let last = null;

export const load = () => get('/api/shopping');

export const openCount = (data) => data.open.length;

export function render(root, data) {
  last = data;
  root.innerHTML = html`
    <form class="card quick-add" id="quickAdd" autocomplete="off">
      <input name="name" maxlength="80" placeholder="Was fehlt? z. B. Milch, 2 Liter" aria-label="Artikel hinzufügen" enterkeyhint="done">
      <button class="btn btn-primary" type="submit" aria-label="Hinzufügen">${icon('plus')}</button>
    </form>
    ${data.suggestions.length
      ? html`<div class="suggestions" aria-label="Häufig gekauft">${data.suggestions.map((s) => html`<button type="button" class="chip" data-suggest="${s}">${icon('plus')} ${s}</button>`)}</div>`
      : ''}
    <h2 class="section-title">Noch zu besorgen <span class="count">${data.open.length}</span></h2>
    <div id="openList"></div>
    <div id="doneArea"></div>`;

  const form = $('#quickAdd', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    addItem(form.name.value, form);
  });
  $$('[data-suggest]', root).forEach((b) => b.addEventListener('click', () => addItem(b.dataset.suggest)));

  const openList = $('#openList', root);
  if (!data.open.length) {
    openList.innerHTML = html`<div class="card empty"><span class="big">🛒</span><strong>Alles da!</strong>Die Liste ist leer. Tipp: „Name, Menge“ – alles nach dem Komma wird zur Notiz.</div>`;
  } else {
    const card = element(html`<div class="card list"></div>`);
    data.open.forEach((item) => card.append(itemRow(item)));
    openList.append(card);
  }

  if (data.done.length) {
    const area = $('#doneArea', root);
    area.append(element(html`<h2 class="section-title">Im Wagen <span class="count">${data.done.length}</span></h2>`));
    const card = element(html`<div class="card list"></div>`);
    data.done.forEach((item) => card.append(itemRow(item)));
    area.append(card);
    const actions = element(html`
      <div class="cart-actions">
        <button type="button" class="btn btn-soft" data-act="expense">${icon('wallet')} Als Ausgabe</button>
        <button type="button" class="btn btn-ghost" data-act="clear">${icon('trash-2')} Aufräumen</button>
      </div>`);
    actions.querySelector('[data-act=expense]').addEventListener('click', () => {
      const names = data.done.map((i) => i.name);
      expenseSheet(null, {
        title: names.length <= 3 ? names.join(', ') : `Einkauf (${names.length} Artikel)`,
        category: 'Lebensmittel',
        afterSave: () => clearDone(true)
      });
    });
    actions.querySelector('[data-act=clear]').addEventListener('click', () => clearDone(false));
    area.append(actions);
  }
}

async function addItem(text, form = null) {
  const value = String(text || '').trim();
  if (!value) return;
  // "Milch, 2 Liter" -> Name "Milch", Notiz "2 Liter"
  const [name, ...rest] = value.split(',');
  try {
    const res = await post('/api/shopping', { name: name.trim(), note: rest.join(',').trim() });
    if (form) form.name.value = '';
    if (res.duplicate) toast(`„${res.name}“ steht schon auf der Liste`);
    await refresh();
    if (form) $('#quickAdd [name=name]')?.focus();
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
}

function itemRow(item) {
  const row = element(html`
    <div class="item ${item.done ? 'done' : ''}">
      <button type="button" class="check" aria-label="${item.done ? 'Zurück auf die Liste' : 'Abhaken'}" aria-pressed="${Boolean(item.done)}">${icon('check')}</button>
      <div class="item-main" role="button" tabindex="0">
        <strong class="truncate">${item.name}</strong>
        <small class="truncate">${[item.note, item.done ? `von ${nameOf(item.done_by)}` : `${nameOf(item.added_by)} · ${timeAgo(item.created_at)}`].filter(Boolean).join(' · ')}</small>
      </div>
    </div>`);
  row.querySelector('.check').addEventListener('click', async () => {
    row.classList.toggle('done'); // sofortiges Feedback
    try {
      await patch(`/api/shopping/${item.id}`, { done: !item.done });
      await refresh();
    } catch (err) {
      row.classList.toggle('done');
      toast(err.message, { type: 'error' });
    }
  });
  row.querySelector('.item-main').addEventListener('click', () => editItem(item));
  return row;
}

function editItem(item) {
  openSheet({
    title: 'Artikel bearbeiten',
    extraActions: html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Löschen">${icon('trash-2')}</button>`,
    body: html`
      <label class="field"><span>Artikel</span><input name="name" maxlength="80" value="${item.name}" required></label>
      <label class="field"><span>Notiz (Menge, Marke …)</span><input name="note" maxlength="120" value="${item.note}"></label>`,
    setup(form, close) {
      form.querySelector('[data-act=delete]').addEventListener('click', () => {
        close();
        attempt(async () => {
          await del(`/api/shopping/${item.id}`);
          await refresh();
        }, 'Entfernt');
      });
    },
    async onSubmit(form) {
      await patch(`/api/shopping/${item.id}`, { name: form.name.value, note: form.note.value });
      await refresh();
    }
  });
}

async function clearDone(silent) {
  if (!silent && !(await confirmAction(`${last.done.length} erledigte Artikel von der Liste nehmen?`, { ok: 'Aufräumen', danger: false }))) return;
  attempt(async () => {
    await post('/api/shopping/clear-done');
    await refresh();
  }, silent ? null : 'Aufgeräumt');
}
