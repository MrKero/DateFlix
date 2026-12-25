# DateFlix

Ein Film, mehrere Orte, ein Sofa: DateFlix ist eine Web-App, mit der 2 bis 4 Personen gleichzeitig denselben Film schauen, obwohl sie nicht im selben Raum sitzen. Ohne Konto und ohne Installation, auf iPhone, iPad, Windows und Mac.

**[App öffnen](https://mrkero.github.io/DateFlix/)**

![Raum mit laufendem Film und Chat](screenshot-raum.png)

## Funktionen

- **Drei Filmquellen:** eigene Videodatei, YouTube oder Streamingdienste wie Netflix und Disney+
- **Gemeinsame Steuerung:** Alle können abspielen, anhalten und spulen
- **Aufeinander warten:** Hinkt jemand hinterher, laufen die anderen kurz langsamer. Bei längeren Ladepausen hält der Film an und geht danach von selbst weiter
- **Anhalten bei Abbruch:** Verliert jemand die Verbindung, stoppt der Film bei allen
- **Austausch:** Sprachchat, Textchat und Emojis, die über den Film fliegen
- **Viele Formate:** MP4, MOV, WebM, MKV und TS, auch mit Dolby-Digital- oder DTS-Ton und mehreren Tonspuren
- **Zutritt:** Passwort und Freigabe jedes Gastes durch den Gastgeber
- **Bereit-Haken:** zeigt, ob alle startklar sind
- **Updates nach Wunsch:** automatisch oder von Hand in den Einstellungen
- **Eigener Server:** Vermittlung und TURN lassen sich selbst betreiben

## So geht's

1. Namen eingeben, Personenzahl und bei Bedarf ein Passwort wählen, **Raum aufmachen**
2. Link verschicken. Das Passwort steht nicht im Link und muss getrennt weitergegeben werden
3. Gäste mit **Hereinlassen** freigeben
4. Film wählen und Play drücken

Gäste entfernen: als Gastgeber oben auf den Namen klicken.

## Was geht wo?

| Quelle | iPhone / iPad | Windows / Mac | Übertragen wird |
|---|---|---|---|
| Eigene Datei | ja | ja | Bild und Ton als Livestream |
| YouTube | ja | ja | nur Play, Pause und Position |
| Netflix, Disney+ usw. | nein | Chrome oder Edge mit Erweiterung | nur Play, Pause, Position und Titel-Link |

### Videoformate

| Format | Verhalten |
|---|---|
| MP4, MOV, WebM | spielen direkt |
| MKV | spielt in Chrome und Edge meist direkt, sonst wird es vorher auf dem Gerät umgepackt |
| TS, M2TS | werden vorher auf dem Gerät umgepackt |
| Ton in AC3, E-AC3 oder DTS | wird vorher auf dem Gerät umgewandelt |
| AVI, WMV, FLV, Dolby TrueHD | nicht möglich, vorher mit [HandBrake](https://handbrake.fr) umwandeln |

Beim Umpacken bleibt das Bild unverändert. Nötig ist kurzzeitig freier Speicher in Größe des Films. Untertitel aus der Datei werden nicht angezeigt. Ob H.265 läuft, hängt vom sendenden Gerät ab. Zum Senden eignet sich ein PC oder Mac mit Chrome oder Edge.

| Qualität | Upload pro Gast |
|---|---|
| Sparsam (480p) | etwa 1,5 Mbit/s |
| Normal (720p) | etwa 4 Mbit/s |
| Hoch (1080p) | etwa 8,5 Mbit/s |

## Erweiterung für Streamingdienste

Jede Person braucht die Erweiterung und ein eigenes Abo. Kopierschutz wird nicht umgangen.

1. [`dateflix-erweiterung.zip`](dateflix-erweiterung.zip) laden und entpacken
2. `chrome://extensions` öffnen (in Edge `edge://extensions`)
3. Entwicklermodus einschalten, **Entpackte Erweiterung laden** und den Ordner wählen

Die Erweiterung verbindet sich nur mit der App unter `mrkero.github.io`. Für eine andere Adresse muss sie in der `manifest.json` der Erweiterung beim Eintrag `raum.js` ergänzt werden.

## Selbst hosten

**Nur die App:** Dateien in ein Repository laden und unter *Settings > Pages* den Branch `main` auswählen. Es gibt keinen Build-Schritt.

**Eigener Server:** Mit Docker laufen [PeerServer](https://github.com/peers/peerjs-server) für die Vermittlung, [coturn](https://github.com/coturn/coturn) als TURN-Server und [Caddy](https://caddyserver.com) für https. Alles Nötige liegt im Ordner `server` des Download-Pakets. Die Daten trägt man auf der Startseite im Zahnrad unter **Eigener Server** ein, Gäste bekommen sie über den Einladungslink.

## Neue Fassung veröffentlichen

Die App hält ihre installierte Fassung fest und prüft jede Datei mit der Prüfsumme aus `version.json`. Nach eigenen Änderungen müssen dort Versionsnummer und Prüfsummen (SHA-256) angepasst werden, außerdem `VERSION` in `app.js`.

## Datenschutz

- Film, Chat und Stimme laufen verschlüsselt über WebRTC, möglichst direkt von Gerät zu Gerät
- Kein Konto, kein Tracking, keine Speicherung von Chat oder Film durch die App
- Ohne eigenen Server vermittelt der öffentliche Dienst PeerJS die Verbindung. Er sieht IP-Adressen und Raumcode. Zur Adressermittlung wird außerdem ein STUN-Server von Google benutzt
- Bei einer Direktverbindung können die Teilnehmer gegenseitig ihre IP-Adresse sehen. Mit eigenem TURN-Server lässt sich das abstellen
- Das Passwort wird nie übertragen, die Geräte beweisen nur, dass sie es kennen

## Technik

HTML, CSS und JavaScript ohne Framework. Der Gastgeber verteilt Steuerung und Chat, Filme gehen direkt vom Sender an jeden Gast, die Stimme jeder an jeden.

Verwendet werden [PeerJS](https://github.com/peers/peerjs) (MIT) und [Mediabunny](https://github.com/Vanilagy/mediabunny) mit den Erweiterungen für AC3 und DTS (MPL 2.0, enthalten Teile von FFmpeg).

---

mit ♥ gemacht von Kerem
