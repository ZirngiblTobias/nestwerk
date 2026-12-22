# API-Referenz

JSON über HTTP. Fehler kommen immer als `{ "error": "Meldung auf Deutsch" }`.

- **Login:** Sitzungs-Cookie `nestwerk_session` (HttpOnly). Alle Endpunkte außer `/api/health` und `/api/auth/*` brauchen eine Anmeldung, sonst kommt `401`.
- **Ändernde Anfragen** (POST/PATCH/PUT/DELETE) müssen `Content-Type: application/json` senden (`415` sonst) und dürfen nicht von fremden Seiten kommen (`403`).
- Beträge in Anfragen in Euro (`12.5` oder `"12,50"`), in Antworten in Cent (`…_cents`). Datum `YYYY-MM-DD`.

| Status | Bedeutung |
|---|---|
| 400 | ungültige Eingabe |
| 401 | nicht angemeldet |
| 403 | keine Berechtigung / fremde Seite |
| 404 | nicht gefunden |
| 409 | Konflikt (z. B. offener Saldo beim Auszug) |
| 415 | kein JSON |
| 429 | zu viele Login-Fehlversuche |

## Konto

| Methode | Pfad | Body | Hinweise |
|---|---|---|---|
| GET | `/api/auth/status` | – | `{ setupDone, household: {name, mode, split_expenses, meal_slots, kid_approval}, members (Erwachsene), kids (Kinder mit PIN), me }` |
| POST | `/api/auth/setup` | `{ household, mode, kids: [{name, emoji, color}], starter, name, emoji, color, password }` | `mode`: familie, paar, wg, single; `kids` nur bei Familie; `starter` legt typische Aufgaben an. Nur, solange es noch keine Mitglieder gibt |
| POST | `/api/auth/login` | `{ member_id, password }` | setzt Cookie |
| POST | `/api/auth/kid-login` | `{ member_id, pin }` | Kinder mit PIN; setzt Cookie für eine Kinder-Sitzung |
| POST | `/api/auth/logout` | – | |
| GET | `/api/auth/invite/:token` | – | `{ valid, household }` |
| POST | `/api/auth/join` | `{ token, name, emoji, color, password }` | meldet an |

## Mitglieder & Haushalt

| Methode | Pfad | Body | Rechte |
|---|---|---|---|
| GET | `/api/members` | – | alle |
| PATCH | `/api/members/me` | `{ name?, emoji?, color? }` | alle |
| POST | `/api/members/me/password` | `{ current, next }` | alle; meldet andere Geräte ab |
| POST | `/api/members/children` | `{ name, emoji?, color?, pin? }` | Admin; Kinderprofil, optional mit 4-stelliger PIN |
| PATCH | `/api/members/:id` | Erwachsene: `{ role }`, Kinder: `{ name?, emoji?, color?, pin? }` | Admin; `pin: ""` entfernt die PIN und meldet das Kind ab |
| DELETE | `/api/members/:id` | – | Admin; Saldo muss 0 sein |
| GET / POST | `/api/invites` | – | Admin; POST liefert `{ token, path, expires_at }` |
| DELETE | `/api/invites/:id` | – | Admin |
| GET | `/api/household` | – | alle |
| PATCH | `/api/household` | `{ name?, mode?, split_expenses?, meal_slots?: ["breakfast","lunch","dinner"], kid_approval? }` | Admin; Moduswechsel setzt den Standard fürs Aufteilen, sofern nicht angegeben |

## Pinnwand

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/feed?before=<id>` | → `{ pinned, posts, hasMore, reactions }`, Beiträge mit `reactions: { "👍": [memberIds] }` |
| POST | `/api/feed` | `{ body }` |
| DELETE | `/api/feed/:id` | eigene oder als Admin |
| POST | `/api/feed/:id/pin` | an/aus |
| POST | `/api/feed/:id/reactions` | `{ emoji }` an/aus; erlaubt: 👍 ❤️ 😂 🎉 🙏 😮 |

## Putzplan

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/chores` | → `{ today, chores, leaderboard: { month, total }, history, pending (Meldungen der Kinder), pending_wishes }` |
| POST | `/api/chores` | `{ title, icon, points (1–5), interval_days (0–365, 0 = einmalig), member_ids, rotate, next_due }` |
| PATCH | `/api/chores/:id` | gleiche Felder, alle optional |
| DELETE | `/api/chores/:id` | Verlauf und Punkte bleiben |
| POST | `/api/chores/:id/done` | `{ member_id? }` → `{ log_id }` |
| POST | `/api/chores/:id/skip` | → `{ log_id }` |
| DELETE | `/api/chores/log/:logId` | nur letzter Eintrag der Aufgabe; eigene, von Kindern oder als Admin |
| POST | `/api/chores/log/:logId/approve` | Meldung eines Kindes bestätigen – Sterne zählen |
| POST | `/api/chores/log/:logId/reject` | ablehnen – Aufgabe wieder offen |

