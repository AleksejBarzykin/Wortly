// Прогресс в localStorage: изученные слова, интервальные повторения, урок дня, серия дней.

const KEY = 'wortly.v2';

/** Через сколько дней слово возвращается на повторение после каждого успешного шага. */
export const INTERVALS = [1, 3, 7, 14, 30];
/** Шаг, после которого слово считается выученным окончательно. */
export const MASTERED = INTERVALS.length;

export const LESSON_MIN = 3;
export const LESSON_MAX = 10;

/** Скорость речи: 1 — обычная. */
export const SPEECH_MIN = 0.4;
export const SPEECH_MAX = 1.0;
export const SPEECH_DEFAULT = 0.6;
/** Версия шкалы скорости: при смене диапазона старое значение сбрасываем на новое по умолчанию. */
const RATE_SCALE = 2;

// ---------- Даты (локальные, «YYYY-MM-DD») ----------

const pad = (n) => String(n).padStart(2, '0');

export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

export const today = () => dateKey();

// ---------- Загрузка и сохранение ----------

function fresh() {
  return {
    version: 2,
    lang: 'de',
    settings: { lessonSize: 5, speechRate: SPEECH_DEFAULT, rateScale: RATE_SCALE },
    langs: {},
    streakMigrated: true,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const s = JSON.parse(raw);
    if (!s || s.version !== 2) return fresh();
    const settings = { ...fresh().settings, ...s.settings };
    // Миграция: старая шкала 0,5–1,5 (по умолчанию 0,9) → новая 0,4–1,0 (по умолчанию 0,6).
    if (s.settings?.rateScale !== RATE_SCALE) {
      settings.speechRate = SPEECH_DEFAULT;
      settings.rateScale = RATE_SCALE;
    }
    const out = { ...fresh(), ...s, settings };
    // Миграция (этап 7): серия дней была общей — теперь у каждого языка своя.
    // Старая серия относится к немецкому (до этапа 7 другого языка не было).
    if (!out.langs) out.langs = {};
    if (s.streak && !s.streakMigrated) {
      const de = out.langs.de || (out.langs.de = { words: {}, lesson: null });
      if (!de.streak) de.streak = { ...s.streak };
      out.streakMigrated = true;
    }
    return out;
  } catch {
    return fresh();
  }
}

let state = load();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Приватный режим Safari или переполнение — работаем без сохранения.
  }
}

try { if (localStorage.getItem(KEY)) save(); } catch { /* нет доступа к хранилищу */ } // закрепляем миграцию настроек

/** Сбрасывает прогресс только текущего языка: другие языки и настройки остаются. */
export function resetAll() {
  delete state.langs[state.lang];
  save();
}

// ---------- Настройки ----------

export const getLang = () => state.lang;

/** Переключает изучаемый язык. У каждого языка свой прогресс в langs.<код>. */
export function setLang(code) {
  if (!code || state.lang === code) return;
  state.lang = code;
  save();
}

export function getLessonSize() {
  const n = Number(state.settings.lessonSize) || 5;
  return Math.min(LESSON_MAX, Math.max(LESSON_MIN, n));
}

export function setLessonSize(n) {
  state.settings.lessonSize = Math.min(LESSON_MAX, Math.max(LESSON_MIN, n));
  // Урок, который ещё не начат, пересобираем под новый размер.
  const ls = langState().lesson;
  if (ls && !ls.done && ls.date === today()) langState().lesson = null;
  save();
}

export function getSpeechRate() {
  const r = Number(state.settings.speechRate);
  if (!Number.isFinite(r)) return SPEECH_DEFAULT;
  return Math.min(SPEECH_MAX, Math.max(SPEECH_MIN, r));
}

export function setSpeechRate(r) {
  state.settings.speechRate = Math.round(Math.min(SPEECH_MAX, Math.max(SPEECH_MIN, r)) * 10) / 10;
  save();
}

// ---------- Слова текущего языка ----------

function langState() {
  if (!state.langs[state.lang]) state.langs[state.lang] = { words: {}, lesson: null };
  const ls = state.langs[state.lang];
  if (!ls.words) ls.words = {};
  return ls;
}

export const wordRecord = (id) => langState().words[id] || null;
export const isLearned = (id) => Boolean(langState().words[id]);
export const learnedIds = () => new Set(Object.keys(langState().words));

export function learnedCount() {
  return Object.keys(langState().words).length;
}

export function masteredCount() {
  return Object.values(langState().words).filter((r) => r.stage >= MASTERED).length;
}

/** Слова, которым пора на повторение: сначала самые просроченные. */
export function dueIds(day = today()) {
  return Object.entries(langState().words)
    .filter(([, r]) => r.due && r.due <= day)
    .sort((a, b) => (a[1].due < b[1].due ? -1 : a[1].due > b[1].due ? 1 : 0))
    .map(([id]) => id);
}

