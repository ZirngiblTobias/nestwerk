# Changelog

Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach [Semantic Versioning](https://semver.org/lang/de/).

## [0.3.2] – 2026-12-05

### Sicherheit
- Backup einspielen: Der Server prüft erst die Anmeldung als Admin und liest danach die (bis zu 25 MB große) Datei. Vorher konnte jeder im Netz den Server mit großen Uploads beschäftigen.

## [0.3.1] – 2026-12-05

### Behoben
- „1.234“ wurde vom Server als 1,23 € gelesen (Tausenderpunkt), „0.500“ in der Oberfläche als 500 €
- Rundung: 1,005 € ergab 1,00 € statt 1,01 €
- Lange Namen ohne Leerzeichen (Haushalt, Mitglieder, Aufgaben) liefen aus Karten und Login-Kacheln heraus
- „Vorwoche übernehmen“ passte im Essensplan nicht neben „Zutaten einkaufen“
- Sehr große Beträge sprengten die Kacheln im Bereich Finanzen

### Tests
- 12 neue Tests für Randfälle: Beträge, 50 zufällige Ausgaben-Runden (Salden gehen immer auf 0 auf, Ausgleich mit höchstens n−1 Zahlungen), eigene Aufteilung, Rechte, offene Salden, abgelaufene Einladungen, Kinder-Sterne (kein Doppel-Ausgeben, doppelte Bestätigung), PIN-Bremse, Umlaut-Duplikate, Reaktionen, Essensplan, kaputte Backups; insgesamt 27
- Automatischer Layout-Check auf 320–820 px in hell und dunkel, inklusive eingeschleustem HTML in allen Namen

## [0.3.0] – 2026-12-04

### Neu
- **Kinder-Ansicht**: Kinder melden sich mit einer 4-stelligen PIN an und sehen eine kindgerechte Oberfläche mit ihren Aufgaben, ihrem Sterne-Konto und Belohnungen
- **Bestätigung durch Eltern**: Von Kindern gemeldete Aufgaben zählen erst nach „✓“ eines Elternteils (in den Einstellungen abschaltbar); Ablehnen öffnet die Aufgabe wieder
- **Belohnungen**: Eltern legen Belohnungen mit Sterne-Preis an, Kinder wünschen sie sich (Sterne werden reserviert), Eltern lösen ein oder lehnen ab; Einlösen auch direkt durch die Eltern
- Sterne-Konten pro Kind (verdient, eingelöst, reserviert, verfügbar)
- Zahl an der Tab-Leiste umfasst offene Meldungen und Wünsche der Kinder
- Browser-Demo mit wählbarem Beispiel: WG oder Familie

### Geändert
- Kinder-Sitzungen haben nur Zugriff auf `/api/kids` – alle anderen Bereiche sind für Erwachsene
- Eltern dürfen Einträge von Kindern rückgängig machen

## [0.2.0] – 2026-12-04

### Neu
- **Haushaltsformen** Familie, Pärchen, WG und Single – mit eigenen Begriffen, Tabs, Startaufgaben und Standard fürs Aufteilen von Ausgaben
- **Kinderprofile** ohne Login: Eltern tragen erledigte Aufgaben ein, Kinder sammeln Sterne
- Einrichtungsassistent in drei Schritten (Haushaltsform → Kinder → Profil), optional mit typischen Startaufgaben
- **Essensplan**: Wochenansicht, wer kocht, wer isst mit, Gerichte-Sammlung mit Favoriten und Zutaten, „Überrasch mich“, Vorwoche übernehmen
- Zutaten eines Gerichts oder der ganzen Woche mit einem Tipp auf die Einkaufsliste
- Ausgabenübersicht ohne Aufteilen (nach Kategorie und Person)
- Einstellungen: Haushaltsform wechseln, Aufteilen an/aus, Mahlzeiten im Essensplan

### Geändert
- „Mehr“ ist jetzt über den eigenen Avatar oben rechts erreichbar, die Tab-Leiste hat Platz für „Essen“
- Neue Erwachsene werden automatisch bei Aufgaben ergänzt, an denen alle Erwachsenen beteiligt sind

## [0.1.0] – 2026-12-04

Erste Version.

- Haushalt gründen, Mitbewohner per Einladungslink einladen, Login pro Person, Admin-Rolle
- Pinnwand mit Reaktionen, Anpinnen und automatischen Meldungen
- Putzplan mit Intervallen, Rotation, Punkten nach Aufwand, Rangliste, Verlauf und Rückgängig
- Einkaufsliste mit Vorschlägen, Duplikat-Erkennung und „Als Ausgabe eintragen“
- Geteilte Ausgaben mit gleicher oder eigener Aufteilung, Salden und Ausgleichsvorschlägen
- Backup und Wiederherstellung (Admins)
- Hell-/Dunkelmodus, iPhone-optimiert, App-Icon
- Sicherheit: scrypt, gehashte Sitzungs-Tokens, HttpOnly-Cookies, CSRF-Schutz, CSP, Login-Bremse
- Browser-Demo (`npm run build:demo`), Tests, Docker, GitHub Actions
