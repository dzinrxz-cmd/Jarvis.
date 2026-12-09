/* ============================================================
   J.A.R.V.I.S. — memory.js
   Memória persistente no aparelho (localStorage). Nada sai do celular
   exceto o que for enviado à IA como contexto.
   ============================================================ */
(function () {
  const C = window.JARVIS_CONFIG;
  const P = C.memory.storagePrefix;

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(P + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(P + key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn("Memória: falha ao salvar", key, e);
      return false;
    }
  }

  const Memory = {
    /* ---------- Conversa ---------- */
    getAllMessages() {
      return read("messages", []);
    },

    // role: "user" | "model"
    addMessage(role, text) {
      const list = read("messages", []);
      list.push({ role, text, ts: Date.now() });
      while (list.length > C.memory.maxStoredMessages) list.shift();
      write("messages", list);
    },

    getHistory(limit) {
      const list = read("messages", []);
      return list.slice(-(limit || C.ai.historyMessages));
    },

    clearMessages() {
      write("messages", []);
    },

    /* ---------- Fatos de longo prazo ("lembre que...") ---------- */
    getFacts() {
      return read("facts", []);
    },

    addFact(text) {
      const clean = String(text || "").trim();
      if (!clean) return false;
      const facts = read("facts", []);
      if (facts.some(f => f.text.toLowerCase() === clean.toLowerCase())) return true;
      facts.push({ text: clean, ts: Date.now() });
      while (facts.length > C.memory.maxFacts) facts.shift();
      return write("facts", facts);
    },

    clearFacts() {
      write("facts", []);
    },

    /* ---------- Configurações do usuário ---------- */
    getSetting(name, fallback) {
      return read("setting." + name, fallback);
    },

    setSetting(name, value) {
      return write("setting." + name, value);
    },

    getUserName() {
      return read("setting.userName", C.defaultUserName);
    },

    /* ---------- Reset total ---------- */
    clearAll() {
      // Mantém a chave de API para não obrigar o usuário a digitá-la de novo.
      const apiKey = read("setting.apiKey", "");
      const model = read("setting.model", "");
      Object.keys(localStorage)
        .filter(k => k.startsWith(P))
        .forEach(k => localStorage.removeItem(k));
      if (apiKey) write("setting.apiKey", apiKey);
      if (model) write("setting.model", model);
    },

    /* ---------- Texto de contexto enviado à IA ---------- */
    buildContextText() {
      const facts = read("facts", []);
      const lines = ["Nome do usuário: " + Memory.getUserName() + "."];
      if (facts.length) {
        lines.push("Fatos que o usuário pediu para você lembrar:");
        facts.forEach(f => lines.push("- " + f.text));
      }
      return lines.join("\n");
    }
  };

  window.Memory = Memory;
})();
