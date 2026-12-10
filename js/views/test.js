// Уровни и тест на переход: 30 вопросов вперемешку (перевод, артикли, пазл, понимание предложения).
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, topbar, icons, labelHtml, speakButton, genderClass, tl } from '../ui.js';
import { shuffle } from './lesson.js';
import { levelProgress, dayText } from '../levels.js';

const ARTICLES = ['der', 'die', 'das'];
// Сколько вопросов каждого вида; недостающие заменяются переводом слов.
const PLAN = { article: 6, puzzle: 6, sentence: 6 };
const PUZZLE_MIN = 3;
const PUZZLE_MAX = 8;
const SENTENCE_MAX = 12;

// ---------- Экран «Уровни» ----------

export function renderLevel(root, { data }) {
  const lp = levelProgress(data);
  const cur = data.levelIndex(lp.level);
  const pctReady = Math.round(store.TEST_READY * 100);
  const pctPass = Math.round(store.TEST_PASS * 100);

  const rows = data.levels.map((lv, i) => {
    const count = data.levelWords(lv).length;
    const t = store.testRecord(data.levels, lv);
    let state;
    let cls;
    if (i < cur) { state = t && t.passed ? `тест сдан: ${t.score} из ${t.total}` : 'пройден'; cls = 'done'; }
    else if (i === cur) { state = 'сейчас'; cls = 'now'; }
    else { state = 'откроется после теста'; cls = 'locked'; }
    return `
      <li class="lv-row ${cls}">
        <span class="level-badge">${esc(lv)}</span>
        <span class="lv-text"><b>${count ? `${count} ${plural(count, 'слово', 'слова', 'слов')}` : 'слова скоро появятся'}</b><small>${state}</small></span>
        ${i < cur ? `<span class="lv-check">${icons.check}</span>` : ''}
      </li>`;
  }).join('');

  const last = lp.test;
  let action = '';
  if (lp.canTest) action = `<a class="btn btn-primary" href="#/test">Пройти тест на ${esc(lp.next)}</a>`;
  else if (lp.retry) action = `<p class="note">Пересдать тест можно с ${dayText(lp.retry)}.</p>`;

  root.innerHTML = `
    ${topbar('Уровни')}
    <section class="level-page">
      ${lp.total && lp.next ? `
        <div class="level-card static">
          <div class="level-head">
            <span class="level-badge">${esc(lp.level)}</span>
            <div class="level-title">
              <span>Прогресс до теста</span>
              <small>прочно выучено ${lp.strong} из ${lp.total}, нужно ${lp.need}</small>
            </div>
            <span class="level-pct">${lp.pct}%</span>
          </div>
          <div class="progress"><div class="progress-bar" style="width:${lp.pct}%"></div></div>
          ${last && !last.passed ? `<p class="level-sub">Последняя попытка: ${last.score} из ${last.total}.</p>` : ''}
        </div>` : ''}

      <ul class="lv-list">${rows}</ul>

      <div class="lv-help">
        <h2>Как это работает</h2>
        <ul>
          <li>Новые слова и предложения берутся только из открытых уровней. Начинаем с ${esc(data.levels[0])}.</li>
          <li>Слово выучено <b>прочно</b>, когда вы без ошибок прошли его повторение через 7 дней.</li>
          <li>Когда прочно выучено ${pctReady}% слов уровня, открывается тест: ${store.TEST_SIZE} вопросов вперемешку — перевод слов, ${data.hasArticles ? 'артикли, ' : ''}пазл и понимание предложений.</li>
          <li>Нужно ${pctPass}% верных ответов. Сдали — открывается следующий уровень. Не сдали — слабые слова уйдут на повторение, а пересдать можно через ${store.TEST_RETRY_DAYS} дня.</li>
        </ul>
      </div>
    </section>
    <div class="actions">${action || '<a class="btn btn-primary" href="#/">На главную</a>'}</div>`;
}

// ---------- Сборка вопросов ----------

function pickWords(data, level) {
  const learned = store.learnedIds();
  const all = data.levelWords(level);
  const known = all.filter((w) => learned.has(w.id));
  return known.length >= 20 ? known : all;
}

