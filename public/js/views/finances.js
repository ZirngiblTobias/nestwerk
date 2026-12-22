// Finanzen: gemeinsame Ausgaben, Salden und Ausgleich.

import { $, $$, html, raw, element, icon, eur, parseEuro, centsToInput, formatDate, formatMonth, localISO } from '../utils.js';
import { get, post, put, del } from '../api.js';
import { state, avatar, memberById, activeAdults, nameOf, refresh } from '../state.js';
import { attempt, confirmAction, openSheet, toast, memberChips, wireChips, readChips } from '../ui.js';

export const title = 'Finanzen';
export const fab = { label: 'Ausgabe', icon: 'plus', onClick: () => expenseSheet() };

let categories = [
  { name: 'Lebensmittel', icon: '🛒' },
  { name: 'Haushalt', icon: '🧽' },
  { name: 'Miete & Nebenkosten', icon: '🏠' },
  { name: 'Strom & Internet', icon: '💡' },
  { name: 'Freizeit', icon: '🎉' },
  { name: 'Essen gehen', icon: '🍕' },
  { name: 'Sonstiges', icon: '📦' }
];
const catIcon = (name) => categories.find((c) => c.name === name)?.icon || '📦';

export async function load() {
  const data = await get('/api/expenses');
  categories = data.categories;
  return data;
}

export function render(root, data) {
  if (!data.split) return renderOverview(root, data);
  const mine = data.balances.find((b) => b.member_id === state.me.id)?.balance_cents || 0;
  const monthName = formatMonth(data.month.start).split(' ')[0];
  root.innerHTML = html`
    <section class="balance-hero">
      <p class="label">Dein Stand</p>
      <p class="value">${mine > 0 ? '+' : mine < 0 ? '−' : ''}${eur(Math.abs(mine))}</p>
      <p class="sub">${mine > 0 ? 'bekommst du von den anderen zurück' : mine < 0 ? 'schuldest du den anderen' : 'Alles ausgeglichen 🎉'}</p>
    </section>
    <div class="month-stats">
      <div class="card stat"><p>Ausgaben im ${monthName}</p><strong>${eur(data.month.total_cents)}</strong></div>
      <div class="card stat"><p>Dein Anteil</p><strong>${eur(data.month.my_share_cents)}</strong></div>
    </div>
    <div id="settleArea"></div>
    <h2 class="section-title">Salden</h2>
    <div class="card list" id="balanceList"></div>
    <div id="expenseList"></div>`;

  renderSettlements($('#settleArea', root), data.settlements);
  renderBalances($('#balanceList', root), data.balances);
  renderExpenses($('#expenseList', root), data.expenses);
}

/** Ohne Aufteilen: reine Ausgabenübersicht (Familie, Single). */
function renderOverview(root, data) {
  const monthName = formatMonth(data.month.start).split(' ')[0];
  const maxCat = Math.max(1, ...data.month.by_category.map((c) => c.total));
  const adults = activeAdults();
  root.innerHTML = html`
    <section class="balance-hero">
      <p class="label">Ausgaben im ${monthName}</p>
      <p class="value">${eur(data.month.total_cents)}</p>
      <p class="sub">${data.month.by_category.length ? `${data.month.by_category.length} Kategorien` : 'Noch nichts eingetragen'}</p>
    </section>
    ${data.month.by_category.length
      ? html`
        <h2 class="section-title">Nach Kategorie</h2>
        <div class="card list">
          ${data.month.by_category.map((c) => html`
            <div class="item">
              <span class="emoji-tile">${catIcon(c.category)}</span>
              <div class="item-main">
                <div style="display:flex;justify-content:space-between;gap:8px"><strong>${c.category}</strong><span class="num" style="font-weight:800">${eur(c.total)}</span></div>
                <div class="cat-bar"><span style="width:${(c.total / maxCat) * 100}%"></span></div>
              </div>
            </div>`)}
        </div>`
      : ''}
    ${adults.length > 1 && data.month.by_member.length
      ? html`
        <h2 class="section-title">Wer hat bezahlt</h2>
        <div class="card list">
          ${data.month.by_member.map((m) => html`<div class="item">${avatar(m.member_id, 36)}<div class="item-main"><strong>${nameOf(m.member_id)}</strong></div><span class="num" style="font-weight:800">${eur(m.total)}</span></div>`)}
        </div>`
      : ''}
    <div id="expenseList"></div>`;
  renderExpenses($('#expenseList', root), data.expenses);
}

