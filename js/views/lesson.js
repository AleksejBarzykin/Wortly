import * as store from '../store.js';
import { speak, canSpeak } from '../speech.js';
import { esc, plural, speakButton, genderClass, topbar, icons, labelHtml, dictButton, bindDictButtons, tl, ipaHtml } from '../ui.js';

const POS = {
  pron: 'местоимение', v: 'глагол', conj: 'союз', part: 'частица', art: 'артикль', det: 'местоимение',
  adv: 'наречие', adj: 'прилагательное', prep: 'предлог', intj: 'междометие', num: 'числительное',
};
const GENDER = { der: 'мужской род', die: 'женский род', das: 'средний род' };

export function posLabel(w) {
  if (w.pos === 'n') {
    if (w.plural) return 'существительное, только мн. ч.';
    return w.article ? `существительное, ${GENDER[w.article]}` : 'существительное';
  }
  return POS[w.pos] || '';
}

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Предложение с выделенным словом (по лемме). */
export function highlightSentence(data, sentence, id) {
  return data.tokens(sentence)
    .map((t) => (t.isWord && t.lemmas.includes(id) ? `<mark>${esc(t.text)}</mark>` : esc(t.text)))
    .join('');
}

// ---------- Проверка ответа ----------

const ARTICLES = ['der', 'die', 'das'];