function levelSentences(data, level) {
  const learned = store.learnedIds();
  const all = data.allSentences.filter((s) => s.level === level && s.lemmas.length >= 2);
  const known = all.filter((s) => s.lemmas.every((l) => learned.has(l)));
  return known.length >= 20 ? known : all;
}

function wordCount(data, s) {
  return data.tokens(s).filter((t) => t.isWord).length;
}

/** Три неверных варианта перевода (по возможности та же часть речи). */
function wordDistractors(data, w) {
  const ru = data.tr(w);
  const label = data.label(w);
  const pool = data.words.filter((o) => o.id !== w.id && data.tr(o) !== ru && data.label(o) !== label);
  const same = shuffle(pool.filter((o) => o.pos === w.pos && o.level === w.level));
  const samePos = shuffle(pool.filter((o) => o.pos === w.pos));
  const other = shuffle(pool);
  const out = [];
  for (const o of [...same, ...samePos, ...other]) {
    if (out.length >= 3) break;
    if (!out.includes(o) && !out.some((x) => data.tr(x) === data.tr(o))) out.push(o);
  }
  return out;
}

function sentenceDistractors(data, s, pool) {
  const ru = data.tr(s);
  const out = [];
  for (const o of shuffle(pool)) {
    if (out.length >= 3) break;
    const t = data.tr(o);
    if (o.id !== s.id && t !== ru && !out.some((x) => data.tr(x) === t)) out.push(o);
  }
  return out;
}

export function buildQuestions(data, level, size = store.TEST_SIZE) {
  const words = shuffle(pickWords(data, level));
  const sentences = shuffle(levelSentences(data, level));
  const used = new Set();
  const qs = [];

  const nouns = words.filter((w) => w.pos === 'n' && ARTICLES.includes(w.article) && !w.display && !w.plural);
  for (const w of nouns.slice(0, PLAN.article)) {
    qs.push({ type: 'article', word: w });
    used.add(w.id);
  }

  const puzzles = sentences.filter((s) => {
    const n = wordCount(data, s);
    return n >= PUZZLE_MIN && n <= PUZZLE_MAX;
  }).slice(0, PLAN.puzzle);
  for (const s of puzzles) qs.push({ type: 'puzzle', sentence: s });

  const usedS = new Set(puzzles.map((s) => s.id));
  const readable = sentences.filter((s) => !usedS.has(s.id) && wordCount(data, s) <= SENTENCE_MAX);
  for (const s of readable.slice(0, PLAN.sentence)) {
    const options = shuffle([s, ...sentenceDistractors(data, s, sentences)]);
    if (options.length < 3) continue;
    qs.push({ type: 'sentence', sentence: s, options });
  }

  // Остальное — перевод слов, в обе стороны.
  const rest = [...words.filter((w) => !used.has(w.id)), ...words.filter((w) => used.has(w.id))];
  let i = 0;
  while (qs.length < size && i < rest.length) {
    const w = rest[i++];
    const options = shuffle([w, ...wordDistractors(data, w)]);
    qs.push({ type: 'translate', word: w, dir: i % 2 ? 'de' : 'ru', options });
  }
  return shuffle(qs).slice(0, size);
}

/**
 * Слабое слово из вопроса с предложением: слово этого уровня, ещё не выученное прочно.
 * Значимые слова (существительные, глаголы, прилагательные, наречия) важнее служебных, редкие — частых.
 */
