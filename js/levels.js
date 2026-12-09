// Уровни A1 → A2 → B1: прогресс до теста и доступность теста.
import * as store from './store.js';

/**
 * Состояние текущего (самого высокого открытого) уровня.
 * pct — прогресс до теста: 100%, когда прочно выучено 80% слов уровня.
 */
export function levelProgress(data) {
  const level = store.openLevel(data.levels);
  data.applyLevel(level);
  const words = data.levelWords(level);
  const total = words.length;
  let learned = 0;
  let strong = 0;
  for (const w of words) {
    const r = store.wordRecord(w.id);
    if (r) learned += 1;
    if (store.isStrong(r)) strong += 1;
  }
  const need = Math.ceil(total * store.TEST_READY);
  const pct = need ? Math.min(100, Math.floor((strong / need) * 100)) : 0;
  const next = data.levels[data.levelIndex(level) + 1] || null;
  const test = store.testRecord(data.levels, level);
  const retry = test && !test.passed && test.retry && test.retry > store.today() ? test.retry : null;
  const ready = Boolean(next) && total > 0 && strong >= need;
  return {
    level, next, total, learned, strong, need, pct, test, retry,
    ready,                       // 80% слов прочно выучены
    canTest: ready && !retry,    // и не идёт пауза после неудачной попытки
  };
}

const DAY_FMT = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

/** «12 декабря» из «2026-12-12». */
export function dayText(key) {
  const [y, m, d] = key.split('-').map(Number);
  return DAY_FMT.format(new Date(y, m - 1, d));
}
