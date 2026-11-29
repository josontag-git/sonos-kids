// Kleiner Client für die offizielle Sonos Control API (Cloud).
// Doku: https://docs.sonos.com/docs/control

const AUTH_BASE = "https://api.sonos.com/login/v3/oauth";
const CONTROL_BASE = "https://api.ws.sonos.com/control/api/v1";

class SonosError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

function buildAuthorizeUrl({ clientId, redirectUri, state }) {
  const p = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    state,
    scope: "playback-control-all",
    redirect_uri: redirectUri,
  });
  return `${AUTH_BASE}?${p.toString()}`;
}

async function tokenRequest(fetchImpl, { clientId, clientSecret }, params) {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetchImpl(`${AUTH_BASE}/access`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!res.ok) throw new SonosError(res.status, "Sonos-Login fehlgeschlagen", body);
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + (Number(body.expires_in) || 86400) * 1000,
  };
}

function exchangeCode(fetchImpl, creds, { code, redirectUri }) {
  return tokenRequest(fetchImpl, creds, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
}

function refreshTokens(fetchImpl, creds, refreshToken) {
  return tokenRequest(fetchImpl, creds, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

// Führt einen Control-API-Aufruf mit gültigem Access-Token aus.
async function control(fetchImpl, accessToken, method, path, body) {
  const res = await fetchImpl(`${CONTROL_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    throw new SonosError(res.status, `Sonos-API-Fehler ${res.status} bei ${path}`, data);
  }
  return data;
}

module.exports = {
  SonosError,
  buildAuthorizeUrl,
  exchangeCode,
  refreshTokens,
  control,
  CONTROL_BASE,
  AUTH_BASE,
};
