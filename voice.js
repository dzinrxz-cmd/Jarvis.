/* ============================================================
   J.A.R.V.I.S. — voice.js
   Reconhecimento de voz (Web Speech API) e fala (speechSynthesis), pt-BR.
   Observação: o reconhecimento exige HTTPS ou localhost e o Chrome.
   ============================================================ */
(function () {
  const C = window.JARVIS_CONFIG;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  let recognition = null;
  let listening = false;
  let ptVoice = null;
  let speakToken = 0;

  function pickVoice() {
    if (!synth) return;
    const voices = synth.getVoices() || [];
    ptVoice =
      voices.find(v => /pt[-_]BR/i.test(v.lang) && /male|masc|ricardo|daniel/i.test(v.name)) ||
      voices.find(v => /pt[-_]BR/i.test(v.lang)) ||
      voices.find(v => /^pt/i.test(v.lang)) ||
      null;
  }
  if (synth) {
    pickVoice();
    synth.onvoiceschanged = pickVoice; // no Android as vozes carregam de forma assíncrona
  }

  // Divide o texto em pedaços curtos (por frase) para o Chrome Android não cortar a fala.
  function chunkText(text) {
    const max = C.voice.chunkMaxChars;
    const sentences = text.replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]?/g) || [text];
    const chunks = [];
    let current = "";
    sentences.forEach(s => {
      s = s.trim();
      if (!s) return;
      if ((current + " " + s).trim().length <= max) {
        current = (current + " " + s).trim();
      } else {
        if (current) chunks.push(current);
        if (s.length <= max) {
          current = s;
        } else {
          // frase gigante: quebra por palavras
          let buf = "";
          s.split(" ").forEach(w => {
            if ((buf + " " + w).trim().length > max) {
              chunks.push(buf.trim());
              buf = w;
            } else {
              buf += " " + w;
            }
          });
          current = buf.trim();
        }
      }
    });
    if (current) chunks.push(current);
    return chunks;
  }

  const Voice = {
    recognitionSupported: !!SR,
    speechSupported: !!synth,

    isListening() {
      return listening;
    },

    isSpeaking() {
      return !!synth && (synth.speaking || synth.pending);
    },

    /* ---------- Fala ---------- */
    speak(text, onEnd) {
      if (!synth || !text) {
        if (onEnd) onEnd();
        return;
      }
      Voice.stopSpeaking();
      const token = ++speakToken;
      const chunks = chunkText(text);
      let index = 0;

      function next() {
        if (token !== speakToken) return; // foi interrompido
        if (index >= chunks.length) {
          if (onEnd) onEnd();
          return;
        }
        const u = new SpeechSynthesisUtterance(chunks[index++]);
        u.lang = C.language;
        if (ptVoice) u.voice = ptVoice;
        u.rate = C.voice.rate;
        u.pitch = C.voice.pitch;
        u.onend = next;
        u.onerror = () => {
          if (token === speakToken) next();
        };
        synth.speak(u);
      }
      next();
    },

    stopSpeaking() {
      speakToken++; // invalida a fila atual
      if (synth) synth.cancel();
    },

    /* ---------- Reconhecimento ---------- */
    // handlers: { onInterim(text), onFinal(text), onEnd(), onError(message) }
    listen(handlers) {
      if (!SR) {
        handlers.onError &&
          handlers.onError("Reconhecimento de voz não suportado neste navegador. Use o Google Chrome.");
        return;
      }
      if (listening) return;
      Voice.stopSpeaking(); // evita que o microfone capte a própria voz

      recognition = new SR();
      recognition.lang = C.language;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      let finalText = "";
      let gotFinal = false;

      recognition.onstart = () => {
        listening = true;
      };

      recognition.onresult = ev => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) {
            finalText += r[0].transcript;
          } else {
            interim += r[0].transcript;
          }
        }
        if (interim && handlers.onInterim) handlers.onInterim(interim);
        if (finalText && !gotFinal) {
          gotFinal = true;
          handlers.onFinal && handlers.onFinal(finalText.trim());
        }
      };

      recognition.onerror = ev => {
        const map = {
          "not-allowed": "Permissão do microfone negada. Libere o microfone nas configurações do site.",
          "service-not-allowed": "Serviço de voz bloqueado. Abra por HTTPS ou localhost.",
          "no-speech": "Não ouvi nada. Toque no microfone e fale novamente.",
          "audio-capture": "Nenhum microfone encontrado.",
          network: "Falha de rede no reconhecimento de voz (o Chrome usa o serviço online do Google).",
          aborted: ""
        };
        const msg = map[ev.error] !== undefined ? map[ev.error] : "Erro de voz: " + ev.error;
        if (msg && handlers.onError) handlers.onError(msg);
      };

      recognition.onend = () => {
        listening = false;
        recognition = null;
        handlers.onEnd && handlers.onEnd();
      };

      try {
        recognition.start();
      } catch (e) {
        listening = false;
        handlers.onError && handlers.onError("Não foi possível iniciar o microfone.");
      }
    },

    stopListening() {
      if (recognition) {
        try {
          recognition.stop();
        } catch (e) {}
      }
    }
  };

  window.Voice = Voice;
})();