const CONTENT = new Set(['n', 'v', 'adj', 'adv']);
function sentenceWeak(data, s, level) {
  const own = s.lemmas.map((id) => data.word(id)).filter((w) => w && w.level === level);
  const score = (w) => [store.isStrong(store.wordRecord(w.id)) ? 1 : 0, CONTENT.has(w.pos) ? 0 : 1, -w.rank];
  own.sort((a, b) => {
    const x = score(a);
    const y = score(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  return own.slice(0, 1).map((w) => w.id);
}

// ---------- Экран теста ----------

export function renderTest(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const lp = levelProgress(data);

  if (!lp.canTest) {
    let text;
    if (!lp.next) text = 'Это последний уровень — тест на переход не нужен.';
    else if (lp.retry) text = `Пересдать тест можно с ${dayText(lp.retry)}. А пока повторите слабые слова — они уже ждут в «Повторении».`;
    else text = `Тест откроется, когда прочно выучено ${Math.round(store.TEST_READY * 100)}% слов уровня ${esc(lp.level)}: сейчас ${lp.strong} из ${lp.need} нужных.`;
    root.innerHTML = `
      ${topbar('Тест')}
      <section class="empty">
        <div class="result-badge muted-badge">${icons.check}</div>
        <h2>Тест пока недоступен</h2>
        <p>${text}</p>
      </section>
      <div class="actions"><a class="btn btn-primary" href="#/">На главную</a></div>`;
    return;
  }

  const level = lp.level;
  const questions = buildQuestions(data, level);
  const total = questions.length;
  let index = 0;
  let correct = 0;
  let locked = false;
  const weak = new Set();
  let timer = null;

  // Состояние пазла текущего вопроса.
  let pieces = [];
  let target = [];
  let placed = [];

  function header() {
    return `
      ${topbar(`Тест ${level} → ${lp.next}`, `<span class="step-count">${index + 1} / ${total}</span>`)}
      <div class="progress"><div class="progress-bar" style="width:${(index / total) * 100}%"></div></div>`;
  }

  function render() {
    locked = false;
    const q = questions[index];
    if (q.type === 'article') renderArticle(q);
    else if (q.type === 'puzzle') { setupPuzzle(q); renderPuzzle(q); }
    else if (q.type === 'sentence') renderSentence(q);
    else renderTranslate(q);
  }

  // --- Перевод слова ---
  function renderTranslate(q) {
    const w = q.word;
    const de = q.dir === 'de';
    root.innerHTML = `
      ${header()}
      <section class="quiz">
        <p class="quiz-ask">${de ? 'Как переводится?' : `Как ${esc(data.inName)}?`}</p>
        <div class="test-prompt">
          <p class="quiz-ru" ${de ? `lang="${tl()}"` : ''}>${de ? labelHtml(data, w) : esc(data.tr(w))}</p>
          ${de ? speakButton('say', 'Произнести слово') : ''}
        </div>
        <div class="options">
          ${q.options.map((o) => `<button class="option" type="button" data-id="${esc(o.id)}" ${de ? '' : `lang="${tl()}"`}>${esc(de ? data.tr(o) : data.label(o))}</button>`).join('')}
        </div>
        <div class="feedback" id="feedback" aria-live="polite"></div>
      </section>`;
    root.querySelector('#say')?.addEventListener('click', (e) => speak(data.spoken(w), lang, e.currentTarget));
    root.querySelectorAll('.option').forEach((b) => b.addEventListener('click', () => {
      if (locked) return;
      const ok = b.dataset.id === w.id;
      root.querySelectorAll('.option').forEach((o) => {
        o.disabled = true;
        if (o.dataset.id === w.id) o.classList.add('correct');
      });
      if (!ok) b.classList.add('wrong');
      answered(ok, [w.id], `${labelHtml(data, w)} — ${esc(data.tr(w))}`);
    }));
  }

  // --- Артикль ---
  function renderArticle(q) {
    const w = q.word;
    root.innerHTML = `
      ${header()}
      <section class="art-stage">
        <p class="quiz-ask">Какой артикль?</p>
        <div class="art-card" id="card">
          <span class="art-slot" id="slot" aria-hidden="true">?</span>
          <span class="art-word" id="word" lang="${tl()}">${esc(w.lemma)}</span>
          <span class="art-tr">${esc(data.tr(w))}</span>
        </div>
        <div class="art-options">
          ${ARTICLES.map((a) => `<button type="button" class="art-btn g-${a}" data-a="${a}" lang="${tl()}">${a}</button>`).join('')}
        </div>
        <div class="feedback" id="feedback" aria-live="polite"></div>
      </section>`;
    root.querySelectorAll('.art-btn').forEach((b) => b.addEventListener('click', () => {
      if (locked) return;
      const ok = b.dataset.a === w.article;
      root.querySelectorAll('.art-btn').forEach((x) => {
        x.disabled = true;
        if (x.dataset.a === w.article) x.classList.add('correct');
        else if (x === b) x.classList.add('wrong');
      });
      const slot = root.querySelector('#slot');
      slot.textContent = w.article;
      slot.className = `art-slot filled ${genderClass(w)}`;
      root.querySelector('#word').classList.add(genderClass(w));
      root.querySelector('#card').classList.add(ok ? 'ok' : 'bad');
      speak(data.spoken(w), lang);
      answered(ok, [w.id], labelHtml(data, w));
    }));
  }

  // --- Пазл ---
  function setupPuzzle(q) {
    const words = data.tokens(q.sentence).filter((t) => t.isWord);
    target = words.map((t, i) => (i === 0 ? tileCase(t) : t.text));
    let order = shuffle(target.map((_, i) => i));
    for (let k = 0; k < 5 && order.every((j, i) => target[j] === target[i]); k++) order = shuffle(order);
    pieces = order.map((j) => target[j]);
    placed = [];
  }

  function tileCase(t) {
    if (t.lemmas.length === 0) return t.text;
    if (t.lemmas.some((id) => data.word(id)?.pos === 'n')) return t.text;
    return t.text.charAt(0).toLowerCase() + t.text.slice(1);
  }

  function renderPuzzle(q, result = null) {
    const s = q.sentence;
    const used = new Set(placed);
    const full = placed.length === pieces.length;
    root.innerHTML = `
      ${header()}
      <section class="puzzle">
        <p class="quiz-ask">Соберите предложение</p>
        <p class="sentence-tr">${esc(data.tr(s))}</p>
        <div class="pz-answer ${result === true ? 'solved' : ''}" aria-live="polite">
          ${placed.length
            ? placed.map((k, i) => `<button type="button" class="pz-tile ${result === false && pieces[k] !== target[i] ? 'wrong' : ''}" data-pos="${i}" lang="${tl()}" ${result !== null ? 'disabled' : ''}>${esc(pieces[k])}</button>`).join('')
            : '<span class="pz-placeholder">Нажимайте на слова по порядку</span>'}
        </div>
        ${result === null ? `
          <div class="pz-pool">
            ${pieces.map((p, k) => `<button type="button" class="pz-tile ${used.has(k) ? 'used' : ''}" data-k="${k}" lang="${tl()}" ${used.has(k) ? 'disabled aria-hidden="true"' : ''}>${esc(p)}</button>`).join('')}
          </div>` : ''}
        <div class="feedback" id="feedback" aria-live="polite"></div>
      </section>
      ${result === null ? `
        <div class="actions">
          <button class="btn btn-ghost" type="button" id="clear" ${placed.length ? '' : 'disabled'}>Сбросить</button>
          <button class="btn btn-primary" type="button" id="check" ${full ? '' : 'disabled'}>Проверить</button>
        </div>` : ''}`;

    if (result !== null) return;
    root.querySelectorAll('.pz-pool .pz-tile').forEach((b) => b.addEventListener('click', () => {
      placed.push(Number(b.dataset.k));
      renderPuzzle(q);
    }));
    root.querySelectorAll('.pz-answer .pz-tile').forEach((b) => b.addEventListener('click', () => {
      placed.splice(Number(b.dataset.pos), 1);
      renderPuzzle(q);
    }));
    root.querySelector('#clear').addEventListener('click', () => { placed = []; renderPuzzle(q); });
    root.querySelector('#check').addEventListener('click', () => {
      if (locked) return;
      const ok = placed.every((k, i) => pieces[k] === target[i]);
      renderPuzzle(q, ok);
      speak(s.text, lang);
      answered(ok, sentenceWeak(data, s, level), `<span lang="${tl()}">${esc(s.text)}</span>`);
    });
  }

  // --- Понимание предложения ---
  function renderSentence(q) {
    const s = q.sentence;
    root.innerHTML = `
      ${header()}
      <section class="quiz">
        <p class="quiz-ask">Что значит это предложение?</p>
        <div class="test-prompt">
          <p class="test-sentence" lang="${tl()}">${esc(s.text)}</p>
          ${speakButton('say', 'Произнести предложение')}
        </div>
        <div class="options">
          ${q.options.map((o) => `<button class="option option-sm" type="button" data-id="${esc(o.id)}">${esc(data.tr(o))}</button>`).join('')}
        </div>
        <div class="feedback" id="feedback" aria-live="polite"></div>
      </section>`;
    root.querySelector('#say').addEventListener('click', (e) => speak(s.text, lang, e.currentTarget));
    root.querySelectorAll('.option').forEach((b) => b.addEventListener('click', () => {
      if (locked) return;
      const ok = b.dataset.id === s.id;
      root.querySelectorAll('.option').forEach((o) => {
        o.disabled = true;
        if (o.dataset.id === s.id) o.classList.add('correct');
      });
      if (!ok) b.classList.add('wrong');
      answered(ok, sentenceWeak(data, s, level), esc(data.tr(s)));
    }));
  }

  // --- Ответ и переход ---
  function answered(ok, weakIds, rightHtml) {
    locked = true;
    if (navigator.vibrate) navigator.vibrate(ok ? 12 : [10, 40, 10]);
    const fb = root.querySelector('#feedback');
    if (ok) {
      correct += 1;
      fb.innerHTML = `<p class="fb ok">${icons.check} Верно</p>`;
      timer = setTimeout(next, 900);
      return;
    }
    weakIds.forEach((id) => weak.add(id));
    fb.innerHTML = `
      <p class="fb bad">Правильно: <b>${rightHtml}</b></p>
      <button class="btn btn-primary" type="button" id="go-on">Дальше</button>`;
    root.querySelector('#go-on').addEventListener('click', next);
    root.querySelector('#go-on').focus();
  }

  function next() {
    clearTimeout(timer);
    if (!root.isConnected || root.dataset.view !== 'test') return;
    index += 1;
    if (index < total) render();
    else finish();
  }

  function finish() {
    const need = Math.ceil(total * store.TEST_PASS);
    const passed = correct >= need;
    const pct = Math.round((correct / total) * 100);
    store.recordTest(data.levels, level, { score: correct, total, passed });
    const weakWords = [...weak].map((id) => data.word(id)).filter(Boolean);

    if (passed) {
      data.applyLevel(store.openLevel(data.levels));
      const count = data.levelWords(lp.next).length;
      root.innerHTML = `
        ${topbar('Тест сдан')}
        <section class="result">
          <div class="result-badge">${icons.check}</div>
          <h2>${correct} из ${total} (${pct}%)</h2>
          <p>Поздравляем! Открыт уровень <b>${esc(lp.next)}</b>.</p>
          <p>${count
            ? `${count} ${plural(count, 'новое слово', 'новых слова', 'новых слов')} — урок дня теперь берёт их.`
            : 'Слова этого уровня скоро появятся. Пока повторяйте пройденное.'}</p>
        </section>
        <div class="actions">
          <a class="btn btn-ghost" href="#/">На главную</a>
          ${count ? '<a class="btn btn-primary" href="#/lesson">К уроку</a>' : ''}
        </div>`;
      return;
    }

    store.sendToReview(weakWords.map((w) => w.id));
    const retry = store.testRecord(data.levels, level)?.retry;
    root.innerHTML = `
      ${topbar('Тест не сдан')}
      <section class="result">
        <div class="result-badge muted-badge">${icons.repeat}</div>
        <h2>${correct} из ${total} (${pct}%)</h2>
        <p>Нужно ${need} ${plural(need, 'верный ответ', 'верных ответа', 'верных ответов')}. Пересдать можно с ${retry ? dayText(retry) : `через ${store.TEST_RETRY_DAYS} дня`}.</p>
        ${weakWords.length ? `
          <p>Эти слова отправлены на повторение уже сегодня:</p>
          <ul class="result-list">
            ${weakWords.map((w) => `<li>${labelHtml(data, w)}<span>${esc(data.tr(w))}</span></li>`).join('')}
          </ul>` : ''}
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        ${weakWords.length ? '<a class="btn btn-primary" href="#/review">Повторить</a>' : ''}
      </div>`;
  }

  render();
  return () => clearTimeout(timer);
}
