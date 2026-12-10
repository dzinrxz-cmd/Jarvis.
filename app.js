/* J.A.R.V.I.S. — app.js (controlador da interface). Usa apenas Memory, Voice, AI e JARVIS_CONFIG. */
(function () {
  "use strict";
  const C = window.JARVIS_CONFIG;
  const $ = id => document.getElementById(id);
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const chat = $("chat"), input = $("text-input");
  const STATUS = { idle: "Aguardando", listening: "Ouvindo", thinking: "Processando", speaking: "Falando" };
  const SRC = { ia: "IA Gemini", clima: "Clima", agenda: "Agenda", tarefas: "Tarefas", memoria: "Memória", hora: "Hora", data: "Data", timer: "Timer", calculadora: "Calculadora", abrir: "Abrir site", pesquisa: "Pesquisa", offline: "Offline", erro: "Erro" };
  // Mesmos destinos que o comando de voz "abra ..." (SITES em ai.js).
  const APPS = [["YouTube", "https://www.youtube.com"], ["Google", "https://www.google.com"], ["Gmail", "https://mail.google.com"], ["Maps", "https://maps.google.com"], ["Wikipedia", "https://pt.wikipedia.org"], ["WhatsApp Web", "https://web.whatsapp.com"], ["Instagram", "https://www.instagram.com"], ["Spotify", "https://open.spotify.com"], ["GitHub", "https://github.com"]];

  let speakOn = Memory.getSetting("speakOn", true), busy = false;
  const stats = { total: 0, by: {}, lastMs: null, lastSrc: null };
  const notes = [];
  const title = s => s.replace(/^./, c => c.toUpperCase());

  /* ---------- núcleo: raios, partículas, ondas ---------- */
  (function buildCore() {
    const NS = "http://www.w3.org/2000/svg", sp = $("spokes"), pa = $("particles");
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, l = document.createElementNS(NS, "line"), r2 = i % 2 ? 112 : 124;
      l.setAttribute("x1", 200 + Math.cos(a) * 90); l.setAttribute("y1", 200 + Math.sin(a) * 90);
      l.setAttribute("x2", 200 + Math.cos(a) * r2); l.setAttribute("y2", 200 + Math.sin(a) * r2);
      sp.appendChild(l);
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.283, r = 95 + Math.random() * 100, c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", 200 + Math.cos(a) * r); c.setAttribute("cy", 200 + Math.sin(a) * r);
      c.setAttribute("r", (0.8 + Math.random() * 1.6).toFixed(1));
      c.style.animationDelay = (Math.random() * 3).toFixed(2) + "s";
      pa.appendChild(c);
    }
    const w = $("wave");
    for (let i = 0; i < 36; i++) {
      const b = el("i"), env = Math.sin((i / 35) * Math.PI);
      b.style.setProperty("--h", Math.round(6 + env * 18 * (0.5 + Math.random() * 0.5)) + "px");
      b.style.setProperty("--d", (Math.random() * 0.5).toFixed(2) + "s");
      w.appendChild(b);
    }
  })();

  function setState(s) { document.body.dataset.state = s; $("status").textContent = STATUS[s] || ""; }

  /* ---------- navegação mobile ---------- */
  function showView(v) {
    document.body.dataset.view = v;
    document.querySelectorAll("#mtabs button").forEach(b => b.classList.toggle("active", b.dataset.view === v));
  }
  document.querySelectorAll("#mtabs button").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

  /* ---------- conversa ---------- */
  function addMsg(role, text) {
    const d = el("div", "msg " + role, text);
    chat.appendChild(d);
    while (chat.children.length > 40) chat.removeChild(chat.firstChild);
    chat.scrollTop = chat.scrollHeight;
  }
  function refreshVoiceToggle() { $("voice-toggle").textContent = speakOn ? "🔊" : "🔇"; }
  function say(text, after) {
    if (speakOn && Voice.speechSupported) {
      setState("speaking");
      Voice.speak(text, () => { setState("idle"); if (after) after(); });
    } else { setState("idle"); if (after) after(); }
  }
  async function handle(text) {
    text = (text || "").trim();
    if (!text || busy) return;
    busy = true; input.value = "";
    addMsg("user", text); Memory.addMessage("user", text); setState("thinking");
    const t0 = performance.now();
    let reply;
    try { reply = await AI.ask(text); }
    catch (e) { console.error(e); reply = { text: "Ocorreu uma falha interna, " + Memory.getUserName() + ".", source: "erro" }; }
    stats.total++; stats.lastMs = Math.round(performance.now() - t0); stats.lastSrc = reply.source;
    stats.by[reply.source] = (stats.by[reply.source] || 0) + 1;
    addMsg("jarvis", reply.text); Memory.addMessage("model", reply.text);
    if (typeof reply.after === "function") { try { reply.after(); } catch (e) { console.warn(e); } }
    busy = false;
    say(reply.text);
    renderAI(); renderMem();
  }
  function toggleMic() {
    if (Voice.isListening()) { Voice.stopListening(); return; }
    if (Voice.isSpeaking()) Voice.stopSpeaking();
    if (busy) return;
    setState("listening");
    Voice.listen({
      onInterim: t => { input.value = t; },
      onFinal: t => { input.value = ""; handle(t); },
      onEnd: () => { if (document.body.dataset.state === "listening") setState("idle"); },
      onError: msg => { setState("idle"); addMsg("system", msg); }
    });
  }
  $("input-bar").addEventListener("submit", e => { e.preventDefault(); if (Voice.isSpeaking()) Voice.stopSpeaking(); handle(input.value); });
  $("mic-btn").addEventListener("click", toggleMic);
  $("voice-toggle").addEventListener("click", () => {
    speakOn = !speakOn; Memory.setSetting("speakOn", speakOn);
    if (!speakOn) { Voice.stopSpeaking(); if (document.body.dataset.state === "speaking") setState("idle"); }
    refreshVoiceToggle();
  });

  /* ---------- notificações ---------- */
  window.addEventListener("jarvis:notify", e => {
    notes.unshift({ ts: Date.now(), text: e.detail });
    const b = $("notify-badge"); b.hidden = false; b.textContent = notes.length;
    addMsg("jarvis", e.detail);
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    say(e.detail);
  });

  /* ---------- relógio ---------- */
  function tick() {
    const d = new Date(), c = $("clock");
    c.textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const s = el("small", null, ":" + String(d.getSeconds()).padStart(2, "0")); c.appendChild(s);
    $("date").textContent = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  tick(); setInterval(tick, 1000);

  /* ---------- clima (Open-Meteo via AI.getWeather) ---------- */
  const W = { 0: "Céu limpo", 1: "Quase limpo", 2: "Parcialmente nublado", 3: "Nublado", 45: "Neblina", 48: "Neblina", 51: "Garoa leve", 53: "Garoa", 55: "Garoa forte", 61: "Chuva fraca", 63: "Chuva", 65: "Chuva forte", 71: "Neve fraca", 73: "Neve", 75: "Neve forte", 80: "Pancadas leves", 81: "Pancadas de chuva", 82: "Pancadas fortes", 95: "Trovoadas", 96: "Trovoadas com granizo", 99: "Trovoadas com granizo" };
  const wBody = $("weather-body");
  function wMsg(t, btn) {
    wBody.innerHTML = ""; wBody.appendChild(el("div", "w-msg", t));
    if (btn) { const b = el("button", "mini-btn", "Ativar clima"); b.type = "button"; b.addEventListener("click", () => loadWeather(true)); wBody.appendChild(b); }
  }
  function renderWeather(d) {
    wBody.innerHTML = "";
    const m = el("div", "w-main"); m.appendChild(el("span", "w-temp", Math.round(d.temp) + "°")); m.appendChild(el("span", "w-desc", W[d.code] || "Condições variáveis"));
    const p = [];
    if (d.max != null && d.min != null) p.push("Mín " + Math.round(d.min) + "° / Máx " + Math.round(d.max) + "°");
    if (d.rain != null) p.push("Chuva " + d.rain + "%");
    p.push("Vento " + Math.round(d.wind) + " km/h");
    wBody.appendChild(m);
    wBody.appendChild(el("div", "w-place", d.label === "sua localização" ? "Sua localização" : d.label));
    wBody.appendChild(el("div", "w-extra", p.join(" · ")));
    Memory.setSetting("weatherCache", d);
  }
  window.addEventListener("jarvis:weather", e => renderWeather(e.detail));
  async function loadWeather(gesture) {
    const city = (Memory.getSetting("weatherCity", "") || "").trim();
    if (!city && !gesture) {
      let ok = false;
      try { ok = (await navigator.permissions.query({ name: "geolocation" })).state === "granted"; } catch (e) {}
      if (!ok) { if (!wBody.querySelector(".w-temp")) wMsg("Toque para usar sua localização ou escolha uma cidade em ✎.", true); return; }
    }
    try {
      if (!wBody.querySelector(".w-temp")) wMsg("Consultando…");
      await AI.getWeather(city);
    } catch (e) {
      if (e && e.code === "not-found") wMsg("Cidade não encontrada. Ajuste em ✎.");
      else if (!wBody.querySelector(".w-temp")) wMsg("Clima indisponível (localização negada ou sem internet). Escolha uma cidade em ✎.", true);
    }
  }
  $("weather-edit").addEventListener("click", () => {
    const f = $("weather-form"); f.classList.toggle("open");
    if (f.classList.contains("open")) { $("weather-city").value = Memory.getSetting("weatherCity", "") || ""; $("weather-city").focus(); }
  });
  $("weather-form").addEventListener("submit", e => {
    e.preventDefault(); Memory.setSetting("weatherCity", $("weather-city").value.trim());
    $("weather-form").classList.remove("open"); loadWeather(true);
  });

  /* ---------- status online / IA ---------- */
  function renderNet() {
    const on = navigator.onLine;
    $("net-dot").className = "dot" + (on ? " on" : "");
    $("net-text").textContent = on ? "ONLINE" : "OFFLINE";
    $("status-sub").textContent = title(Memory.getUserName()) + " · chave de IA " + (AI.hasKey() ? "configurada" : "não configurada");
  }
  window.addEventListener("online", () => { renderNet(); renderDevice(); });
  window.addEventListener("offline", () => { renderNet(); renderDevice(); });

  /* ---------- painéis: dados reais do aparelho ---------- */
  const rowsInto = (box, rows) => { box.innerHTML = ""; rows.forEach(r => { const d = el("div", "row"); d.appendChild(el("span", null, r[0])); d.appendChild(el("b", null, r[1])); box.appendChild(d); }); };
  const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  async function renderDevice() {
    const rows = [], n = navigator, cn = n.connection || n.mozConnection || n.webkitConnection;
    rows.push(["Rede", n.onLine ? "Conectada" : "Sem conexão"]);
    if (cn) {
      if (cn.effectiveType) rows.push(["Qualidade", cn.effectiveType.toUpperCase()]);
      if (cn.downlink != null) rows.push(["Downlink est.", cn.downlink + " Mbps"]);
      if (cn.rtt != null) rows.push(["Latência", cn.rtt + " ms"]);
    }
    if (n.getBattery) { try { const b = await n.getBattery(); rows.push(["Bateria", Math.round(b.level * 100) + "%" + (b.charging ? " (carregando)" : "")]); } catch (e) {} }
    if (n.hardwareConcurrency) rows.push(["Núcleos CPU", String(n.hardwareConcurrency)]);
    if (n.deviceMemory) rows.push(["Memória (aprox.)", n.deviceMemory + " GB"]);
    if (n.storage && n.storage.estimate) { try { const s = await n.storage.estimate(); if (s.usage != null) rows.push(["Dados do app", mb(s.usage)]); } catch (e) {} }
    rowsInto($("device"), rows);
    const note = el("div", "note", "O navegador não expõe uso de CPU/RAM, GPU, temperatura, Bluetooth nem VPN.");
    $("device").appendChild(note);
  }
  function renderMem() {
    const up = Memory.getEvents().filter(e => e.ts >= Date.now()).length;
    rowsInto($("mem-panel"), [
      ["Nome", title(Memory.getUserName())], ["Fatos lembrados", String(Memory.getFacts().length)],
      ["Mensagens salvas", Memory.getAllMessages().length + "/" + C.memory.maxStoredMessages],
      ["Tarefas pendentes", String(Memory.getTasks().filter(t => !t.done).length)], ["Compromissos futuros", String(up)]
    ]);
  }
  function renderAI() {
    const box = $("ai-panel"); box.innerHTML = "";
    const rows = el("div", "rows"); box.appendChild(rows);
    rowsInto(rows, [
      ["Modelo", Memory.getSetting("model", "") || C.ai.defaultModel], ["Chave", AI.hasKey() ? "Configurada" : "Ausente"],
      ["Consultas na sessão", String(stats.total)], ["Última origem", stats.lastSrc ? (SRC[stats.lastSrc] || stats.lastSrc) : "—"],
      ["Última resposta", stats.lastMs != null ? stats.lastMs + " ms" : "—"]
    ]);
    Object.keys(stats.by).sort((a, b) => stats.by[b] - stats.by[a]).slice(0, 5).forEach(k => {
      const r = el("div", "bar-row"); r.appendChild(el("span", null, SRC[k] || k));
      const bar = el("div", "bar"), i = el("i"); i.style.width = Math.round(stats.by[k] / stats.total * 100) + "%"; bar.appendChild(i); r.appendChild(bar);
      r.appendChild(el("span", null, String(stats.by[k]))); box.appendChild(r);
    });
    if (!stats.total) box.appendChild(el("div", "note", "Os contadores começam quando você fala com o J.A.R.V.I.S. nesta sessão."));
  }

  /* ---------- aplicativos ---------- */
  APPS.forEach(a => {
    const b = el("button"); b.type = "button"; b.appendChild(el("i", null, "◆")); b.appendChild(document.createTextNode(a[0]));
    b.addEventListener("click", () => window.open(a[1], "_blank", "noopener")); $("apps").appendChild(b);
  });

  /* ---------- tarefas ---------- */
  function mkBtn(cls, label, tt, fn) { const b = el("button", cls, label); b.type = "button"; b.title = tt; b.addEventListener("click", fn); return b; }
  function renderTasks() {
    const list = $("tasks-list"); list.innerHTML = "";
    const tasks = Memory.getTasks(), pend = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
    $("tasks-count").textContent = pend.length ? "(" + pend.length + ")" : "";
    $("task-ring").style.setProperty("--p", tasks.length ? Math.round(done.length / tasks.length * 100) : 0);
    $("task-ratio").textContent = done.length + "/" + tasks.length;
    if (!tasks.length) { list.appendChild(el("li", "empty", "Nenhuma tarefa. Diga “adicione tarefa …”.")); return; }
    pend.concat(done).slice(0, 8).forEach(t => {
      const i = pend.indexOf(t), li = el("li", "item" + (t.done ? " done" : ""));
      li.appendChild(el("span", "num", i >= 0 ? i + 1 : "✓")); li.appendChild(el("span", "body", t.text));
      li.appendChild(mkBtn("check", t.done ? "↺" : "✓", t.done ? "Reabrir" : "Concluir", () => Memory.setTaskDone(t.id, !t.done)));
      li.appendChild(mkBtn("del", "✕", "Remover", () => Memory.removeTask(t.id))); list.appendChild(li);
    });
  }
  $("task-form").addEventListener("submit", e => { e.preventDefault(); const v = $("task-input").value.trim(); if (v) Memory.addTask(v); $("task-input").value = ""; });

  /* ---------- agenda ---------- */
  const fmtEv = ts => new Date(ts).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  function renderEvents() {
    const list = $("events-list"); list.innerHTML = "";
    const up = Memory.getEvents().filter(e => e.ts >= Date.now());
    $("agenda-count").textContent = up.length ? "(" + up.length + ")" : "";
    if (!up.length) { list.appendChild(el("li", "empty", "Nenhum compromisso futuro.")); return; }
    up.slice(0, 5).forEach((ev, i) => {
      const li = el("li", "item"), b = el("span", "body", ev.title);
      b.appendChild(el("span", "when", fmtEv(ev.ts)));
      li.appendChild(el("span", "num", i + 1)); li.appendChild(b);
      li.appendChild(mkBtn("del", "✕", "Remover", () => Memory.removeEvent(ev.id))); list.appendChild(li);
    });
  }
  function defaultWhen() {
    const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0); const p = n => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  $("event-form").addEventListener("submit", e => {
    e.preventDefault();
    const t = $("ev-title").value.trim(), ts = new Date($("ev-when").value).getTime(), err = $("ev-error"); err.textContent = "";
    if (!t) { err.textContent = "Informe o nome do compromisso."; return; }
    if (!isFinite(ts)) { err.textContent = "Informe data e hora."; return; }
    if (ts <= Date.now()) { err.textContent = "Esse horário já passou."; return; }
    Memory.addEvent(t, ts); $("ev-title").value = ""; $("ev-when").value = defaultWhen();
  });
  function checkReminders() {
    const now = Date.now();
    Memory.getEvents().forEach(ev => {
      if (ev.notified || ev.ts > now) return;
      Memory.markEventNotified(ev.id);
      if (now - ev.ts < 6 * 3600000) window.dispatchEvent(new CustomEvent("jarvis:notify", { detail: title(Memory.getUserName()) + ", compromisso agora: " + ev.title + "." }));
    });
    renderEvents();
  }
  setInterval(checkReminders, 15000);
  window.addEventListener("jarvis:data", () => { renderTasks(); renderEvents(); renderMem(); });

  /* ---------- localização (só com a permissão do navegador) ---------- */
  function renderPlace(pos) {
    const box = $("place"); box.innerHTML = "";
    const r = el("div", "radar"); r.appendChild(el("b")); box.appendChild(r);
    const t = el("div");
    if (pos) {
      t.appendChild(el("div", null, pos.lat.toFixed(4) + ", " + pos.lon.toFixed(4)));
      const b = el("button", "mini-btn", "Abrir no Maps"); b.type = "button"; b.style.marginTop = "6px";
      b.addEventListener("click", () => window.open("https://maps.google.com/?q=" + pos.lat + "," + pos.lon, "_blank", "noopener")); t.appendChild(b);
    } else {
      t.appendChild(el("div", "note", "Coordenadas do aparelho, sem mapa embutido."));
      const b = el("button", "mini-btn", "Localizar"); b.type = "button"; b.style.marginTop = "6px";
      b.addEventListener("click", locate); t.appendChild(b);
    }
    box.appendChild(t);
  }
  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(p => renderPlace({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => addMsg("system", "Localização negada ou indisponível."), { timeout: 10000, maximumAge: 600000 });
  }

  /* ---------- dock e sheet ---------- */
  const sheet = $("sheet");
  function openSheet(ttl, nodes) {
    $("sheet-title").textContent = ttl; const b = $("sheet-body"); b.innerHTML = ""; nodes.forEach(n => b.appendChild(n)); sheet.classList.add("open");
  }
  $("sheet-close").addEventListener("click", () => sheet.classList.remove("open"));
  const act = {
    home() { showView("core"); input.focus(); },
    search() {
      const f = el("form"), i = el("input"); i.type = "text"; i.placeholder = "O que pesquisar no Google?"; i.style.width = "100%"; f.appendChild(i);
      f.addEventListener("submit", e => { e.preventDefault(); const q = i.value.trim(); if (q) { sheet.classList.remove("open"); showView("core"); handle("pesquise " + q); } });
      openSheet("Pesquisa", [f]); i.focus();
    },
    notify() {
      const n = notes.length ? notes.map(x => { const d = el("div", "item"); const b = el("span", "body", x.text); b.appendChild(el("span", "when", new Date(x.ts).toLocaleTimeString("pt-BR"))); d.appendChild(b); return d; }) : [el("div", "empty", "Nenhum aviso nesta sessão.")];
      $("notify-badge").hidden = true; openSheet("Notificações", n);
    },
    control() {
      const mk = (t, fn) => { const b = el("button", "btn", t); b.type = "button"; b.addEventListener("click", () => { fn(); sheet.classList.remove("open"); }); return b; };
      openSheet("Controle", [
        mk("Parar fala", () => { Voice.stopSpeaking(); setState("idle"); }),
        mk("Parar escuta", () => Voice.stopListening()),
        mk(speakOn ? "Desativar respostas faladas" : "Ativar respostas faladas", () => $("voice-toggle").click()),
        mk("Atualizar clima", () => loadWeather(true)),
        mk("Atualizar dados do aparelho", renderDevice)
      ]);
    },
    settings() { $("open-settings").click(); },
    power() { Voice.stopSpeaking(); Voice.stopListening(); setState("idle"); $("standby").classList.add("open"); }
  };
  document.querySelectorAll("#dock button").forEach(b => b.addEventListener("click", () => act[b.dataset.act]()));
  $("power-btn").addEventListener("click", act.power);
  $("wake").addEventListener("click", () => $("standby").classList.remove("open"));

  /* ---------- configurações (mesmos IDs do original) ---------- */
  const settings = $("settings"), closeSettings = () => settings.classList.remove("open");
  $("open-settings").addEventListener("click", () => {
    $("cfg-name").value = Memory.getSetting("userName", "") || ""; $("cfg-key").value = Memory.getSetting("apiKey", "");
    $("cfg-model").value = Memory.getSetting("model", "") || ""; $("cfg-model").placeholder = C.ai.defaultModel; settings.classList.add("open");
  });
  $("cfg-close").addEventListener("click", closeSettings);
  $("cfg-save").addEventListener("click", () => {
    const name = $("cfg-name").value.trim(), key = $("cfg-key").value.trim(), model = $("cfg-model").value.trim();
    if (name) Memory.setSetting("userName", name);
    Memory.setSetting("apiKey", key); Memory.setSetting("model", model);
    closeSettings(); showView("core"); renderNet(); renderAI(); renderMem();
    addMsg("jarvis", key ? "Configurações salvas, " + Memory.getUserName() + "." : "Configurações salvas. Sem chave, funciono apenas com as ferramentas locais.");
  });
  $("cfg-clear-chat").addEventListener("click", () => { Memory.clearMessages(); chat.innerHTML = ""; closeSettings(); renderMem(); addMsg("jarvis", "Conversa limpa."); });
  $("cfg-clear-all").addEventListener("click", () => {
    if (confirm("Apagar toda a memória (conversa, fatos, tarefas, compromissos e nome)? A chave de API será mantida.")) {
      Memory.clearAll(); chat.innerHTML = ""; closeSettings(); renderTasks(); renderEvents(); renderMem(); renderNet(); addMsg("jarvis", "Memória apagada.");
    }
  });

  /* ---------- inicialização ---------- */
  function init() {
    refreshVoiceToggle(); setState("idle");
    Memory.getAllMessages().slice(-10).forEach(m => addMsg(m.role === "user" ? "user" : "jarvis", m.text));
    const h = new Date().getHours(), greet = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
    $("greeting").textContent = greet + ", " + Memory.getUserName();
    let hello = greet + ", " + Memory.getUserName() + ". Sistemas online.";
    if (!AI.hasKey()) hello += " Para ativar a inteligência artificial, adicione sua chave gratuita em configurações.";
    addMsg("jarvis", hello);
    if (!Voice.recognitionSupported) addMsg("system", "Reconhecimento de voz indisponível neste navegador. Use o Google Chrome em HTTPS ou localhost.");
    if (!window.isSecureContext) addMsg("system", "Página fora de contexto seguro: o microfone não funcionará. Abra por HTTPS ou http://localhost.");
    $("ev-when").value = defaultWhen();
    renderNet(); renderDevice(); renderAI(); renderMem(); renderTasks(); renderEvents(); renderPlace(null);
    setInterval(renderDevice, 15000);
    try { navigator.permissions.query({ name: "geolocation" }).then(p => { if (p.state === "granted") locate(); }); } catch (e) {}
    const cached = Memory.getSetting("weatherCache", null);
    if (cached && cached.ts && Date.now() - cached.ts < 3 * 3600000) renderWeather(cached);
    loadWeather(false); setInterval(() => loadWeather(false), 15 * 60000);
  }
  init();
})();
