// Bedienelemente: Toasts (mit Rückgängig), Bottom-Sheet, Bestätigung, Auswahl-Helfer.

import { $, $$, html, element } from './utils.js';
import { activeMembers, avatar } from './state.js';

/** Kurze Meldung. Optional mit Knopf: toast('Erledigt', { action: { label: 'Rückgängig', run } }) */
export function toast(message, { type = 'ok', action = null } = {}) {
  const box = element(html`<div class="toast ${type === 'error' ? 'toast-error' : ''}"><span></span></div>`);
  box.querySelector('span').textContent = message;
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      box.remove();
      action.run();
    });
    box.append(btn);
  }
  $('#toasts').append(box);
  requestAnimationFrame(() => box.classList.add('show'));
  setTimeout(() => {
    box.classList.remove('show');
    setTimeout(() => box.remove(), 300);
  }, action ? 6000 : type === 'error' ? 4500 : 2600);
}

/** Aktion ausführen, Fehler als Toast zeigen. Gibt true bei Erfolg zurück. */
export async function attempt(action, success) {
  try {
    await action();
    if (success) toast(success);
    return true;
  } catch (err) {
    console.error(err);
    toast(err.message || 'Unbekannter Fehler.', { type: 'error' });
    return false;
  }
}

/** Rückfrage im eigenen Dialog. Promise<boolean> */
export function confirmAction(text, { title = 'Bist du sicher?', ok = 'Ja', danger = true } = {}) {
  const dialog = $('#confirmDialog');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  const okBtn = $('#confirmOk');
  okBtn.textContent = ok;
  okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  return new Promise((resolve) => {
    const done = (result) => {
      okBtn.onclick = null;
      $('#confirmCancel').onclick = null;
      dialog.onclose = null;
      if (dialog.open) dialog.close();
      resolve(result);
    };
    okBtn.onclick = () => done(true);
    $('#confirmCancel').onclick = () => done(false);
    dialog.onclose = () => done(false);
    dialog.showModal();
  });
}

/**
 * Bottom-Sheet mit Formular öffnen.
 *   openSheet({ title, body: html`…`, submitLabel, onSubmit(form) })
 * onSubmit darf einen Fehler werfen – er erscheint dann im Sheet.
 */
export function openSheet({ title, body, submitLabel = 'Speichern', onSubmit = null, extraActions = '', setup = null }) {
  const dialog = $('#sheet');
  const content = $('#sheetContent');
  content.innerHTML = html`
    <form class="sheet-form" novalidate>
      <div class="sheet-head">
        <h2>${title}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Schließen"><svg aria-hidden="true"><use href="/icons.svg#i-x"></use></svg></button>
      </div>
      ${body}
      <p class="form-error" role="alert"></p>
      ${onSubmit ? html`<div class="sheet-actions">${extraActions}<button type="submit" class="btn btn-primary">${submitLabel}</button></div>` : ''}
    </form>`;
  const form = content.querySelector('form');
  const close = () => dialog.open && dialog.close();
  $$('[data-close]', content).forEach((b) => b.addEventListener('click', close));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    form.querySelector('.form-error').textContent = '';
    try {
      const keepOpen = await onSubmit(form);
      if (keepOpen !== true) close();
    } catch (err) {
      form.querySelector('.form-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
  if (setup) setup(form, close);
  dialog.showModal();
  if (!window.matchMedia('(pointer: coarse)').matches) form.querySelector('input:not([type=hidden]), textarea')?.focus();
  return { form, close };
}

export function setupSheet() {
  const dialog = $('#sheet');
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  $('#confirmDialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close();
  });
}

export const sheetIsOpen = () => $('#sheet').open || $('#confirmDialog').open;

/**
 * Mitglieder-Auswahl als Chips (Markup).
 *   multi:      mehrere wählbar (z. B. "für wen"), sonst genau eine Person
 *   adultsOnly: Kinderprofile ausblenden (z. B. bei Ausgaben)
 *   none:       zusätzlicher Chip "niemand" (Wert 0)
 */
export function memberChips(name, selected, { multi = true, adultsOnly = false, none = null } = {}) {
  const set = new Set(selected);
  const people = activeMembers().filter((m) => !adultsOnly || m.kind !== 'child');
  return html`<div class="chips" data-chips="${name}" data-multi="${multi ? '1' : ''}">
    ${none ? html`<button type="button" class="chip" data-id="0" aria-pressed="${set.has(0) || !selected.length}">${none}</button>` : ''}
    ${people.map((m) => html`<button type="button" class="chip" data-id="${m.id}" aria-pressed="${set.has(m.id)}">${avatar(m, 24)} ${m.name}</button>`)}
  </div>`;
}

/** Chips anklickbar machen (nach dem Einfügen ins DOM aufrufen). */
export function wireChips(root, onChange = () => {}) {
  $$('[data-chips]', root).forEach((group) => {
    const multi = Boolean(group.dataset.multi);
    $$('.chip', group).forEach((chip) =>
      chip.addEventListener('click', () => {
        if (multi) chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') !== 'true');
        else $$('.chip', group).forEach((c) => c.setAttribute('aria-pressed', c === chip));
        onChange(group.dataset.chips);
      })
    );
  });
}

export const readChips = (root, name) =>
  $$(`[data-chips="${name}"] .chip[aria-pressed="true"]`, root)
    .map((c) => Number(c.dataset.id))
    .filter((id) => id > 0);

/** Auswahl aus festen Werten (Emoji, Farben, Intervalle …). */
export function wirePressGroup(root, selector, onChange = () => {}) {
  $$(selector, root).forEach((btn) =>
    btn.addEventListener('click', () => {
      $$(selector, root).forEach((b) => b.setAttribute('aria-pressed', b === btn));
      onChange(btn);
    })
  );
}
