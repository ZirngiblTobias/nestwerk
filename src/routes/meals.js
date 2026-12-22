'use strict';

/**
 * Essensplan
 *   GET    /api/meals?week=YYYY-MM-DD        – Woche (ab Montag) mit Mahlzeiten, Teilnahme, Gerichte-Sammlung
 *   PUT    /api/meals                        – Mahlzeit setzen { day, slot, title, cook_id?, note?, ingredients? }
 *   DELETE /api/meals/:id
 *   POST   /api/meals/:id/attendance         – { status: 'in' | 'out' | null } für mich
 *   POST   /api/meals/copy-week              – { from, to } Wochenplan übernehmen (nur leere Plätze)
 *   POST   /api/meals/shopping               – { week } oder { meal_id }: Zutaten auf die Einkaufsliste
 *
 * Gerichte-Sammlung
 *   GET    /api/dishes
 *   POST   /api/dishes                       – { name, icon?, ingredients? }
 *   PATCH  /api/dishes/:id                   – { name?, icon?, ingredients?, favorite? }
 *   DELETE /api/dishes/:id
 *
 * Jede geplante Mahlzeit landet automatisch in der Gerichte-Sammlung (gleicher Name =
 * gleiches Gericht). Zutaten stehen am Gericht, eine pro Zeile im Format "Zutat, Menge".
 */

const express = require('express');
const { addDays, mondayOf } = require('../dates');
const { readHousehold, SLOTS } = require('../household');
const { createShoppingService, keyOf } = require('../shopping-service');
const { badRequest, notFound, parseId, cleanText, validDate, cleanEmoji } = require('../validation');

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const weekdayOf = (iso) => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];

