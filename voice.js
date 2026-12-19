/* ============================================================
   J.A.R.V.I.S. — voice.js
   Fish Audio + voz nativa de fallback + reconhecimento pt-BR
   ============================================================ */
(function () {
  const C = window.JARVIS_CONFIG;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  let recognition = null;
  let listening = false;
  let ptVoice = null;
  let speakToken = 0;
  let currentAudio = null;
  let currentAudioUrl = null;

  // Worker separado do Jarvis/Groq: responsável somente pela voz Fish Audio.
  const FISH_VOICE_URL = "https://jarvis-voice-worker.jarvisusopessoal.workers.dev";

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
    synth.onvoiceschanged = pickVoice;
  }

  function chunkText(text) {
    const max = (C && C.voice && C.voice.chunkMaxChars) || 180;
    const sentences = String(text).replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]?/g) || [String(text)];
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
          let buf = "";
          s.split(" ").forEach(w => {
            if ((buf + " " + w).trim().length > max) {
              if (buf.trim()) chunks.push(buf.trim());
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

  function fallbackSpeech(text, token, onEnd) {
    if (token !== speakToken) return;

    if (!synth) {
      if (onEnd) onEnd();
      return;
    }

    pickVoice();
    const chunks = chunkText(text);
    let index = 0;

    function next() {
      if (token !== speakToken) return;

      if (index >= chunks.length) {
        if (onEnd) onEnd();
        return;
      }

      const u = new SpeechSynthesisUtterance(chunks[index++]);
      u.lang = (C && C.language) || "pt-BR";
      if (ptVoice) u.voice = ptVoice;
      u.rate = (C && C.voice && C.voice.rate) || 1;
      u.pitch = (C && C.voice && C.voice.pitch) || 1;
      u.onend = next;
      u.onerror = () => {
        if (token === speakToken) next();
      };

      synth.speak(u);
    }

    next();
  }

  function clearFishAudio() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.src = "";
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  }

  const Voice = {
    recognitionSupported: !!SR,
    speechSupported: !!synth || !!window.Audio,

    isListening() {
      return listening;
    },

    isSpeaking() {
      return !!(currentAudio && !currentAudio.paused && !currentAudio.ended) ||
        !!(synth && (synth.speaking || synth.pending));
    },

    /* ---------- Fala: Fish Audio com alternativa nativa ---------- */
    async speak(text, onEnd) {
      if (!text) {
        if (onEnd) onEnd();
        return;
      }

      Voice.stopSpeaking();
      const token = ++speakToken;

      try {
        const response = await fetch(FISH_VOICE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: String(text) })
        });

        if (!response.ok) throw new Error("Fish Worker HTTP " + response.status);
        const blob = await response.blob();
        if (!blob || !blob.size) throw new Error("Áudio vazio");
        if (token !== speakToken) return;

        currentAudioUrl = URL.createObjectURL(blob);
        currentAudio = new Audio(currentAudioUrl);
        currentAudio.onended = () => {
          if (token === speakToken) {
            clearFishAudio();
            if (onEnd) onEnd();
          }
        };
        currentAudio.onerror = () => {
          if (token === speakToken) {
            clearFishAudio();
            fallbackSpeech(String(text), token, onEnd);
          }
        };
        await currentAudio.play();
      } catch (error) {
        if (token !== speakToken) return;
        clearFishAudio();
        // Se o Fish estiver indisponível, mantém a fala nativa do Android/Chrome.
        fallbackSpeech(String(text), token, onEnd);
      }
    },

    stopSpeaking() {
      speakToken++;
      clearFishAudio();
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
      Voice.stopSpeaking();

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
