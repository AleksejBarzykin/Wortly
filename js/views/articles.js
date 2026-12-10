// Артикли: существительное без артикля → выбрать der / die / das.
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, topbar, icons, genderClass, labelHtml, tl } from '../ui.js';

const SESSION = 15;
const ARTICLES = ['der', 'die', 'das'];

/** Изученные существительные с одним артиклем (без слов «только мн. ч.»). */
export function articleNouns(data, learned = store.learnedIds()) {
  return [...learned]
    .map((id) => data.word(id))
    .filter((w) => w && w.pos === 'n' && ARTICLES.includes(w.article) && !w.display && !w.plural);
}

/** Случайная выборка, где слова с ошибками попадаются чаще. */
function weightedPick(words, n) {
  const pool = words.map((w) => ({ w, weight: 1 + 2 * store.articleScore(w.id) }));
  const out = [];
  while (out.length < n && pool.length) {
    const sum = pool.reduce((a, x) => a + x.weight, 0);
    let r = Math.random() * sum;
    let i = 0;
    while (i < pool.length - 1 && (r -= pool[i].weight) > 0) i += 1;
    out.push(pool.splice(i, 1)[0].w);
  }
  return out;
}

export function renderArticles(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const nouns = articleNouns(data);

  if (nouns.length === 0) {
    root.innerHTML = `
      ${topbar('Артикли')}
      <section class="empty">
        <div class="result-badge muted-badge">${icons.article}</div>
        <h2>Пока нет существительных</h2>
        <p>Здесь тренируются артикли изученных существительных. Пройдите урок дня — существительные появятся в первых уроках.</p>
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <a class="btn btn-primary" href="#/lesson">К уроку дня</a>
      </div>`;
    return;
  }

  const queue = weightedPick(nouns, SESSION);
  const total = queue.length;
  const missed = new Set();
  let firstTry = 0;
  let locked = false;
  let timer = null;

  function render() {
    const w = queue[0];
    const done = total - queue.length;
    locked = false;
    root.innerHTML = `
      ${topbar('Артикли', `<span class="step-count">${done} / ${total}</span>`)}
      <div class="progress"><div class="progress-bar" style="width:${(done / total) * 100}%"></div></div>

      <section class="art-stage">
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

    root.querySelectorAll('.art-btn').forEach((b) => b.addEventListener('click', () => answer(b.dataset.a)));
  }

  function answer(a) {
    if (locked) return;
    locked = true;
    const w = queue[0];
    const ok = a === w.article;
    const first = !missed.has(w.id);

    root.querySelectorAll('.art-btn').forEach((b) => {
      b.disabled = true;
      if (b.dataset.a === w.article) b.classList.add('correct');
      else if (b.dataset.a === a) b.classList.add('wrong');
    });
    const slot = root.querySelector('#slot');
    slot.textContent = w.article;
    slot.className = `art-slot filled ${genderClass(w)}`;
    root.querySelector('#word').classList.add(genderClass(w));
    root.querySelector('#card').classList.add(ok ? 'ok' : 'bad');
    speak(data.spoken(w), lang);
    if (navigator.vibrate) navigator.vibrate(ok ? 12 : [10, 40, 10]);

    if (first) store.articleAnswer(w.id, ok);

    if (ok) {
      if (first) firstTry += 1;
      queue.shift();
      timer = setTimeout(next, 900);
      return;
    }
    missed.add(w.id);
    // Ошибку вернём через пару слов.
    queue.shift();
    queue.splice(Math.min(2, queue.length), 0, w);
    const fb = root.querySelector('#feedback');
    fb.innerHTML = `
      <p class="fb bad">Правильно: <b>${labelHtml(data, w)}</b></p>
      <button class="btn btn-primary" type="button" id="go-on">Дальше</button>`;
    root.querySelector('#go-on').addEventListener('click', next);
    root.querySelector('#go-on').focus();
  }

  function next() {
    clearTimeout(timer);
    if (!root.isConnected || !root.querySelector('.art-stage')) return;
    if (queue.length) render();
    else finish();
  }

  function finish() {
    store.markActive();
    const wrong = [...missed].map((id) => data.word(id));
    root.innerHTML = `
      ${topbar('Артикли')}
      <section class="result">
        <div class="result-badge">${icons.check}</div>
        <h2>${total} ${plural(total, 'слово', 'слова', 'слов')}</h2>
        <p>С первого раза: ${firstTry} из ${total}.</p>
        ${wrong.length ? `
          <p>Эти слова будут попадаться чаще:</p>
          <ul class="result-list">
            ${wrong.map((w) => `<li>${labelHtml(data, w)}<span>${esc(data.tr(w))}</span></li>`).join('')}
          </ul>` : ''}
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <button class="btn btn-primary" type="button" id="again">Ещё раз</button>
      </div>`;
    root.querySelector('#again').addEventListener('click', () => ctx.go('articles'));
  }

  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const a = { 1: 'der', 2: 'die', 3: 'das' }[e.key];
    if (a && root.querySelector('.art-btn:not(:disabled)')) answer(a);
  };
  document.addEventListener('keydown', onKey);

  render();
  return () => { clearTimeout(timer); document.removeEventListener('keydown', onKey); };
}