function renderSettlements(box, settlements) {
  if (!settlements.length) return;
  box.append(element(html`<h2 class="section-title">So wird's ausgeglichen</h2>`));
  const card = element(html`<div class="card list"></div>`);
  for (const s of settlements) {
    const involved = s.from_id === state.me.id || s.to_id === state.me.id;
    const from = memberById(s.from_id)?.name || 'Ehemalig';
    const to = memberById(s.to_id)?.name || 'Ehemalig';
    const text =
      s.from_id === state.me.id ? html`Du zahlst <b>${to}</b>` : s.to_id === state.me.id ? html`<b>${from}</b> zahlt dir` : html`<b>${from}</b> zahlt <b>${to}</b>`;
    const row = element(html`
      <div class="settle">
        <span class="pair">${avatar(s.from_id, 32)}${icon('arrow-right', 'arrow')}${avatar(s.to_id, 32)}</span>
        <span class="text">${text}</span>
        <span class="amount num">${eur(s.amount_cents)}</span>
      </div>`);
    if (involved) {
      const btn = element(html`<button type="button" class="btn btn-good btn-sm">${icon('handshake')} Erledigt</button>`);
      btn.addEventListener('click', async () => {
        const text = `${from} hat ${to} ${eur(s.amount_cents)} gezahlt? Dann wird das jetzt eingetragen.`;
        if (!(await confirmAction(text, { title: 'Ausgleich eintragen', ok: 'Eintragen', danger: false }))) return;
        attempt(async () => {
          await post('/api/expenses/settle', { from_id: s.from_id, to_id: s.to_id, amount: s.amount_cents / 100 });
          await refresh();
        }, 'Ausgleich eingetragen 🤝');
      });
      row.append(btn);
    }
    card.append(row);
  }
  box.append(card);
}

function renderBalances(box, balances) {
  const max = Math.max(1, ...balances.map((b) => Math.abs(b.balance_cents)));
  box.innerHTML = html`${balances.map((b) => {
    const pct = (Math.abs(b.balance_cents) / max) * 50;
    const m = memberById(b.member_id);
    return html`
      <div class="balance-row">
        ${avatar(b.member_id, 36)}
        <div>
          <strong class="small">${nameOf(b.member_id)}${m && !m.active ? ' (ausgezogen)' : ''}</strong>
          <div class="balance-bar"><span class="${b.balance_cents >= 0 ? 'plus' : 'minus'}" style="width:${pct}%"></span></div>
        </div>
        <span class="num ${b.balance_cents > 0 ? 'pos' : b.balance_cents < 0 ? 'neg' : 'muted'}" style="font-weight:800">${b.balance_cents > 0 ? '+' : b.balance_cents < 0 ? '−' : ''}${eur(Math.abs(b.balance_cents))}</span>
      </div>`;
  })}`;
}

function renderExpenses(box, expenses) {
  if (!expenses.length) {
    box.innerHTML = html`<div class="empty"><span class="big">💸</span><strong>Noch keine Ausgaben</strong>Trag ein, was du für alle ausgelegt hast – Nestwerk rechnet aus, wer wem was schuldet.</div>`;
    return;
  }
  let month = '';
  let card = null;
  for (const e of expenses) {
    const m = e.spent_on.slice(0, 7);
    if (m !== month) {
      month = m;
      box.append(element(html`<div class="month-head"><span>${formatMonth(`${m}-01`)}</span></div>`));
      card = element(html`<div class="card list"></div>`);
      box.append(card);
    }
    card.append(expenseRow(e));
  }
}

