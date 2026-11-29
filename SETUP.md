# Einrichtung: Lottas Musik (Projekt `sonos-kids`)

Die App läuft danach unter **https://sonos-kids.web.app**. Du brauchst nur einen
Browser, alles Weitere läuft in Google Cloud.

Bereits erledigt:

- ✅ Firebase-Projekt `sonos-kids` angelegt
- ✅ Sonos Control Integration mit Redirect-URI `https://sonos-kids.web.app/api/sonos/callback`
- ✅ Projekt-ID und App-Adresse sind im Code eingetragen (`.firebaserc`, `functions/.env.sonos-kids`)

---

## 1. Firebase vorbereiten (ca. 5 Min.)

1. <https://console.firebase.google.com/project/sonos-kids/usage/details> öffnen und auf den
   Tarif **Blaze** wechseln. Das ist nötig für Cloud Functions und den Secret Manager.
   Bei einer Familie bleibt die Nutzung praktisch immer im kostenlosen Kontingent.
   Tipp: dabei ein **Budget** (z. B. 1 €) mit E-Mail-Warnung setzen.
2. <https://console.firebase.google.com/project/sonos-kids/firestore> öffnen
   → **Datenbank erstellen** → Standort `europe-west1` (oder `eur3`) → **Produktionsmodus** → Erstellen.

## 2. App hochladen in der Cloud Shell (ca. 10 Min.)

1. <https://shell.cloud.google.com> öffnen (gleiches Google-Konto wie Firebase).
   `git`, `node` und `firebase` sind dort schon installiert.
2. Weil das Repo privat ist, zuerst bei GitHub anmelden:

   ```bash
   gh auth login
   ```

   Auswahl: **GitHub.com** → **HTTPS** → **Y** → **Login with a web browser**,
   Code kopieren, Link öffnen, Code einfügen. (Ist das Repo öffentlich, entfällt dieser Schritt.)

   Danach die Befehle **einzeln** einfügen und jeweils warten, bis der vorige fertig ist:

   ```bash
   git clone https://github.com/josontag-git/sonos-kids.git
   cd sonos-kids
   firebase login --no-localhost
   ```

   Beim Login: Frage nach Gemini mit **n** beantworten, Link öffnen, anmelden, den angezeigten Code zurück in die Cloud Shell kopieren.

3. Jetzt die drei Geheimnisse setzen. Jeder Befehl fragt nach einem Wert, den du
   einfügst und mit Enter bestätigst (die Eingabe ist unsichtbar, das ist normal):

   ```bash
   firebase functions:secrets:set SONOS_CLIENT_ID
   ```
   → den **Key** aus dem Sonos-Portal einfügen (Integration „Sonos Kids“ → API Keys)

   ```bash
   firebase functions:secrets:set SONOS_CLIENT_SECRET
   ```
   → das **Secret** aus dem Sonos-Portal einfügen

   ```bash
   firebase functions:secrets:set PARENT_PIN
   ```
   → deine Eltern-PIN, **nur Ziffern**, z. B. 4 bis 6 Stellen

   Falls Firebase fragt, ob die Secret-Manager-API aktiviert werden soll: **y**.

4. Hochladen:

   ```bash
   (cd functions && npm install)
   firebase deploy
   ```

   Fragen nach dem Aktivieren von APIs (Cloud Functions, Cloud Build, Artifact Registry …)
   jeweils mit **y** bestätigen. Der erste Deploy dauert ein paar Minuten.
   Fertig ist es, wenn `Deploy complete!` erscheint.

## 3. Tablet einrichten (ca. 5 Min.)

1. Auf dem Tablet **https://sonos-kids.web.app** öffnen.
2. Den **runden Knopf oben links (vier Punkte) 2 Sekunden gedrückt halten** → Eltern-PIN eingeben.
3. **Mit Sonos verbinden** → mit deinem Sonos-Konto anmelden → Zugriff erlauben.
4. Lautstärke-Maximum, Räume (mit Emoji) und Kacheln auswählen → **Speichern**.
5. Unter **Dieses Gerät** einen Namen eingeben (z. B. „Lottas Tablet“) → **Freischalten**.
6. **Zur Musik** → fertig.
7. Als App auf den Home-Bildschirm:
   - iPad/iPhone (Safari): Teilen-Symbol → **Zum Home-Bildschirm**
   - Android (Chrome): Menü ⋮ → **App installieren**

Tipp fürs iPad: Mit **Einstellungen → Bedienungshilfen → Geführter Zugriff** bleibt
das Kind in der App.

## Amazon Music als Kacheln

Die App zeigt eure **Sonos-Favoriten** als Kacheln:

1. In der normalen Sonos-App ein Hörspiel, Album oder eine Playlist in Amazon Music öffnen.
2. **⋯ → Zu Sonos-Favoriten hinzufügen**.
3. Neue Favoriten sind in der Kids-App automatisch sichtbar; ausblenden geht im Eltern-Bereich.

Amazon bietet keine offizielle Schnittstelle zum Suchen. Darum gibt es in der Kids-App
keine freie Suche, nur die Kacheln, die ihr freigebt.

## Später ändern

- **PIN ändern:** in der Cloud Shell `cd sonos-kids`, dann `firebase functions:secrets:set PARENT_PIN` und `firebase deploy --only functions`.
- **Update einspielen:** `cd sonos-kids && git pull && firebase deploy`.
- **Gerät sperren:** im Eltern-Bereich unter „Freigeschaltete Geräte“ entfernen.
- **Logs bei Problemen:** <https://console.cloud.google.com/run?project=sonos-kids> → Dienst `api` → Logs.

## Häufige Probleme

| Problem | Lösung |
| --- | --- |
| Sonos meldet „redirect_uri mismatch“ | Im Sonos-Portal muss exakt `https://sonos-kids.web.app/api/sonos/callback` stehen (ohne `/` am Ende). |
| Deploy meldet „Blaze plan required“ | Schritt 1.1 (Tarif Blaze) fehlt noch. |
| „Sonos ist noch nicht verbunden“ | Im Eltern-Bereich „Mit Sonos verbinden“ bzw. „Neu verbinden“. |
| Kachel ohne Bild | Manche Favoriten liefern kein Cover, dann erscheint ein Emoji. |
| Raum fehlt | Lautsprecher einschalten, im Eltern-Bereich anhaken und speichern. |
