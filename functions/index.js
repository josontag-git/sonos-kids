const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { createApp } = require("./app");

admin.initializeApp();

// Geheimnisse liegen im Google Secret Manager (siehe SETUP.md).
const SONOS_CLIENT_ID = defineSecret("SONOS_CLIENT_ID");
const SONOS_CLIENT_SECRET = defineSecret("SONOS_CLIENT_SECRET");
const PARENT_PIN = defineSecret("PARENT_PIN");
// Öffentliche Adresse der App, z. B. https://lottas-sonos.web.app
const APP_URL = defineString("APP_URL");

const app = createApp({
  db: admin.firestore(),
  getConfig: () => ({
    clientId: SONOS_CLIENT_ID.value(),
    clientSecret: SONOS_CLIENT_SECRET.value(),
    parentPin: PARENT_PIN.value(),
    appUrl: APP_URL.value(),
  }),
});

exports.api = onRequest(
  {
    region: "europe-west1",
    secrets: [SONOS_CLIENT_ID, SONOS_CLIENT_SECRET, PARENT_PIN],
    maxInstances: 3,
    memory: "256MiB",
  },
  app
);