function expenseRow(e) {
  const myShare = e.shares.find((s) => s.member_id === state.me.id)?.share_cents || 0;
  const isSettle = e.kind === 'settlement';
  const split = state.household?.split_expenses;
  const solo = activeAdults().length < 2;
  const sub = isSettle
    ? `Ausgleich · ${formatDate(e.spent_on)}`
    : solo
      ? `${e.category} · ${formatDate(e.spent_on)}`
      : `${nameOf(e.paid_by)} ${e.paid_by === state.me.id ? 'hast' : 'hat'} bezahlt${split ? ` · für ${e.shares.length}` : ''} · ${formatDate(e.spent_on)}`;
  const row = element(html`
    <div class="item expense ${isSettle ? 'settlement' : ''}" role="button" tabindex="0">
      <span class="emoji-tile">${isSettle ? '🤝' : catIcon(e.category)}</span>
      <div class="item-main">
        <strong class="truncate">${e.title}</strong>
        <small class="truncate">${sub}</small>
      </div>
      <div class="amounts">
        <strong class="num">${eur(e.amount_cents)}</strong>
        ${!isSettle && myShare && split ? html`<small class="num">dein Teil ${eur(myShare)}</small>` : ''}
      </div>
    </div>`);
  row.addEventListener('click', () => (isSettle ? settlementOptions(e) : expenseSheet(e)));
  return row;
}

async function settlementOptions(e) {
  if (!(await confirmAction(`Ausgleich „${e.title}“ über ${eur(e.amount_cents)} löschen?`, { ok: 'Löschen' }))) return;
  attempt(async () => {
    await del(`/api/expenses/${e.id}`);
    await refresh();
  }, 'Gelöscht');
}

/**
 * Sheet zum Anlegen/Bearbeiten einer Ausgabe.
 *   prefill: { title, category, afterSave } – z. B. aus der Einkaufsliste
 */
