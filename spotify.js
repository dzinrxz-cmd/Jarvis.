
/* =====================================================
   J.A.R.V.I.S. — Spotify Integration
   Autorização PKCE + comandos de reprodução
   ===================================================== */

(function () {
  "use strict";

  const CLIENT_ID = "bf8b32dfaa4f4af3a807635abcab5709";

  const REDIRECT_URI =
    "https://dzinrxz-cmd.github.io/Jarvis./";

  const AUTH_URL = "https://accounts.spotify.com/authorize";
  const TOKEN_URL = "https://accounts.spotify.com/api/token";
  const API_URL = "https://api.spotify.com/v1";

  const SCOPES = [
    "user-read-private",
    "user-read-currently-playing",
    "user-read-playback-state",
    "user-modify-playback-state",
    "playlist-read-private",
    "user-library-read"
  ].join(" ");

  const TOKEN_KEY = "jarvis_spotify_token";
  const REFRESH_KEY = "jarvis_spotify_refresh";
  const VERIFIER_KEY = "jarvis_spotify_verifier";
  const STATE_KEY = "jarvis_spotify_state";

  let tokenData = null;

  function randomString(length) {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);

    return Array.from(bytes, b => chars[b % chars.length]).join("");
  }

  function base64url(buffer) {
    return btoa(
      String.fromCharCode(...new Uint8Array(buffer))
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }

  async function createChallenge(verifier) {
    const data = new TextEncoder().encode(verifier);
    const hash = await crypto.subtle.digest("SHA-256", data);
    return base64url(hash);
  }

  function saveToken(data) {
    tokenData = {
      access_token: data.access_token,
      expires_at: Date.now() + data.expires_in * 1000
    };

    localStorage.setItem(TOKEN_KEY, JSON.stringify(tokenData));

    if (data.refresh_token) {
      localStorage.setItem(REFRESH_KEY, data.refresh_token);
    }
  }

  function loadToken() {
    try {
      tokenData = JSON.parse(localStorage.getItem(TOKEN_KEY));
    } catch {
      tokenData = null;
    }

    return tokenData;
  }

  async function connect() {
    const verifier = randomString(64);
    const state = randomString(32);

    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(STATE_KEY, state);

    const challenge = await createChallenge(verifier);

    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: "code",
      redirect_uri: REDIRECT_URI,
      code_challenge_method: "S256",
      code_challenge: challenge,
      state: state,
      scope: SCOPES
    });

    window.location.href =
      AUTH_URL + "?" + params.toString();
  }

  async function exchangeCode(code) {
    const verifier = sessionStorage.getItem(VERIFIER_KEY);

    if (!verifier) {
      throw new Error("Autorização expirada. Conecte novamente.");
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: code,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: verifier
    });

    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: body
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error("Não foi possível conectar ao Spotify.");
    }

    saveToken(data);

    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(STATE_KEY);

    return true;
  }

  async function refreshToken() {
    const refresh = localStorage.getItem(REFRESH_KEY);

    if (!refresh) {
      throw new Error("Conecte sua conta Spotify novamente.");
    }

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: CLIENT_ID
    });

    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: body
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error("Não foi possível renovar a conexão.");
    }

    saveToken(data);
    return tokenData.access_token;
  }

  async function getAccessToken() {
    if (!loadToken()) {
      throw new Error("Spotify não está conectado.");
    }

    if (Date.now() >= tokenData.expires_at - 60000) {
      return await refreshToken();
    }

    return tokenData.access_token;
  }

  async function request(endpoint, options = {}, retry = true) {
    const token = await getAccessToken();

    const response = await fetch(API_URL + endpoint, {
      ...options,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });

    if (response.status === 401 && retry) {
      await refreshToken();
      return request(endpoint, options, false);
    }

    if (response.status === 204) return null;

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error(
          "Spotify não autorizou o comando. Verifique o Premium, o dispositivo ativo e as permissões do aplicativo."
        );
      }

      if (response.status === 404) {
        throw new Error("Nenhum dispositivo Spotify disponível.");
      }

      throw new Error("Erro ao executar comando no Spotify: " + response.status);
    }

    const text = await response.text();

if (!text) return null;

try {
  return JSON.parse(text);
} catch (error) {
  throw new Error("Resposta inválida recebida do Spotify.");
    }
  }

  async function play(uri) {
    const body = {};

    if (uri) {
      if (/^spotify:(playlist|album|artist):/.test(uri)) {
        body.context_uri = uri;
      } else {
        body.uris = [uri];
      }
    }

    return request("/me/player/play", {
      method: "PUT",
      body: JSON.stringify(body)
    });
  }

  async function playPlaylist(id) {
    return play("spotify:playlist:" + id);
  }

  async function pause() {
    return request("/me/player/pause", {
      method: "PUT"
    });
  }

  async function next() {
    return request("/me/player/next", {
      method: "POST"
    });
  }

  async function previous() {
    return request("/me/player/previous", {
      method: "POST"
    });
  }

  async function setVolume(value) {
    const volume = Math.max(0, Math.min(100, Number(value)));

    return request(
      "/me/player/volume?volume_percent=" + volume,
      { method: "PUT" }
    );
  }

  async function current() {
    return request("/me/player/currently-playing");
  }

  async function devices() {
    return request("/me/player/devices");
  }

  async function searchPlaylists(query) {
    return request(
      "/search?type=playlist&limit=10&q=" +
      encodeURIComponent(query)
    );
  }

  function disconnect() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(STATE_KEY);
    tokenData = null;
  }

  async function handleCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const returnedState = params.get("state");
    const error = params.get("error");

    if (error) {
      throw new Error("Você não autorizou a conexão com o Spotify.");
    }

    if (!code) return false;

    const savedState = sessionStorage.getItem(STATE_KEY);

    if (!savedState || returnedState !== savedState) {
      throw new Error("Falha de segurança na autorização do Spotify.");
    }

    await exchangeCode(code);

    window.history.replaceState(
      {},
      document.title,
      REDIRECT_URI
    );

    return true;
  }

  window.Spotify = {
    connect,
    disconnect,
    play,
    playPlaylist,
    pause,
    next,
    previous,
    setVolume,
    current,
    devices,
    searchPlaylists,
    isConnected: () => !!loadToken(),
    handleCallback
  };

  handleCallback().catch(error => {
    console.error("Spotify:", error);
  });

})();
