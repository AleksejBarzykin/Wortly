// Прогресс в localStorage: изученные слова, интервальные повторения, урок дня, серия дней.

const KEY = 'wortly.v2';

/** Через сколько дней слово возвращается на повторение после каждого успешного шага. */
export const INTERVALS = [1, 3, 7, 14, 30];
/** Шаг, после которого слово считается выученным окончательно. */
export const MASTERED = INTERVALS.length;

export const LESSON_MIN = 3;
export const LESSON_MAX = 10;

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
    settings: { lessonSize: 5 },
    streak: { last: null, count: 0 },
    langs: {},
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const s = JSON.parse(raw);
    if (!s || s.version !== 2) return fresh();
    return { ...fresh(), ...s, settings: { ...fresh().settings, ...s.settings } };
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

export function resetAll() {
  const lang = state.lang;
  const lessonSize = state.settings.lessonSize;
  state = fresh();
  state.lang = lang;
  state.settings.lessonSize = lessonSize;
  save();
}

// ---------- Настройки ----------

export const getLang = () => state.lang;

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

// ---------- Слова текущего языка ----------

function langState() {
  if (!state.langs[state.lang]) state.langs[state.lang] = { words: {}, lesson: null };
  return state.langs[state.lang];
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

export function markActive() {
  const day = today();
  const s = state.streak;
  if (s.last === day) return save();
  s.count = s.last === addDays(day, -1) ? s.count + 1 : 1;
  s.last = day;
  save();
}

/** Текущая серия: не обрывается, пока не закончился следующий день. */
export function streakInfo() {
  const day = today();
  const s = state.streak;
  if (s.last === day) return { count: s.count, today: true };
  if (s.last === addDays(day, -1)) return { count: s.count, today: false };
  return { count: 0, today: false };
}