export function expenseSheet(e = null, prefill = {}) {
  const members = activeAdults();
  const split = state.household?.split_expenses;
  const forIds = e && split ? e.shares.map((s) => s.member_id) : members.map((m) => m.id);
  const equal = e ? isEqualSplit(e) : true;
  const category = e?.category || prefill.category || 'Lebensmittel';

  openSheet({
    title: e ? 'Ausgabe bearbeiten' : 'Neue Ausgabe',
    submitLabel: e ? 'Speichern' : 'Eintragen',
    extraActions: e ? html`<button type="button" class="btn btn-danger" data-act="delete" aria-label="Löschen">${icon('trash-2')}</button>` : '',
    body: html`
      <label class="field"><span>Wofür?</span><input name="title" maxlength="80" value="${e?.title || prefill.title || ''}" placeholder="z. B. Wocheneinkauf" required></label>
      <div class="row2">
        <label class="field"><span>Betrag</span><input name="amount" inputmode="decimal" placeholder="0,00" value="${e ? centsToInput(e.amount_cents) : ''}" required></label>
        <label class="field"><span>Datum</span><input name="spent_on" type="date" value="${e?.spent_on || localISO()}" required></label>
      </div>
      <div class="field"><span>Kategorie</span></div>
      <div class="chips" style="margin-bottom:16px">
        ${categories.map((c) => html`<button type="button" class="chip" data-cat="${c.name}" aria-pressed="${c.name === category}">${c.icon} ${c.name}</button>`)}
      </div>
      <div ${members.length < 2 ? raw('hidden') : ''}>
        <div class="field"><span>Bezahlt von</span></div>
        ${memberChips('payer', [e?.paid_by || state.me.id], { multi: false, adultsOnly: true })}
      </div>
      <div ${split ? '' : raw('hidden')}>
        <div class="field" style="margin-top:16px"><span>Für wen?</span></div>
        ${memberChips('for', forIds, { adultsOnly: true })}
        <div class="segmented" style="margin:16px 0 12px">
          <button type="button" data-split="equal" aria-pressed="${equal}">Gleich aufteilen</button>
          <button type="button" data-split="custom" aria-pressed="${!equal}">Eigene Beträge</button>
        </div>
        <div id="splitArea"></div>
      </div>
      <div style="height:6px"></div>`,
    setup(form, close) {
      const area = $('#splitArea', form);
      const customValues = new Map(e ? e.shares.map((s) => [s.member_id, centsToInput(s.share_cents)]) : []);
      const mode = () => $('[data-split][aria-pressed="true"]', form).dataset.split;

      function drawSplit() {
        const ids = readChips(form, 'for');
        const amount = parseEuro(form.amount.value);
        if (mode() === 'equal') {
          const each = ids.length && amount > 0 ? Math.round((amount * 100) / ids.length) : 0;
          area.innerHTML = html`<p class="hint" style="margin:0 2px 14px">${ids.length ? `${ids.length} ${ids.length === 1 ? 'Person' : 'Personen'} · je ca. ${eur(each)}` : 'Wähle mindestens eine Person.'}</p>`;
          return;
        }
        area.innerHTML = html`<div class="split-rows">${ids.map((id) => html`
          <label class="split-row">${avatar(id, 32)}<span>${nameOf(id)}</span><input class="input" data-share="${id}" inputmode="decimal" placeholder="0,00" value="${customValues.get(id) || ''}"></label>`)}</div>
          <p class="hint" id="splitRest" style="margin:0 2px 14px"></p>`;
        $$('[data-share]', area).forEach((input) =>
          input.addEventListener('input', () => {
            customValues.set(Number(input.dataset.share), input.value);
            updateRest();
          })
        );
        updateRest();
      }

      function updateRest() {
        const hint = $('#splitRest', area);
        if (!hint) return;
        const total = Math.round((parseEuro(form.amount.value) || 0) * 100);
        const sum = $$('[data-share]', area).reduce((n, i) => n + Math.round((parseEuro(i.value || '0') || 0) * 100), 0);
        const rest = total - sum;
        hint.textContent = rest === 0 ? '✓ Die Beträge gehen genau auf.' : rest > 0 ? `Noch ${eur(rest)} zu verteilen` : `${eur(-rest)} zu viel verteilt`;
        hint.style.color = rest === 0 ? 'var(--good)' : 'var(--warn)';
      }

      wireChips(form, (group) => group === 'for' && drawSplit());
      $$('[data-cat]', form).forEach((b) =>
        b.addEventListener('click', () => $$('[data-cat]', form).forEach((x) => x.setAttribute('aria-pressed', x === b)))
      );
      $$('[data-split]', form).forEach((b) =>
        b.addEventListener('click', () => {
          $$('[data-split]', form).forEach((x) => x.setAttribute('aria-pressed', x === b));
          drawSplit();
        })
      );
      form.amount.addEventListener('input', () => (mode() === 'equal' ? drawSplit() : updateRest()));
      drawSplit();

      form.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
        if (!(await confirmAction(`„${e.title}“ über ${eur(e.amount_cents)} löschen?`, { ok: 'Löschen' }))) return;
        close();
        attempt(async () => {
          await del(`/api/expenses/${e.id}`);
          await refresh();
        }, 'Ausgabe gelöscht');
      });
    },
    async onSubmit(form) {
      const amount = parseEuro(form.amount.value);
      if (!(amount > 0)) throw new Error('Bitte einen gültigen Betrag eingeben, z. B. 12,50.');
      const [paidBy] = readChips(form, 'payer');
      const ids = readChips(form, 'for');
      const custom = $('[data-split][aria-pressed="true"]', form).dataset.split === 'custom';
      const shares = {};
      if (custom) {
        for (const input of $$('[data-share]', form)) {
          const v = parseEuro(input.value || '0');
          if (Number.isNaN(v)) throw new Error('Bitte die Beträge pro Person prüfen.');
          shares[input.dataset.share] = v;
        }
      }
      const payload = {
        title: form.title.value,
        amount,
        spent_on: form.spent_on.value,
        category: $('[data-cat][aria-pressed="true"]', form)?.dataset.cat,
        paid_by: paidBy,
        member_ids: ids,
        split: custom ? 'custom' : 'equal',
        shares
      };
      if (e) await put(`/api/expenses/${e.id}`, payload);
      else await post('/api/expenses', payload);
      if (prefill.afterSave) await prefill.afterSave();
      await refresh();
      toast(e ? 'Gespeichert' : 'Ausgabe eingetragen');
    }
  });
}

/** Wurde gleichmäßig aufgeteilt? (Anteile unterscheiden sich höchstens um 1 Cent) */
function isEqualSplit(e) {
  const values = e.shares.map((s) => s.share_cents);
  return Math.max(...values) - Math.min(...values) <= 1;
}
