# DateFlix

Ein Film, mehrere Orte, ein Sofa: DateFlix ist eine Web-App, mit der 2 bis 4 Personen gleichzeitig denselben Film schauen, obwohl sie nicht im selben Raum sitzen. Ohne Konto und ohne Installation, auf iPhone, iPad, Windows und Mac.

**[App öffnen](https://mrkero.github.io/DateFlix/)**

![Raum mit laufendem Film und Chat](screenshot-raum.png)

## Funktionen

- **Fünf Filmquellen:** eigene Videodatei, YouTube, Streamingdienste wie Netflix und Disney+, geteilter Bildschirm oder Stream-Link
- **Gemeinsame Steuerung:** Alle können abspielen, anhalten und spulen
- **Aufeinander warten:** Hinkt jemand hinterher, laufen die anderen kurz langsamer. Bei längeren Ladepausen hält der Film an und geht danach von selbst weiter
- **Anhalten bei Abbruch:** Verliert jemand die Verbindung, stoppt der Film bei allen
- **Eigene Emojis:** Schnellauswahl per Ziehen selbst belegen
- **Austausch:** Sprachchat, Textchat und Emojis, die über den Film fliegen
- **Viele Formate:** MP4, MOV, WebM, MKV und TS, auch mit Dolby-Digital- oder DTS-Ton und mehreren Tonspuren
- **Lautstärke pro Person:** Jeder regelt für sich, wie laut er die anderen hört, oder schaltet sie stumm (auf den Namen tippen)
- **Handy oder Fernseher:** gemeinsamer Countdown und gemeinsame Uhr für Apps, die sich nicht fernsteuern lassen
- **Medientasten:** Kopfhörer, Tastatur und Sperrbildschirm steuern den gemeinsamen Film
- **Zutritt:** Passwort, Freigabe jedes Gastes und abschließbarer Raum
- **Kontrolle:** Der Gastgeber kann die Filmsteuerung für sich behalten und Gäste entfernen
- **Bereit-Haken:** zeigt, ob alle startklar sind
- **Updates nach Wunsch:** automatisch oder von Hand in den Einstellungen
- **Eigener Server:** Vermittlung und TURN lassen sich selbst betreiben

## So geht's

1. **Raum erstellen** wählen, Namen eingeben, Personenzahl und bei Bedarf ein Passwort festlegen. Gäste öffnen einfach den Link oder wählen **Beitreten** und geben den Raumcode ein
2. Link verschicken. Das Passwort steht nicht im Link und muss getrennt weitergegeben werden
3. Gäste mit **Hereinlassen** freigeben
4. Film wählen und Play drücken

Gäste entfernen kann nur der Gastgeber (Stern am Namen): oben auf eine Person tippen, dann **Entfernen**.

## Was geht wo?

| Quelle | iPhone / iPad | Windows / Mac | Übertragen wird |
|---|---|---|---|
| Eigene Datei | ja | ja | Bild und Ton als Livestream |
| YouTube | ja | ja | nur Play, Pause und Position |
| Netflix, Disney+ usw. | nur Anzeige der Stelle | Chrome oder Edge mit Erweiterung | nur Play, Pause, Position und Titel-Link |
| Bildschirm, Fenster oder Tab | nur zuschauen | ja | Bild und Ton als Livestream |
| Stream-Link (.m3u8) | ja | ja | nur Link, Play, Pause und Position |
| Jede andere App, per Countdown | ja | ja | nur Play, Pause und Position |

### Bildschirm teilen

Geht vom PC oder Mac aus. Ton gibt es am zuverlässigsten mit einem Tab in Chrome oder Edge. Kopiergeschützte Filme bleiben schwarz. Handy-Browser erlauben das Teilen nicht. Als Umweg lässt sich das Handy auf den Rechner spiegeln und dort das Fenster teilen.

### Stream-Link

Der Link muss mit `https://` beginnen und `.m3u8` enthalten. Der Anbieter muss das Abspielen auf fremden Seiten zulassen. Kopiergeschützte Sender werden abgelehnt. Live-Bilder laufen genau gleich, wenn der Sender die Uhrzeit mitschickt, sonst werden nur Play und Pause abgeglichen. Bitte nur Streams teilen, die dafür freigegeben sind.

### Videoformate

| Format | Verhalten |
|---|---|
| MP4, MOV, WebM | spielen direkt |
| MKV, TS, M2TS | spielen direkt oder werden beim Abspielen laufend umgepackt |
| Ton in AC3, E-AC3 oder DTS | wird beim Abspielen umgewandelt |
| H.265 / HEVC, 8 und 10 Bit | über die Grafikhardware, sonst in Software (braucht einen schnellen Rechner, vor allem bei 4K) |
| AVI, WMV, FLV, Dolby TrueHD | nicht möglich, vorher mit [HandBrake](https://handbrake.fr) umwandeln |

Die Dateigröße ist nicht begrenzt: Es wird immer nur das nächste Stück des Films gelesen. Untertitel aus der Datei werden nicht angezeigt. Zum Senden eignet sich ein PC oder Mac mit Chrome oder Edge.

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
- Bei YouTube und Stream-Links lädt jedes Gerät direkt beim Anbieter, der dabei die IP-Adresse sieht. Fremde Stream-Links öffnen erst nach Zustimmung
- Das Passwort wird nie übertragen, die Geräte beweisen nur, dass sie es kennen

## Sicherheit

- Der Gastgeber prüft jeden Beitritt: Passwort, Freigabe, freie Plätze. Ohne Anmeldung wird keine Nachricht angenommen
- Nach acht falschen Passwörtern ist der Raum eine Minute gesperrt
- Mit Passwort fällt ein manipulierter Vermittlungsserver auf, weil der Beweis an die verschlüsselte Verbindung gebunden ist
- Nachrichten, Emojis und Steuerbefehle sind pro Gast begrenzt, doppelte Namen bekommen eine Nummer
- Ohne Passwort muss man dem Vermittlungsserver vertrauen
- Sehr kurze Passwörter könnte jemand erraten, der sich als Raum ausgibt. Besser sind mindestens zwölf Zeichen

## Technik

HTML, CSS und JavaScript ohne Framework. Der Gastgeber verteilt Steuerung und Chat, Filme gehen direkt vom Sender an jeden Gast, die Stimme jeder an jeden.

Verwendet werden [PeerJS](https://github.com/peers/peerjs) (MIT) und [Mediabunny](https://github.com/Vanilagy/mediabunny) mit den Erweiterungen für AC3 und DTS (MPL 2.0, enthalten Teile von FFmpeg), [hevc.js](https://github.com/lid-labs/hevc.js) (MIT) und [hls.js](https://github.com/video-dev/hls.js) (Apache 2.0).

---

mit ♥ gemacht von Kerem