function mealRoutes({ db, today, activity }) {
  const router = express.Router();
  const shopping = createShoppingService(db);

  const mealsBetween = db.prepare('SELECT * FROM meals WHERE day >= ? AND day <= ? ORDER BY day, slot');
  const attendanceFor = db.prepare('SELECT meal_id, member_id, status FROM meal_attendance WHERE meal_id IN (SELECT value FROM json_each(?))');
  const allDishes = db.prepare('SELECT * FROM dishes ORDER BY favorite DESC, times_planned DESC, name');
  const dishByKey = db.prepare('SELECT * FROM dishes WHERE key = ?');
  const insertDish = db.prepare('INSERT INTO dishes(key, name, icon, ingredients) VALUES (?, ?, ?, ?)');
  const setIngredients = db.prepare('UPDATE dishes SET ingredients = ? WHERE id = ?');
  const countPlanned = db.prepare('UPDATE dishes SET times_planned = times_planned + 1 WHERE id = ?');
  const getDish = db.prepare('SELECT * FROM dishes WHERE id = ?');
  const mealAt = db.prepare('SELECT * FROM meals WHERE day = ? AND slot = ?');
  const getMeal = db.prepare('SELECT * FROM meals WHERE id = ?');
  const insertMeal = db.prepare('INSERT INTO meals(day, slot, title, dish_id, cook_id, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const updateMeal = db.prepare('UPDATE meals SET title = ?, dish_id = ?, cook_id = ?, note = ? WHERE id = ?');
  const deleteMeal = db.prepare('DELETE FROM meals WHERE id = ?');
  const getActiveMember = db.prepare('SELECT id, name FROM members WHERE id = ? AND active = 1');
  const setAttendance = db.prepare(`
    INSERT INTO meal_attendance(meal_id, member_id, status) VALUES (?, ?, ?)
    ON CONFLICT(meal_id, member_id) DO UPDATE SET status = excluded.status
  `);
  const clearAttendance = db.prepare('DELETE FROM meal_attendance WHERE meal_id = ? AND member_id = ?');

  /** Gericht zum Namen finden oder anlegen. */
  function dishFor(title) {
    const key = keyOf(title);
    const existing = dishByKey.get(key);
    if (existing) return existing;
    const info = insertDish.run(key, title, '🍽️', '');
    return getDish.get(info.lastInsertRowid);
  }

  router.get('/', (req, res) => {
    const todayISO = today();
    const start = mondayOf(validDate(req.query.week) ? req.query.week : todayISO);
    const end = addDays(start, 6);
    const meals = mealsBetween.all(start, end);
    const attendance = meals.length ? attendanceFor.all(JSON.stringify(meals.map((m) => m.id))) : [];
    const byMeal = new Map();
    for (const a of attendance) {
      if (!byMeal.has(a.meal_id)) byMeal.set(a.meal_id, {});
      byMeal.get(a.meal_id)[a.member_id] = a.status;
    }
    res.json({
      today: todayISO,
      week_start: start,
      days: Array.from({ length: 7 }, (_, i) => addDays(start, i)),
      slots: readHousehold(db).meal_slots,
      meals: meals.map((m) => ({ ...m, attendance: byMeal.get(m.id) || {} })),
      dishes: allDishes.all()
    });
  });

  router.put('/', (req, res) => {
    const body = req.body || {};
    const day = body.day;
    const slot = body.slot;
    const title = cleanText(body.title, 80);
    if (!validDate(day)) throw badRequest('Ungültiger Tag.');
    if (!SLOTS.includes(slot)) throw badRequest('Ungültige Mahlzeit.');
    if (!title) throw badRequest('Was gibt es zu essen?');
    const cook = body.cook_id ? getActiveMember.get(parseId(body.cook_id)) : null;
    if (body.cook_id && !cook) throw badRequest('Unbekannte Person.');
    const note = cleanText(body.note, 200);

    const { meal, created } = db.transaction(() => {
      const dish = dishFor(title);
      if (typeof body.ingredients === 'string') setIngredients.run(cleanText(body.ingredients, 2000), dish.id);
      const existing = mealAt.get(day, slot);
      if (existing) {
        if (existing.dish_id !== dish.id) countPlanned.run(dish.id);
        updateMeal.run(title, dish.id, cook?.id ?? null, note, existing.id);
        return { meal: getMeal.get(existing.id), created: false };
      }
      countPlanned.run(dish.id);
      const info = insertMeal.run(day, slot, title, dish.id, cook?.id ?? null, note, req.member.id);
      return { meal: getMeal.get(info.lastInsertRowid), created: true };
    })();

    if (created && cook && readHousehold(db).mode !== 'single') {
      activity(cook.id, '🍳', `${cook.name} kocht am ${weekdayOf(day)}: ${title}`);
    }
    res.json(meal);
  });

  router.delete('/:id', (req, res) => {
    deleteMeal.run(parseId(req.params.id));
    res.status(204).end();
  });

  router.post('/:id/attendance', (req, res) => {
    const meal = getMeal.get(parseId(req.params.id));
    if (!meal) throw notFound('Mahlzeit nicht gefunden.');
    const status = req.body?.status ?? null;
    if (status === null) clearAttendance.run(meal.id, req.member.id);
    else if (['in', 'out'].includes(status)) setAttendance.run(meal.id, req.member.id, status);
    else throw badRequest('Ungültiger Status.');
    res.json({ ok: true });
  });

  router.post('/copy-week', (req, res) => {
    const from = req.body?.from;
    const to = req.body?.to;
    if (!validDate(from) || !validDate(to)) throw badRequest('Ungültige Woche.');
    const fromStart = mondayOf(from);
    const toStart = mondayOf(to);
    if (fromStart === toStart) throw badRequest('Bitte eine andere Woche wählen.');
    const copied = db.transaction(() => {
      let n = 0;
      mealsBetween.all(fromStart, addDays(fromStart, 6)).forEach((m) => {
        const offset = Math.round((Date.parse(`${m.day}T12:00:00Z`) - Date.parse(`${fromStart}T12:00:00Z`)) / 86_400_000);
        const targetDay = addDays(toStart, offset);
        if (mealAt.get(targetDay, m.slot)) return;
        insertMeal.run(targetDay, m.slot, m.title, m.dish_id, m.cook_id, m.note, req.member.id);
        if (m.dish_id) countPlanned.run(m.dish_id);
        n++;
      });
      return n;
    })();
    res.json({ copied });
  });

  router.post('/shopping', (req, res) => {
    let meals;
    if (req.body?.meal_id) {
      const meal = getMeal.get(parseId(req.body.meal_id));
      if (!meal) throw notFound('Mahlzeit nicht gefunden.');
      meals = [meal];
    } else {
      const start = mondayOf(validDate(req.body?.week) ? req.body.week : today());
      // nur heute und die kommenden Tage der Woche – Vergangenes muss nicht mehr gekauft werden
      const from = start < today() ? today() : start;
      meals = mealsBetween.all(from, addDays(start, 6));
    }
    const result = db.transaction(() => {
      let added = 0;
      let skipped = 0;
      const seen = new Set();
      for (const meal of meals) {
        const dish = meal.dish_id ? getDish.get(meal.dish_id) : null;
        for (const line of String(dish?.ingredients || '').split('\n')) {
          const { name, note } = shopping.parseLine(line);
          if (!name || seen.has(keyOf(name))) continue;
          seen.add(keyOf(name));
          const { duplicate } = shopping.add(name, note, req.member.id);
          if (duplicate) skipped++;
          else added++;
        }
      }
      return { added, skipped };
    })();
    res.json(result);
  });

  return router;
}

function dishRoutes({ db }) {
  const router = express.Router();
  const allDishes = db.prepare('SELECT * FROM dishes ORDER BY favorite DESC, times_planned DESC, name');
  const getDish = db.prepare('SELECT * FROM dishes WHERE id = ?');
  const dishByKey = db.prepare('SELECT * FROM dishes WHERE key = ?');
  const insertDish = db.prepare('INSERT INTO dishes(key, name, icon, ingredients) VALUES (?, ?, ?, ?)');
  const updateDish = db.prepare('UPDATE dishes SET key = ?, name = ?, icon = ?, ingredients = ?, favorite = ? WHERE id = ?');
  const renameMeals = db.prepare('UPDATE meals SET title = ? WHERE dish_id = ?');
  const deleteDish = db.prepare('DELETE FROM dishes WHERE id = ?');

  router.get('/', (_req, res) => res.json(allDishes.all()));

  router.post('/', (req, res) => {
    const name = cleanText(req.body?.name, 80);
    if (!name) throw badRequest('Wie heißt das Gericht?');
    if (dishByKey.get(keyOf(name))) throw badRequest('Dieses Gericht gibt es schon.');
    const info = insertDish.run(keyOf(name), name, cleanEmoji(req.body?.icon, '🍽️'), cleanText(req.body?.ingredients, 2000));
    res.status(201).json(getDish.get(info.lastInsertRowid));
  });

  router.patch('/:id', (req, res) => {
    const dish = getDish.get(parseId(req.params.id));
    if (!dish) throw notFound('Gericht nicht gefunden.');
    const body = req.body || {};
    const name = body.name === undefined ? dish.name : cleanText(body.name, 80);
    if (!name) throw badRequest('Wie heißt das Gericht?');
    const other = dishByKey.get(keyOf(name));
    if (other && other.id !== dish.id) throw badRequest('Ein Gericht mit diesem Namen gibt es schon.');
    db.transaction(() => {
      updateDish.run(
        keyOf(name),
        name,
        body.icon === undefined ? dish.icon : cleanEmoji(body.icon, dish.icon),
        body.ingredients === undefined ? dish.ingredients : cleanText(body.ingredients, 2000),
        body.favorite === undefined ? dish.favorite : body.favorite ? 1 : 0,
        dish.id
      );
      if (name !== dish.name) renameMeals.run(name, dish.id);
    })();
    res.json(getDish.get(dish.id));
  });

  router.delete('/:id', (req, res) => {
    deleteDish.run(parseId(req.params.id)); // geplante Mahlzeiten behalten ihren Titel
    res.status(204).end();
  });

  return router;
}

module.exports = { mealRoutes, dishRoutes };
