// Пазл: предложение из изученных слов, слова перемешаны — собираем по порядку.
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, topbar, icons } from '../ui.js';
import { shuffle } from './lesson.js';

const SESSION = 10;
const MIN_WORDS = 3;
const MAX_WORDS = 9;

/** Предложения, где все слова уже изучены. */
export function puzzleSentences(data, learned = store.learnedIds()) {
  return data.sentences.filter((s) => {
    if (!s.lemmas.length || !s.lemmas.every((l) => learned.has(l))) return false;
    const n = data.tokens(s).filter((t) => t.isWord).length;
    return n >= MIN_WORDS && n <= MAX_WORDS;
  });
}

export function renderPuzzle(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const pool = puzzleSentences(data);

  if (pool.length === 0) {
    root.innerHTML = `
      ${topbar('Пазл')}
      <section class="empty">
        <div class="result-badge muted-badge">${icons.puzzle}</div>
        <h2>Пока не из чего собирать</h2>
        <p>Пазл берёт предложения, в которых все слова уже изучены. Пройдите ещё пару уроков — и они появятся.</p>
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <a class="btn btn-primary" href="#/lesson">К уроку дня</a>
      </div>`;
    return;
  }

  const sentences = shuffle(pool).slice(0, SESSION);
  let index = 0;
  let clean = 0; // собрано без ошибок и подсказок

  let pieces = []; // [{ text }] в перемешанном порядке
  let target = []; // правильный порядок слов
  let placed = []; // индексы pieces в ответе
  let wrongAt = new Set();
  let solved = false;
  let showTr = false;
  let usedHelp = false;

  function setup() {
    const s = sentences[index];
    const words = data.tokens(s).filter((t) => t.isWord);
    target = words.map((t, i) => (i === 0 ? tileCase(t) : t.text));
    let order = shuffle(target.map((_, i) => i));
    // Не показываем слова сразу в правильном порядке.
    for (let tries = 0; tries < 5 && order.every((k, i) => target[k] === target[i]); tries++) order = shuffle(order);
    pieces = order.map((k) => ({ text: target[k] }));
    placed = [];
    wrongAt = new Set();
    solved = false;
    showTr = false;
    usedHelp = false;
  }

  /** Первое слово пишем с маленькой буквы, если это не существительное и не имя — иначе порядок угадывается по заглавной. */
  function tileCase(t) {
    if (t.lemmas.length === 0) return t.text; // имя собственное
    if (t.lemmas.some((id) => data.word(id)?.pos === 'n')) return t.text;
    return t.text.charAt(0).toLowerCase() + t.text.slice(1);
  }

  function render() {
    const s = sentences[index];
    const used = new Set(placed);
    const full = placed.length === pieces.length;
    root.innerHTML = `
      ${topbar('Пазл', `<span class="step-count">${index + 1} / ${sentences.length}</span>`)}
      <div class="progress"><div class="progress-bar" style="width:${(index / sentences.length) * 100}%"></div></div>

      <section class="puzzle">
        <p class="quiz-ask">${solved ? 'Готово!' : 'Соберите предложение'}</p>

        <div class="pz-answer ${solved ? 'solved' : ''}" id="answer" aria-live="polite">
          ${solved
            ? `<p class="sentence" lang="de">${esc(s.text)}</p>`
            : placed.length
              ? placed.map((k, i) => `<button type="button" class="pz-tile ${wrongAt.has(i) ? 'wrong' : ''}" data-pos="${i}" lang="de">${esc(pieces[k].text)}</button>`).join('')
              : '<span class="pz-placeholder">Нажимайте на слова по порядку</span>'}
        </div>

        ${wrongAt.size ? '<p class="fb bad">Есть ошибки. Нажмите на красные слова, чтобы вернуть их.</p>' : ''}

        ${solved ? '' : `
          <div class="pz-pool">
            ${pieces.map((p, k) => `<button type="button" class="pz-tile ${used.has(k) ? 'used' : ''}" data-k="${k}" lang="de" ${used.has(k) ? 'disabled aria-hidden="true"' : ''}>${esc(p.text)}</button>`).join('')}
          </div>`}

        <div class="read-tools">
          <button class="chip" type="button" id="say" ${solved ? '' : 'hidden'}>${icons.speaker}<span>Озвучить</span></button>
          <button class="chip ${showTr ? 'on' : ''}" type="button" id="tr" aria-expanded="${showTr}">Перевод</button>
          ${solved ? '' : `<button class="chip" type="button" id="hint">${icons.bulb}<span>Подсказка</span></button>`}
        </div>
        <p class="sentence-tr" id="tr-text" ${showTr ? '' : 'hidden'}>${esc(data.tr(s))}</p>
      </section>

      <div class="actions">
        ${solved
          ? `<button class="btn btn-primary" type="button" id="next">${index === sentences.length - 1 ? 'Готово' : 'Дальше'}</button>`
          : `<button class="btn btn-ghost" type="button" id="clear" ${placed.length ? '' : 'disabled'}>Сбросить</button>
             <button class="btn btn-primary" type="button" id="check" ${full ? '' : 'disabled'}>Проверить</button>`}
      </div>`;

    root.querySelectorAll('.pz-pool .pz-tile').forEach((b) => {
      b.addEventListener('click', () => {
        placed.push(Number(b.dataset.k));
        wrongAt.clear();
        render();
      });
    });
    root.querySelectorAll('.pz-answer .pz-tile').forEach((b) => {
      b.addEventListener('click', () => {
        placed.splice(Number(b.dataset.pos), 1);
        wrongAt.clear();
        render();
      });
    });
    root.querySelector('#tr').addEventListener('click', () => { showTr = !showTr; render(); });
    root.querySelector('#say').addEventListener('click', (e) => speak(s.text, lang, e.currentTarget));
    root.querySelector('#hint')?.addEventListener('click', hint);
    root.querySelector('#clear')?.addEventListener('click', () => { placed = []; wrongAt.clear(); render(); });
    root.querySelector('#check')?.addEventListener('click', check);
    root.querySelector('#next')?.addEventListener('click', () => {
      if (index === sentences.length - 1) { finish(); return; }
      index += 1;
      setup();
      render();
    });
  }

  function check() {
    wrongAt = new Set(placed.map((k, i) => (pieces[k].text === target[i] ? -1 : i)).filter((i) => i >= 0));
    if (wrongAt.size === 0) {
      solved = true;
      showTr = true;
      if (!usedHelp) clean += 1;
      if (navigator.vibrate) navigator.vibrate(12);
      render();
      speak(sentences[index].text, lang, root.querySelector('#say'));
      return;
    }
    usedHelp = true;
    if (navigator.vibrate) navigator.vibrate([10, 40, 10]);
    render();
  }

  /** Подсказка: убирает неверный хвост ответа и ставит следующее правильное слово. */
  function hint() {
    usedHelp = true;
    let i = 0;
    while (i < placed.length && pieces[placed[i]].text === target[i]) i += 1;
    placed = placed.slice(0, i);
    if (i < target.length) {
      const used = new Set(placed);
      const k = pieces.findIndex((p, j) => !used.has(j) && p.text === target[i]);
      if (k >= 0) placed.push(k);
    }
    wrongAt.clear();
    render();
  }

  function finish() {
    store.markActive();
    const total = sentences.length;
    root.innerHTML = `
      ${topbar('Пазл собран')}
      <section class="result">
        <div class="result-badge">${icons.check}</div>
        <h2>${total} ${plural(total, 'предложение', 'предложения', 'предложений')}</h2>
        <p>Без ошибок и подсказок: ${clean} из ${total}.</p>
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <button class="btn btn-primary" type="button" id="again">Ещё раз</button>
      </div>`;
    root.querySelector('#again').addEventListener('click', () => ctx.go('puzzle'));
  }

  setup();
  render();
}
