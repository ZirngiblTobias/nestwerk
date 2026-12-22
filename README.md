# Nestwerk

**Euer gemeinsamer Haushalt – auf eurem eigenen Server.** Nestwerk bringt Pinnwand, Putzplan, Essensplan, Einkaufsliste und Ausgaben in eine App – für Familien, Pärchen, WGs und Singles. Sie läuft im Heimnetz, fühlt sich auf dem iPhone wie eine echte App an und speichert alles in einer einzigen SQLite-Datei. Keine Cloud, kein Tracking, keine Werbung, kein Abo.

<p align="center">
  <img src="docs/screenshots/einrichtung.png" alt="Einrichtung mit Haushaltsform" width="180">
  <img src="docs/screenshots/putzplan.png" alt="Putzplan" width="180">
  <img src="docs/screenshots/essen.png" alt="Essensplan" width="180">
  <img src="docs/screenshots/kinder.png" alt="Kinder-Ansicht" width="180">
  <img src="docs/screenshots/finanzen.png" alt="Finanzen" width="180">
</p>

## Funktionen

**🏡 Passend zu eurer Haushaltsform**

| | Familie 👨‍👩‍👧 | Pärchen 💑 | WG 🏠 | Single 🙋 |
|---|---|---|---|---|
| Logins | Eltern | ihr zwei | alle | du |
| Kinderprofile, Kinder-Ansicht mit PIN, Sterne & Belohnungen | ✓ | – | – | – |
| Ausgaben aufteilen (umschaltbar) | aus | an | an | aus |
| Pinnwand, Essens-Teilnahme | ✓ | ✓ | ✓ | – |
| Startaufgaben | Spülmaschine, Zimmer aufräumen … | Bad, Wäsche … | Bad, Küche, Müll … | Bad, Pflanzen … |

Die Einrichtung fragt die Haushaltsform (und bei Familien die Anzahl der Kinder) ab und legt typische Aufgaben an. Die Haushaltsform lässt sich später jederzeit wechseln.

**📌 Pinnwand**
- Beiträge für alle, mit Reaktionen (👍 ❤️ 😂 🎉 🙏 😮) und Anpinnen für Wichtiges
- Automatische Meldungen, z. B. „Ben hat ‚Bad putzen‘ erledigt · +3 Punkte“ oder „Anna hat 64,80 € ausgelegt“

**🧹 Putzplan**
- Aufgaben mit Symbol, Intervall (täglich bis monatlich, eigenes Intervall oder einmalig) und Aufwand 1–5
- Rotation: Nach dem Erledigen ist automatisch die nächste Person dran
- Überfällig / heute / diese Woche auf einen Blick, Zähler an der Tab-Leiste
- Punkte nach Aufwand, Rangliste für den Monat und insgesamt mit Anteil in Prozent
- „Erledigt von …“ für andere eintragen, Überspringen, Verlauf und **Rückgängig** direkt im Hinweis

**🧒 Kinder-Ansicht** (Familie)
- Kinder melden sich mit einer **4-stelligen PIN** an, z. B. auf dem Familien-Tablet
- Große, kindgerechte Karten: „Fertig!“ antippen, Sterne-Regen inklusive
- Eltern **bestätigen** gemeldete Aufgaben (abschaltbar), erst dann gibt es Sterne
- **Belohnungen** wie „Eis essen gehen – 10 ⭐“: Kinder sparen darauf hin und wünschen sie sich, Eltern lösen sie ein
- Kinder sehen nur ihre eigenen Aufgaben und Belohnungen – Finanzen, Pinnwand & Co. bleiben den Eltern vorbehalten

**🍝 Essensplan**
- Wochenansicht mit Frühstück, Mittag- und/oder Abendessen (einstellbar), Wochen vor- und zurückblättern
- Wer kocht? Wer isst mit, wer ist nicht da?
- Gerichte-Sammlung, die mit jedem geplanten Essen wächst, Lieblingsgerichte mit ★, „🎲 Überrasch mich“
- Zutaten pro Gericht – **mit einem Tipp auf die Einkaufsliste**, für ein Gericht oder die ganze Woche
- Vorwoche übernehmen

