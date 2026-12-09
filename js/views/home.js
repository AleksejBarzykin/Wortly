import * as store from '../store.js';
import { esc, icons, plural } from '../ui.js';

export function renderHome(root, { data }) {
  const lesson = store.currentLesson(data.rankedIds);
  const learned = store.learnedIds();
  const total = data.words.length;
  const learnedCount = learned.size;
  const allLearned = learnedCount >= total;
  const newToday = lesson.done ? 0 : lesson.ids.length;
  const due = store.dueIds().length;
  const streak = store.streakInfo();
  const readable = data.readable(learned).length;
  const until = readable ? 0 : data.wordsUntilReadable(learned);

  // --- Урок дня ---
  let lessonSub;
  let lessonCta;
  if (allLearned) {
    lessonSub = 'Все слова колоды изучены';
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

  const streakText = streak.count > 0
    ? `${streak.count} ${plural(streak.count, 'день', 'дня', 'дней')} подряд`
    : 'Начните серию';
  const pct = Math.round((learnedCount / total) * 100);

  root.innerHTML = `
    <header class="home-top">
      <h1 class="logo">Wortly</h1>
      <div class="home-actions">
        <span class="streak ${streak.today ? 'on' : ''}" title="${streak.today ? 'Сегодня уже занимались' : 'Позанимайтесь сегодня, чтобы продлить серию'}">
          ${icons.flame}<span>${streakText}</span>
        </span>
        <a class="icon-btn" href="#/settings" aria-label="Настройки">${icons.gear}</a>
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

    <div class="deck-progress">
      <div class="deck-progress-text">
        <span>${esc(data.name)}: изучено ${learnedCount} из ${total}</span>
        <span>${pct}%</span>
      </div>
      <div class="progress"><div class="progress-bar" style="width:${pct}%"></div></div>
    </div>

    <nav class="tiles">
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
    </nav>
  `;
}