function normalize(s) {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z\s/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 'ok' | 'article' (верное слово, неверный артикль) | 'wrong' */
export function checkTyped(w, input) {
  const typed = normalize(input);
  if (!typed) return 'wrong';
  const variants = new Set([normalize(w.lemma)]);
  if (w.display) w.display.split('/').forEach((v) => variants.add(normalize(v)));
  if (variants.has(typed)) return 'ok';
  if (w.article) {
    const [first, ...rest] = typed.split(' ');
    if (ARTICLES.includes(first) && normalize(rest.join(' ')) === normalize(w.lemma)) {
      return first === w.article ? 'ok' : 'article';
    }
  }
  return 'wrong';
}

function distractors(data, w, count = 3) {
  // Сначала та же часть речи (местоимение к местоимению), потом существительное/не существительное.
  const isNoun = w.pos === 'n';
  const ru = data.tr(w);
  const pool = data.words.filter((o) => o.id !== w.id && data.tr(o) !== ru);
  const samePos = shuffle(pool.filter((o) => o.pos === w.pos));
  const sameKind = shuffle(pool.filter((o) => o.pos !== w.pos && (o.pos === 'n') === isNoun));
  const other = shuffle(pool.filter((o) => (o.pos === 'n') !== isNoun));
  return [...samePos, ...sameKind, ...other].slice(0, count);
}

// ---------- Экран урока ----------

export function renderLesson(root, ctx) {
  const { data } = ctx;
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  let lesson = store.currentLesson(data.rankedIds);
  if (lesson.done && params.get('extra')) {
    lesson = store.startExtraLesson(data.rankedIds);
    history.replaceState(null, '', '#/lesson');
  }

  if (lesson.done || lesson.ids.length === 0) {
    renderNothingToLearn(root, ctx, lesson);
    return;
  }

  const words = lesson.ids.map((id) => data.word(id)).filter(Boolean);
  const lang = data.tts;
  let index = 0;

  // ----- Знакомство со словами -----
  function showIntro() {
    const w = words[index];
    const last = index === words.length - 1;
    const examples = data.examples(w);
    const forms = (w.forms || []).slice(0, 6);
    root.innerHTML = `
      ${topbar('Урок дня', `<span class="step-count">${index + 1} / ${words.length}</span>`)}
      <div class="dots">${words.map((_, i) => `<span class="${i < index ? 'done' : i === index ? 'now' : ''}"></span>`).join('')}</div>

      <article class="word-card">
        <span class="pos">${esc(posLabel(w))}</span>
        <div class="wc-head">
          ${w.article && !w.display ? `<span class="article ${genderClass(w)}">${w.article}</span>` : ''}
          <span class="wc-word ${genderClass(w)}">${esc(w.display || w.lemma)}</span>
        </div>
        ${w.article ? '' : ipaHtml(w, 'p')}
        <div class="wc-tools">
          ${speakButton('speak-word', 'Произнести слово', 'speak-lg')}
          ${dictButton(w.id)}
        </div>
        <p class="wc-tr">${esc(data.tr(w))}</p>
        ${forms.length ? `<p class="wc-forms">${w.pos === 'n' ? 'Ещё формы' : 'Формы'}: <span lang="${tl()}">${esc(forms.join(', '))}</span></p>` : ''}
        ${examples.length ? `
          <ul class="examples">
            ${examples.map((s, i) => `
              <li>
                <button class="speak speak-sm" type="button" data-ex="${i}" aria-label="Произнести пример">${icons.speaker}</button>
                <div>
                  <p class="ex-de" lang="${tl()}">${highlightSentence(data, s, w.id)}</p>
                  <p class="ex-ru">${esc(data.tr(s))}</p>
                </div>
              </li>`).join('')}
          </ul>` : ''}
      </article>

      <div class="actions">
        <button class="btn btn-ghost" type="button" id="prev" ${index === 0 ? 'disabled' : ''}>Назад</button>
        <button class="btn btn-primary" type="button" id="next">${last ? 'К проверке' : 'Дальше'}</button>
      </div>`;

    root.querySelector('#speak-word').addEventListener('click', (e) => speak(data.spoken(w), lang, e.currentTarget));
    bindDictButtons(root);
    root.querySelectorAll('[data-ex]').forEach((b) => {
      b.addEventListener('click', () => speak(examples[Number(b.dataset.ex)].text, lang, b));
    });
    root.querySelector('#prev').addEventListener('click', () => { index -= 1; showIntro(); });
    root.querySelector('#next').addEventListener('click', () => {
      if (last) startQuiz();
      else {
        index += 1;
        showIntro();
        if (canSpeak) speak(data.spoken(words[index]), lang, root.querySelector('#speak-word'));
      }
    });
  }

  // ----- Проверка -----
  let queue = [];
  let qn = 0;
  let solved = 0;
  let mistakes = 0;
  let mode = 'choice';

  function startQuiz() {
    queue = shuffle(words);
    qn = 0;
    solved = 0;
    mistakes = 0;
    showQuestion();
  }

  function showQuestion() {
    const w = queue[0];
    // Чередуем: выбор из вариантов и ввод с клавиатуры.
    mode = qn % 2 === 0 ? 'choice' : 'input';
    renderQuestion(w);
  }

  function renderQuestion(w) {
    const options = mode === 'choice' ? shuffle([w, ...distractors(data, w)]) : [];
    root.innerHTML = `
      ${topbar('Проверка', `<span class="step-count">${solved} / ${words.length}</span>`)}
      <div class="progress"><div class="progress-bar" style="width:${(solved / words.length) * 100}%"></div></div>

      <section class="quiz">
        <p class="quiz-ask">Как ${esc(data.inName)}?</p>
        <p class="quiz-ru">${esc(data.tr(w))}</p>

        ${mode === 'choice' ? `
          <div class="options">
            ${options.map((o) => `<button class="option" type="button" data-id="${esc(o.id)}" lang="${tl()}">${esc(data.label(o))}</button>`).join('')}
          </div>` : `
          <form class="answer-form" autocomplete="off">
            <input class="answer-input" id="answer" type="text" lang="${tl()}" inputmode="text"
              autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"
              placeholder="${w.article ? 'например: der Hund' : 'Введите слово'}" aria-label="Ответ ${esc(data.inName)}">
            <button class="btn btn-primary" type="submit">Проверить</button>
          </form>
          ${data.code === 'de' ? `<p class="umlauts">
            ${['ä', 'ö', 'ü', 'ß'].map((c) => `<button type="button" class="umlaut" data-char="${c}">${c}</button>`).join('')}
          </p>` : ''}`}

        <div class="feedback" id="feedback" aria-live="polite"></div>

        <button class="link" type="button" id="switch-mode">
          ${mode === 'choice' ? 'Ввести с клавиатуры' : 'Выбрать из вариантов'}
        </button>
      </section>`;

    root.querySelector('#switch-mode').addEventListener('click', () => {
      mode = mode === 'choice' ? 'input' : 'choice';
      renderQuestion(w);
    });

    if (mode === 'choice') {
      root.querySelectorAll('.option').forEach((b) => {
        b.addEventListener('click', () => {
          const ok = b.dataset.id === w.id;
          root.querySelectorAll('.option').forEach((o) => {
            o.disabled = true;
            if (o.dataset.id === w.id) o.classList.add('correct');
          });
          if (!ok) b.classList.add('wrong');
          answered(w, ok ? 'ok' : 'wrong');
        });
      });
    } else {
      const input = root.querySelector('#answer');
      const form = root.querySelector('.answer-form');
      setTimeout(() => input.focus(), 50);
      root.querySelectorAll('.umlaut').forEach((b) => {
        b.addEventListener('click', () => {
          const { selectionStart: s, selectionEnd: e, value } = input;
          input.value = value.slice(0, s ?? value.length) + b.dataset.char + value.slice(e ?? value.length);
          const pos = (s ?? value.length) + 1;
          input.focus();
          input.setSelectionRange(pos, pos);
        });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        const result = checkTyped(w, input.value);
        input.disabled = true;
        form.querySelector('button').disabled = true;
        input.classList.add(result === 'ok' ? 'correct' : 'wrong');
        answered(w, result);
      });
    }
  }

  function answered(w, result) {
    const fb = root.querySelector('#feedback');
    root.querySelector('#switch-mode').hidden = true;
    root.querySelectorAll('.umlaut').forEach((b) => { b.disabled = true; });
    qn += 1;
    if (result === 'ok') {
      solved += 1;
      queue.shift();
      store.addToDict(w.id, { auto: true });
      fb.innerHTML = `<p class="fb ok">${icons.check} Верно: <b>${labelHtml(data, w)}</b></p>`;
      speak(data.spoken(w), lang);
      setTimeout(next, 1100);
      return;
    }
    mistakes += 1;
    // Ошибку повторим в конце проверки.
    queue.push(queue.shift());
    fb.innerHTML = `
      <p class="fb bad">${result === 'article' ? 'Почти! Артикль другой.' : 'Неверно.'}
        Правильно: <b>${labelHtml(data, w)}</b></p>
      <button class="btn btn-primary" type="button" id="go-on">Дальше</button>`;
    speak(data.spoken(w), lang);
    root.querySelector('#go-on').addEventListener('click', next);
    root.querySelector('#go-on').focus();
  }

  function next() {
    if (!root.isConnected || !root.querySelector('.quiz')) return;
    if (queue.length === 0) finish();
    else showQuestion();
  }

  // ----- Итог -----
  function finish() {
    store.completeLesson(words.map((w) => w.id));
    const streak = store.streakInfo();
    const readable = data.readable(store.learnedIds()).length;
    root.innerHTML = `
      ${topbar('Урок пройден')}
      <section class="result">
        <div class="result-badge">${icons.check}</div>
        <h2>${words.length} ${plural(words.length, 'новое слово', 'новых слова', 'новых слов')}</h2>
        <p>${mistakes === 0 ? 'Без единой ошибки!' : `Ошибок в проверке: ${mistakes}.`} Первое повторение — завтра.</p>
        <p class="streak-line">${icons.flame} ${streak.count} ${plural(streak.count, 'день', 'дня', 'дней')} подряд</p>
        <ul class="result-list">
          ${words.map((w) => `<li><span lang="${tl()}" class="${genderClass(w)}">${esc(data.label(w))}</span><span>${esc(data.tr(w))}</span></li>`).join('')}
        </ul>
      </section>
      <div class="actions">
        ${readable ? '<a class="btn btn-ghost" href="#/read">Читать</a>' : ''}
        <a class="btn btn-primary" href="#/">На главную</a>
      </div>`;
  }

  showIntro();
}

function renderNothingToLearn(root, { data }, lesson) {
  const learned = store.learnedIds();
  const allLearned = data.rankedIds.every((id) => learned.has(id));
  root.innerHTML = `
    ${topbar('Урок дня')}
    <section class="empty">
      <div class="result-badge">${icons.check}</div>
      <h2>${allLearned ? `Все слова уровня ${esc(data.openLevel)} пройдены` : 'Урок на сегодня пройден'}</h2>
      <p>${allLearned ? 'Повторяйте их каждый день. Когда 80% слов будут выучены прочно, откроется тест на следующий уровень.' : 'Новые слова будут завтра. Можно взять ещё один урок прямо сейчас.'}</p>
    </section>
    <div class="actions">
      <a class="btn btn-ghost" href="#/">На главную</a>
      ${!allLearned && lesson.done ? `<a class="btn btn-primary" href="#/lesson?extra=1">Ещё урок</a>` : ''}
    </div>`;
}
