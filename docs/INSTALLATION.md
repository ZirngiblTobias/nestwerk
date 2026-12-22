# Installation und Betrieb

## Inhalt

1. [Voraussetzungen](#voraussetzungen)
2. [Installation mit Docker](#installation-mit-docker)
3. [Haushalt gründen und Mitbewohner einladen](#haushalt-gründen-und-mitbewohner-einladen)
4. [Auf dem iPhone einrichten](#auf-dem-iphone-einrichten)
5. [Firewall](#firewall)
6. [Zugriff von unterwegs](#zugriff-von-unterwegs)
7. [HTTPS](#https)
8. [Updates](#updates)
9. [Backups](#backups)
10. [Ohne Docker](#ohne-docker)
11. [Fehlersuche](#fehlersuche)

## Voraussetzungen

Ein Linux-Server (z. B. Ubuntu) mit fester IP im Heimnetz sowie [Docker Engine und Compose-Plugin](https://docs.docker.com/engine/install/ubuntu/).

## Installation mit Docker

```bash
git clone https://github.com/ZirngiblTobias/nestwerk.git
cd nestwerk
cp .env.example .env
nano .env                      # BIND_IP auf die LAN-IP des Servers setzen, z. B. 192.168.178.50
docker compose up -d --build
docker compose ps              # Status sollte "healthy" werden
curl http://192.168.178.50:3000/api/health   # -> {"ok":true}
```

Die Daten liegen im Docker-Volume `nestwerk_data` (im Container `/data/nestwerk.db`). Neustarts und Updates lassen es unangetastet. **Niemals `docker compose down -v`** ausführen, das löscht das Volume.

### Einstellungen in der `.env`

| Variable | Standard | Bedeutung |
|---|---|---|
| `BIND_IP` | `0.0.0.0` | Netzwerkschnittstelle, am besten die LAN-IP |
| `APP_PORT` | `3000` | Port auf dem Server |
| `APP_TIMEZONE` | `Europe/Berlin` | Zeitzone für Fälligkeiten und Monatsstatistik |
| `COOKIE_SECURE` | `false` | `true`, sobald Nestwerk nur noch per HTTPS erreichbar ist |
| `TRUST_PROXY` | `false` | `true` hinter einem Reverse-Proxy (echte Client-IP für die Login-Bremse) |
| `DATA_VOLUME` | `nestwerk_data` | Name des Docker-Volumes |

## Haushalt gründen und Mitbewohner einladen

1. `http://SERVER-IP:3000` öffnen. Beim ersten Aufruf führt ein Assistent durch die Einrichtung: **Haushaltsform** (Familie, Pärchen, WG, Single), bei Familien die **Kinder**, dann Haushaltsname, dein Profil und auf Wunsch typische Startaufgaben. Du bist danach **Admin**.
   - **Kinder** bekommen ein eigenes Profil. Unter *Mehr → Kinder* legt ihr für jedes Kind optional eine **4-stellige PIN** fest. Damit meldet sich das Kind auf dem Anmeldebildschirm selbst an (Kinder-Kacheln unten) und sieht eine kindgerechte Ansicht mit seinen Aufgaben, Sternen und Belohnungen. Ohne PIN tragen die Eltern bei „Erledigt von …“ für das Kind ein.
   - **Belohnungen** legt ihr im Tab *Aufgaben → Belohnungen* an. Ob Kinder-Aufgaben erst nach eurer Bestätigung Sterne bringen, stellt ihr unter *Mehr → Haushaltsform* ein (Standard: ja).
   - Haushaltsform, Aufteilen von Ausgaben und die Mahlzeiten im Essensplan stellst du später unter *Mehr* um (Tippen auf die Haushaltsform).
2. Unter **Mehr** (Avatar oben rechts) **→ … einladen** entsteht ein Link wie `http://SERVER-IP:3000/einladung/…`. Er gilt 7 Tage und nur für eine Person.
3. Die eingeladene Person öffnet den Link, legt ihr Profil an und ist drin.
4. Beim Anmelden tippt jeder auf seine Kachel und gibt sein Passwort ein. Eine Anmeldung hält 90 Tage pro Gerät.

**Rollen:** Admins können einladen, Mitglieder verwalten (Admin machen, „zieht aus“), den Haushalt umbenennen und Backups erstellen. Alle anderen Funktionen stehen jedem offen. Wer auszieht, wird abgemeldet. Seine Beiträge, Punkte und Ausgaben bleiben erhalten. Offene Beträge müssen vorher ausgeglichen sein.

**Passwort vergessen?** Ein Admin kann die Person ausziehen lassen und neu einladen. Wer den einzigen Admin-Zugang verloren hat, kann das Passwort direkt in der Datenbank zurücksetzen (siehe [Fehlersuche](#fehlersuche)).

## Auf dem iPhone einrichten

Safari öffnen → `http://SERVER-IP:3000` → **Teilen → Zum Home-Bildschirm**. Nestwerk startet dann im Vollbild mit eigenem Icon. Die App aktualisiert sich alle 20 Sekunden und beim Zurückkehren selbst, Änderungen der Mitbewohner erscheinen also von allein.

## Firewall

```bash
# Beispiel: nur das eigene Netz zulassen
sudo ufw allow from 192.168.178.0/24 to any port 3000 proto tcp
```

Docker umgeht `ufw`-Regeln für veröffentlichte Ports. Deshalb `BIND_IP` in der `.env` setzen.

## Zugriff von unterwegs

Bitte **keine Portweiterleitung** einrichten. Besser:

- **Tailscale** auf Server und Handys installieren. Der Server ist dann überall unter seiner Tailscale-Adresse erreichbar, mit `tailscale serve` sogar per HTTPS.
- **WireGuard**, z. B. direkt auf der FritzBox.

## HTTPS

Im Heimnetz läuft Nestwerk über HTTP. Für HTTPS einen Reverse-Proxy davorsetzen, z. B. [Caddy](https://caddyserver.com) oder Tailscale Serve. Danach in der `.env`:

```env
COOKIE_SECURE=true
TRUST_PROXY=true
```

und `docker compose up -d`. Mit `COOKIE_SECURE=true` funktioniert die Anmeldung **nur noch über HTTPS**.

## Updates

```bash
cd nestwerk
git pull
docker compose up -d --build
```

Datenbank-Änderungen laufen beim Start automatisch. Vorher am besten ein Backup ziehen.

## Backups

**In der App** (Admins): Mehr → Backup herunterladen. Das ergibt eine JSON-Datei mit allen Daten inklusive Passwort-Hashes, aber ohne Passwörter. *Backup einspielen* ersetzt alle Daten und meldet alle Geräte ab.

**Automatisch per Cron:** Das Backup braucht eine Admin-Anmeldung. Einfacher ist hier eine Kopie des Volumes:

```bash
docker compose stop
docker run --rm -v nestwerk_data:/data -v "$PWD":/backup alpine tar -czf /backup/nestwerk-$(date +%F).tar.gz -C /data .
docker compose start
```

Backups enthalten private Daten. Die `.gitignore` hält sie aus dem Repository fern.

## Ohne Docker

```bash
npm ci --omit=dev
PORT=3000 DB_PATH=/var/lib/nestwerk/nestwerk.db node server.js
```

Als Dienst eine systemd-Unit anlegen, analog zu dieser:

```ini
[Service]
WorkingDirectory=/opt/nestwerk
ExecStart=/usr/bin/node server.js
Environment=PORT=3000 HOST=192.168.178.50 DB_PATH=/var/lib/nestwerk/nestwerk.db
User=nestwerk
Restart=on-failure
```

## Fehlersuche

| Problem | Lösung |
|---|---|
| Seite lädt nicht | `docker compose ps` und `docker compose logs nestwerk` prüfen |
| Anmeldung klappt nicht, sofort wieder abgemeldet | Läuft Nestwerk über HTTP, obwohl `COOKIE_SECURE=true` gesetzt ist? |
| „Zu viele Fehlversuche“ | Nach 8 falschen Passwörtern 15 Minuten warten (oder Container neu starten) |
| Einladungslink öffnet nichts | Der Link enthält die Adresse, unter der der Admin Nestwerk geöffnet hat. Er funktioniert nur, wo diese Adresse erreichbar ist (WLAN/VPN) |
| Fälligkeiten stimmen nicht | `APP_TIMEZONE` prüfen |
| Admin-Passwort vergessen | Siehe unten |

**Admin-Passwort zurücksetzen** (temporäres Passwort `nestwerk-reset`, danach in der App ändern):

```bash
docker compose exec nestwerk node -e "
const db=require('better-sqlite3')('/data/nestwerk.db');
const {hashPassword}=require('./src/crypto-utils');
db.prepare('UPDATE members SET password_hash=? WHERE name=?').run(hashPassword('nestwerk-reset'),'DEIN NAME');
console.log('ok');"
```