## Einkaufsliste

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/shopping` | → `{ open, done (7 Tage), suggestions }` |
| POST | `/api/shopping` | `{ name, note? }`, bei Duplikat `{ …, duplicate: true }` |
| PATCH | `/api/shopping/:id` | `{ name?, note?, done? }` |
| DELETE | `/api/shopping/:id` | |
| POST | `/api/shopping/clear-done` | erledigte entfernen |

## Finanzen

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/expenses` | → `{ split, categories, expenses (mit shares), balances, settlements, month: { total_cents, my_share_cents, by_category, by_member } }` |
| POST | `/api/expenses` | `{ title, amount, paid_by, category, spent_on, split: "equal", member_ids }` oder `split: "custom", shares: { "<id>": Euro }` |
| PUT | `/api/expenses/:id` | wie POST; Ersteller, Zahler oder Admin |
| DELETE | `/api/expenses/:id` | Ersteller, Zahler oder Admin |
| POST | `/api/expenses/settle` | `{ from_id, to_id, amount }` |

## Kinder-Bereich (nur Kinder-Sitzung)

Kinder-Sitzungen erhalten auf allen anderen Endpunkten `403`.

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/kids/me` | → `{ today, household, me, stars: { earned, spent, reserved, available }, chores, pending, recent, rewards, redemptions }` |
| POST | `/api/kids/chores/:id/done` | → `{ log_id, pending }` – mit Bestätigungspflicht `pending: true` |
| POST | `/api/kids/rewards/:id/redeem` | Wunsch anfragen; Sterne werden reserviert |

## Belohnungen (Eltern)

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/rewards` | → `{ rewards, redemptions, balances }` |
| POST | `/api/rewards` | `{ title, icon?, cost }` |
| PATCH | `/api/rewards/:id` | `{ title?, icon?, cost? }` |
| DELETE | `/api/rewards/:id` | ausblenden |
| POST | `/api/rewards/:id/redeem` | `{ member_id }` – direkt für ein Kind einlösen |
| POST | `/api/rewards/redemptions/:id/approve` | Wunsch einlösen |
| POST | `/api/rewards/redemptions/:id/reject` | ablehnen, Sterne wieder frei |

## Essensplan

| Methode | Pfad | Body |
|---|---|---|
| GET | `/api/meals?week=YYYY-MM-DD` | → `{ today, week_start (Montag), days, slots, meals (mit attendance), dishes }` |
| PUT | `/api/meals` | `{ day, slot, title, cook_id?, note?, ingredients? }` – setzt den Platz (Tag + Mahlzeit); Gericht wird automatisch gesammelt |
| DELETE | `/api/meals/:id` | |
| POST | `/api/meals/:id/attendance` | `{ status: "in" \| "out" \| null }` |
| POST | `/api/meals/copy-week` | `{ from, to }` – nur freie Plätze |
| POST | `/api/meals/shopping` | `{ week }` oder `{ meal_id }` → `{ added, skipped }` |
| GET | `/api/dishes` | Gerichte-Sammlung |
| POST | `/api/dishes` | `{ name, icon?, ingredients? }` |
| PATCH | `/api/dishes/:id` | `{ name?, icon?, ingredients?, favorite? }` – Umbenennen ändert auch geplante Mahlzeiten |
| DELETE | `/api/dishes/:id` | |

Zutaten: eine pro Zeile, Format `Zutat, Menge` (z. B. `Hackfleisch, 400 g`).

## Backup (Admin)

| Methode | Pfad | |
|---|---|---|
| GET | `/api/backup` | JSON-Datei `nestwerk-backup-JJJJ-MM-TT.json` |
| POST | `/api/restore` | Inhalt einer Backup-Datei; ersetzt alles, beendet alle Sitzungen |

## Beispiel mit curl

```bash
# anmelden und Cookie speichern
curl -c cookie.txt -H 'Content-Type: application/json' -d '{"member_id":1,"password":"…"}' http://localhost:3000/api/auth/login
# Einkaufsliste lesen
curl -b cookie.txt http://localhost:3000/api/shopping
# Artikel hinzufügen
curl -b cookie.txt -H 'Content-Type: application/json' -d '{"name":"Milch","note":"2 Liter"}' http://localhost:3000/api/shopping
```
