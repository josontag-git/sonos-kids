# Lottas Musik 🎵

Eine einfache Sonos-Steuerung für Kinder als Web-App (PWA), komplett auf Google Firebase.

- **Große Bild-Kacheln** aus euren Sonos-Favoriten (auch Amazon Music, Spotify, Radio …)
- **Play/Pause, Vor, Zurück** und ein **Lautstärkeregler mit Maximum**, das Eltern festlegen
- **Personen-Bereiche**: eigene Kachel pro Person mit ihren Playlisten (im Eltern-Bereich zugeordnet)
- Nur **freigegebene Räume** (mit Emoji)
- **Eltern-Bereich** hinter einer PIN (Knopf oben links 2 Sekunden gedrückt halten)
- Wird am Lautsprecher lauter gedreht als erlaubt, regelt die App wieder herunter, solange sie offen ist

👉 **Einrichtung:** siehe [SETUP.md](SETUP.md)

## Aufbau

```
public/            PWA (HTML/CSS/JS ohne Build-Schritt) → Firebase Hosting
functions/         Cloud Function "api" (Express) → Sonos-Login, Token, API-Proxy
firestore.rules    Firestore komplett gesperrt; nur die Function liest/schreibt
```

- Die App spricht nur mit `/api/...` (Hosting-Rewrite auf die Function in `europe-west1`).
- Die Function nutzt die offizielle **Sonos Control API** (Cloud, OAuth). Tokens liegen in Firestore,
  Client-ID/Secret und Eltern-PIN im **Secret Manager**.
- Kinder-Geräte bekommen beim Freischalten ein eigenes Geräte-Token (im Browser gespeichert,
  in Firestore nur als Hash). Der Eltern-Bereich nutzt eine 30-Minuten-Sitzung nach PIN-Eingabe.
  Nach 5 falschen PINs ist der Login 10 Minuten gesperrt.

### Firestore-Dokumente

| Pfad | Inhalt |
| --- | --- |
| `app/sonos` | Access-/Refresh-Token, Haushalt |
| `app/settings` | Max-Lautstärke, Räume, ausgeblendete Kacheln, Emojis, Ordner, Personen |
| `devices/{hash}` | freigeschaltete Kinder-Geräte |
| `sessions/{hash}` | Eltern-Sitzungen |
| `oauthStates/{state}` | einmalige Login-States |

## Tests

```bash
cd functions && npm install && npm test
```

Die Tests laufen gegen eine Fake-Firestore und eine Fake-Sonos-API, ohne Netzwerk.
