'use strict';

/** Artikel zur Einkaufsliste hinzufügen – genutzt von der Einkaufsliste und vom Essensplan. */

const keyOf = (name) => String(name).trim().toLocaleLowerCase('de-DE');

function createShoppingService(db) {
  const openItems = db.prepare('SELECT * FROM shopping_items WHERE done = 0 ORDER BY id DESC');
  const insertItem = db.prepare('INSERT INTO shopping_items(name, note, added_by) VALUES (?, ?, ?)');
  const getItem = db.prepare('SELECT * FROM shopping_items WHERE id = ?');
  const remember = db.prepare(`
    INSERT INTO shopping_history(key, name) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET times = times + 1, last_added = CURRENT_TIMESTAMP, name = excluded.name
  `);

  // Vergleich in JavaScript, weil SQLites lower() keine Umlaute kennt ("Äpfel")
  const findOpen = (name) => openItems.all().find((i) => keyOf(i.name) === keyOf(name));

  /** Gibt { item, duplicate } zurück. */
  function add(name, note, memberId) {
    const existing = findOpen(name);
    if (existing) return { item: existing, duplicate: true };
    const info = insertItem.run(name, note, memberId);
    remember.run(keyOf(name), name);
    return { item: getItem.get(info.lastInsertRowid), duplicate: false };
  }

  /** "Mehl, 500 g" -> { name: "Mehl", note: "500 g" } */
  function parseLine(line) {
    const [name, ...rest] = String(line).split(',');
    return { name: name.trim().slice(0, 80), note: rest.join(',').trim().slice(0, 120) };
  }

  return { add, parseLine, openItems, keyOf };
}

module.exports = { createShoppingService, keyOf };
