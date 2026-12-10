// Озвучка через speechSynthesis. Голос подбирается по коду языка (de-DE, en-US → запасной en-GB).
import { getSpeechRate } from './store.js';

const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
const voices = new Map();
/** Запасные варианты голоса: { 'en-US': ['en-US', 'en-GB'] }. */
const prefs = new Map();

export const canSpeak = Boolean(synth);

/** Порядок голосов для языка: сначала первый, если его нет на устройстве — следующий. */
export function setVoicePrefs(lang, list) {
  if (list && list.length) prefs.set(lang, list);
  voices.delete(lang);
}

const norm = (code) => String(code || '').replace('_', '-').toLowerCase();

function pickVoice(lang) {
  if (!synth) return null;
  if (voices.has(lang)) return voices.get(lang);
  const all = synth.getVoices();
  const base = lang.split('-')[0].toLowerCase();
  let voice = null;
  for (const want of prefs.get(lang) || [lang]) {
    const w = norm(want);
    voice = all.find((v) => norm(v.lang) === w && v.localService) || all.find((v) => norm(v.lang) === w);
    if (voice) break;
  }
  if (!voice) voice = all.find((v) => norm(v.lang).startsWith(base)) || null;
  if (voice) voices.set(lang, voice);
  return voice;
}

if (synth) {
  synth.addEventListener?.('voiceschanged', () => voices.clear());
}

let activeButton = null;
/** Журнал отладки распознавания (listen.js подключает сюда свою запись). */
let logger = null;
export const setSpeechLogger = (fn) => { logger = fn; };
let current = null; // держим ссылку, иначе браузер может потерять событие end

/**
 * Произносит текст; кнопка подсвечивается, пока идёт озвучка.
 * opts.rate — своя скорость (иначе из настроек), opts.onend — после окончания фразы.
 */
export function speak(text, lang, button = null, opts = {}) {
  if (!synth || !text) return;
  synth.cancel();
  activeButton?.classList.remove('speaking');
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(lang);
  u.lang = voice ? voice.lang.replace('_', '-') : lang;
  if (voice) u.voice = voice;
  u.rate = opts.rate || getSpeechRate();
  const done = (ok) => {
    button?.classList.remove('speaking');
    if (current === u) current = null;
    opts.onend?.(ok);
  };
  u.onstart = () => logger?.(`озвучка start: «${text.slice(0, 30)}»`);
  u.onend = () => { logger?.('озвучка end'); done(true); };
  u.onerror = (e) => { logger?.(`озвучка error: ${e.error || ''}`); done(false); };
  if (button) {
    activeButton = button;
    button.classList.add('speaking');
  }
  current = u;
  synth.speak(u);
}

export function stopSpeaking() {
  if (synth && (synth.speaking || synth.pending)) logger?.('озвучка cancel');
  synth?.cancel();
  activeButton?.classList.remove('speaking');
}
