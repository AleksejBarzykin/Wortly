// Мини-рассказы: список по уровням и чтение с озвучкой по предложениям и вопросами на понимание.
import * as store from '../store.js';
import { speak, stopSpeaking, canSpeak } from '../speech.js';
import { esc, topbar, icons, plural, toast, tl } from '../ui.js';
import { shuffle } from './lesson.js';
import { wordSheet } from './dialogues.js';

// Должно совпадать с WORD_RE в tools/build_data.py (апостроф внутри слова: don't).
const WORD_RE = /[A-Za-zÄÖÜäöüß]+(?:'[A-Za-z]+)*/g;
/** Доля знакомых слов, после которой рассказ открывается. */
export const STORY_READY = 0.9;
/** Быстрый выбор скорости в рассказе. */
const RATES = [0.5, 0.6, 0.8, 1.0];
/** Пауза между предложениями при чтении подряд, мс. */
const GAP = 450;

const rateText = (r) => r.toFixed(1).replace('.', ',');

/** Знакомые и новые слова рассказа, открыт ли он. */
export function storyStatus(data, story, learned) {
  const total = story.lemmas.length;
  const known = story.lemmas.filter((l) => learned.has(l)).length;
  const levelOpen = data.levelIndex(story.level) <= data.levelIndex(data.openLevel);
  const need = Math.ceil(total * STORY_READY);
  return {
    total,
    known,
    newCount: total - known,
    pct: total ? Math.floor((known / total) * 100) : 100,
    toLearn: Math.max(0, need - known), // сколько ещё слов выучить до 90%
    levelOpen,
    open: levelOpen && known >= need,
  };
}

/** Для главного экрана: сколько рассказов открыто и прочитано. */
export function storiesSummary(data, list, learned) {
  let open = 0;
  let read = 0;
  for (const s of list) {
    const st = storyStatus(data, s, learned);
    if (st.open) open += 1;
    if (st.levelOpen && store.storyRecord(s.id)?.read) read += 1;
  }
  return { open, read };
}

/** Список рассказов по уровням. */
export function renderStories(root, { data }) {
  root.innerHTML = `${topbar('Рассказы')}<div class="loading">Загрузка…</div>`;
  let alive = true;
  data.stories().then((list) => {
    if (!alive) return;
    const learned = store.learnedIds();
    const groups = data.levels.map((lv) => ({ lv, items: list.filter((s) => s.level === lv) })).filter((g) => g.items.length);
    root.innerHTML = `
      ${topbar('Рассказы')}
      <p class="dl-intro">Короткие истории с озвучкой. Рассказ открывается, когда вы знаете не меньше 90% его слов. Новые слова выделены цветом.</p>
      ${groups.map(({ lv, items }) => {
        const locked = !storyStatus(data, items[0], learned).levelOpen;
        return `
          <section class="dl-group">
            <h2 class="dl-level"><span class="level-badge small">${esc(lv)}</span>${locked ? `${icons.lock}<span>Откроется после теста на уровень ${esc(lv)}</span>` : `<span>Уровень ${esc(lv)}</span>`}</h2>
            <div class="dl-list">
              ${items.map((s) => {
                const st = storyStatus(data, s, learned);
                const rec = store.storyRecord(s.id);
                const done = rec?.read ? `<span class="st-done" title="Прочитан">${icons.check}</span>` : '';
                if (!st.levelOpen) {
                  return `<div class="dl-item off"><span class="dl-title">${esc(s.title)}</span></div>`;
                }
                const newText = st.newCount
                  ? `<span class="st-new">${st.newCount} ${plural(st.newCount, 'новое слово', 'новых слова', 'новых слов')}</span>`
                  : '<span>Все слова знакомы</span>';
                if (!st.open) {
                  return `
                    <button class="dl-item off st-locked" type="button" data-need="${st.toLearn}">
                      <span class="dl-title">${esc(s.title)}${done}</span>
                      <span class="dl-goal">Знакомо ${st.pct}% слов, нужно 90% · ${newText}</span>
                    </button>`;
                }
                return `
                  <a class="dl-item" href="#/story?id=${encodeURIComponent(s.id)}">
                    <span class="dl-title">${esc(s.title)}${done}${rec ? `<span class="dl-score ${rec.best === rec.total ? 'full' : ''}">${rec.best} / ${rec.total}</span>` : ''}</span>
                    <span class="dl-goal">${rec?.read ? 'Прочитан · ' : ''}${newText}</span>
                  </a>`;
              }).join('')}
            </div>
          </section>`;
      }).join('')}`;
    root.querySelectorAll('.st-locked').forEach((b) => b.addEventListener('click', () => {
      const n = Number(b.dataset.need);
      toast(`Выучите ещё ${n} ${plural(n, 'слово', 'слова', 'слов')} из этого рассказа`);
    }));
  }).catch((err) => {
    if (!alive) return;
    root.innerHTML = `${topbar('Рассказы')}<section class="empty"><h2>Не удалось загрузить рассказы</h2><p>Откройте раздел ещё раз, когда будет интернет.</p><p class="muted">${esc(err.message)}</p></section>`;
  });
  return () => { alive = false; };
}

/** Один рассказ. */
export function renderStory(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
  let alive = true;
  let token = 0; // номер текущей фразы: устаревшие события end игнорируем
  let timer = null;

  root.innerHTML = `${topbar('Рассказ')}<div class="loading">Загрузка…</div>`;
  data.stories().then((list) => {
    if (!alive) return;
    const story = list.find((s) => s.id === id);
    if (!story || !storyStatus(data, story, store.learnedIds()).open) { ctx.go('stories'); return; }
    show(story);
  }).catch(() => { if (alive) ctx.go('stories'); });

  function show(story) {
    const learned = store.learnedIds();
    const n = story.sentences.length;
    let cur = -1;        // текущее предложение
    let playing = false; // читаем подряд
    let rate = store.getSpeechRate();
    let showTr = false;
    // Вопросы: варианты перемешиваем один раз.
    const questions = story.questions.map((q) => ({
      q: q.q,
      options: shuffle(q.options.map((text, i) => ({ text, ok: i === q.answer }))),
      picked: null,
    }));
    let saved = false;

    function tokensHtml(s) {
      let out = '';
      let last = 0;
      let k = 0;
      for (const m of s.text.matchAll(WORD_RE)) {
        out += esc(s.text.slice(last, m.index));
        const entry = s.map[k];
        let cls = 'tok';
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) cls += ' tok-gloss';
        else if (entry != null && (Array.isArray(entry) ? entry : [entry]).some((l) => !learned.has(l))) cls += ' tok-new';
        out += `<button type="button" class="${cls}" data-k="${k++}">${esc(m[0])}</button>`;
        last = m.index + m[0].length;
      }
      return out + esc(s.text.slice(last));
    }

    const st = storyStatus(data, story, learned);
    root.innerHTML = `
      ${topbar(story.title, `<span class="level-badge small">${esc(story.level)}</span>`)}
      <p class="dl-intro">${st.newCount
        ? `<span class="tok-new legend">Новые слова</span> выделены — их ${st.newCount}. `
        : ''}Нажмите на слово — перевод, на ${icons.speaker.replace('<svg', '<svg class="inline-ico"')} — послушать предложение.</p>
      <div class="st-tools">
        <button class="mini-chip" type="button" id="tr-toggle" aria-pressed="false">Перевод</button>
      </div>
      <section class="st-text" id="st-text">
        ${story.sentences.map((s, i) => `
          <div class="st-sent" data-i="${i}">
            <button class="st-say" type="button" data-say="${i}" aria-label="Послушать предложение ${i + 1}">${icons.speaker}</button>
            <div class="st-body">
              <p class="st-de" lang="${tl()}">${tokensHtml(s)}</p>
              <p class="st-tr">${esc(data.tr(s))}</p>
            </div>
          </div>`).join('')}
      </section>
      <section class="st-quiz" id="st-quiz"></section>
      ${canSpeak ? `
      <div class="st-player" role="group" aria-label="Озвучка">
        <div class="st-rates" role="radiogroup" aria-label="Скорость">
          <span class="st-rates-label">Скорость</span>
          ${RATES.map((r) => `<button class="mini-chip" type="button" data-rate="${r}" role="radio">${rateText(r)}</button>`).join('')}
        </div>
        <div class="st-controls">
          <button class="st-btn" type="button" id="prev" aria-label="Предыдущее предложение"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
          <button class="st-btn" type="button" id="repeat" aria-label="Повторить предложение">${icons.repeat}</button>
          <button class="st-btn st-play" type="button" id="play"></button>
          <button class="st-btn" type="button" id="next" aria-label="Следующее предложение"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button>
        </div>
      </div>` : '<p class="voice-off">Озвучка недоступна в этом браузере.</p>'}`;

    const textEl = root.querySelector('#st-text');
    const sentEls = [...root.querySelectorAll('.st-sent')];
    const playBtn = root.querySelector('#play');

    function paint() {
      sentEls.forEach((el, i) => el.classList.toggle('current', i === cur));
      if (playBtn) {
        playBtn.innerHTML = playing
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg><span>Пауза</span>'
          : `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M8 5v14l11-7z"/></svg><span>${cur > 0 && cur < n - 1 ? 'Продолжить' : 'Слушать'}</span>`;
        playBtn.setAttribute('aria-pressed', String(playing));
      }
      root.querySelectorAll('[data-rate]').forEach((b) => {
        const on = Number(b.dataset.rate) === rate;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
    }

    function follow() {
      sentEls[cur]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    /** Озвучить предложение i. Если читаем подряд — потом следующее. */
    function say(i) {
      clearTimeout(timer);
      cur = i;
      const my = ++token;
      paint();
      follow();
      speak(story.sentences[i].text, lang, null, {
        rate,
        onend: (ok) => {
          if (!alive || my !== token) return; // фразу прервали другой командой
          if (!playing) { paint(); return; }
          if (!ok) { playing = false; paint(); return; }
          if (cur < n - 1) {
            timer = setTimeout(() => { if (alive && playing && my === token) say(cur + 1); }, GAP);
          } else {
            playing = false;
            paint();
          }
        },
      });
    }

    function halt() {
      playing = false;
      token += 1;
      clearTimeout(timer);
      stopSpeaking();
      paint();
    }

    playBtn?.addEventListener('click', () => {
      if (playing) { halt(); return; }
      playing = true;
      // Продолжаем с текущего предложения (пауза прервала его), после конца — сначала.
      say(cur >= 0 && cur < n - 1 ? cur : 0);
    });
    root.querySelector('#prev')?.addEventListener('click', () => say(Math.max(0, cur - 1)));
    root.querySelector('#next')?.addEventListener('click', () => say(Math.min(n - 1, cur + 1)));
    root.querySelector('#repeat')?.addEventListener('click', () => say(Math.max(0, cur)));
    root.querySelectorAll('[data-rate]').forEach((b) => b.addEventListener('click', () => {
      rate = Number(b.dataset.rate);
      paint();
      if (playing && cur >= 0) say(cur); // новая скорость — с начала текущего предложения
    }));

    // Нажатие на предложение — только оно; на слово — перевод.
    textEl.addEventListener('click', (e) => {
      const tok = e.target.closest('.tok');
      const sent = e.target.closest('.st-sent');
      if (!sent) return;
      const i = Number(sent.dataset.i);
      if (tok) {
        halt();
        cur = i;
        paint();
        wordSheet(data, tok.textContent, story.sentences[i].map[Number(tok.dataset.k)]);
        return;
      }
      playing = false;
      say(i);
    });

    root.querySelector('#tr-toggle').addEventListener('click', (e) => {
      showTr = !showTr;
      textEl.classList.toggle('with-tr', showTr);
      e.currentTarget.classList.toggle('on', showTr);
      e.currentTarget.setAttribute('aria-pressed', String(showTr));
    });

    // ---------- Вопросы ----------
    const quizEl = root.querySelector('#st-quiz');
    function renderQuiz() {
      const answered = questions.filter((q) => q.picked !== null).length;
      const right = questions.filter((q) => q.picked !== null && q.options[q.picked].ok).length;
      const all = answered === questions.length;
      const rec = store.storyRecord(story.id);
      quizEl.innerHTML = `
        <h2 class="st-quiz-title">Вопросы на понимание</h2>
        ${questions.map((q, qi) => `
          <div class="st-q">
            <p class="quiz-ask">${qi + 1}. ${esc(q.q)}</p>
            <div class="options">
              ${q.options.map((o, oi) => {
                let cls = '';
                if (q.picked !== null) {
                  if (o.ok) cls = 'correct';
                  else if (oi === q.picked) cls = 'wrong';
                }
                return `<button class="option option-sm ${cls}" type="button" data-q="${qi}" data-o="${oi}" ${q.picked !== null ? 'disabled' : ''}>${esc(o.text)}</button>`;
              }).join('')}
            </div>
          </div>`).join('')}
        ${all ? `
          <section class="result dl-result">
            <div class="result-badge">${icons.check}</div>
            <h2>Рассказ прочитан!</h2>
            <p>Правильно: ${right} из ${questions.length}.${rec && rec.times > 1 ? ` Лучший результат: ${rec.best} из ${rec.total}.` : ''}</p>
          </section>
          <div class="actions">
            <a class="btn btn-ghost" href="#/stories">Все рассказы</a>
            <button class="btn btn-primary" type="button" id="again">Ещё раз</button>
          </div>` : ''}`;
      quizEl.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
        const q = questions[Number(b.dataset.q)];
        if (q.picked !== null) return;
        q.picked = Number(b.dataset.o);
        if (navigator.vibrate) navigator.vibrate(q.options[q.picked].ok ? 12 : [10, 40, 10]);
        const done = questions.every((x) => x.picked !== null);
        if (done && !saved) {
          saved = true;
          store.recordStory(story.id, questions.filter((x) => x.options[x.picked].ok).length, questions.length);
        }
        renderQuiz();
        if (done) quizEl.querySelector('.dl-result')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }));
      quizEl.querySelector('#again')?.addEventListener('click', () => ctx.go(`story?id=${encodeURIComponent(story.id)}`));
    }

    renderQuiz();
    paint();
  }

  return () => {
    alive = false;
    token += 1;
    clearTimeout(timer);
    stopSpeaking();
  };
}
