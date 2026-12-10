import * as store from '../store.js';
import { esc, icons, plural, tabbar, toast } from '../ui.js';
import { puzzleSentences } from './puzzle.js';
import { articleNouns } from './articles.js';
import { speakingSentences } from './speaking.js';
import { levelProgress, dayText } from '../levels.js';
import { storiesSummary } from './stories.js';

export function renderHome(root, { data, switchLang }) {
  const lp = levelProgress(data);
  const lesson = store.currentLesson(data.rankedIds);
  const learned = store.learnedIds();
  const learnedCount = learned.size;
  const allLearned = data.rankedIds.every((id) => learned.has(id));
  const newToday = lesson.done ? 0 : lesson.ids.length;
  const due = store.dueIds().length;
  const streak = store.streakInfo();
  const readable = data.readable(learned).length;
  const until = readable ? 0 : data.wordsUntilReadable(learned);

  // --- Урок дня ---
  let lessonSub;
  let lessonCta;
  if (allLearned) {
    lessonSub = lp.next
      ? `Все слова уровня ${lp.level} пройдены. Повторяйте их — после теста откроется ${lp.next}`
      : 'Все слова пройдены';
    lessonCta = '';
  } else if (lesson.done) {
    lessonSub = 'Урок пройден — новые слова завтра';
    lessonCta = `<a class="tile-cta secondary" href="#/lesson?extra=1">Ещё ${store.getLessonSize()} ${plural(store.getLessonSize(), 'слово', 'слова', 'слов')}</a>`;
  } else {
    lessonSub = `${newToday} ${plural(newToday, 'новое слово', 'новых слова', 'новых слов')}: ${esc(lesson.ids.slice(0, 3).map((id) => data.word(id).lemma).join(', '))}${lesson.ids.length > 3 ? '…' : ''}`;
    lessonCta = '<a class="tile-cta" href="#/lesson">Начать урок</a>';
  }

  // --- Повторение ---
  let reviewSub;
  let reviewCta;
  if (due > 0) {
    reviewSub = 'Слова, которым подошёл срок: 1, 3, 7, 14 и 30 дней';
    reviewCta = '<a class="tile-cta" href="#/review">Повторить</a>';
  } else if (learnedCount > 0) {
    reviewSub = 'На сегодня всё повторено';
    reviewCta = '<a class="tile-cta secondary" href="#/practice">Потренироваться</a>';
  } else {
    reviewSub = 'Слова появятся здесь на следующий день после урока';
    reviewCta = '';
  }

  // --- Чтение ---
  let readSub;
  let readCta = '';
  if (readable > 0) {
    readSub = `${readable} ${plural(readable, 'предложение', 'предложения', 'предложений')} с одним новым словом`;
    readCta = '<a class="tile-cta" href="#/read">Читать</a>';
  } else if (until) {
    readSub = `Выучите ещё ${until} ${plural(until, 'слово', 'слова', 'слов')}, и откроются первые предложения`;
  } else {
    readSub = 'Все предложения прочитаны — вы знаете все слова!';
  }

  // --- Пазл и артикли ---
  const puzzles = puzzleSentences(data, learned).length;
  const puzzleSub = puzzles
    ? `${puzzles} ${plural(puzzles, 'предложение', 'предложения', 'предложений')} из изученных слов`
    : 'Откроется, когда будут изучены все слова хотя бы одного предложения';
  const nouns = data.hasArticles ? articleNouns(data, learned).length : 0;
  const articleSub = nouns
    ? `der, die или das? ${nouns} ${plural(nouns, 'существительное', 'существительных', 'существительных')}`
    : 'Откроется после первых изученных существительных';

  // --- Диалоги и «Говорим» ---
  const dialogSub = `Сценки уровня ${lp.level === data.levels[0] ? lp.level : `${data.levels[0]}–${lp.level}`}: кафе, магазин, вокзал…`;
  const speakCount = speakingSentences(data, learned).length;
  const speakSub = speakCount
    ? `Скажите вслух: ${speakCount} ${plural(speakCount, 'предложение', 'предложения', 'предложений')}`
    : 'Откроется, когда будут изучены все слова хотя бы одного предложения';

  // Без артиклей (английский) диалоги встают рядом с пазлом, а «Говорим» — во всю ширину.
  const dialogTile = `
        <a class="mini-tile tile-dialogues" href="#/dialogues">
          <span class="tile-icon">${icons.chat}</span>
          <h2>Диалоги</h2>
          <p>${esc(dialogSub)}</p>
        </a>`;

  const streakText = streak.count > 0
    ? `${streak.count} ${plural(streak.count, 'день', 'дня', 'дней')} подряд`
    : 'Начните серию';

  // --- Уровень и тест ---
  let levelSub;
  if (lp.total === 0) levelSub = `Слова уровня ${lp.level} скоро появятся. Пока повторяйте пройденное.`;
  else if (!lp.next) levelSub = `Прочно выучено ${lp.strong} из ${lp.total}. Это последний уровень.`;
  else if (lp.retry) levelSub = `Пересдать тест можно с ${dayText(lp.retry)}. Пока повторите слабые слова.`;
  else if (lp.ready) levelSub = `Можно сдавать тест на уровень ${lp.next}!`;
  else levelSub = `Прочно выучено ${lp.strong} из ${lp.total}, для теста нужно ${lp.need}`;
  const showPct = lp.total > 0 && lp.next;

  const testTile = lp.canTest ? `
      <article class="tile tile-test">
        <div class="tile-icon">${icons.check}</div>
        <div class="tile-body">
          <h2>Тест на уровень ${lp.next}</h2>
          <p>${store.TEST_SIZE} вопросов: слова, ${data.hasArticles ? 'артикли, ' : ''}пазл и понимание предложений. Нужно ${Math.round(store.TEST_PASS * 100)}% верных ответов.</p>
        </div>
        <a class="tile-cta" href="#/test">Пройти тест</a>
      </article>` : '';

  root.innerHTML = `
    ${langSwitch(data)}
    <header class="home-top">
      <h1 class="logo">Wortly</h1>
      <div class="home-actions">
        <span class="streak ${streak.today ? 'on' : ''}" title="${streak.today ? 'Сегодня уже занимались' : 'Позанимайтесь сегодня, чтобы продлить серию'}">
          ${icons.flame}<span>${streakText}</span>
        </span>
      </div>
    </header>

    <section class="overview">
      <div class="counter">
        <span class="counter-num">${newToday}</span>
        <span class="counter-label">Новые сегодня</span>
      </div>
      <div class="counter">
        <span class="counter-num ${due ? 'accent' : ''}">${due}</span>
        <span class="counter-label">На повторение</span>
      </div>
    </section>

    <a class="level-card" href="#/level">
      <div class="level-head">
        <span class="level-badge">${esc(lp.level)}</span>
        <div class="level-title">
          <span>Уровень ${esc(lp.level)}</span>
          <small>${esc(data.name)} · изучено слов: ${lp.learned} из ${lp.total}</small>
        </div>
        ${showPct ? `<span class="level-pct">${lp.pct}%</span>` : ''}
      </div>
      ${showPct ? `<div class="progress"><div class="progress-bar" style="width:${lp.pct}%"></div></div>` : ''}
      <p class="level-sub">${showPct ? 'Прогресс до теста. ' : ''}${levelSub}</p>
    </a>

    <nav class="tiles">
      ${testTile}
      <article class="tile tile-lesson">
        <div class="tile-icon">${icons.spark}</div>
        <div class="tile-body">
          <h2>Урок дня</h2>
          <p>${lessonSub}</p>
        </div>
        ${lessonCta}
      </article>

      <article class="tile tile-review">
        <div class="tile-icon">${icons.repeat}</div>
        <div class="tile-body">
          <h2>Повторение</h2>
          <p>${reviewSub}</p>
        </div>
        ${reviewCta}
      </article>

      <article class="tile tile-read">
        <div class="tile-icon">${icons.book}</div>
        <div class="tile-body">
          <h2>Чтение</h2>
          <p>${readSub}</p>
        </div>
        ${readCta}
      </article>

      <article class="tile tile-stories">
        <div class="tile-icon">${icons.story}</div>
        <div class="tile-body">
          <h2>Рассказы</h2>
          <p id="stories-sub">Короткие истории с озвучкой</p>
        </div>
        <a class="tile-cta secondary" id="stories-cta" href="#/stories">Открыть</a>
      </article>

      <div class="tile-row">
        <a class="mini-tile tile-puzzle ${puzzles ? '' : 'off'}" href="#/puzzle">
          <span class="tile-icon">${icons.puzzle}</span>
          <h2>Пазл</h2>
          <p>${puzzleSub}</p>
        </a>
        ${data.hasArticles ? `<a class="mini-tile tile-articles ${nouns ? '' : 'off'}" href="#/articles">
          <span class="tile-icon">${icons.article}</span>
          <h2>Артикли</h2>
          <p>${articleSub}</p>
        </a>` : dialogTile}
      </div>

      <div class="tile-row">
        ${data.hasArticles ? dialogTile : ''}
        <a class="mini-tile tile-speak ${speakCount ? '' : 'off'}" href="#/speak">
          <span class="tile-icon">${icons.mic}</span>
          <h2>Говорим</h2>
          <p>${speakSub}</p>
        </a>
      </div>
    </nav>
    ${tabbar('home')}
  `;
  root.querySelectorAll('.lang-btn').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.classList.contains('on')) return;
      root.querySelectorAll('.lang-btn').forEach((x) => x.classList.toggle('on', x === b));
      switchLang(b.dataset.lang).catch(() => {
        toast('Не удалось загрузить язык. Проверьте интернет.');
        root.querySelectorAll('.lang-btn').forEach((x) => x.classList.toggle('on', x.dataset.lang === data.code));
      });
    });
  });

  // Рассказы грузятся отдельным файлом — подпись дописываем, когда он придёт.
  data.stories().then((list) => {
    const sub = root.querySelector('#stories-sub');
    if (!sub || !list.length) return;
    const { open, read } = storiesSummary(data, list, learned);
    const unread = open - read;
    if (open === 0) {
      sub.textContent = 'Откроются, когда вы будете знать 90% слов рассказа';
    } else {
      sub.textContent = `Доступно: ${open} ${plural(open, 'рассказ', 'рассказа', 'рассказов')}` +
        (read ? `, прочитано: ${read}` : '');
      if (unread > 0) {
        const cta = root.querySelector('#stories-cta');
        cta.classList.remove('secondary');
        cta.textContent = 'Читать';
      }
    }
  }).catch(() => {});
}

/** Переключатель «Немецкий / Английский». Выбор запоминается, у каждого языка свой прогресс. */
function langSwitch(data) {
  const list = data.languages || [];
  if (list.length < 2) return '';
  return `
    <div class="lang-switch" role="group" aria-label="Изучаемый язык">
      ${list.map((l) => `<button type="button" class="lang-btn ${l.code === data.code ? 'on' : ''}" data-lang="${esc(l.code)}" aria-pressed="${l.code === data.code}">${esc(l.name)}</button>`).join('')}
    </div>`;
}