/** Слова только что пройденного урока: первое повторение — завтра. */
export function learnWords(ids) {
  const words = langState().words;
  const day = today();
  for (const id of ids) {
    if (words[id]) continue;
    words[id] = { stage: 0, due: addDays(day, INTERVALS[0]), added: day, right: 0, wrong: 0 };
  }
  save();
}

/** Ответ на повторении. Верно — следующий интервал, ошибка — расписание сначала. */
export function reviewAnswer(id, known) {
  const r = langState().words[id];
  if (!r) return;
  const day = today();
  if (known) {
    r.right += 1;
    r.stage = Math.min(r.stage + 1, MASTERED);
    r.due = r.stage >= MASTERED ? null : addDays(day, INTERVALS[r.stage]);
  } else {
    r.wrong += 1;
    r.stage = 0;
    r.due = addDays(day, INTERVALS[0]);
  }
  r.last = day;
  save();
}

// ---------- Урок дня ----------

/**
 * Урок на сегодня. Набирается из следующих по частотности неизученных слов
 * и не меняется в течение дня.
 */
export function currentLesson(rankedIds) {
  const ls = langState();
  const day = today();
  if (!ls.lesson || ls.lesson.date !== day) {
    ls.lesson = { date: day, ids: nextNewIds(rankedIds), done: false, count: 0 };
    save();
  } else if (!ls.lesson.done) {
    // На случай, если слова выучены другим путём — оставляем только новые.
    ls.lesson.ids = ls.lesson.ids.filter((id) => !isLearned(id));
    if (ls.lesson.ids.length === 0) ls.lesson.ids = nextNewIds(rankedIds);
  }
  return ls.lesson;
}

function nextNewIds(rankedIds) {
  return rankedIds.filter((id) => !isLearned(id)).slice(0, getLessonSize());
}

export function completeLesson(ids) {
  learnWords(ids);
  const ls = langState();
  if (ls.lesson) {
    ls.lesson.done = true;
    ls.lesson.count = (ls.lesson.count || 0) + 1;
  }
  markActive();
}

/** Дополнительный урок после основного. */
export function startExtraLesson(rankedIds) {
  const ls = langState();
  const count = ls.lesson && ls.lesson.date === today() ? ls.lesson.count || 0 : 0;
  ls.lesson = { date: today(), ids: nextNewIds(rankedIds), done: false, count };
  save();
  return ls.lesson;
}

// ---------- Серия дней подряд ----------

// Серия хранится в langs.<код>.streak — у каждого языка своя.
function streakState() {
  const ls = langState();
  if (!ls.streak) ls.streak = { last: null, count: 0 };
  return ls.streak;
}

export function markActive() {
  const day = today();
  const s = streakState();
  if (s.last === day) return save();
  s.count = s.last === addDays(day, -1) ? s.count + 1 : 1;
  s.last = day;
  save();
}

/** Текущая серия: не обрывается, пока не закончился следующий день. */
export function streakInfo() {
  const day = today();
  const s = state.langs[state.lang]?.streak || { last: null, count: 0 };
  if (s.last === day) return { count: s.count, today: true };
  if (s.last === addDays(day, -1)) return { count: s.count, today: false };
  return { count: 0, today: false };
}

// ---------- Словарь ----------
// dict: { id: время добавления (мс) }, dictOff: слова, убранные вручную, —
// автоматически они больше не добавляются (только кнопкой «В словарь»).

