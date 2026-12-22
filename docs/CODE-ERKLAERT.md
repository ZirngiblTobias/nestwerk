# So funktioniert Nestwerk

Diese Anleitung erklärt den Aufbau der App. Wer Hauskontor kennt: Das Grundgerüst ist dasselbe (Node.js, Express, SQLite, Vanilla JavaScript). Neu sind mehrere Benutzer mit Login, Haushaltsformen, Echtzeit-Abgleich und fünf Fachbereiche.

## Inhalt

1. [Das große Bild](#1-das-große-bild)
2. [Ordnerstruktur](#2-ordnerstruktur)
3. [Anmeldung und Sicherheit](#3-anmeldung-und-sicherheit)
4. [Datenmodell](#4-datenmodell)
5. [Die Bereiche](#5-die-bereiche)
6. [Frontend](#6-frontend)
7. [Tests und Demo](#7-tests-und-demo)
8. [Erweitern (Kochrezepte)](#8-erweitern-kochrezepte)

## 1. Das große Bild

```text
iPhone / Browser  ──HTTP + JSON + Sitzungs-Cookie──▶  Node.js (Express)  ──SQL──▶  SQLite-Datei
 public/                                                server.js, src/                data/nestwerk.db
```

- **Eine Installation = ein Haushalt.** Es gibt keine Mandanten, keine Registrierung von außen. Wer rein darf, bekommt eine Einladung.
- **Haushaltsform** (`household.mode`: familie, paar, wg, single) steuert Begriffe, sichtbare Tabs, Startaufgaben und ob Ausgaben aufgeteilt werden. Logik im Backend: `src/household.js`, Begriffe im Frontend: `public/js/terms.js`.
- **Jede Person hat ein eigenes Login.** Der Server weiß bei jeder Anfrage, wer sie stellt (`req.member`). Darauf beruhen Rechte („nur eigene Beiträge löschen“), Punkte und Salden.
- **Abgleich per Polling:** Jedes Gerät fragt alle 20 Sekunden und beim Zurückkehren in die App nach Neuigkeiten. Das ist einfacher und robuster als WebSockets und für einen Haushalt völlig ausreichend.

## 2. Ordnerstruktur

```text
server.js                  Start: Konfiguration aus Umgebungsvariablen, Server starten
src/
  create-app.js            Middleware-Reihenfolge, Routen einhängen, Fehler-Handler
  db.js                    Tabellen und Migrationen
  auth.js                  Sitzungen (Cookie), requireMember/requireAdmin, Login-Bremse
  crypto-utils.js          Passwort-Hashing (scrypt) und Tokens
  security.js              Sicherheitsheader, CSRF-Schutz
  validation.js            Eingabeprüfung, Euro → Cent, Fehlerklassen
  money.js                 Aufteilen, Salden, Ausgleichsvorschläge (rein rechnerisch)
  dates.js                 Datum in der eingestellten Zeitzone
  activity.js              automatische Pinnwand-Meldungen
  household.js             Haushaltsformen, Einstellungen, Startaufgaben
  shopping-service.js      Artikel hinzufügen (Einkaufsliste + Essensplan)
  chore-service.js         Aufgabe erledigen/melden/überspringen/zurücknehmen (Eltern + Kinder)
  rewards-service.js       Sterne-Konto eines Kindes
  routes/
    account.js             Einrichtung, Login, Einladungen, Mitglieder, Haushalt
    feed.js                Pinnwand
    chores.js              Putzplan
    shopping.js            Einkaufsliste
    expenses.js            Ausgaben
    meals.js               Essensplan und Gerichte-Sammlung
    kids.js                Kinder-Bereich (nur Kinder-Sitzungen)
    rewards.js             Belohnungen verwalten (Eltern)
    backup.js              Export/Import
public/
  index.html               Grundgerüst: Kopf, Tab-Leiste, Bottom-Sheet, Bestätigungsdialog
  styles.css               komplettes Design (hell/dunkel)
  js/main.js               Start, Anmeldestatus, Tabs, Polling, Badges
  js/auth.js               Einrichtung, Login, Einzug
  js/state.js              wer bin ich, Mitglieder, Avatar-Helfer
  js/ui.js                 Toasts mit Rückgängig, Bottom-Sheet, Rückfragen, Personen-Chips
  js/profile.js            Profilfelder (Name, Emoji, Farbe, Passwort)
  js/terms.js              Begriffe je Haushaltsform („Sterne“ statt „Punkte“ bei Familien …)
  js/kids.js               Kinder-Ansicht (große Karten, Sterne, Belohnungen)
  js/utils.js              Geld, Datum, sicheres HTML
  js/views/*.js            ein Modul pro Tab
test/                      API- und Rechentests
demo/                      Browser-Demo (echter Server-Code + SQLite als WebAssembly)
```

## 3. Anmeldung und Sicherheit

### Sitzungen

1. Beim Login prüft der Server das Passwort (`verifyPassword`).
2. Er erzeugt ein zufälliges Token (32 Byte) und speichert **nur dessen SHA-256-Hash** in `sessions`.
3. Das Token selbst geht als Cookie `nestwerk_session` an den Browser: `HttpOnly` (JavaScript kommt nicht heran), `SameSite=Lax`, 90 Tage gültig, mit HTTPS auch `Secure`.
4. Bei jeder Anfrage hasht `requireMember()` das Cookie und sucht die Sitzung. So wird `req.member` gesetzt.

Selbst mit einer Kopie der Datenbank kann sich also niemand einloggen: Passwörter sind gehasht, Tokens ebenfalls.

### Passwörter

`crypto.scryptSync` mit 16 Byte Zufallssalz. Gespeichert wird `scrypt$<salt>$<hash>`. Der Vergleich nutzt `timingSafeEqual`.

### Einladungen

Wie Sitzungen: Der Link enthält ein Zufalls-Token, gespeichert wird nur der Hash. Eine Einladung gilt 7 Tage und wird beim Einzug als benutzt markiert (`used_by`).

### Weitere Schutzmaßnahmen

| Schutz | Wo | Wogegen |
|---|---|---|
| Ändernde Anfragen nur mit `Content-Type: application/json`, Origin muss passen | `security.js` | CSRF (fremde Seiten lösen Aktionen aus) |
| Login-Bremse: 8 Fehlversuche je IP+Person in 15 Min. | `auth.js` | Passwort-Raten |
| Content-Security-Policy, `X-Frame-Options` | `security.js` | eingeschleuste Skripte, Clickjacking |
| `html`…``-Template escaped alle Werte | `public/js/utils.js` | XSS über Beiträge oder Namen |
| SQL nur mit Platzhaltern | überall | SQL-Injection |
| Rechteprüfung serverseitig | Routen | Manipulation im Browser |
| Container als Benutzer `node` | `Dockerfile` | Schaden bei einer Lücke begrenzen |

### Reihenfolge in `create-app.js`

```text
Sicherheitsheader → /api ohne Cache → /api/health → CSRF-Schutz → Backup-Routen (25 MB)
→ JSON-Parser → /api/auth (öffentlich) → requireMember → alle übrigen /api-Routen
→ statische Dateien → index.html (auch für /einladung/…) → Fehler-Handler
```

## 4. Datenmodell

```text
household        id=1, name, mode, split_expenses, meal_slots   (genau eine Zeile)
members          name, emoji, color, password_hash, role (admin|member), kind (adult|child), active
sessions         token_hash, member_id, expires_at
invites          token_hash, created_by, expires_at, used_by

posts            member_id, kind (post|activity), icon, body, pinned
post_reactions   post_id, member_id, emoji           (Primärschlüssel aus allen dreien)

chores           title, icon, points 1–5, interval_days (0 = einmalig), next_due, rotate, assignee_id, active
chore_members    chore_id, member_id, position       (Reihenfolge der Rotation)
chore_log        chore_title/icon (Kopie), member_id, action (done|skipped), points, done_on,
                 prev_due, prev_assignee_id, prev_active   (für Rückgängig)

shopping_items   name, note, added_by, done, done_by, done_at
shopping_history key (kleingeschrieben), name, times     (für Vorschläge)

expenses         kind (expense|settlement), title, amount_cents, category, paid_by, spent_on, created_by
expense_shares   expense_id, member_id, share_cents

dishes           key (kleingeschrieben, eindeutig), name, icon, ingredients, favorite, times_planned
meals            day, slot (breakfast|lunch|dinner), title, dish_id, cook_id, note   – eindeutig je (day, slot)
meal_attendance  meal_id, member_id, status (in|out)
```

rewards             title, icon, cost (Sterne), active
reward_redemptions  member_id, title/icon/cost (Kopie), status (pending|approved|rejected), requested_by, decided_by

**Kinderprofile** sind Mitglieder mit `kind = 'child'`. Statt eines Passworts kann eine 4-stellige PIN gesetzt sein (gespeichert wie ein Passwort mit scrypt in `password_hash`; leer = keine PIN). Ohne PIN können sie sich nicht anmelden. Sie zahlen nie und werden bei Ausgaben nie belastet, tauchen aber im Putzplan, in der Rangliste und als Köche auf.

**Mitglieder werden nie gelöscht**, sondern auf `active = 0` gesetzt. So bleiben Beiträge, Punkte und vor allem die Finanzhistorie korrekt.

**Geld immer in ganzen Cent**, Datumswerte als `YYYY-MM-DD`-Text (direkt vergleichbar).

## 5. Die Bereiche

### Pinnwand (`routes/feed.js`)

- Eigene Beiträge (`kind = 'post'`) und automatische Meldungen (`kind = 'activity'`). Letztere schreibt `activity()` aus anderen Routen heraus, etwa beim Erledigen einer Aufgabe.
- Angepinnte Beiträge kommen zuerst, danach seitenweise 40 Einträge (`?before=<id>`).
- Reaktionen sind ein Schalter: gleiche Reaktion nochmal = weg.

### Putzplan (`routes/chores.js`)

**Erledigen:**

```text
1. Log-Eintrag mit Punkten anlegen und den alten Zustand merken (prev_due, prev_assignee, prev_active)
2. next_due = heute + interval_days   (einmalige Aufgaben: active = 0)
3. Rotation an: zuständig ist die Person NACH dem Erledigenden in chore_members.position
```

Hilft jemand außer der Reihe aus, ist danach die Person nach ihm dran. Das ist fair, weil er die Arbeit ja gemacht hat.

**Überspringen:** neuer Termin = heute + Intervall, die nächste Person ist dran, keine Punkte.

**Rückgängig:** Nur der jeweils letzte Eintrag einer Aufgabe lässt sich zurücknehmen. Dabei wird der gemerkte Zustand wiederhergestellt. Erlaubt ist das für eigene Einträge oder für Admins.

**Punkte:** Summe aus `chore_log` mit `action = 'done'`, getrennt nach Monat und insgesamt.

### Einkaufsliste (`routes/shopping.js`)

- Doppelte offene Artikel werden erkannt („Äpfel“ = „äpfel“). Der Vergleich passiert in JavaScript, weil SQLites `lower()` keine Umlaute kennt.
- Jeder neue Artikel erhöht den Zähler in `shopping_history`. Daraus entstehen die Vorschläge (häufigste zuerst, ohne die schon offenen).
- „Als Ausgabe“ im Frontend öffnet das Ausgaben-Formular vorausgefüllt und räumt nach dem Speichern den Wagen auf.

### Finanzen (`routes/expenses.js`, `money.js`)

```text
Saldo = Summe(bezahlt) − Summe(eigene Anteile)      > 0 bekommt Geld, < 0 schuldet
```

- **Gleich aufteilen:** `splitEqual()` verteilt Rest-Cent reihum, 10,00 € auf drei Personen ergibt 3,34 + 3,33 + 3,33.
- **Eigene Beträge:** Die Summe muss exakt zum Gesamtbetrag passen, sonst gibt es eine verständliche Fehlermeldung.
- **Ausgleich:** Eine Zahlung von A an B wird als Ausgabe gebucht, die A bezahlt hat und die zu 100 % B gehört. Dadurch bleibt die Saldo-Formel überall gleich.
- **Vorschläge:** `suggestSettlements()` lässt gierig den größten Schuldner an den größten Gläubiger zahlen. Das ergibt höchstens (Personen − 1) Zahlungen.
- Ändern und Löschen dürfen Ersteller, Zahler oder Admin.

### Haushaltsformen (`household.js`, `terms.js`)

| | Familie | Pärchen | WG | Single |
|---|---|---|---|---|
| Ausgaben aufteilen (Standard) | nein | ja | ja | nein |
| Tabs | alle 5 | alle 5 | alle 5 | ohne Pinnwand |
| Putzplan heißt | Aufgaben | Putzplan | Putzplan | Aufgaben |
| Punkte heißen | Sterne ⭐ | Punkte | Punkte | – (ausgeblendet) |
| Einladungen | Elternteil | Partner:in | Mitbewohner | keine |

Ist **Aufteilen aus**, speichert `routes/expenses.js` jede Ausgabe mit einem einzigen Anteil für die zahlende Person. Salden bleiben dadurch 0, und das Frontend zeigt statt „Wer schuldet wem“ eine Übersicht nach Kategorie und Person. Beim Wechsel der Haushaltsform wird der Standard der neuen Form übernommen, außer man gibt ihn ausdrücklich an.

**Startaufgaben:** `STARTER_CHORES` in `household.js` legt je Form 5–6 typische Aufgaben an. Die Angabe `who` (all, adults, kids) bestimmt, wer mitmacht. Kommt später ein Erwachsener per Einladung dazu, wird er bei allen Aufgaben ergänzt, an denen bis dahin alle Erwachsenen beteiligt waren.

### Kinder-Ansicht, Bestätigung und Belohnungen

**Anmeldung:** `POST /api/auth/kid-login` prüft die PIN mit derselben Login-Bremse wie bei Passwörtern (8 Fehlversuche in 15 Minuten). Die Sitzung funktioniert technisch wie bei Erwachsenen, `req.member.kind` ist aber `'child'`.

**Rechte:** In `create-app.js` hängen alle Routen außer `/api/kids` hinter `requireAdult`. Eine Kinder-Sitzung kann also weder Finanzen noch Pinnwand oder Einstellungen lesen. Umgekehrt verlangt `/api/kids` mit `requireChild` eine Kinder-Sitzung.

**Melden und Bestätigen** (`chore-service.js`): Meldet ein Kind eine Aufgabe, läuft dieselbe Logik wie beim Erledigen (neuer Termin, Rotation). Ist `household.kid_approval` an, wird der Log-Eintrag aber mit `action = 'pending'` gespeichert. Die Rangliste und das Sterne-Konto zählen nur `'done'`. Bestätigen macht aus `'pending'` ein `'done'`. Ablehnen nimmt den Eintrag zurück und stellt den vorherigen Zustand der Aufgabe wieder her (wie Rückgängig).

**Sterne-Konto** (`rewards-service.js`):

```text
verfügbar = verdient (bestätigte Aufgaben) − eingelöst (approved) − reserviert (pending)
```

Wünscht sich ein Kind eine Belohnung, entsteht eine Anfrage mit `status = 'pending'`. Die Sterne sind damit reserviert, und das Kind kann sie nicht doppelt ausgeben. Eltern lösen ein (`approved`) oder lehnen ab (`rejected`, die Sterne werden wieder frei). Titel, Symbol und Preis werden in der Anfrage kopiert, spätere Änderungen an der Belohnung verändern den Verlauf also nicht.

**Migration 4** baut `chore_log` neu auf, weil SQLite die CHECK-Bedingung für `action` nicht nachträglich ändern kann: neue Tabelle anlegen, Daten kopieren, alte löschen, umbenennen.

### Essensplan (`routes/meals.js`)

- Pro Tag und Mahlzeit (`slot`) gibt es höchstens einen Eintrag. `PUT /api/meals` legt an oder überschreibt.
- Jeder Titel wird über einen kleingeschriebenen Schlüssel einem **Gericht** zugeordnet oder legt eins an. So wächst die Gerichte-Sammlung von selbst, und `times_planned` zählt mit.
- Zutaten gehören zum Gericht, nicht zum einzelnen Termin. Pro Zeile gibt es eine Zutat im Format „Zutat, Menge“. `POST /api/meals/shopping` zerlegt die Zeilen mit demselben Parser wie die Einkaufsliste, überspringt Doppeltes und berücksichtigt bei einer ganzen Woche nur heute und die kommenden Tage.
- „Vorwoche übernehmen“ kopiert nur in freie Plätze, überschreibt also nichts.

## 6. Frontend

### Start (`main.js`)

```text
GET /api/auth/status
 ├─ noch nicht eingerichtet  → Einrichtung (auth.js)
 ├─ Pfad /einladung/<token>  → Einzug
 ├─ nicht angemeldet         → Login-Kacheln
 └─ angemeldet               → App: Tab aus dem #hash, Polling starten
```

Antwortet der Server irgendwo mit 401 (z. B. Sitzung abgelaufen, Person ausgezogen), springt die App automatisch zurück zum Login.

### Views

Jeder Tab ist ein Modul in `js/views/` mit derselben Form:

```js
export const title = 'Putzplan';
export const fab = { label: 'Aufgabe', icon: 'plus', onClick: () => … };   // oder null
export const load = () => get('/api/chores');                              // Daten holen
export function render(root, data) { … }                                   // zeichnen
```

`refresh()` lädt den aktuellen Tab neu und zeichnet ihn. Das passiert nach jeder Aktion und beim Polling. Während ein Sheet offen ist oder jemand tippt, wird nicht abgeglichen.

### Bausteine (`ui.js`)

- `openSheet({ title, body, onSubmit, setup })`: ein einziges Bottom-Sheet für alle Formulare. Wirft `onSubmit` einen Fehler, erscheint er im Sheet.
- `toast(text, { action })`: Hinweis, optional mit Knopf (z. B. **Rückgängig** beim Putzplan).
- `confirmAction(text)`: eigener Bestätigungsdialog, gibt ein Promise zurück.
- `memberChips()`, `wireChips()`, `readChips()`: Personenauswahl als antippbare Chips.

### Design (`styles.css`)

Warme Farbpalette über CSS-Variablen, `[data-theme='dark']` überschreibt sie. Abgerundete Systemschrift (`ui-rounded`, auf dem iPhone SF Pro Rounded), schwebende Tab-Leiste, Bottom-Sheets, große Touch-Ziele (mind. 44 px), 16-px-Eingaben gegen Safari-Zoom und Safe-Area-Abstände für Notch und Home-Balken.

## 7. Tests und Demo

```bash
npm test
```

- `test/money.test.js`: Aufteilen ohne Cent-Verlust, Salden, Ausgleich.
- `test/api.test.js`: Echte App mit In-Memory-Datenbank und mehreren „Browsern“ mit eigenem Cookie. Geprüft werden Einrichtung, Login, Logout, Einladungen, Login-Bremse, CSRF, Putzplan mit Rotation und Rückgängig, Einkaufsliste mit Umlauten, Ausgaben mit Aufteilung und Ausgleich, Rechte, Auszug und Backup.

`npm run build:demo` bündelt Frontend **und** Server-Code in eine HTML-Datei. SQLite läuft dabei als WebAssembly (sql.js), Express und das Cookie werden in `demo/` nachgebildet. Passwörter sind in der Demo bewusst vereinfacht (`demo/shims/crypto-utils.js`). Der echte Server ist davon nicht betroffen.

## 8. Erweitern (Kochrezepte)

**Neue Ausgaben-Kategorie:** in `CATEGORIES` in `src/routes/expenses.js` eintragen, mit Emoji. Das Frontend übernimmt die Liste automatisch.

**Neue Aufgaben-Symbole:** `CHORE_ICONS` in `public/js/views/chores.js`.

**Neue Spalte:** In `src/db.js` eine Migration mit der nächsten Nummer anhängen, die Spalte in `src/routes/backup.js` bei `TABLES` ergänzen und einen Test schreiben. Nie das Grundschema ändern.

**Neuer Tab:** Modul in `js/views/` mit `title`, `fab`, `load`, `render` anlegen, in `main.js` unter `VIEWS` und in `tabsForMode()` eintragen, Link in der Tab-Leiste in `index.html` ergänzen.

**Neue Haushaltsform:** in `MODES` (`src/household.js`) und `STARTER_CHORES` ergänzen, Begriffe in `public/js/terms.js` anlegen, bei Bedarf `tabsForMode()` anpassen.

**Ideen für später:** Push-Benachrichtigungen (Web Push, ab iOS 16.4 für Home-Bildschirm-Apps), Taschengeld-Konto für Kinder, Wochenziele mit Bonus-Sternen, Kommentare auf der Pinnwand, Kalender für gemeinsame Termine, Fotos zu Gerichten, wiederkehrende Ausgaben (Miete).
