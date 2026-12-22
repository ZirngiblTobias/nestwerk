// Essensplan: Woche planen, wer kocht, wer isst mit, Gerichte-Sammlung, Zutaten einkaufen.

import { $, $$, html, element, icon, addDays, formatDate, daysBetween } from '../utils.js';
import { get, post, put, patch, del } from '../api.js';
import { state, avatar, nameOf, mode, refresh } from '../state.js';
import { attempt, confirmAction, openSheet, toast, memberChips, wireChips, readChips, wirePressGroup } from '../ui.js';
import { SLOT_LABELS } from '../terms.js';

export const title = 'Essen';
export const fab = null;

const DISH_ICONS = ['🍝', '🍕', '🍲', '🥗', '🍛', '🍜', '🌮', '🍔', '🥘', '🍳', '🥞', '🍣', '🥙', '🍖', '🥪', '🍽️'];

let weekStart = null; // Montag der angezeigten Woche (null = aktuelle Woche)
let sub = 'woche';
let last = null;

export const load = () => get(`/api/meals${weekStart ? `?week=${weekStart}` : ''}`);

export function render(root, data) {
  last = data;
  weekStart = data.week_start;
  root.innerHTML = html`
    <div class="segmented">
      <button type="button" data-sub="woche" aria-pressed="${sub === 'woche'}">Wochenplan</button>
      <button type="button" data-sub="gerichte" aria-pressed="${sub === 'gerichte'}">Gerichte <span class="muted">${data.dishes.length || ''}</span></button>
    </div>
    <div id="mealBody"></div>`;
  $$('[data-sub]', root).forEach((b) =>
    b.addEventListener('click', () => {
      sub = b.dataset.sub;
      render(root, last);
    })
  );
  const body = $('#mealBody', root);
  if (sub === 'gerichte') renderDishes(body, data);
  else renderWeek(body, data);
}

// ---------- Wochenplan ----------

/** ISO-Kalenderwoche */
function isoWeek(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - firstThursday) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

function renderWeek(body, data) {
  const end = data.days[6];
  const isCurrent = data.days.includes(data.today);
  const planned = data.meals.length;
  body.innerHTML = html`
    <div class="week-nav">
      <button type="button" class="icon-btn" data-week="-7" aria-label="Vorherige Woche">${icon('chevron-left')}</button>
      <div class="week-label">
        <strong>KW ${isoWeek(data.week_start)}${isCurrent ? ' · diese Woche' : ''}</strong>
        <small>${formatDate(data.week_start)} – ${formatDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}</small>
      </div>
      <button type="button" class="icon-btn" data-week="7" aria-label="Nächste Woche">${icon('chevron-right')}</button>
    </div>
    ${!isCurrent ? html`<button type="button" class="btn btn-ghost btn-sm btn-block" data-week="today" style="margin-bottom:10px">Zur aktuellen Woche</button>` : ''}
    <div class="meal-actions">
      <button type="button" class="btn btn-soft btn-sm" data-act="shop" ${planned ? '' : 'disabled'}>${icon('shopping-cart')} Zutaten einkaufen</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="copy">${icon('copy')} Vorwoche übernehmen</button>
    </div>
    <div id="days"></div>`;

  $$('[data-week]', body).forEach((b) =>
    b.addEventListener('click', () => {
      weekStart = b.dataset.week === 'today' ? null : addDays(data.week_start, Number(b.dataset.week));
      refresh();
    })
  );
  $('[data-act=shop]', body).addEventListener('click', () => shopWeek(data));
  $('[data-act=copy]', body).addEventListener('click', () => copyLastWeek(data));

  const days = $('#days', body);
  for (const day of data.days) days.append(dayCard(day, data));
}