function dayToMs(key) {
  if (!key) return Date.now();
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

function dictState() {
  const ls = langState();
  if (!ls.dict) {
    // Первый запуск после обновления: в словарь попадают все уже изученные слова.
    ls.dict = {};
    for (const [id, r] of Object.entries(ls.words)) ls.dict[id] = dayToMs(r.added);
    save();
  }
  if (!ls.dictOff) ls.dictOff = {};
  return ls;
}

export const inDict = (id) => Boolean(dictState().dict[id]);

/** [{ id, at }] — все слова словаря. */
export function dictEntries() {
  return Object.entries(dictState().dict).map(([id, at]) => ({ id, at }));
}

/** Добавляет слово. auto — после правильного ответа (не возвращает убранные вручную). */
export function addToDict(id, { auto = false } = {}) {
  const ls = dictState();
  if (ls.dict[id]) return false;
  if (auto && ls.dictOff[id]) return false;
  ls.dict[id] = Date.now();
  delete ls.dictOff[id];
  save();
  return true;
}

export function removeFromDict(id) {
  const ls = dictState();
  delete ls.dict[id];
  ls.dictOff[id] = true;
  save();
}

// ---------- Артикли: слова с ошибками возвращаются чаще ----------

export function articleScore(id) {
  return langState().art?.[id] || 0;
}

export function articleAnswer(id, ok) {
  const ls = langState();
  if (!ls.art) ls.art = {};
  const cur = ls.art[id] || 0;
  const next = ok ? Math.max(0, cur - 1) : Math.min(6, cur + 2);
  if (next) ls.art[id] = next;
  else delete ls.art[id];
  save();
}

// ---------- Уровни и тест на переход ----------
// level: { open: 'A1', tests: { A1: { last, score, total, passed, retry } } }
// Старый прогресс без этого поля просто начинается с первого уровня — ничего не теряется.

/** Слово выучено прочно: прошло повторение через 7 дней (и дальше) без ошибок. */
export const STRONG_STAGE = INTERVALS.indexOf(7) + 1;
export const isStrong = (r) => Boolean(r && r.stage >= STRONG_STAGE);

/** Доля прочно выученных слов уровня, после которой предлагается тест. */
export const TEST_READY = 0.8;
/** Сколько нужно ответить верно, чтобы сдать тест. */
export const TEST_PASS = 0.8;
export const TEST_SIZE = 30;
/** Через сколько дней можно пересдать тест после неудачи. */
export const TEST_RETRY_DAYS = 3;

function levelState(levels) {
  const ls = langState();
  if (!ls.level || !levels.includes(ls.level.open)) {
    ls.level = { open: levels[0], tests: ls.level?.tests || {} };
  }
  if (!ls.level.tests) ls.level.tests = {};
  return ls.level;
}

/** Самый высокий открытый уровень. */
export function openLevel(levels) {
  return levelState(levels).open;
}

export function testRecord(levels, level) {
  return levelState(levels).tests[level] || null;
}

/** Сохраняет результат теста. Сдан — открывается следующий уровень. */
export function recordTest(levels, level, { score, total, passed }) {
  const st = levelState(levels);
  const day = today();
  st.tests[level] = {
    last: day,
    score,
    total,
    passed,
    retry: passed ? null : addDays(day, TEST_RETRY_DAYS),
    attempts: (st.tests[level]?.attempts || 0) + 1,
  };
  const next = levels[levels.indexOf(level) + 1];
  if (passed && next && levels.indexOf(st.open) < levels.indexOf(next)) {
    st.open = next;
    // Урок дня, собранный до перехода, пересоберётся уже с новыми словами.
    const lesson = langState().lesson;
    if (lesson && !lesson.done) langState().lesson = null;
  }
  markActive();
}

/** Слабые слова после теста: повторить уже сегодня, расписание — сначала. */
export function sendToReview(ids) {
  const words = langState().words;
  const day = today();
  for (const id of ids) {
    const r = words[id];
    if (r) {
      r.stage = 0;
      r.due = day;
    } else {
      words[id] = { stage: 0, due: day, added: day, right: 0, wrong: 0 };
    }
  }
  save();
}

// ---------- Диалоги и разговорный тренажёр ----------
// Новые поля в langs.<код>: dialogues, speaking. В старых данных их нет — создаются при первой записи.

export function dialogueRecord(id) {
  return langState().dialogues?.[id] || null;
}

/** Результат сценки: score — ответов с первой попытки из total. Храним лучший. */
export function recordDialogue(id, score, total) {
  const ls = langState();
  if (!ls.dialogues) ls.dialogues = {};
  const prev = ls.dialogues[id];
  ls.dialogues[id] = {
    best: Math.max(prev?.best ?? 0, score),
    total,
    times: (prev?.times || 0) + 1,
    last: today(),
  };
  markActive();
}

/** Итог занятия «Говорим»: сколько предложений и средний процент. */
export function recordSpeaking(count, avgPct) {
  const ls = langState();
  const prev = ls.speaking || { sessions: 0, sentences: 0 };
  ls.speaking = { sessions: prev.sessions + 1, sentences: prev.sentences + count, lastPct: avgPct, last: today() };
  markActive();
}

// ---------- Мини-рассказы ----------
// Новое поле langs.<код>.stories: { id: { read, best, total, times, last } }. В старых данных его нет — создаётся при первой записи.

export function storyRecord(id) {
  return langState().stories?.[id] || null;
}

/** Рассказ прочитан и вопросы пройдены: score верных из total. Храним лучший результат. */
export function recordStory(id, score, total) {
  const ls = langState();
  if (!ls.stories) ls.stories = {};
  const prev = ls.stories[id];
  ls.stories[id] = {
    read: true,
    best: Math.max(prev?.best ?? 0, score),
    total,
    times: (prev?.times || 0) + 1,
    last: today(),
  };
  markActive();
}
