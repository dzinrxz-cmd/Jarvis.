
/* ============================================================
   J.A.R.V.I.S. — ai.js
   Cérebro central do assistente.

   ORDEM DE DECISÃO:
     1) Comandos de memória.
     2) Ferramentas locais reais:
        hora, data, calculadora, clima, sites e timer.
     3) Inteligência Artificial via GROQ API.
        Comunicação através do Cloudflare Worker.
     4) Resposta offline simples, caso não exista conexão.

   RETORNO:
     AI.ask(): { text, source, after? }

   PROVEDOR DE IA: GROQ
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
     1b) TAREFAS E COMPROMISSOS
     Dados locais do J.A.R.V.I.S. (não sincronizam com Google Agenda).
     ------------------------------------------------------------ */
  const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const WEEKDAY_NAMES = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  const WEEKDAY_KEYS = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };

  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 0, 0, 0, 0);

  // Texto falável: "amanhã, às 15 e 30"
  function fmtWhen(ts) {
    const d = new Date(ts);
    const diff = Math.round((dayStart(d) - dayStart(new Date())) / 86400000);
    let day;
    if (diff === 0) day = "hoje";
    else if (diff === 1) day = "amanhã";
    else if (diff > 1 && diff < 7) day = WEEKDAY_NAMES[d.getDay()];
    else day = "dia " + d.getDate() + " de " + MONTH_NAMES[d.getMonth()];
    const h = d.getHours(), m = d.getMinutes();
    const time = (h === 1 ? "à 1" : "às " + h) + (m ? " e " + m : h === 1 ? " hora" : " horas");
    return day + ", " + time;
  }

  // Interpreta data e hora em português dentro de uma frase.
  // Retorna { date, title } ou { error: "time"|"past"|"date", hasDate }
  function parseWhen(input) {
    let s = " " + input + " ";
    const now = new Date();
    const today = dayStart(now);
    let base = null;
    let hasDate = false;

    const take = re => {
      const m = s.match(re);
      if (m) s = s.replace(m[0], " ");
      return m;
    };

    if (take(/\bdepois de amanh[ãa]\b/i)) { base = addDays(today, 2); }
    else if (take(/\bamanh[ãa]\b/i)) { base = addDays(today, 1); }
    else if (take(/\bhoje\b/i)) { base = today; }
    hasDate = base !== null;

    let m;
    if (!base && (m = take(/\b(domingo|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado)(?:-feira)?\b/i))) {
      const idx = WEEKDAY_KEYS[norm(m[1])];
      const delta = ((idx - today.getDay() + 7) % 7) || 7;
      base = addDays(today, delta);
      hasDate = true;
    }
    if (!base && (m = take(/\b(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?\b/))) {
      const dd = parseInt(m[1], 10), mm = parseInt(m[2], 10) - 1;
      let yy = m[3] ? parseInt(m[3], 10) : now.getFullYear();
      if (yy < 100) yy += 2000;
      base = new Date(yy, mm, dd);
      if (!m[3] && base < today) base = new Date(yy + 1, mm, dd);
      hasDate = true;
    }
    if (!base && (m = take(/\bdia\s+(\d{1,2})(?:\s+de\s+([a-zçã]+))?/i))) {
      const dd = parseInt(m[1], 10);
      const monIdx = m[2] ? MONTHS.indexOf(norm(m[2])) : -1;
      if (monIdx >= 0) {
        base = new Date(now.getFullYear(), monIdx, dd);
        if (base < today) base = new Date(now.getFullYear() + 1, monIdx, dd);
      } else {
        base = new Date(now.getFullYear(), now.getMonth(), dd);
        if (base < today) base = new Date(now.getFullYear(), now.getMonth() + 1, dd);
      }
      hasDate = true;
    }
    if (base && (base.getDate() < 1 || isNaN(base.getTime()))) return { error: "date", hasDate: true };

    // Hora
    let hour = null, min = 0;
    if ((m = take(/(?:\b[àa]s?\s+)?\b(\d{1,2})\s*:\s*(\d{2})\b/i))) {
      hour = parseInt(m[1], 10); min = parseInt(m[2], 10);
    } else if ((m = take(/(?:\b[àa]s?\s+)?\b(\d{1,2})\s*h(?:oras?)?(?:\s*e?\s*(\d{2}))?\b/i))) {
      hour = parseInt(m[1], 10); min = m[2] ? parseInt(m[2], 10) : 0;
    } else if (take(/\bmeio[- ]dia\b/i)) {
      hour = 12; min = 0;
    }
    const pm = !!take(/\bda (?:tarde|noite)\b/i);
    take(/\bda (?:manh[ãa])\b/i);
    if (hour === null) return { error: "time", hasDate: hasDate };
    if (pm && hour < 12) hour += 12;
    if (hour > 23 || min > 59) return { error: "time", hasDate: hasDate };

    let target;
    if (base) {
      target = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, min, 0, 0);
      if (target <= now) return { error: "past", hasDate: true };
    } else {
      target = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, min, 0, 0);
      if (target <= now) target = addDays(today, 1), target.setHours(hour, min, 0, 0);
    }

    // Título = o que sobrou da frase
    let title = s.replace(/\s+/g, " ").trim();
    title = title.replace(/^(?:(?:um|uma|o|a)\s+)?(?:(?:novo|nova)\s+)?(?:compromisso|lembrete|evento)\b\s*(?:de|para|sobre|:|-)?\s*/i, "");
    for (let i = 0; i < 4; i++) {
      title = title.replace(/^(?:para|de|em|no|na|[àa]s?|a|e|,|-)\s+/i, "").replace(/\s+(?:para|de|em|no|na|[àa]s?|a|dia|e|,|-)$/i, "");
    }
    title = title.replace(/[,.;:-]+$/g, "").trim();
    if (!title) title = "Compromisso";
    title = title.charAt(0).toUpperCase() + title.slice(1);
    return { date: target, title: title };
  }

  function listSpoken(items, max) {
    const shown = items.slice(0, max);
    const extra = items.length - shown.length;
    return shown.join("; ") + (extra > 0 ? "; e mais " + extra : "");
  }

  function findTask(ref) {
    const tasks = Memory.getTasks();
    const pending = tasks.filter(t => !t.done);
    if (/^\d+$/.test(ref.trim())) return pending[parseInt(ref, 10) - 1] || null;
    const q = norm(ref);
    return pending.concat(tasks.filter(t => t.done)).find(t => norm(t.text).indexOf(q) !== -1) || null;
  }

  function upcomingEvents() {
    const now = Date.now();
    return Memory.getEvents().filter(e => e.ts >= now);
  }

  function findEvent(ref) {
    const up = upcomingEvents();
    if (/^\d+$/.test(ref.trim())) return up[parseInt(ref, 10) - 1] || null;
    const q = norm(ref);
    return Memory.getEvents().find(e => norm(e.title).indexOf(q) !== -1) || null;
  }

  function planCommands(raw) {
    const t = norm(raw);
    let m;

    /* ----- Tarefas ----- */
    if ((m = raw.match(/^\s*(?:jarvis[, ]*)?(?:adicione|adicionar|crie|criar|anote|nova)\s+(?:uma\s+|a\s+)?(?:nova\s+)?tarefa\s*(?:[:,-]\s*|\s+(?:de|para|pra)\s+)?(.+)$/i))) {
      const task = Memory.addTask(m[1].replace(/[.]+$/, ""));
      if (task) return { text: "Tarefa adicionada: " + task.text + ".", source: "tarefas" };
    }

    if (/(minhas tarefas|quais.*tarefas|lista de tarefas|tarefas pendentes|o que (eu )?tenho (para|pra) fazer)/.test(t)) {
      const pending = Memory.getTasks().filter(x => !x.done);
      if (!pending.length) return { text: "Você não tem tarefas pendentes, " + who() + ".", source: "tarefas" };
      const items = pending.map((x, i) => (i + 1) + ", " + x.text);
      return {
        text: "Você tem " + pending.length + (pending.length > 1 ? " tarefas pendentes: " : " tarefa pendente: ") + listSpoken(items, 8) + ".",
        source: "tarefas"
      };
    }

    if ((m = raw.match(/^\s*(?:jarvis[, ]*)?(?:conclua|concluir|finalize|finalizar|complete|marque)\s+(?:a\s+)?tarefa\s+(?:n[úu]mero\s+)?(.+)$/i))) {
      const task = findTask(m[1].replace(/[.]+$/, ""));
      if (!task) return { text: "Não encontrei essa tarefa, " + who() + ".", source: "tarefas" };
      Memory.setTaskDone(task.id, true);
      return { text: "Tarefa concluída: " + task.text + ".", source: "tarefas" };
    }

    if ((m = raw.match(/^\s*(?:jarvis[, ]*)?(?:apague|apagar|remova|remover|exclua|excluir|delete)\s+(?:a\s+)?tarefa\s+(?:n[úu]mero\s+)?(.+)$/i))) {
      const task = findTask(m[1].replace(/[.]+$/, ""));
      if (!task) return { text: "Não encontrei essa tarefa, " + who() + ".", source: "tarefas" };
      Memory.removeTask(task.id);
      return { text: "Tarefa removida: " + task.text + ".", source: "tarefas" };
    }

    /* ----- Compromissos ----- */
    const addA = raw.match(/^\s*(?:jarvis[, ]*)?(?:agende|agendar|marque|marcar)\s+(.+)$/i);
    const addB = raw.match(/^\s*(?:jarvis[, ]*)?(?:crie|criar|adicione|adicionar|novo|nova)\s+(?:um\s+|uma\s+)?(?:novo\s+|nova\s+)?(?:compromisso|lembrete|evento)\s*(.*)$/i);
    if (addA || addB) {
      const body = (addA ? addA[1] : addB[1]) || "";
      const r = parseWhen(body);
      if (r.date) {
        const ev = Memory.addEvent(r.title, r.date.getTime());
        if (ev) {
          let text = "Compromisso agendado: " + ev.title + ", " + fmtWhen(ev.ts) + ".";
          if (!Memory.getSetting("reminderNoteShown", false)) {
            Memory.setSetting("reminderNoteShown", true);
            text += " Lembrete: eu só aviso com o aplicativo aberto, e esta agenda não sincroniza com o Google Agenda.";
          }
          return { text: text, source: "agenda" };
        }
      } else if (r.error === "past") {
        return { text: "Esse horário já passou, " + who() + ". Informe uma data futura.", source: "agenda" };
      } else if (r.error === "time" && (r.hasDate || addB)) {
        return { text: "Para quando, " + who() + "? Inclua dia e hora, por exemplo: agende reunião amanhã às 15 horas.", source: "agenda" };
      }
      // Sem data/hora e sem a palavra "compromisso": não é um comando de agenda; segue o fluxo normal.
    }

    if (/(meus compromissos|minha agenda|quais (sao )?(os )?(meus )?compromissos|compromissos (de )?(hoje|amanha)|o que tenho (hoje|amanha)|agenda (de )?(hoje|amanha))/.test(t)) {
      let list = upcomingEvents();
      let when = "";
      if (/hoje/.test(t)) { when = " para hoje"; list = list.filter(e => dayStart(new Date(e.ts)).getTime() === dayStart(new Date()).getTime()); }
      else if (/amanha/.test(t)) { when = " para amanhã"; list = list.filter(e => dayStart(new Date(e.ts)).getTime() === addDays(dayStart(new Date()), 1).getTime()); }
      if (!list.length) return { text: "Nenhum compromisso" + when + ", " + who() + ".", source: "agenda" };
      const items = list.map((e, i) => (i + 1) + ", " + e.title + ", " + fmtWhen(e.ts));
      return {
        text: "Você tem " + list.length + (list.length > 1 ? " compromissos" : " compromisso") + when + ": " + listSpoken(items, 6) + ".",
        source: "agenda"
      };
    }

    if ((m = raw.match(/^\s*(?:jarvis[, ]*)?(?:cancele|cancelar|apague|apagar|remova|remover|exclua|excluir)\s+(?:o\s+)?(?:compromisso|evento|lembrete)\s+(?:n[úu]mero\s+)?(.+)$/i))) {
      const ev = findEvent(m[1].replace(/[.]+$/, ""));
      if (!ev) return { text: "Não encontrei esse compromisso, " + who() + ".", source: "agenda" };
      Memory.removeEvent(ev.id);
      return { text: "Compromisso cancelado: " + ev.title + ".", source: "agenda" };
    }

    return null;
  }

  /* ------------------------------------------------------------
     CONTATOS DO WHATSAPP
     ------------------------------------------------------------ */
  

