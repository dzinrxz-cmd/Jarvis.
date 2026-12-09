/* ============================================================
   J.A.R.V.I.S. — ai.js
   Cérebro do assistente. Ordem de decisão:
     1) Comandos de memória ("lembre que...", "o que você lembra")
     2) Ferramentas locais reais (hora, data, calculadora, clima, sites, timer)
     3) IA real (Google Gemini, chave gratuita do usuário)
     4) Resposta offline simples, se não houver chave/conexão
   Retorno de AI.ask(): { text, source, after? }
   ============================================================ */
(function () {
  const C = window.JARVIS_CONFIG;

  const norm = s =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  const who = () => Memory.getUserName();

  /* ------------------------------------------------------------
     1) MEMÓRIA
     ------------------------------------------------------------ */
  function memoryCommands(raw) {
    const t = norm(raw);
    let m;

    if ((m = raw.match(/^\s*(?:jarvis[, ]*)?(?:lembre(?:-se)?|memorize|anote)\s+(?:que\s+)?(.+)/i))) {
      Memory.addFact(m[1].trim());
      return { text: "Anotado, " + who() + ". Vou me lembrar disso.", source: "memoria" };
    }

    if ((m = raw.match(/(?:meu nome (?:é|e)|me chame de|pode me chamar de)\s+([A-Za-zÀ-ÿ' -]{2,30})/i))) {
      const name = m[1].trim();
      Memory.setSetting("userName", name);
      Memory.addFact("O nome do usuário é " + name + ".");
      return { text: "Prazer em servi-lo, " + name + ".", source: "memoria" };
    }

    if (/(o que (voce )?(lembra|sabe sobre mim)|quais.*(fatos|coisas).*(lembra|anotou))/.test(t)) {
      const facts = Memory.getFacts();
      if (!facts.length) return { text: "Ainda não tenho nada anotado, " + who() + ".", source: "memoria" };
      return {
        text: "Eu me lembro de: " + facts.map(f => f.text).join("; ") + ".",
        source: "memoria"
      };
    }

    if (/(esqueca|apague|limpe).*(tudo|memoria|fatos)/.test(t)) {
      Memory.clearFacts();
      return { text: "Memória de longo prazo apagada, " + who() + ".", source: "memoria" };
    }

    return null;
  }

  /* ------------------------------------------------------------
     2) FERRAMENTAS LOCAIS
     ------------------------------------------------------------ */
  const WEATHER_CODES = {
    0: "céu limpo", 1: "predominantemente limpo", 2: "parcialmente nublado", 3: "nublado",
    45: "com neblina", 48: "com neblina", 51: "com garoa leve", 53: "com garoa", 55: "com garoa intensa",
    61: "com chuva fraca", 63: "com chuva", 65: "com chuva forte", 71: "com neve fraca",
    73: "com neve", 75: "com neve forte", 80: "com pancadas de chuva leves", 81: "com pancadas de chuva",
    82: "com pancadas de chuva fortes", 95: "com trovoadas", 96: "com trovoadas e granizo",
    99: "com trovoadas e granizo forte"
  };

  async function fetchJson(url) {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally {
      clearTimeout(to);
    }
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("sem geolocalização"));
      navigator.geolocation.getCurrentPosition(
        p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        e => reject(e),
        { timeout: 10000, maximumAge: 600000 }
      );
    });
  }

  // Clima via Open-Meteo (gratuito, sem chave)
  async function weatherTool(city) {
    try {
      let lat, lon, label;
      if (city) {
        const g = await fetchJson(
          "https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=" + encodeURIComponent(city)
        );
        if (!g.results || !g.results.length) {
          return { text: "Não encontrei a cidade " + city + ", " + who() + ".", source: "clima" };
        }
        lat = g.results[0].latitude;
        lon = g.results[0].longitude;
        label = g.results[0].name;
      } else {
        const p = await getPosition();
        lat = p.lat;
        lon = p.lon;
        label = "sua localização";
      }
      const w = await fetchJson(
        "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
          "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto"
      );
      const c = w.current;
      const desc = WEATHER_CODES[c.weather_code] || "condições variáveis";
      return {
        text:
          "Em " + label + ", agora faz " + Math.round(c.temperature_2m) + " graus, sensação de " +
          Math.round(c.apparent_temperature) + ", " + desc + ", vento de " +
          Math.round(c.wind_speed_10m) + " quilômetros por hora.",
        source: "clima"
      };
    } catch (e) {
      return {
        text: city
          ? "Não consegui consultar o clima agora, " + who() + "."
          : "Não consegui acessar sua localização. Diga o nome da cidade, por exemplo: clima em Curitiba.",
        source: "clima"
      };
    }
  }

  // Calculadora segura: só aceita dígitos e operadores depois da conversão das palavras.
  function calcTool(raw) {
    let e = norm(raw)
      .replace(/^.*?(quanto (e|eh)|calcule|calcular|resultado de|conta de)\s*/, "")
      .replace(/\bvezes\b|\bmultiplicado por\b|\bx\b/g, "*")
      .replace(/\bdividido por\b|\bdividido\b/g, "/")
      .replace(/\bmais\b/g, "+")
      .replace(/\bmenos\b/g, "-")
      .replace(/\belevado a\b/g, "**")
      .replace(/(\d)\s*por cento\s*de\s*(\d)/g, "($1/100)*$2")
      .replace(/(\d),(\d)/g, "$1.$2")
      .replace(/\?/g, "")
      .trim();
    if (!e || !/^[\d+\-*/().\s]+$/.test(e) || !/\d/.test(e)) return null;
    try {
      const val = Function('"use strict"; return (' + e + ")")();
      if (typeof val !== "number" || !isFinite(val)) return { text: "Essa operação não tem resultado válido.", source: "calculadora" };
      const out = Number.isInteger(val) ? String(val) : String(Math.round(val * 1e6) / 1e6).replace(".", ",");
      return { text: "O resultado é " + out + ".", source: "calculadora" };
    } catch (err) {
      return null;
    }
  }

  const SITES = {
    youtube: "https://www.youtube.com",
    google: "https://www.google.com",
    gmail: "https://mail.google.com",
    maps: "https://maps.google.com",
    mapa: "https://maps.google.com",
    wikipedia: "https://pt.wikipedia.org",
    whatsapp: "https://web.whatsapp.com",
    instagram: "https://www.instagram.com",
    spotify: "https://open.spotify.com",
    github: "https://github.com"
  };

  function parseDuration(t) {
    let ms = 0;
    let m;
    if ((m = t.match(/(\d+)\s*(hora|horas|h)\b/))) ms += parseInt(m[1], 10) * 3600000;
    if ((m = t.match(/(\d+)\s*(minuto|minutos|min)\b/))) ms += parseInt(m[1], 10) * 60000;
    if ((m = t.match(/(\d+)\s*(segundo|segundos|seg)\b/))) ms += parseInt(m[1], 10) * 1000;
    return ms;
  }

  function fmtDuration(ms) {
    const s = Math.round(ms / 1000);
    const h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
    const parts = [];
    if (h) parts.push(h + (h > 1 ? " horas" : " hora"));
    if (mi) parts.push(mi + (mi > 1 ? " minutos" : " minuto"));
    if (se) parts.push(se + (se > 1 ? " segundos" : " segundo"));
    return parts.join(" e ");
  }

  async function localTools(raw) {
    const t = norm(raw);

    // Hora
    if (/(que horas|qual (e )?a hora|horas sao|me diga as horas|^hora$)/.test(t)) {
      const now = new Date();
      const h = now.getHours(), m = now.getMinutes();
      return {
        text: "São " + h + (m ? " e " + m : " horas em ponto") + ", " + who() + ".",
        source: "hora"
      };
    }

    // Data / dia da semana
    if (/(que dia (e )?hoje|data de hoje|qual (e )?a data|dia da semana)/.test(t)) {
      const d = new Date().toLocaleDateString("pt-BR", {
        weekday: "long", day: "numeric", month: "long", year: "numeric"
      });
      return { text: "Hoje é " + d + ".", source: "data" };
    }

    // Timer
    if (/(timer|cronometro|temporizador|me (avise|lembre) (em|daqui))/.test(t)) {
      const ms = parseDuration(t);
      if (ms > 0) {
        return {
          text: "Timer de " + fmtDuration(ms) + " iniciado, " + who() + ". Mantenha esta aba aberta para eu avisá-lo.",
          source: "timer",
          after: () =>
            setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent("jarvis:notify", {
                  detail: "Senhor, o timer de " + fmtDuration(ms) + " terminou."
                })
              );
            }, ms)
        };
      }
      return { text: "Por quanto tempo? Diga, por exemplo: timer de 5 minutos.", source: "timer" };
    }

    // Clima
    if (/(clima|previsao do tempo|temperatura|tempo (em|hoje|agora)|esta (frio|calor))/.test(t)) {
      const m = raw.match(/\b(?:em|de|para|na|no)\s+([A-Za-zÀ-ÿ' -]{3,40})\s*\??$/i);
      let city = m ? m[1].trim() : "";
      if (/^(hoje|agora|aqui|casa|amanha)$/i.test(norm(city))) city = "";
      return await weatherTool(city);
    }

    // Abrir site/app web
    let m = t.match(/^(?:jarvis[, ]*)?(?:abra|abrir|abre|va para|ir para)\s+(?:o |a )?(.+)$/);
    if (m) {
      const key = m[1].replace(/\.$/, "").trim();
      const url = SITES[key] || (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(key) ? "https://" + key : null);
      if (url) {
        return {
          text: "Abrindo " + key + ", " + who() + ".",
          source: "abrir",
          after: () => window.open(url, "_blank", "noopener")
        };
      }
    }

    // Pesquisa no Google (abre o navegador; não é uma "resposta" de IA)
    m = raw.match(/^\s*(?:jarvis[, ]*)?(?:pesquise|pesquisar|busque|procure)\s+(?:por\s+|no google\s+)?(.+)/i);
    if (m) {
      const q = m[1].trim();
      return {
        text: "Pesquisando " + q + " no Google.",
        source: "pesquisa",
        after: () => window.open("https://www.google.com/search?q=" + encodeURIComponent(q), "_blank", "noopener")
      };
    }

    // Calculadora
    if (/\d/.test(t) && /(quanto (e|eh)|calcule|calcular|resultado de|\bmais\b|\bmenos\b|\bvezes\b|dividido|por cento|[+*/])/.test(t)) {
      const r = calcTool(raw);
      if (r) return r;
    }

    return null;
  }

  /* ------------------------------------------------------------
     3) IA REAL — Google Gemini
     ------------------------------------------------------------ */
  function buildContents() {
    const hist = Memory.getHistory(C.ai.historyMessages).map(m => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.text }]
    }));
    // A API exige começar com "user".
    while (hist.length && hist[0].role !== "user") hist.shift();
    // Gemini 3.x: o último turno deve ser do usuário (sem turno "model" pré-preenchido).
    while (hist.length && hist[hist.length - 1].role !== "user") hist.pop();
    return hist;
  }

  const LEGACY_MODELS = ["gemini-2.0-flash"]; // descontinuados: ignorados se estiverem salvos

  function currentModel() {
    const saved = Memory.getSetting("model", "");
    return saved && LEGACY_MODELS.indexOf(saved) === -1 ? saved : C.ai.defaultModel;
  }

  async function askGemini(userText) {
    const apiKey = Memory.getSetting("apiKey", "");
    if (!apiKey) return { error: "no-key" };

    const model = currentModel();
    const url = C.ai.endpointBase + encodeURIComponent(model) + ":generateContent";

    let contents = buildContents();
    if (!contents.length) contents = [{ role: "user", parts: [{ text: userText }] }];

    function makeBody(withThinking) {
      const generationConfig = { maxOutputTokens: C.ai.maxOutputTokens };
      if (withThinking && C.ai.thinkingLevel) {
        generationConfig.thinkingConfig = { thinkingLevel: C.ai.thinkingLevel };
      }
      return {
        systemInstruction: {
          parts: [{ text: C.systemPrompt + "\n\n" + Memory.buildContextText() }]
        },
        contents,
        generationConfig
      };
    }

    async function call(withThinking) {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), C.ai.timeoutMs);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(makeBody(withThinking)),
          signal: ctrl.signal
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = (data.error && data.error.message) || "HTTP " + res.status;
          return { error: "api", status: res.status, message: msg };
        }
        const cand = data.candidates && data.candidates[0];
        const text =
          cand && cand.content && cand.content.parts
            ? cand.content.parts.filter(p => !p.thought).map(p => p.text || "").join("").trim()
            : "";
        if (!text) return { error: "empty" };
        return { text };
      } catch (e) {
        return { error: e.name === "AbortError" ? "timeout" : "network" };
      } finally {
        clearTimeout(to);
      }
    }

    let r = await call(true);
    // Se o 400 vier por causa do campo de raciocínio, tenta de novo sem ele.
    if (r.error === "api" && r.status === 400 && /think/i.test(r.message || "")) {
      r = await call(false);
    }
    return r;
  }

  function geminiErrorText(r) {
    if (r.error === "no-key")
      return "Ainda não tenho uma chave de IA configurada, " + who() + ". Abra as configurações e cole sua chave gratuita do Google AI Studio.";
    if (r.error === "timeout") return "A IA demorou demais para responder. Tente novamente.";
    if (r.error === "network") return "Estou sem conexão com a IA no momento. Verifique sua internet.";
    if (r.error === "empty") return "A IA não retornou uma resposta. Tente reformular.";
    if (r.error === "api") {
      if (r.status === 400 || r.status === 403) return "A chave de IA parece inválida ou sem permissão. Confira nas configurações.";
      if (r.status === 404) return "O modelo de IA configurado não foi encontrado. Altere o nome do modelo nas configurações.";
      if (r.status === 429) return "Atingi o limite gratuito de uso da IA, que no modelo atual é bem baixo por dia. Tente mais tarde ou use outro modelo nas configurações.";
      return "A IA retornou um erro: " + r.message;
    }
    return "Ocorreu um erro inesperado com a IA.";
  }

  /* ------------------------------------------------------------
     4) OFFLINE
     ------------------------------------------------------------ */
  function offlineReply(raw) {
    const t = norm(raw);
    if (/^(oi|ola|e ai|bom dia|boa tarde|boa noite|ola jarvis|oi jarvis)/.test(t))
      return "Olá, " + who() + ". Em que posso ajudar?";
    if (/(quem (e )?voce|seu nome)/.test(t))
      return "Sou o J.A.R.V.I.S., seu assistente pessoal.";
    if (/(obrigado|valeu)/.test(t)) return "Sempre às ordens, " + who() + ".";
    if (/(o que (voce )?(faz|sabe fazer)|ajuda|comandos)/.test(t))
      return "Sem IA configurada, sei dizer horas e datas, calcular, ver o clima, abrir sites, pesquisar no Google, criar timers e guardar anotações.";
    return null;
  }

  /* ------------------------------------------------------------
     API PÚBLICA
     ------------------------------------------------------------ */
  const AI = {
    async ask(userText) {
      const mem = memoryCommands(userText);
      if (mem) return mem;

      const tool = await localTools(userText);
      if (tool) return tool;

      const r = await askGemini(userText);
      if (r.text) return { text: r.text, source: "ia" };

      const off = offlineReply(userText);
      if (off) return { text: off, source: "offline" };

      return { text: geminiErrorText(r), source: "erro" };
    },

    hasKey() {
      return !!Memory.getSetting("apiKey", "");
    }
  };

  window.AI = AI;
})();
