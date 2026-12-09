/* ============================================================
   J.A.R.V.I.S. — config.js
   Configurações centrais. Carregado ANTES dos demais scripts.
   ============================================================ */
window.JARVIS_CONFIG = {
  assistantName: "J.A.R.V.I.S.",
  defaultUserName: "senhor",
  language: "pt-BR",

  ai: {
    // Provedor de IA real e gratuito (precisa de chave gratuita do Google AI Studio)
    provider: "gemini",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta/models/",
    // Se o Google trocar/descontinuar o modelo, altere aqui ou nas Configurações do app.
    defaultModel: "gemini-3.8-flash",
    // Gemini 3.x: parâmetros de amostragem (temperature etc.) foram descontinuados e não são mais enviados.
    // "thinkingLevel: low" reduz o raciocínio interno para respostas rápidas por voz.
    thinkingLevel: "low",
    // Margem maior porque os tokens de raciocínio podem contar dentro do limite de saída.
    maxOutputTokens: 1024,
    historyMessages: 12, // quantas mensagens recentes são enviadas à IA
    timeoutMs: 20000
  },

  voice: {
    rate: 1.0,
    pitch: 0.9,
    chunkMaxChars: 180 // o Chrome do Android falha com textos longos; dividimos em partes
  },

  memory: {
    storagePrefix: "jarvis.",
    maxStoredMessages: 60,
    maxFacts: 50
  },

  systemPrompt:
    "Você é J.A.R.V.I.S., um assistente pessoal inspirado no assistente do Homem de Ferro. " +
    "Responda sempre em português do Brasil, com educação, elegância e leve humor sutil. " +
    "Suas respostas serão FALADAS em voz alta: seja conciso (no máximo 3 frases curtas quando possível), " +
    "sem markdown, sem listas, sem emojis e sem símbolos que soem estranhos ao serem lidos. " +
    "Se não souber algo, diga com honestidade. Nunca invente que executou ações que não executou."
};
