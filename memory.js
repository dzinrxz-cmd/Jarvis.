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

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // Avisa a interface que tarefas/compromissos mudaram (usado para redesenhar os painéis).
  function emitChange() {
    try {
      window.dispatchEvent(new Event("jarvis:data"));
    } catch (e) {}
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

    /* ---------- Tarefas (locais, neste aparelho) ---------- */
    getTasks() {
      return read("tasks", []);
    },

    addTask(text) {
      const clean = String(text || "").trim();
      if (!clean) return null;
      const tasks = read("tasks", []);
      const task = { id: uid(), text: clean, done: false, ts: Date.now() };
      tasks.push(task);
      write("tasks", tasks.slice(-200));
      emitChange();
      return task;
    },

    setTaskDone(id, done) {
      const tasks = read("tasks", []);
      const t = tasks.find(x => x.id === id);
      if (!t) return false;
      t.done = !!done;
      write("tasks", tasks);
      emitChange();
      return true;
    },

    removeTask(id) {
      write("tasks", read("tasks", []).filter(x => x.id !== id));
      emitChange();
    },

    /* ---------- Compromissos (agenda própria do J.A.R.V.I.S.) ---------- */
    getEvents() {
      return read("events", []).slice().sort((a, b) => a.ts - b.ts);
    },

    addEvent(title, ts) {
      const clean = String(title || "").trim();
      if (!clean || !isFinite(ts)) return null;
      const events = read("events", []);
      const ev = { id: uid(), title: clean, ts: ts, notified: false };
      events.push(ev);
      write("events", events.slice(-200));
      emitChange();
      return ev;
    },

    removeEvent(id) {
      write("events", read("events", []).filter(x => x.id !== id));
      emitChange();
    },

    markEventNotified(id) {
      const events = read("events", []);
      const ev = events.find(x => x.id === id);
      if (ev) {
        ev.notified = true;
        write("events", events);
      }
    },

    /* ---------- Contatos do WhatsApp ---------- */
    getContacts() {
      return read("contacts", []);
    },

    addContact(name, phone) {
      const cleanName = String(name || "").trim();
      const cleanPhone = String(phone || "").replace(/\D/g, "");

      if (!cleanName || cleanPhone.length < 10 || cleanPhone.length > 15) {
        return false;
      }

      const contacts = read("contacts", []);
      const existing = contacts.find(
        c => c.name.toLowerCase() === cleanName.toLowerCase()
      );

      if (existing) return false;

      contacts.push({
        id: uid(),
        name: cleanName,
        phone: cleanPhone
      });

      return write("contacts", contacts);
    },

    findContact(name) {
      const q = String(name || "").trim().toLowerCase();
      return read("contacts", []).find(
        c => c.name.toLowerCase() === q
      ) || null;
    },

    removeContact(name) {
      const q = String(name || "").trim().toLowerCase();
      const contacts = read("contacts", []);
      const updated = contacts.filter(
        c => c.name.toLowerCase() !== q
      );

      return write("contacts", updated);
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
      const pending = read("tasks", []).filter(t => !t.done).slice(0, 15);
      if (pending.length) {
        lines.push("Tarefas pendentes do usuário:");
        pending.forEach(t => lines.push("- " + t.text));
      }
      const now = Date.now();
      const upcoming = Memory.getEvents().filter(e => e.ts >= now).slice(0, 10);
      if (upcoming.length) {
        lines.push("Próximos compromissos do usuário (agenda do J.A.R.V.I.S.):");
        upcoming.forEach(e => lines.push("- " + e.title + " em " + new Date(e.ts).toLocaleString("pt-BR")));
      }
      return lines.join("\n");
    }
  };

  window.Memory = Memory;
})();
