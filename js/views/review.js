// Повторение: карточки из первой версии (слово → перевернуть → «Знаю» / «Не знаю»).
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, speakButton, genderClass, topbar, icons, tl } from '../ui.js';
import { shuffle, highlightSentence } from './lesson.js';

const PRACTICE_SIZE = 15;

export function renderReview(root, { data }, { practice }) {
  const lang = data.tts;
  const title = practice ? 'Тренировка' : 'Повторение';
  let queue = practice
    ? shuffle([...store.learnedIds()]).slice(0, PRACTICE_SIZE)
    : store.dueIds();
  queue = queue.filter((id) => data.word(id));

  if (queue.length === 0) {
    root.innerHTML = `
      ${topbar(title)}
      <section class="empty">
        <div class="result-badge">${icons.check}</div>
        <h2>${store.learnedCount() ? 'На сегодня всё повторено' : 'Пока нечего повторять'}</h2>
        <p>${store.learnedCount() ? 'Слова вернутся через 1, 3, 7, 14 и 30 дней.' : 'Пройдите урок дня — завтра его слова появятся здесь.'}</p>
      </section>
      <div class="actions"><a class="btn btn-primary" href="#/">На главную</a></div>`;
    return;
  }

  const total = queue.length;
  const failed = new Set();
  let knewFirstTime = 0;
  let done = 0;
  let busy = false;
  let current = null;

  root.innerHTML = `
    ${topbar(title, '<span class="step-count" id="count"></span>')}
    <div class="progress"><div class="progress-bar" id="bar"></div></div>

    <section class="stage">
      <div class="card" id="card" role="button" tabindex="0" aria-label="Карточка: нажмите, чтобы перевернуть">
        <div class="card-inner">
          <div class="face front">
            <span class="article" id="front-article"></span>
            <span class="word" id="front-word" lang="${tl()}"></span>
            <span class="ipa" id="front-ipa"></span>
            <span class="hint">Нажмите, чтобы увидеть перевод</span>
            ${speakButton('speak-word', 'Произнести слово')}
          </div>
          <div class="face back">
            <span class="de-small" id="back-de" lang="${tl()}"></span>
            <span class="translation" id="back-translation"></span>
            <div class="example" id="back-example-box">
              <p class="example-de" id="back-example" lang="${tl()}"></p>
              <p class="example-ru" id="back-example-ru"></p>
            </div>
            ${speakButton('speak-example', 'Произнести пример')}
          </div>
        </div>
      </div>
    </section>

    <div class="answers">
      <button class="btn btn-no" type="button" id="btn-unknown">Не знаю</button>
      <button class="btn btn-yes" type="button" id="btn-known">Знаю</button>
    </div>
    ${practice ? '<p class="note">Тренировка не меняет расписание повторений.</p>' : ''}`;

  const el = (id) => root.querySelector(`#${id}`);
  const card = el('card');

  function updateHeader() {
    el('count').textContent = `${done} / ${total}`;
    el('bar').style.width = `${(done / total) * 100}%`;
  }

  function show(id, animate) {
    current = data.word(id);
    const w = current;
    card.classList.add('instant');
    card.classList.remove('flipped');
    if (animate) card.classList.add('entering');

    const g = genderClass(w);
    el('front-article').textContent = w.display ? '' : w.article || '';
    el('front-article').className = `article ${g}`;
    el('front-word').textContent = w.display || w.lemma;
    el('front-word').className = `word ${g}`;
    // Для языка без артиклей вместо артикля — транскрипция.
    el('front-ipa').textContent = !w.article && w.ipa ? `[${w.ipa}]` : '';
    el('front-ipa').hidden = !el('front-ipa').textContent;
    el('back-de').textContent = data.label(w);
    el('back-translation').textContent = data.tr(w);
    const ex = data.examples(w)[0];
    el('back-example-box').hidden = !ex;
    el('speak-example').hidden = !ex;
    if (ex) {
      el('back-example').innerHTML = highlightSentence(data, ex, w.id);
      el('back-example-ru').textContent = data.tr(ex);
    }
    card.setAttribute('aria-label', `${data.label(w)}. Нажмите, чтобы увидеть перевод`);
    updateHeader();
    // Принудительный reflow: сброс применяется без анимации, а появление — уже с ней.
    void card.offsetWidth;
    card.classList.remove('instant', 'entering');
  }

  function flip() {
    if (!current || busy) return;
    const flipped = card.classList.toggle('flipped');
    card.setAttribute('aria-label', flipped ? data.tr(current) : `${data.label(current)}. Нажмите, чтобы увидеть перевод`);
  }

  function answer(known) {
    if (!current || busy) return;
    busy = true;
    const id = current.id;
    const firstTry = !failed.has(id);

    if (known) {
      store.addToDict(id, { auto: true });
      if (firstTry) {
        knewFirstTime += 1;
        if (!practice) store.reviewAnswer(id, true);
      }
      queue.shift();
      done += 1;
    } else {
      if (firstTry && !practice) store.reviewAnswer(id, false);
      failed.add(id);
      // Незнакомое слово вернётся через пару карточек.
      queue.shift();
      queue.splice(Math.min(2, queue.length), 0, id);
    }

    if (navigator.vibrate) navigator.vibrate(known ? 12 : [10, 40, 10]);
    card.classList.add(known ? 'leaving-yes' : 'leaving-no');
    setTimeout(() => {
      card.classList.remove('leaving-yes', 'leaving-no');
      busy = false;
      if (queue.length) show(queue[0], true);
      else finish();
    }, 220);
  }

  function finish() {
    if (!practice) store.markActive();
    const again = failed.size;
    root.innerHTML = `
      ${topbar(practice ? 'Тренировка окончена' : 'Повторение окончено')}
      <section class="result">
        <div class="result-badge">${icons.check}</div>
        <h2>${total} ${plural(total, 'слово', 'слова', 'слов')}</h2>
        <p>Сразу вспомнили: ${knewFirstTime} из ${total}.</p>
        ${!practice && again ? `<p>${again} ${plural(again, 'слово вернётся', 'слова вернутся', 'слов вернутся')} завтра: после ошибки расписание начинается сначала.</p>` : ''}
        ${!practice ? `<p class="streak-line">${icons.flame} ${store.streakInfo().count} ${plural(store.streakInfo().count, 'день', 'дня', 'дней')} подряд</p>` : ''}
      </section>
      <div class="actions"><a class="btn btn-primary" href="#/">На главную</a></div>`;
  }

  card.addEventListener('click', flip);
  el('speak-word').addEventListener('click', (e) => {
    e.stopPropagation();
    if (current) speak(data.spoken(current), lang, e.currentTarget);
  });
  el('speak-example').addEventListener('click', (e) => {
    e.stopPropagation();
    const ex = current && data.examples(current)[0];
    if (ex) speak(ex.text, lang, e.currentTarget);
  });
  el('btn-known').addEventListener('click', () => answer(true));
  el('btn-unknown').addEventListener('click', () => answer(false));

  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !root.contains(card)) return;
    if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowRight' || e.key === '2') answer(true);
    else if (e.key === 'ArrowLeft' || e.key === '1') answer(false);
  };
  document.addEventListener('keydown', onKey);

  show(queue[0], false);
  return () => document.removeEventListener('keydown', onKey);
}
