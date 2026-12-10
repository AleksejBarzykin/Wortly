// «Говорим»: предложение на изучаемом языке из изученных слов — послушать и сказать вслух.
// Распознанные слова зелёные, пропущенные и неверные — красные, плюс процент совпадения.
// Если распознавание недоступно — режим выбора: послушать и выбрать, что прозвучало.
import * as store from '../store.js';
import { speak, stopSpeaking } from '../speech.js';
import { esc, plural, topbar, icons, openSheet, tl } from '../ui.js';
import { shuffle } from './lesson.js';
import { listenProblem, bestMatch, markedHtml, debugLog, createStream, APP_VERSION } from '../listen.js';

const VERDICT = {
  great: 'Отлично сказано!',
  good: 'Хорошо! Не распознано одно короткое слово — это частая ошибка распознавания.',
  close: 'Почти! Красные слова не распознаны.',
  retry: 'Попробуйте ещё раз, медленнее и чётче.',
};
const COUNTS = new Set(['great', 'good']); // засчитано

const SESSION = 10;
const MIN_WORDS = 2;
const MAX_WORDS = 10;

/** Предложения, где все слова уже изучены. */
export function speakingSentences(data, learned = store.learnedIds()) {
  return data.sentences.filter((s) => {
    if (!s.lemmas.length || !s.lemmas.every((l) => learned.has(l))) return false;
    const n = data.tokens(s).filter((t) => t.isWord).length;
    return n >= MIN_WORDS && n <= MAX_WORDS;
  });
}

