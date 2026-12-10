// Распознавание речи (Web Speech API, webkitSpeechRecognition) и сравнение сказанного с образцом.
// Распознавание работает через сервер Apple/Google, поэтому без интернета недоступно.
import { stopSpeaking } from './speech.js';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;

/** Почему распознавание недоступно в этом сеансе (после «фатальной» ошибки). */
let blocked = null;

const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

const MESSAGES = {
  unsupported: standalone
    ? 'В приложении с экрана «Домой» iPhone не даёт распознавать речь. Откройте Wortly в Safari — там микрофон может заработать. А здесь отвечайте выбором.'
    : 'Этот браузер не умеет распознавать речь. Попробуйте Safari на iPhone или Chrome на компьютере. Пока отвечайте выбором.',
  offline: 'Нет интернета — распознавание речи работает только онлайн. Пока отвечайте выбором.',
  'not-allowed': 'Нет доступа к микрофону. Разрешите его: Настройки → Safari → Микрофон (или «аА» в адресной строке → Настройки веб-сайта). Пока отвечайте выбором.',
  'service-not-allowed': standalone
    ? 'В приложении с экрана «Домой» iPhone не даёт распознавать речь. Откройте Wortly в Safari, а ещё проверьте, что включена Диктовка: Настройки → Основные → Клавиатура. Пока отвечайте выбором.'
    : 'Распознавание речи выключено. На iPhone включите Диктовку: Настройки → Основные → Клавиатура → Включить диктовку. Пока отвечайте выбором.',
  'audio-capture': 'Микрофон не найден или занят другим приложением. Пока отвечайте выбором.',
  network: 'Нет связи с сервисом распознавания речи. Проверьте интернет. Пока отвечайте выбором.',
  'language-not-supported': 'Распознавание немецкого языка недоступно на этом устройстве. Пока отвечайте выбором.',
};

/** Ошибки, после которых пробовать снова в этом сеансе бессмысленно. */
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported']);

window.addEventListener('online', () => { if (blocked === 'offline' || blocked === 'network') blocked = null; });

/** null — можно слушать, иначе текст на русском, почему нельзя. */
export function listenProblem() {
  if (!Recognition) return MESSAGES.unsupported;
  if (navigator.onLine === false) return MESSAGES.offline;
  if (blocked) return MESSAGES[blocked] || MESSAGES.unsupported;
  return null;
}

let active = null;

/**
 * Слушает одну фразу и завершается сам после паузы в речи.
 * Ручной остановки нет: на iPhone rec.stop() вызывает системный вопрос «Остановить аудиозапись?»,
 * поэтому, когда фраза получена, мы сами завершаем попытку и закрываем распознавание через abort().
 * onInterim(text) — промежуточный текст; onDone(alternatives[]) — варианты распознанного
 * (пустой массив — ничего не услышали); onError(message, fatal).
 */
export function listen(lang, { onInterim, onDone, onError }) {
  stopListening();
  stopSpeaking();
  const problem = listenProblem();
  if (problem) { onError(problem, true); return; }

  let rec;
  try {
    rec = new Recognition();
  } catch {
    blocked = 'unsupported';
    onError(MESSAGES.unsupported, true);
    return;
  }
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 5;

  let finals = [];
  let interim = '';
  let finished = false;
  let silenceTimer = null;
  // Страховка: если iPhone так и не закончит сам — через 10 секунд берём то, что успели услышать.
  const hardTimer = setTimeout(() => done(), 10000);

  function heard() {
    const list = [...finals];
    if (interim && !list.includes(interim)) list.push(interim);
    return list;
  }

  /** Попытка окончена: отдаём результат и тихо закрываем распознавание (без stop()). */
  function done(error) {
    if (finished) return;
    finished = true;
    clearTimeout(hardTimer);
    clearTimeout(silenceTimer);
    if (active === ctrl) active = null;
    try { rec.abort(); } catch { /* уже закрыто */ }
    const list = heard();
    // Что-то распознали — это результат, даже если следом пришла ошибка.
    if (list.length) { onDone(list); return; }
    if (!error || error === 'no-speech' || error === 'aborted') { onDone([]); return; }
    if (FATAL.has(error)) blocked = error;
    onError(MESSAGES[error] || 'Не получилось распознать речь. Попробуйте ещё раз или отвечайте выбором.', FATAL.has(error));
  }

  rec.onresult = (e) => {
    let text = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        finals = Array.from(r).map((x) => x.transcript.trim()).filter(Boolean);
      } else {
        text += r[0].transcript;
      }
    }
    if (text) interim = text.trim();
    onInterim?.(finals[0] || interim);
    clearTimeout(silenceTimer);
    // Финальный результат — готово. Иначе ждём паузу в речи (iPhone не всегда присылает isFinal).
    if (finals.length) done();
    else silenceTimer = setTimeout(() => done(), 1500);
  };
  rec.onerror = (e) => done(e.error || 'unknown');
  rec.onend = () => done();

  const ctrl = {
    abort: () => {
      finished = true;
      clearTimeout(hardTimer);
      clearTimeout(silenceTimer);
      try { rec.abort(); } catch { /* */ }
    },
  };
  active = ctrl;
  try {
    rec.start();
  } catch {
    done('unknown');
  }
}

