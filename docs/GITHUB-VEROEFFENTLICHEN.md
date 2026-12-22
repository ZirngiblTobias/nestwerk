# Das Projekt auf GitHub veröffentlichen

Schritt für Schritt vom Ordner auf deinem Rechner zum öffentlichen (oder privaten) GitHub-Repository.

## 0. Vorher prüfen: Keine privaten Daten!

Das ist der wichtigste Schritt. Ins Repository gehört **nur Code**, niemals:

- die Datenbank (`data/`, `*.db`, `*.db-wal`, `*.db-shm`)
- Backups (`nestwerk-backup*.json`, `*.tar.gz`)
- die Datei `.env` (enthält ggf. dein Passwort)
- `node_modules/`

Die mitgelieferte `.gitignore` schließt all das bereits aus. Trotzdem nach dem ersten `git add` einmal mit `git status` kontrollieren (siehe Schritt 3).

**Screenshots:** Die Bilder in `docs/screenshots/` zeigen ausgedachte Demodaten. Wenn du eigene Screenshots machst, nur mit Testdaten – nicht mit echten Namen und Daten aus deinem Haushalt.

## 1. Einmalig: Git und GitHub vorbereiten

1. Konto auf [github.com](https://github.com) anlegen (falls noch nicht vorhanden).
2. Git installieren: unter Windows [git-scm.com](https://git-scm.com/download/win), auf dem Mac `xcode-select --install`, unter Ubuntu `sudo apt install git`.
3. Namen und E-Mail einstellen (erscheinen in jedem Commit, also ruhig die GitHub-„noreply“-Adresse aus *Settings → Emails* verwenden):

   ```bash
   git config --global user.name "Tobi"
   git config --global user.email "12345678+deinname@users.noreply.github.com"
   git config --global init.defaultBranch main
   ```

4. Empfohlen: die GitHub-CLI [`gh`](https://cli.github.com/) installieren und anmelden:

   ```bash
   gh auth login
   ```

## 2. Platzhalter anpassen

| Datei | Was ändern |
|-------|-----------|
| `LICENSE` | Den Namen in `Copyright (c) 2026 Tobias Zirngibl` – so, wie du genannt werden willst |
| `README.md` und `docs/INSTALLATION.md` | `DEIN-NAME` in den `git clone`-Befehlen durch deinen GitHub-Benutzernamen ersetzen |

**Zur Lizenz:** Mitgeliefert ist die MIT-Lizenz – sehr freizügig: Jeder darf den Code nutzen und verändern, solange der Lizenzhinweis erhalten bleibt, und du haftest für nichts. Wenn du möchtest, dass Änderungen anderer ebenfalls offen bleiben müssen, wäre die GPL-3.0 eine Alternative. Übersicht: [choosealicense.com](https://choosealicense.com/). Ohne Lizenzdatei darf rechtlich niemand den Code verwenden – auch dann nicht, wenn das Repository öffentlich ist.

## 3. Repository anlegen und hochladen

Im Projektordner:

```bash
cd nestwerk

git init
git add .
git status        # ← Liste prüfen: kein data/, keine .env, keine *.db, keine Backups!
git commit -m "Erste Version von Nestwerk"
```

### Variante A – mit der GitHub-CLI (am schnellsten)

```bash
gh repo create nestwerk --public --source=. --push \
  --description "Selbst gehostete App für den gemeinsamen Haushalt – Putzplan, Einkaufsliste, Ausgaben"
```

Statt `--public` geht auch `--private`, wenn das Repository erstmal nur für dich sein soll. Umstellen kannst du später jederzeit unter *Settings → General → Danger Zone → Change visibility*.

### Variante B – über die Webseite

1. Auf GitHub oben rechts **+ → New repository**.
2. Name `nestwerk`, Sichtbarkeit wählen, **keine** README/License/.gitignore anhaken (gibt es schon).
3. *Create repository*, dann die angezeigten Befehle ausführen:

   ```bash
   git remote add origin https://github.com/DEIN-NAME/nestwerk.git
   git push -u origin main
   ```

   Beim Push fragt Git nach Zugangsdaten: Benutzername + ein **Personal Access Token** (*Settings → Developer settings → Personal access tokens*), nicht dein Passwort.

## 4. Repository-Seite herrichten

Auf der Repository-Seite rechts beim Zahnrad neben **About**:

- Beschreibung: „Selbst gehostete App für WG, Paar und Familie: Putzplan, Einkaufsliste, Ausgaben“
- Topics: `self-hosted`, `household`, `chores`, `shopping-list`, `expense-sharing`, `wg`, `sqlite`, `docker`, `pwa`

Die README wird automatisch als Startseite angezeigt, inklusive der Screenshots.

## 5. Automatische Tests (GitHub Actions)

Die Datei `.github/workflows/ci.yml` ist schon dabei. Nach dem ersten Push läuft sie automatisch: installiert die Abhängigkeiten, führt `npm test` mit Node 22 und 24 aus und prüft, ob sich das Docker-Image bauen lässt. Ergebnis im Tab **Actions**. Ein grüner Haken bedeutet: alles in Ordnung.

Optional ein Status-Badge in die README (oben unter die Überschrift):

```markdown
![CI](https://github.com/DEIN-NAME/nestwerk/actions/workflows/ci.yml/badge.svg)
```

## 6. Versionen veröffentlichen (Releases)

Wenn ein Stand fertig ist:

1. Version in `package.json` erhöhen (z. B. `0.1.0` → `0.2.0`).
2. In `CHANGELOG.md` notieren, was sich geändert hat.
3. Committen, taggen, hochladen:

   ```bash
   git add .
   git commit -m "Version 0.2.0"
   git tag v0.2.0
   git push && git push --tags
   ```

4. Auf GitHub: **Releases → Draft a new release**, Tag `v0.2.0` wählen, Text aus dem CHANGELOG einfügen, veröffentlichen. Mit der CLI: `gh release create v0.2.0 --notes-file CHANGELOG.md`.

**Versionsnummern** nach dem Schema `MAJOR.MINOR.PATCH`: Fehlerbehebung → letzte Stelle, neue Funktion → mittlere Stelle, Änderung, die bestehende Installationen bricht → erste Stelle (solange die erste Stelle 0 ist, gilt das Projekt als „noch in Entwicklung“).

## 7. Alltag: Änderungen hochladen

```bash
git status                 # was hat sich geändert?
git add .
git commit -m "Kurz beschreiben, was und warum"
git push
```

Für größere Umbauten lohnt sich ein eigener Branch:

```bash
git switch -c feature/push-benachrichtigungen
# … arbeiten, committen …
git push -u origin feature/push-benachrichtigungen
gh pr create --fill        # Pull Request öffnen – die Tests laufen automatisch mit
```

## 8. Auf dem Server aus GitHub installieren

Ab jetzt sieht ein Update auf dem Server so aus:

```bash
cd ~/nestwerk
git pull
docker compose up -d --build
```

Deine `.env` und die Datenbank bleiben dabei unangetastet, weil sie nicht im Repository liegen.

## Wenn doch einmal etwas Privates hochgeladen wurde

1. Sofort: Passwort ändern, falls die `.env` betroffen war.
2. Datei aus dem Repository entfernen und künftig ignorieren:

   ```bash
   git rm --cached .env
   git commit -m ".env entfernen"
   git push
   ```

3. Achtung: Die Datei steckt dann noch in der **Historie**. Für ein öffentliches Repository die Historie bereinigen (Werkzeug [`git filter-repo`](https://github.com/newren/git-filter-repo)) oder – bei einem frischen Projekt am einfachsten – das Repository löschen und sauber neu anlegen.

## Checkliste vor dem ersten Push

- [ ] `git status` zeigt kein `data/`, keine `.env`, keine `.db`- oder Backup-Dateien
- [ ] Name in `LICENSE` angepasst
- [ ] `DEIN-NAME` in README und INSTALLATION ersetzt
- [ ] `npm test` läuft lokal grün
- [ ] Screenshots zeigen nur Demodaten
