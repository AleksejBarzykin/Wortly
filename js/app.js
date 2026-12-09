(() => {
  'use strict';

  const STORAGE_KEY = 'wortly.progress.v1';
  const MAX_BOX = 5;
  const LEARNED_BOX = 3;
  // Через сколько карточек слово снова станет «к повторению» для каждой коробки.
  // Коробка 0 — незнакомые слова: возвращаются быстрее всех.
  const GAPS = [3, 4, 8, 16, 30, 50];

  const $ = (id) => document.getElementById(id);
  const el = {
    card: $('card'),
    frontArticle: $('front-article'),
    frontWord: $('front-word'),
    backDe: $('back-de'),
    backTranslation: $('back-translation'),
    backExample: $('back-example'),
    backExampleRu: $('back-example-ru'),
    speakWord: $('speak-word'),
    speakExample: $('speak-example'),
    btnKnown: $('btn-known'),
    btnUnknown: $('btn-unknown'),
    btnReset: $('btn-reset'),
    statLearned: $('stat-learned'),
    statLearning: $('stat-learning'),
    statNew: $('stat-new'),
    progress: $('progress'),
    progressBar: $('progress-bar'),
    toast: $('toast'),
  };

  let words = [];
  let state = loadState();
  let current = null;
  let busy = false;

  // ---------- Хранилище ----------

  function emptyState() {
    return { turn: 0, words: {} };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.words !== 'object') return emptyState();
      return { turn: Number(parsed.turn) || 0, words: parsed.words };
    } catch {
      return emptyState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Приватный режим или переполнение — прогресс просто не сохранится.
    }
  }

  function record(id) {
    if (!state.words[id]) {
      state.words[id] = { box: 0, due: 0, seen: 0, known: 0, unknown: 0 };
    }
    return state.words[id];
  }

  // ---------- Выбор следующей карточки ----------

  function pickNext() {
    const turn = state.turn;
    const candidates = words.filter((w) => !current || w.id !== current.id || words.length === 1);

    const info = (w) => state.words[w.id] || { box: 0, due: 0, seen: 0 };

    // Сначала то, что пора повторить; если таких нет — ближайшее по сроку.
    let pool = candidates.filter((w) => info(w).due <= turn);
    if (pool.length === 0) {
      const soonest = Math.min(...candidates.map((w) => info(w).due));
      pool = candidates.filter((w) => info(w).due === soonest);
    }

    // Слова, на которые ответили «Не знаю», возвращаются первыми, как только подошёл срок,
    // иначе они затерялись бы среди новых.
    const failed = pool.filter((w) => info(w).seen > 0 && info(w).box === 0);
    if (failed.length > 0) {
      return failed.reduce((a, b) => (info(b).due < info(a).due ? b : a));
    }

    // Иначе — случайный выбор: чем ниже коробка (чем хуже знаем слово), тем больше вес.
    const weight = (w) => 2 ** (MAX_BOX - info(w).box);

    const total = pool.reduce((sum, w) => sum + weight(w), 0);
    let roll = Math.random() * total;
    for (const w of pool) {
      roll -= weight(w);
      if (roll <= 0) return w;
    }
    return pool[pool.length - 1];
  }

  function answer(known) {
    if (!current || busy) return;
    busy = true;

    const r = record(current.id);
    r.seen += 1;
    state.turn += 1;

    if (known) {
      r.known += 1;
      r.box = Math.min(r.box + 1, MAX_BOX);
    } else {
      r.unknown += 1;
      r.box = 0;
    }
    r.due = state.turn + GAPS[r.box];
    saveState();
    updateStats();

    if (navigator.vibrate) navigator.vibrate(known ? 12 : [10, 40, 10]);

    el.card.classList.add(known ? 'leaving-yes' : 'leaving-no');
    setTimeout(() => {
      el.card.classList.remove('leaving-yes', 'leaving-no');
      show(pickNext(), true);
      busy = false;
    }, 220);
  }

  // ---------- Отрисовка ----------

  function displayGerman(w) {
    return w.article ? `${w.article} ${w.word}` : w.word;
  }

  function show(word, animate) {
    current = word;

    // Возвращаем карточку лицевой стороной без анимации, чтобы не мелькнул перевод.
    el.card.classList.add('instant');
    el.card.classList.remove('flipped');
    if (animate) el.card.classList.add('entering');

    const genderClass = word.article ? `g-${word.article}` : '';
    el.frontArticle.textContent = word.article || '';
    el.frontArticle.className = `article ${genderClass}`;
    el.frontWord.textContent = word.word;
    el.frontWord.className = `word ${genderClass}`;

    el.backDe.textContent = displayGerman(word);
    el.backTranslation.textContent = word.translation;
    el.backExample.textContent = word.example || '';
    el.backExampleRu.textContent = word.exampleTranslation || '';

    el.card.setAttribute('aria-label', `${displayGerman(word)}. Нажмите, чтобы увидеть перевод`);

    // Двойной rAF: сначала применяем мгновенный сброс, затем включаем анимации обратно.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.card.classList.remove('instant', 'entering');
      });
    });
  }

  function flip() {
    if (!current || busy) return;
    const flipped = el.card.classList.toggle('flipped');
    el.card.setAttribute(
      'aria-label',
      flipped
        ? `${current.translation}. ${current.example || ''}`
        : `${displayGerman(current)}. Нажмите, чтобы увидеть перевод`,
    );
  }

  function updateStats() {
    let learned = 0;
    let learning = 0;
    let fresh = 0;
    for (const w of words) {
      const r = state.words[w.id];
      if (!r || r.seen === 0) fresh += 1;
      else if (r.box >= LEARNED_BOX) learned += 1;
      else learning += 1;
    }
    el.statLearned.textContent = learned;
    el.statLearning.textContent = learning;
    el.statNew.textContent = fresh;

    const pct = words.length ? Math.round((learned / words.length) * 100) : 0;
    el.progressBar.style.width = `${pct}%`;
    el.progress.setAttribute('aria-valuenow', String(pct));
  }

  let toastTimer = null;
  function toast(text) {
    el.toast.textContent = text;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2600);
  }

  // ---------- Озвучка ----------

  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
  let germanVoice = null;

  function findGermanVoice() {
    if (!synth) return;
    const voices = synth.getVoices();
    germanVoice =
      voices.find((v) => v.lang === 'de-DE' && v.localService) ||
      voices.find((v) => v.lang === 'de-DE') ||
      voices.find((v) => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith('de')) ||
      null;
  }

  function speak(text, button) {
    if (!synth || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    if (germanVoice) u.voice = germanVoice;
    u.rate = 0.9;
    button.classList.add('speaking');
    const done = () => button.classList.remove('speaking');
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  }

  if (synth) {
    findGermanVoice();
    synth.addEventListener?.('voiceschanged', findGermanVoice);
  } else {
    el.speakWord.hidden = true;
    el.speakExample.hidden = true;
  }

  // ---------- События ----------

  el.card.addEventListener('click', flip);

  el.speakWord.addEventListener('click', (e) => {
    e.stopPropagation();
    if (current) speak(displayGerman(current), el.speakWord);
  });

  el.speakExample.addEventListener('click', (e) => {
    e.stopPropagation();
    if (current) speak(current.example || displayGerman(current), el.speakExample);
  });

  el.btnKnown.addEventListener('click', () => answer(true));
  el.btnUnknown.addEventListener('click', () => answer(false));

  el.btnReset.addEventListener('click', () => {
    if (!confirm('Сбросить весь прогресс? Это нельзя отменить.')) return;
    state = emptyState();
    saveState();
    updateStats();
    show(pickNext(), true);
    toast('Прогресс сброшен');
  });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return;
    switch (e.key) {
      case ' ':
      case 'Enter':
        e.preventDefault();
        flip();
        break;
      case 'ArrowRight':
      case '2':
        answer(true);
        break;
      case 'ArrowLeft':
      case '1':
        answer(false);
        break;
      case 's':
      case 'S':
        if (current) speak(displayGerman(current), el.speakWord);
        break;
    }
  });

  // ---------- Запуск ----------

  async function init() {
    try {
      const res = await fetch('words.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      words = await res.json();
    } catch (err) {
      el.frontWord.textContent = 'Ошибка';
      el.frontArticle.textContent = '';
      toast('Не удалось загрузить слова. Проверьте подключение.');
      console.error(err);
      return;
    }
    updateStats();
    show(pickNext(), false);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW:', err));
    });
  }

  init();
})();
