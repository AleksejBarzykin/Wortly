// Озвучка через speechSynthesis. Голос подбирается по коду языка (de-DE).
import { getSpeechRate } from './store.js';

const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
const voices = new Map();

export const canSpeak = Boolean(synth);

function pickVoice(lang) {
  if (!synth) return null;
  if (voices.has(lang)) return voices.get(lang);
  const all = synth.getVoices();
  const base = lang.split('-')[0].toLowerCase();
  const voice =
    all.find((v) => v.lang === lang && v.localService) ||
    all.find((v) => v.lang === lang) ||
    all.find((v) => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith(base)) ||
    null;
  if (voice) voices.set(lang, voice);
  return voice;
}

if (synth) {
  synth.addEventListener?.('voiceschanged', () => voices.clear());
}

let activeButton = null;

/** Произносит текст; кнопка подсвечивается, пока идёт озвучка. */
export function speak(text, lang, button = null) {
  if (!synth || !text) return;
  synth.cancel();
  activeButton?.classList.remove('speaking');
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const voice = pickVoice(lang);
  if (voice) u.voice = voice;
  u.rate = getSpeechRate();
  if (button) {
    activeButton = button;
    button.classList.add('speaking');
    const done = () => button.classList.remove('speaking');
    u.onend = done;
    u.onerror = done;
  }
  synth.speak(u);
}

export function stopSpeaking() {
  synth?.cancel();
  activeButton?.classList.remove('speaking');
}