function contactCommands(raw) {
    const t = norm(raw);
    let m;

    // Cadastrar contato
    m = raw.match(/cadastrar contato (.+?) (?:numero|número) ([+\d\s()-]+)/i);

    if (m) {
      const name = m[1].trim();
      const phone = m[2].replace(/\D/g, "");

      if (Memory.addContact(name, phone)) {
        return {
          text: "Contato " + name + " cadastrado com sucesso.",
          source: "whatsapp"
        };
      }

      return {
        text: "Não consegui cadastrar. Verifique o nome e o número.",
        source: "whatsapp"
      };
    }

    // Consultar contato
    m = raw.match(/(?:qual (?:é|e) o numero de|buscar contato|procurar contato) (.+)/i);

    if (m) {
      const contact = Memory.findContact(m[1].trim());

      return {
        text: contact
          ? "Encontrei " + contact.name + "."
          : "Não encontrei esse contato na sua agenda.",
        source: "whatsapp"
      };
    }

    // Receber mensagem ditada
    const pending = Memory.getSetting("whatsappPending", null);

    if (pending && pending.contact) {
      const message = raw.trim();

      if (/^(cancelar|desistir)$/i.test(message)) {
        Memory.setSetting("whatsappPending", null);
        return {
          text: "Preparação da mensagem cancelada.",
          source: "whatsapp"
        };
      }

      const url = "https://wa.me/" +
        pending.contact.phone +
        "?text=" + encodeURIComponent(message);

      Memory.setSetting("whatsappPending", null);

      return {
        text: "Mensagem preparada para " + pending.contact.name +
          ". Abra o WhatsApp para revisar e enviar: " + url,
        source: "whatsapp"
      };
    }

    // Escolher contato
    m = raw.match(/(?:enviar mensagem para|mandar mensagem para|mensagem para) (.+)/i);

    if (m) {
      const name = m[1].trim();
      const contact = Memory.findContact(name);

      if (!contact) {
        return {
          text: "Não encontrei " + name + " na sua agenda.",
          source: "whatsapp"
        };
      }

      Memory.setSetting("whatsappPending", {
        contact: contact
      });

      return {
        text: "Encontrei " + contact.name +
          ". Qual mensagem deseja preparar?",
        source: "whatsapp"
      };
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

  // Dados estruturados do clima via Open-Meteo (gratuito, sem chave).
  // Também avisa o painel de clima da interface (evento "jarvis:weather").
  async function getWeatherData(city) {
    let lat, lon, label;
    if (city) {
      const g = await fetchJson(
        "https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=" + encodeURIComponent(city)
      );
      if (!g.results || !g.results.length) {
        const err = new Error("cidade não encontrada");
        err.code = "not-found";
        throw err;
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
        "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m" +
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
        "&forecast_days=1&timezone=auto"
    );
    const c = w.current;
    const d = w.daily || {};
    const data = {
      label: label,
      temp: c.temperature_2m,
      feels: c.apparent_temperature,
      code: c.weather_code,
      wind: c.wind_speed_10m,
      max: d.temperature_2m_max ? d.temperature_2m_max[0] : null,
      min: d.temperature_2m_min ? d.temperature_2m_min[0] : null,
      rain: d.precipitation_probability_max ? d.precipitation_probability_max[0] : null,
      ts: Date.now()
    };
    try {
      window.dispatchEvent(new CustomEvent("jarvis:weather", { detail: data }));
    } catch (e) {}
    return data;
  }

  // Clima falado
  async function weatherTool(city) {
    try {
      const c = await getWeatherData(city);
      const desc = WEATHER_CODES[c.code] || "condições variáveis";
      return {
        text:
          "Em " + c.label + ", agora faz " + Math.round(c.temp) + " graus, sensação de " +
          Math.round(c.feels) + ", " + desc + ", vento de " +
          Math.round(c.wind) + " quilômetros por hora.",
        source: "clima"
      };
    } catch (e) {
      if (e && e.code === "not-found") {
        return { text: "Não encontrei a cidade " + city + ", " + who() + ".", source: "clima" };
      }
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
   SPOTIFY — COMANDOS DE VOZ
   ------------------------------------------------------------ */

async function spotifyCommands(raw) {
  const t = norm(raw);

  if (!window.Spotify) {
    return {
      text: "A integração com Spotify não foi carregada.",
      source: "spotify"
    };
  }

  try {
    if (/conectar.*spotify|conecte.*spotify/.test(t)) {
      await Spotify.connect();
      return null;
    }

    if (/desconectar.*spotify/.test(t)) {
      Spotify.disconnect();
      return {
        text: "Spotify desconectado.",
        source: "spotify"
      };
    }

    if (/pausar.*musica|pausar.*spotify|pare a musica/.test(t)) {
      await Spotify.pause();
      return {
        text: "Música pausada.",
        source: "spotify"
      };
    }

    if (/proxima musica|pular musica|proxima faixa/.test(t)) {
      await Spotify.next();
      return {
        text: "Passando para a próxima música.",
        source: "spotify"
      };
    }

    if (/musica anterior|voltar musica/.test(t)) {
      await Spotify.previous();
      return {
        text: "Voltando à música anterior.",
        source: "spotify"
      };
    }

    if (/aumentar volume/.test(t)) {
      await Spotify.setVolume(80);
      return {
        text: "Volume aumentado.",
        source: "spotify"
      };
    }

    if (/diminuir volume/.test(t)) {
      await Spotify.setVolume(30);
      return {
        text: "Volume diminuído.",
        source: "spotify"
      };
    }

    if (/retomar musica|continuar musica|tocar musica/.test(t)) {
      await Spotify.play();
      return {
        text: "Retomando a reprodução.",
        source: "spotify"
      };
    }

  } catch (error) {
    return {
      text: error.message || "Não consegui executar o comando no Spotify.",
      source: "spotify"
    };
  }

  return null;
}
  /* ------------------------------------------------------------
     
  /* ------------------------------------------------------------
     3) IA REAL — Groq via Cloudflare Worker
     ------------------------------------------------------------ */
  const GROQ_WORKER_URL = "https://aged-sea-b3f1.jarvisusopessoal.workers.dev/";

  function buildMessages(userText) {
    const history = Memory.getHistory(C.ai.historyMessages)
      .map(m => ({
        role: m.role === "user" ? "user" : "assistant",
        content: String(m.text || "")
      }))
      .filter(m => m.content.trim());

    while (history.length && history[0].role !== "user") {
      history.shift();
    }

    while (history.length && history[history.length - 1].role !== "user") {
      history.pop();
    }

    if (!history.length) {
      history.push({ role: "user", content: userText });
    } else if (
      history[history.length - 1].content.trim() !== String(userText).trim()
    ) {
      history.push({ role: "user", content: userText });
    }

    return [
      {
        role: "system",
        content: C.systemPrompt + "\n\n" + Memory.buildContextText()
      },
      ...history
    ];
  }

  async function askGemini(userText) {
    const ctrl = new AbortController();
    const to = setTimeout(
      () => ctrl.abort(),
      C.ai.timeoutMs || 30000
    );

    try {
      const res = await fetch(GROQ_WORKER_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: buildMessages(userText)
        }),
        signal: ctrl.signal
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          (data.error && (data.error.message || data.error)) ||
          data.message ||
          "HTTP " + res.status;

        return {
          error: "api",
          status: res.status,
          message: String(msg)
        };
      }

      const answer = data.text || "";

      const answerText = Array.isArray(answer)
        ? answer.map(p => p.text || "").join("")
        : String(answer || "");

      if (!answerText.trim()) return { error: "empty" };

      return { text: answerText.trim() };

    } catch (e) {
      return {
        error: e.name === "AbortError" ? "timeout" : "network"
      };
    } finally {
      clearTimeout(to);
    }
  }

  function geminiErrorText(r) {
    if (r.error === "timeout")
      return "A IA demorou demais para responder. Tente novamente.";

    if (r.error === "network")
      return "Não consegui conectar ao servidor de IA. Verifique sua internet.";

    if (r.error === "empty")
      return "A IA não retornou uma resposta. Tente reformular.";

    if (r.error === "api") {
      if (r.status === 401 || r.status === 403)
        return "O servidor de IA não conseguiu autenticar a solicitação.";

      if (r.status === 429)
        return "O limite de uso da IA foi atingido. Tente novamente mais tarde.";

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
      return "Sem IA configurada, sei dizer horas e datas, calcular, ver o clima, abrir sites, pesquisar no Google, criar timers, guardar anotações, gerenciar tarefas e agendar compromissos.";
    return null;
  }

  /* ------------------------------------------------------------
     API PÚBLICA
     ------------------------------------------------------------ */
  const AI = {
    async ask(userText) {   
       const contact = contactCommands(userText);
      if (contact) return contact;
       
      // Tarefas e compromissos vêm antes da memória: "anote tarefa..." não deve virar um fato.
      const plan = planCommands(userText);
      if (plan) return plan;

      const mem = memoryCommands(userText);
      if (mem) return mem;

      const tool = await localTools(userText);
if (tool) return tool;

const spotify = await spotifyCommands(userText);
if (spotify) return spotify;

const r = await askGemini(userText);
      if (r.text) return { text: r.text, source: "ia" };

      const off = offlineReply(userText);
      if (off) return { text: off, source: "offline" };

      return { text: geminiErrorText(r), source: "erro" };
    },

    hasKey() {
      return !!Memory.getSetting("apiKey", "");
    },

    // Usado pelo painel de clima. city vazio = localização do aparelho.
    getWeather(city) {
      return getWeatherData(city || "");
    }
  };

  window.AI = AI;
})();