export function renderSpeaking(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const pool = speakingSentences(data);

  if (pool.length === 0) {
    root.innerHTML = `
      ${topbar('Говорим')}
      <section class="empty">
        <div class="result-badge muted-badge">${icons.mic}</div>
        <h2>Пока нечего говорить</h2>
        <p>Тренажёр берёт предложения, в которых все слова уже изучены. Пройдите пару уроков — и они появятся.</p>
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <a class="btn btn-primary" href="#/lesson">К уроку дня</a>
      </div>`;
    return;
  }

  const items = shuffle(pool).slice(0, SESSION).map((s) => ({ s, best: null, choice: null }));
  let index = 0;
  let listening = false;
  let liveText = '';
  let result = null; // последняя попытка: { words, pct, heard }
  let note = ''; // сообщение об ошибке
  let options = null; // режим выбора: три предложения
  let picked = null;
  let alive = true;

  function choiceOptions(s) {
    const others = shuffle(pool.filter((x) => x.id !== s.id && x.text !== s.text))
      .sort((a, b) => Math.abs(a.text.length - s.text.length) - Math.abs(b.text.length - s.text.length))
      .slice(0, 6);
    return shuffle([s, ...shuffle(others).slice(0, 2)]);
  }

  function render() {
    const item = items[index];
    const s = item.s;
    const problem = listenProblem();
    if (problem && !options) options = choiceOptions(s);
    const last = index === items.length - 1;
    const done = problem ? picked !== null : result !== null;

    root.innerHTML = `
      ${topbar('Говорим', `<span class="step-count">${index + 1} / ${items.length}</span>`)}
      <div class="progress"><div class="progress-bar" style="width:${(index / items.length) * 100}%"></div></div>

      ${problem ? `
        <p class="voice-off">${icons.mic}<span>${esc(problem)}</span></p>
        <section class="read-card">
          <p class="quiz-ask">Послушайте и выберите, что прозвучало</p>
          <div class="read-tools">
            <button class="chip" type="button" id="say">${icons.speaker}<span>Послушать</span></button>
          </div>
          <div class="options">
            ${options.map((o, i) => {
              const cls = picked === null ? '' : o === s ? 'correct' : i === picked ? 'wrong' : '';
              return `<button class="option option-sm ${cls}" type="button" data-o="${i}" lang="${tl()}" ${picked !== null ? 'disabled' : ''}>${esc(o.text)}</button>`;
            }).join('')}
          </div>
          ${picked !== null ? `<p class="sentence-tr">${esc(data.tr(s))}</p>` : ''}
        </section>` : `
        <section class="read-card speak-card">
          <p class="sentence" lang="${tl()}">${result ? markedHtml(s.text, result, esc) : esc(s.text)}</p>
          <p class="sentence-tr">${esc(data.tr(s))}</p>
          ${result ? `
            <div class="speak-score ${result.grade}">
              <span class="speak-pct">${result.pct}%</span>
              <span>${VERDICT[result.grade]}</span>
            </div>
            <p class="voice-heard">Распознано: «<span lang="${tl()}">${esc(result.heard)}</span>»</p>` : ''}
          ${listening && liveText ? `<p class="voice-live" lang="${tl()}">${esc(liveText)}</p>` : ''}
          ${note ? `<p class="fb bad">${esc(note)}</p>` : ''}
          <div class="speak-tools">
            <button class="chip" type="button" id="say">${icons.speaker}<span>Послушать</span></button>
            ${listening
              ? `<button class="btn mic-btn on" type="button" id="done">${icons.mic}<span>Слушаю… «Готово»</span></button>`
              : `<button class="btn mic-btn" type="button" id="mic">${icons.mic}<span>${result ? 'Сказать ещё раз' : 'Сказать'}</span></button>`}
          </div>
        </section>`}

      <div class="actions">
        <button class="btn ${done ? 'btn-primary' : 'btn-ghost'}" type="button" id="next">${last ? 'Готово' : done ? 'Дальше' : 'Пропустить'}</button>
      </div>`;

    root.querySelector('#say').addEventListener('click', (e) => listenTo(s.text, e.currentTarget));
    root.querySelector('#mic')?.addEventListener('click', toggleMic);
    root.querySelector('#done')?.addEventListener('click', () => stream?.closeWindow());
    root.querySelectorAll('[data-o]').forEach((b) => b.addEventListener('click', () => {
      picked = Number(b.dataset.o);
      item.choice = options[picked] === s;
      if (navigator.vibrate) navigator.vibrate(item.choice ? 12 : [10, 40, 10]);
      render();
      listenTo(s.text, root.querySelector('#say'));
    }));
    root.querySelector('#next').addEventListener('click', next);
    // Временно: 5 нажатий на заголовок «Говорим» — журнал распознавания.
    root.querySelector('.topbar-title')?.addEventListener('click', () => {
      const now = Date.now();
      taps = taps.filter((t) => now - t < 3000);
      taps.push(now);
      if (taps.length >= 5) { taps = []; showJournal(); }
    });
  }

  let taps = [];
  function showJournal() {
    const lines = debugLog();
    const sheet = openSheet(`
      <div class="sheet-head"><span class="sheet-word">Журнал распознавания</span></div>
      <pre class="debug-log">${lines.length ? esc(lines.join('\n')) : 'Пока пусто'}</pre>
      <p class="sheet-pos">${esc(navigator.userAgent)}</p>
      <p class="sheet-pos" id="dbg-ver">Версия приложения: ${esc(APP_VERSION)}</p>
      <button class="btn btn-ghost sheet-close" type="button" data-close>Закрыть</button>`);
    sheet.querySelector('.debug-log').scrollTop = 1e6;
    // Какая версия реально закэширована на телефоне.
    caches?.keys().then((keys) => {
      const el = sheet.querySelector('#dbg-ver');
      if (el) el.textContent += ` · кэш: ${keys.filter((k) => k.startsWith('wortly')).join(', ') || 'нет'}`;
    }).catch(() => {});
  }

  // Одна непрерывная сессия распознавания на весь режим (на iPhone вторая сессия подряд глохнет).
  let stream = null;
  function startStream() {
    if (stream || listenProblem()) return;
    const item = () => items[index];
    stream = createStream(lang, {
      onLive(text) {
        liveText = text;
        const live = root.querySelector('.voice-live');
        if (live) live.textContent = text;
        else render();
      },
      onWindow(alts) {
        listening = false;
        if (!alive) return;
        if (!alts.length) {
          note = 'Ничего не услышал. Нажмите «Сказать» и говорите чуть громче.';
        } else {
          result = bestMatch(item().s.text, alts);
          item().best = Math.max(item().best ?? 0, result.pct);
          if (COUNTS.has(result.grade)) item().passed = true;
          if (navigator.vibrate) navigator.vibrate(COUNTS.has(result.grade) ? 12 : [10, 40, 10]);
        }
        render();
      },
      onError(message, fatal) {
        listening = false;
        if (!alive) return;
        // Фатальная ошибка: дальше экран работает в режиме выбора (listenProblem() это покажет).
        note = fatal ? '' : message;
        render();
      },
    });
    stream.start();
  }
  startStream();

  /** «Послушать»: на время озвучки приём на паузе, чтобы не распознать свой же голос. */
  function listenTo(text, button) {
    if (listening) { stream?.clear(); listening = false; liveText = ''; render(); button = root.querySelector('#say'); }
    stream?.pause();
    speak(text, lang, button, { onend: () => setTimeout(() => stream?.resume(), 300) });
  }

  function next() {
    stream?.clear();
    listening = false;
    if (index === items.length - 1) { finish(); return; }
    index += 1;
    result = null;
    note = '';
    liveText = '';
    options = null;
    picked = null;
    render();
  }

  function toggleMic() {
    if (listening) return;
    if (!stream) startStream();
    if (!stream) { render(); return; }
    listening = true;
    // Новая попытка — старые результат и сообщения убираем.
    result = null;
    note = '';
    liveText = '';
    stream.openWindow();
    render();
  }

  function finish() {
    stream?.destroy();
    stream = null;
    const spoken = items.filter((i) => i.best !== null);
    const chosen = items.filter((i) => i.choice !== null);
    const avg = spoken.length ? Math.round(spoken.reduce((a, i) => a + i.best, 0) / spoken.length) : 0;
    const good = spoken.filter((i) => i.passed).length;
    store.recordSpeaking(spoken.length + chosen.length, avg);
    root.innerHTML = `
      ${topbar('Готово')}
      <section class="result">
        <div class="result-badge">${icons.mic}</div>
        ${spoken.length ? `
          <h2>Средний результат: ${avg}%</h2>
          <p>Сказано ${spoken.length} ${plural(spoken.length, 'предложение', 'предложения', 'предложений')}, из них засчитано («Отлично» или «Хорошо»): ${good}.</p>` : ''}
        ${chosen.length ? `
          <h2>${chosen.filter((i) => i.choice).length} из ${chosen.length}</h2>
          <p>Столько предложений вы узнали на слух.</p>` : ''}
        ${!spoken.length && !chosen.length ? '<h2>Занятие закончено</h2><p>В следующий раз попробуйте сказать хотя бы пару предложений.</p>' : ''}
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        <button class="btn btn-primary" type="button" id="again">Ещё раз</button>
      </div>`;
    root.querySelector('#again').addEventListener('click', () => ctx.go('speak'));
  }

  render();

  return () => {
    alive = false;
    stream?.destroy();
    stream = null;
    stopSpeaking();
  };
}
