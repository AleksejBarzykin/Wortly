// Распознавание речи (Web Speech API, webkitSpeechRecognition) и сравнение сказанного с образцом.
// Распознавание работает через сервер Apple/Google, поэтому без интернета недоступно.
import { stopSpeaking, setSpeechLogger } from './speech.js';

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
  'language-not-supported': 'Распознавание этого языка недоступно на этом устройстве. Пока отвечайте выбором.',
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

// ---------- Журнал отладки (временно) ----------

const journal = [];
const t0 = Date.now();

function logEvent(text) {
  journal.push(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}с  ${text}`);
  if (journal.length > 60) journal.shift();
}

/** Последние события распознавания: start, result, error с кодом, end. */
export const debugLog = () => [...journal];

// ---------- Сессия распознавания ----------
// На каждую попытку — новый экземпляр. Следующая попытка начинается только после onend
// предыдущей: на iPhone ранний старт до конца старой сессии даёт «ничего не услышал».

let session = null;
const idleListeners = new Set();

/** Идёт запись или ещё не закончилась прошлая сессия — новую начинать нельзя. */
export const isBusy = () => Boolean(session);

/** Подписка на «сессия полностью закончилась» (можно снова нажимать «Сказать»). Возвращает отписку. */
export function onIdle(fn) {
  idleListeners.add(fn);
  return () => idleListeners.delete(fn);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function speechIsQuiet() {
  return !window.speechSynthesis || (!window.speechSynthesis.speaking && !window.speechSynthesis.pending);
}

// ---------- Микрофон на всё время режима ----------
// На iPhone открытый поток getUserMedia не даёт системе переключать аудиосессию между попытками.

let micStream = null;
let micToken = 0; // меняется при закрытии режима: поток, пришедший позже, сразу останавливаем

export async function openMic() {
  if (micStream) return;
  if (!navigator.mediaDevices?.getUserMedia) { logEvent('getUserMedia: нет в браузере'); return; }
  const token = ++micToken;
  logEvent('getUserMedia: запрос');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (token !== micToken) {
      stream.getTracks().forEach((t) => t.stop());
      logEvent('getUserMedia: режим уже закрыт, поток остановлен');
      return;
    }
    micStream = stream;
    logEvent(`getUserMedia: ok (дорожек: ${stream.getAudioTracks().length})`);
  } catch (err) {
    logEvent(`getUserMedia: ошибка ${err.name || ''} ${err.message || ''}`);
  }
}

export function closeMic() {
  micToken += 1;
  if (!micStream) return;
  micStream.getTracks().forEach((t) => t.stop());
  micStream = null;
  logEvent('getUserMedia: поток остановлен');
}

setSpeechLogger(logEvent);

/** Сколько ждём speechstart после audiostart, прежде чем перезапустить распознавание. */
const NO_SPEECH_RETRY_MS = 4000;

/**
 * Слушает одну фразу.
 * Фраза получена (финальный результат или пауза в речи) — вызываем stop() и ждём onend.
 * abort() — только при выходе из режима, по таймауту или для повтора, если звук не поступает.
 * onInterim(text) — промежуточный текст; onDone(alternatives[]) — варианты
 * (пустой массив — ничего не услышали); onError(message, fatal).
 */
export async function listen(lang, { onInterim, onDone, onError }) {
  if (session) { logEvent('пропуск: прошлая сессия ещё не закончилась'); return; }
  const problem = listenProblem();
  if (problem) { onError(problem, true); return; }

  const me = { rec: null, cancelled: false, finished: false, ended: false, closing: false, endTimer: null };
  session = me;

  // Сначала глушим озвучку и ждём, пока она точно смолкнет.
  stopSpeaking();
  await sleep(400);
  for (let i = 0; i < 20 && !speechIsQuiet(); i++) await sleep(100);
  if (me.cancelled) { endSession(me, 'отменено до старта'); return; }

  let finals = [];
  let interim = '';
  let silenceTimer = null;
  let hardTimer = null;
  let speechTimer = null;
  let retried = false;

  const clearTimers = () => { clearTimeout(silenceTimer); clearTimeout(hardTimer); clearTimeout(speechTimer); };

  function heard() {
    const list = [...finals];
    if (interim && !list.includes(interim)) list.push(interim);
    return list;
  }

  /** Отдать результат попытки (один раз). Сессия при этом ещё может закрываться. */
  function deliver(error) {
    if (me.finished) return;
    me.finished = true;
    clearTimers();
    if (me.cancelled) return;
    const list = heard();
    // Что-то распознали — это результат, даже если следом пришла ошибка.
    if (list.length) { onDone(list); return; }
    if (!error || error === 'no-speech' || error === 'aborted' || error === 'timeout') { onDone([]); return; }
    if (FATAL.has(error)) blocked = error;
    onError(MESSAGES[error] || 'Не получилось распознать речь. Попробуйте ещё раз или отвечайте выбором.', FATAL.has(error));
  }

  /** Фраза получена: отдаём результат, stop() и ждём onend. */
  function phraseDone() {
    deliver();
    gracefulStop(me);
  }

  function startInstance() {
    let rec;
    try {
      rec = new Recognition();
    } catch {
      blocked = 'unsupported';
      deliver('unsupported');
      endSession(me, 'нет конструктора');
      return;
    }
    me.rec = rec;
    me.closing = false;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 5;
    let gotSpeech = false;
    const mine = () => me.rec === rec;

    // Страховка: если за 10 секунд ничего не закончилось — берём то, что успели услышать.
    clearTimeout(hardTimer);
    hardTimer = setTimeout(() => { logEvent('таймаут 10 с'); deliver('timeout'); hardClose(me); }, 10000);

    rec.onstart = () => logEvent('start');
    rec.onaudiostart = () => {
      logEvent('audiostart');
      clearTimeout(speechTimer);
      speechTimer = setTimeout(() => {
        if (!mine() || gotSpeech || me.finished || me.cancelled) return;
        if (retried) { logEvent(`нет speechstart ${NO_SPEECH_RETRY_MS / 1000} с (после повтора — ждём дальше)`); return; }
        retried = true;
        logEvent(`нет speechstart ${NO_SPEECH_RETRY_MS / 1000} с → повтор`);
        clearTimeout(hardTimer);
        // Старый экземпляр обрываем, ждём его end и запускаем новый.
        let restarted = false;
        const restart = (why) => {
          if (restarted) return;
          restarted = true;
          clearTimeout(me.endTimer);
          logEvent(why);
          if (me.cancelled) { endSession(me, 'отменено во время повтора'); return; }
          startInstance();
        };
        rec.onend = () => restart('end (старый) → повтор: новый экземпляр');
        me.closing = true;
        try { rec.abort(); } catch { /* */ }
        logEvent('abort() для повтора');
        me.endTimer = setTimeout(() => restart('end (старый) не пришёл за 1,5 с → повтор'), 1500);
      }, NO_SPEECH_RETRY_MS);
    };
    rec.onspeechstart = () => { gotSpeech = true; logEvent('speechstart'); };
    rec.onspeechend = () => logEvent('speechend');
    rec.onresult = (e) => {
      gotSpeech = true;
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
      logEvent(`result${finals.length ? ' (final)' : ''}: «${finals[0] || interim}»${finals.length > 1 ? ` +${finals.length - 1} вар.` : ''}`);
      if (!mine() || me.finished) return;
      onInterim?.(finals[0] || interim);
      clearTimeout(silenceTimer);
      // Финальный результат — готово. Иначе ждём паузу в речи (iPhone не всегда присылает isFinal).
      if (finals.length) phraseDone();
      else silenceTimer = setTimeout(() => { logEvent('пауза 1,5 с'); phraseDone(); }, 1500);
    };
    rec.onerror = (e) => {
      logEvent(`error: ${e.error || 'unknown'}`);
      if (!mine() || me.closing) return; // ошибка от нашего же stop()/abort() — ждём end
      deliver(e.error || 'unknown');
      // end обычно приходит следом; если нет — не держим кнопку вечно.
      clearTimeout(me.endTimer);
      me.endTimer = setTimeout(() => endSession(me, 'end после ошибки не пришёл за 2 с'), 2000);
    };
    rec.onend = () => {
      logEvent('end');
      if (!mine()) return;
      deliver();
      endSession(me, null);
    };

    logEvent(`→ старт (${lang})${retried ? ' [повтор]' : ''}`);
    try {
      rec.start();
    } catch (err) {
      logEvent(`error: start() — ${err.message}`);
      deliver('unknown');
      endSession(me, null);
    }
  }

  startInstance();
}

/** Фраза получена: stop() и ждём onend. Если end не пришёл за 2 с — abort(), ещё через 1,5 с считаем законченной. */
function gracefulStop(me) {
  if (me.closing || me.ended) return;
  me.closing = true;
  try { me.rec?.stop(); } catch { /* уже остановлено */ }
  logEvent('stop()');
  clearTimeout(me.endTimer);
  me.endTimer = setTimeout(() => {
    logEvent('end не пришёл за 2 с → abort()');
    try { me.rec?.abort(); } catch { /* */ }
    me.endTimer = setTimeout(() => endSession(me, 'end так и не пришёл'), 1500);
  }, 2000);
}

/** Выход из режима или таймаут: abort() и ждём onend (страховка 2 с). */
function hardClose(me) {
  if (me.ended || me.aborted) return;
  me.aborted = true;
  me.closing = true;
  try { me.rec?.abort(); } catch { /* уже закрыто */ }
  if (me.rec) logEvent('abort()');
  clearTimeout(me.endTimer);
  me.endTimer = setTimeout(() => endSession(me, 'end не пришёл за 2 с'), 2000);
}

function endSession(me, why) {
  if (me.ended) return;
  me.ended = true;
  clearTimeout(me.endTimer);
  if (why) logEvent(why);
  if (session === me) session = null;
  idleListeners.forEach((fn) => fn());
}

/** Прервать без результата («Дальше», выход из режима). Новая запись — только после onend. */
export function stopListening() {
  const me = session;
  if (!me) return;
  me.cancelled = true;
  if (!me.rec) return; // ещё ждём тишины перед стартом — listen() сам закроет сессию
  // Результат уже получен и идёт мягкая остановка (stop()) — не обрываем, просто ждём onend.
  if (me.finished && me.closing && !me.aborted) return;
  me.finished = true;
  hardClose(me);
}

// ---------- Сравнение ----------

// Цифры от распознавания превращаем в слова изучаемого языка.
let numLang = 'de';
/** Язык сравнения: de или en. */
export const setListenLang = (code) => { numLang = code; };

const NUMBERS_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS_EN = { 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty', 70: 'seventy', 80: 'eighty', 90: 'ninety', 100: 'hundred' };

const NUMBERS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn',
  'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig'];
const TENS = { 30: 'dreißig', 40: 'vierzig', 50: 'fünfzig', 60: 'sechzig', 70: 'siebzig', 80: 'achtzig', 90: 'neunzig', 100: 'hundert' };

/** Слова без регистра и знаков препинания; цифры от распознавания → слова языка. */
export function normWords(text) {
  return String(text)
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .split(/[^a-zäöü0-9]+/)
    .filter(Boolean)
    .map((w) => {
      if (!/^\d+$/.test(w)) return w;
      const n = Number(w);
      if (numLang === 'en') return NUMBERS_EN[n] || TENS_EN[n] || w;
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