function dayCard(day, data) {
  const isToday = day === data.today;
  const past = daysBetween(data.today, day) < 0;
  const weekday = formatDate(day, { weekday: 'short' }).replace('.', '');
  const card = element(html`
    <article class="card day ${isToday ? 'today' : ''} ${past ? 'past' : ''}">
      <div class="day-date"><span>${weekday}</span><strong>${formatDate(day, { day: 'numeric' })}</strong>${isToday ? html`<em>heute</em>` : ''}</div>
      <div class="day-slots"></div>
    </article>`);
  const slots = card.querySelector('.day-slots');
  for (const slot of data.slots) {
    const meal = data.meals.find((m) => m.day === day && m.slot === slot);
    slots.append(meal ? mealRow(meal, data) : emptyRow(day, slot, data));
  }
  return card;
}

function emptyRow(day, slot, data) {
  const btn = element(html`<button type="button" class="meal-empty">${icon('plus')} ${data.slots.length > 1 ? SLOT_LABELS[slot] : 'Essen'} planen</button>`);
  btn.addEventListener('click', () => mealSheet({ day, slot }, data));
  return btn;
}

function mealRow(meal, data) {
  const dish = data.dishes.find((d) => d.id === meal.dish_id);
  const showAttendance = mode() !== 'single';
  const ins = Object.entries(meal.attendance).filter(([, s]) => s === 'in').map(([id]) => Number(id));
  const outs = Object.entries(meal.attendance).filter(([, s]) => s === 'out').map(([id]) => Number(id));
  const mine = meal.attendance[state.me.id] || null;
  const row = element(html`
    <div class="meal">
      <button type="button" class="meal-main">
        <span class="meal-icon">${dish?.icon || '🍽️'}</span>
        <span class="meal-text">
          ${data.slots.length > 1 ? html`<small class="slot">${SLOT_LABELS[meal.slot]}</small>` : ''}
          <strong>${meal.title}</strong>
          ${meal.cook_id ? html`<small class="cook">${avatar(meal.cook_id, 20)} ${meal.cook_id === state.me.id ? 'du kochst' : `${nameOf(meal.cook_id)} kocht`}</small>` : ''}
          ${meal.note ? html`<small class="note">${meal.note}</small>` : ''}
        </span>
      </button>
      ${showAttendance
        ? html`<div class="attend">
            <button type="button" class="att ${mine === 'in' ? 'on' : ''}" data-att="in">🍴 Dabei${ins.length ? ` · ${ins.length}` : ''}</button>
            <button type="button" class="att ${mine === 'out' ? 'off' : ''}" data-att="out">Nicht da${outs.length ? ` · ${outs.length}` : ''}</button>
            ${outs.length ? html`<span class="att-who">${outs.map((id) => avatar(id, 22))}</span>` : ''}
          </div>`
        : ''}
    </div>`);
  row.querySelector('.meal-main').addEventListener('click', () => mealSheet(meal, data));
  $$('[data-att]', row).forEach((b) =>
    b.addEventListener('click', async () => {
      const status = mine === b.dataset.att ? null : b.dataset.att;
      try {
        await post(`/api/meals/${meal.id}/attendance`, { status });
        await refresh();
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    })
  );
  return row;
}

/** Sheet zum Planen oder Bearbeiten einer Mahlzeit. */
function mealSheet(meal, data) {
  const existing = Boolean(meal.id);
  const dish = existing ? data.dishes.find((d) => d.id === meal.dish_id) : null;
  const suggestions = data.dishes.slice(0, 10);
  const label = `${SLOT_LABELS[meal.slot]} · ${formatDate(meal.day, { weekday: 'long', day: 'numeric', month: 'long' })}`;

  openSheet({
    title: existing ? meal.title : 'Was gibt es?',
    submitLabel: existing ? 'Speichern' : 'Eintragen',
    extraActions: existing ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Entfernen">${icon('trash-2')}</button>` : '',
    body: html`
      <p class="muted" style="margin:-8px 0 16px">${label}</p>
      <label class="field"><span>Gericht</span><input name="title" maxlength="80" value="${meal.title || ''}" placeholder="z. B. Spaghetti Bolognese" required autocomplete="off"></label>
      ${suggestions.length || !existing
        ? html`<div class="chips" style="margin:-4px 0 16px">
            ${data.dishes.length ? html`<button type="button" class="chip" data-act="random">🎲 Überrasch mich</button>` : ''}
            ${suggestions.map((d) => html`<button type="button" class="chip" data-dish="${d.id}">${d.favorite ? '★ ' : ''}${d.icon} ${d.name}</button>`)}
          </div>`
        : ''}
      ${mode() !== 'single' ? html`<div class="field"><span>Wer kocht?</span></div>${memberChips('cook', meal.cook_id ? [meal.cook_id] : [], { multi: false, none: 'Offen' })}<div style="height:16px"></div>` : ''}
      <label class="field"><span>Notiz <small>(optional)</small></span><input name="note" maxlength="200" value="${meal.note || ''}" placeholder="z. B. vegetarisch, Reste von gestern"></label>
      <label class="field"><span>Zutaten <small>(eine pro Zeile, „Zutat, Menge“)</small></span><textarea name="ingredients" rows="4" placeholder="Spaghetti, 500 g&#10;Hackfleisch, 400 g&#10;Tomaten, 2 Dosen">${dish?.ingredients || ''}</textarea></label>
      ${existing && dish?.ingredients ? html`<button type="button" class="btn btn-soft btn-block" data-act="shop" style="margin-bottom:12px">${icon('shopping-cart')} Zutaten auf die Einkaufsliste</button>` : ''}`,
    setup(form, close) {
      wireChips(form);
      const fill = (d) => {
        form.title.value = d.name;
        form.ingredients.value = d.ingredients || '';
      };
      $$('[data-dish]', form).forEach((b) => b.addEventListener('click', () => fill(data.dishes.find((d) => d.id === Number(b.dataset.dish)))));
      form.querySelector('[data-act=random]')?.addEventListener('click', () => {
        const pool = data.dishes.filter((d) => d.name !== form.title.value);
        if (pool.length) fill(pool[Math.floor(Math.random() * pool.length)]);
      });
      // Zutaten eines bekannten Gerichts übernehmen, wenn der Name passt
      form.title.addEventListener('change', () => {
        const known = data.dishes.find((d) => d.name.toLocaleLowerCase('de-DE') === form.title.value.trim().toLocaleLowerCase('de-DE'));
        if (known && !form.ingredients.value.trim()) form.ingredients.value = known.ingredients;
      });
      form.querySelector('[data-act=delete]')?.addEventListener('click', () => {
        close();
        attempt(async () => {
          await del(`/api/meals/${meal.id}`);
          await refresh();
        }, 'Entfernt');
      });
      form.querySelector('[data-act=shop]')?.addEventListener('click', async () => {
        close();
        try {
          const r = await post('/api/meals/shopping', { meal_id: meal.id });
          toast(shopMessage(r));
        } catch (err) {
          toast(err.message, { type: 'error' });
        }
      });
    },
    async onSubmit(form) {
      const [cook] = readChips(form, 'cook');
      await put('/api/meals', {
        day: meal.day,
        slot: meal.slot,
        title: form.title.value,
        cook_id: cook || null,
        note: form.note.value,
        ingredients: form.ingredients.value
      });
      await refresh();
    }
  });
}

const shopMessage = (r) =>
  r.added || r.skipped
    ? `${r.added} ${r.added === 1 ? 'Zutat' : 'Zutaten'} auf die Einkaufsliste gesetzt${r.skipped ? ` · ${r.skipped} stand schon drauf` : ''}`
    : 'Keine Zutaten hinterlegt – trag sie beim Gericht ein.';

async function shopWeek(data) {
  const ok = await confirmAction('Alle Zutaten der geplanten Gerichte ab heute auf die Einkaufsliste setzen?', {
    title: 'Zutaten einkaufen',
    ok: 'Auf die Liste',
    danger: false
  });
  if (!ok) return;
  try {
    toast(shopMessage(await post('/api/meals/shopping', { week: data.week_start })));
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
}

async function copyLastWeek(data) {
  try {
    const r = await post('/api/meals/copy-week', { from: addDays(data.week_start, -7), to: data.week_start });
    await refresh();
    toast(r.copied ? `${r.copied} ${r.copied === 1 ? 'Gericht' : 'Gerichte'} aus der Vorwoche übernommen` : 'In der Vorwoche war nichts geplant (oder alles ist schon belegt).');
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
}

// ---------- Gerichte-Sammlung ----------

function renderDishes(body, data) {
  body.innerHTML = html`
    <button type="button" class="btn btn-soft btn-block" data-act="new" style="margin:16px 0 4px">${icon('plus')} Neues Gericht</button>
    <p class="muted small" style="margin:8px 6px 0">Alles, was ihr plant, landet automatisch hier. Mit ★ markierte Lieblingsgerichte stehen oben.</p>
    <div id="dishList"></div>`;
  $('[data-act=new]', body).addEventListener('click', () => dishSheet(null));
  const list = $('#dishList', body);
  if (!data.dishes.length) {
    list.innerHTML = html`<div class="empty"><span class="big">🍝</span><strong>Noch keine Gerichte</strong>Plant euer erstes Essen oder legt eure Lieblingsgerichte mit Zutaten an.</div>`;
    return;
  }
  const card = element(html`<div class="card list" style="margin-top:12px"></div>`);
  for (const d of data.dishes) {
    const count = d.ingredients ? d.ingredients.split('\n').filter((l) => l.trim()).length : 0;
    const row = element(html`
      <div class="item">
        <span class="emoji-tile">${d.icon}</span>
        <div class="item-main" role="button" tabindex="0">
          <strong class="truncate">${d.name}</strong>
          <small>${count ? `${count} Zutaten` : 'keine Zutaten'} · ${d.times_planned}× geplant</small>
        </div>
        <button type="button" class="icon-btn star ${d.favorite ? 'on' : ''}" aria-label="${d.favorite ? 'Kein Favorit mehr' : 'Als Favorit markieren'}">${d.favorite ? '★' : '☆'}</button>
      </div>`);
    row.querySelector('.item-main').addEventListener('click', () => dishSheet(d));
    row.querySelector('.star').addEventListener('click', () =>
      attempt(async () => {
        await patch(`/api/dishes/${d.id}`, { favorite: !d.favorite });
        await refresh();
      })
    );
    card.append(row);
  }
  list.append(card);
}

function dishSheet(d) {
  openSheet({
    title: d ? 'Gericht bearbeiten' : 'Neues Gericht',
    extraActions: d ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Löschen">${icon('trash-2')}</button>` : '',
    body: html`
      <label class="field"><span>Name</span><input name="name" maxlength="80" value="${d?.name || ''}" placeholder="z. B. Omas Lasagne" required></label>
      <div class="field"><span>Symbol</span></div>
      <div class="emoji-grid">${DISH_ICONS.map((e) => html`<button type="button" data-icon="${e}" aria-pressed="${e === (d?.icon || '🍽️')}">${e}</button>`)}</div>
      <label class="field"><span>Zutaten <small>(eine pro Zeile, „Zutat, Menge“)</small></span><textarea name="ingredients" rows="6" placeholder="Lasagneplatten&#10;Hackfleisch, 500 g&#10;Passierte Tomaten, 1 Flasche">${d?.ingredients || ''}</textarea></label>`,
    setup(form, close) {
      wirePressGroup(form, '[data-icon]');
      form.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
        if (!(await confirmAction(`„${d.name}“ aus der Sammlung löschen? Geplante Mahlzeiten bleiben stehen.`, { ok: 'Löschen' }))) return;
        close();
        attempt(async () => {
          await del(`/api/dishes/${d.id}`);
          await refresh();
        }, 'Gericht gelöscht');
      });
    },
    async onSubmit(form) {
      const payload = {
        name: form.name.value,
        icon: $('[data-icon][aria-pressed="true"]', form)?.dataset.icon,
        ingredients: form.ingredients.value
      };
      if (d) await patch(`/api/dishes/${d.id}`, payload);
      else await post('/api/dishes', payload);
      await refresh();
    }
  });
}