**🛒 Einkaufsliste**
- Blitzschnell hinzufügen: „Milch, 2 Liter“ wird zu Artikel + Notiz
- Vorschläge aus häufig gekauften Artikeln, keine Duplikate
- Abgehakte Artikel landen „im Wagen“ und lassen sich mit einem Tipp **als Ausgabe eintragen**

**💶 Finanzen**
- Mit Aufteilen (WG, Pärchen): Ausgaben gleichmäßig oder mit eigenen Beträgen aufteilen (centgenau)
- Dein Stand, Salden aller Mitbewohner und Vorschläge mit möglichst wenigen Ausgleichszahlungen
- Ausgleich mit einem Tipp eintragen, Monatsstatistik und dein Anteil
- Ohne Aufteilen (Familie, Single): Ausgabenübersicht nach Kategorie und Person

**👥 Haushalt**
- Eigenes Login für jede erwachsene Person (Avatar-Kacheln + Passwort), Einladung per Link (7 Tage, einmalig)
- Kinderprofile mit optionaler PIN – ohne PIN tragen die Eltern erledigte Aufgaben ein
- Admins verwalten Mitglieder, Kinder, Haushaltsform und Backups
- Hell, Dunkel oder automatisch, iPhone-optimiert mit Home-Bildschirm-Icon

## Datenschutz

- **Selbst gehostet:** Alle Daten liegen in `nestwerk.db` auf eurem Server. Nestwerk lädt nichts aus dem Internet nach: keine Schriften, keine Skripte, keine Analyse.
- **Passwörter** werden mit scrypt gehasht, Sitzungs-Tokens nur als SHA-256-Hash gespeichert.
- **Cookies** sind `HttpOnly` und `SameSite=Lax`, mit HTTPS zusätzlich `Secure`.
- **Schutz vor Angriffen:** CSRF-Schutz, Content-Security-Policy, Login-Bremse gegen Passwort-Raten, Eingabeprüfung auf dem Server.
- **Backups** als JSON-Datei, jederzeit exportier- und wiederherstellbar.

Gedacht für das private Heimnetz. Für den Zugriff von unterwegs: VPN (WireGuard, Tailscale) statt Portweiterleitung, siehe [Installation](docs/INSTALLATION.md#zugriff-von-unterwegs).

## Schnellstart mit Docker

```bash
git clone https://github.com/ZirngiblTobias/nestwerk.git
cd nestwerk
cp .env.example .env          # optional anpassen
docker compose up -d --build
```

`http://SERVER-IP:3000` öffnen und den Haushalt gründen. Wer zuerst einrichtet, wird Admin und lädt die anderen per Link ein. Auf dem iPhone über **Teilen → Zum Home-Bildschirm** als App ablegen.

Ausführliche Anleitung: **[docs/INSTALLATION.md](docs/INSTALLATION.md)**

## Entwicklung

```bash
npm install
npm run dev          # Server mit automatischem Neustart
npm test             # Tests
npm run build:demo   # Browser-Demo ohne Server -> demo/dist/index.html
```

Node.js 22 oder neuer. Technik: Node.js, Express 5, SQLite (better-sqlite3), Vanilla JavaScript mit ES-Modulen ohne Build-Schritt, Docker.

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Server, iPhone, Mitbewohner einladen, HTTPS, Updates, Backups |
| [docs/CODE-ERKLAERT.md](docs/CODE-ERKLAERT.md) | Aufbau und Funktionsweise Datei für Datei |
| [docs/API.md](docs/API.md) | Alle HTTP-Endpunkte |
| [docs/GITHUB-VEROEFFENTLICHEN.md](docs/GITHUB-VEROEFFENTLICHEN.md) | Projekt auf GitHub bringen |

## Entstehung

Idee, Konzept und Funktionsumfang stammen von mir, ebenso der Rahmen: eigener Server oder Programm, alle Daten lokal. Softwarearchitektur, Code, Tests, Texte und Grafiken sind nach meinen Vorgaben mit KI entstanden (Claude Opus 5.6, Vibe Coding). Der Code ist automatisch getestet, aber nicht vollständig von einem Menschen geprüft.

## Lizenz

[MIT](LICENSE). Icons von [Lucide](https://lucide.dev) (ISC), siehe [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