export const isListening = () => Boolean(active);

/** Прервать без результата (уход с экрана). */
export function stopListening() {
  active?.abort();
  active = null;
}

// ---------- Сравнение ----------

const NUMBERS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn',
  'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig'];
const TENS = { 30: 'dreißig', 40: 'vierzig', 50: 'fünfzig', 60: 'sechzig', 70: 'siebzig', 80: 'achtzig', 90: 'neunzig', 100: 'hundert' };

/** Слова без регистра и знаков препинания; цифры от распознавания → немецкие слова. */
export function normWords(text) {
  return String(text)
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .split(/[^a-zäöü0-9]+/)
    .filter(Boolean)
    .map((w) => {
      if (!/^\d+$/.test(w)) return w;
      const n = Number(w);
      return NUMBERS[n] || TENS[n] || w;
    });
}

function same(a, b) {
  if (a === b) return true;
  // «1» может значить и «eins», и «ein/eine…».
  return (a === 'eins' && /^ein/.test(b)) || (b === 'eins' && /^ein/.test(a));
}

/**
 * Сравнивает сказанное с образцом.
 * Возвращает { words: [{ text, ok }], pct }: text — слово образца как написано,
 * ok — распознано. pct — процент совпадения (лишние слова тоже снижают процент).
 */
export function compare(target, heard) {
  const parts = [...String(target).matchAll(/[A-Za-zÄÖÜäöüß0-9]+/g)].map((m) => m[0]);
  const t = parts.map((p) => normWords(p)[0] || '');
  const h = normWords(heard);
  // Наибольшая общая подпоследовательность слов.
  const L = Array.from({ length: t.length + 1 }, () => new Array(h.length + 1).fill(0));
  for (let i = t.length - 1; i >= 0; i--) {
    for (let j = h.length - 1; j >= 0; j--) {
      L[i][j] = same(t[i], h[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }
  const ok = new Array(t.length).fill(false);
  for (let i = 0, j = 0; i < t.length && j < h.length;) {
    if (same(t[i], h[j])) { ok[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const matched = ok.filter(Boolean).length;
  const denom = Math.max(t.length, h.length) || 1;
  return { words: parts.map((text, i) => ({ text, ok: ok[i] })), pct: Math.round((matched / denom) * 100) };
}

/** Короткие слова (er, es, du, ich…) распознаются хуже всего. */
const SHORT = 3;

/**
 * Оценка попытки: great — все слова распознаны (или ≥ 80%),
 * good — не распознано только одно короткое слово, close — ≥ 50%, retry — меньше.
 */
export function grade(result) {
  const missed = result.words.filter((w) => !w.ok);
  if (missed.length === 0) return 'great';
  if (missed.length === 1 && missed[0].text.length <= SHORT) return 'good';
  if (result.pct >= 80) return 'great';
  return result.pct >= 50 ? 'close' : 'retry';
}

const RANK = { great: 3, good: 2, close: 1, retry: 0 };

/** Лучший из вариантов распознавания для этого образца: сначала по оценке, потом по проценту. */
export function bestMatch(target, alternatives) {
  let best = null;
  for (const heard of alternatives) {
    const r = compare(target, heard);
    r.grade = grade(r);
    if (!best || RANK[r.grade] > RANK[best.grade] || (RANK[r.grade] === RANK[best.grade] && r.pct > best.pct)) {
      best = { ...r, heard };
    }
  }
  return best;
}

/** HTML предложения: распознанные слова зелёные, пропущенные и неверные — красные. */
export function markedHtml(target, result, esc) {
  let out = '';
  let last = 0;
  let k = 0;
  for (const m of String(target).matchAll(/[A-Za-zÄÖÜäöüß0-9]+/g)) {
    out += esc(target.slice(last, m.index));
    const r = result.words[k++];
    out += `<span class="${r && r.ok ? 'hit' : 'miss'}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(target.slice(last));
}
