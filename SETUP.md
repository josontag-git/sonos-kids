# Einrichtung: Lottas Musik (Projekt `sonos-kids`)

Die App läuft danach unter **https://sonos-kids.web.app**. Du brauchst nur einen
Browser, das Hochladen übernimmt GitHub.

Bereits erledigt:

- ✅ Firebase-Projekt `sonos-kids` angelegt
- ✅ Sonos Control Integration mit Redirect-URI `https://sonos-kids.web.app/api/sonos/callback`
- ✅ Projekt-ID und App-Adresse sind im Code eingetragen (`.firebaserc`, `functions/.env.sonos-kids`)

---

## 1. Tarif Blaze aktivieren (1 Min.)

<https://console.firebase.google.com/project/sonos-kids/usage/details> öffnen und auf
**Blaze** wechseln. Das ist nötig für Cloud Functions und den Secret Manager. Für eine
Familie bleibt die Nutzung praktisch immer im kostenlosen Kontingent. Tipp: dabei ein
**Budget** (z. B. 1 €) mit E-Mail-Warnung setzen.

## 2. Automatisches Hochladen über GitHub einrichten (ca. 10 Min., ohne Shell)

Danach baut GitHub die App bei jeder Änderung selbst und lädt sie zu Firebase hoch.
Firestore, APIs und Berechtigungen richtet der Ablauf automatisch ein.

**a) Schlüssel für GitHub erstellen (Google Cloud)**

1. <https://console.cloud.google.com/iam-admin/serviceaccounts/create?project=sonos-kids> öffnen.
2. Name: `github-deploy` → **Erstellen und fortfahren**.
3. Rolle: **Basic → Inhaber** (englisch „Owner“) → **Weiter** → **Fertig**.
4. In der Liste auf `github-deploy@…` klicken → Reiter **Schlüssel** →
   **Schlüssel hinzufügen → Neuen Schlüssel erstellen → JSON** → **Erstellen**.
   Eine `.json`-Datei wird heruntergeladen. Sie ist ein Generalschlüssel für das
   Projekt: nicht weitergeben und nach Schritt b) löschen.

**b) Vier Secrets in GitHub eintragen**

<https://github.com/josontag-git/sonos-kids/settings/secrets/actions/new> öffnen und
viermal ein **Repository secret** anlegen (Name exakt so schreiben):

| Name | Wert |
| --- | --- |
| `GCP_SA_KEY` | kompletter Inhalt der `.json`-Datei (mit einem Texteditor öffnen, alles kopieren) |
| `SONOS_CLIENT_ID` | **Key** aus dem Sonos-Portal (Integration „Sonos Kids“ → API Keys) |
| `SONOS_CLIENT_SECRET` | **Secret** aus dem Sonos-Portal |
| `PARENT_PIN` | deine Eltern-PIN, nur Ziffern |

GitHub-Secrets sind auch bei einem öffentlichen Repo nicht sichtbar.

**c) Hochladen starten**

<https://github.com/josontag-git/sonos-kids/actions/workflows/deploy.yml> öffnen →
**Run workflow** → **Run workflow**. Nach ca. 5 Minuten ist alles grün und die App
läuft unter https://sonos-kids.web.app.

> Alternative mit Shell: in der Google Cloud Shell `git clone`, `firebase login --no-localhost`,
> `firebase functions:secrets:set …` (für die drei Werte) und `firebase deploy`.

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

- **PIN ändern:** GitHub-Secret `PARENT_PIN` aktualisieren und unter Actions **Run workflow** starten.
- **Update einspielen:** passiert automatisch bei jeder Änderung auf `main`.
- **Gerät sperren:** im Eltern-Bereich unter „Freigeschaltete Geräte“ entfernen.
- **Logs bei Problemen:** <https://console.cloud.google.com/run?project=sonos-kids> → Dienst `api` → Logs.

## Häufige Probleme

| Problem | Lösung |
| --- | --- |
| Sonos meldet „redirect_uri mismatch“ | Im Sonos-Portal muss exakt `https://sonos-kids.web.app/api/sonos/callback` stehen (ohne `/` am Ende). |
| Deploy meldet „Blaze plan required“ oder „billing“ | Schritt 1 (Tarif Blaze) fehlt noch. |
| „Sonos ist noch nicht verbunden“ | Im Eltern-Bereich „Mit Sonos verbinden“ bzw. „Neu verbinden“. |
| Kachel ohne Bild | Manche Favoriten liefern kein Cover, dann erscheint ein Emoji. |
| Raum fehlt | Lautsprecher einschalten, im Eltern-Bereich anhaken und speichern. |
