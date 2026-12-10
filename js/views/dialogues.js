// Диалоги-сценки: собеседник говорит реплику, пользователь выбирает ответ из трёх или говорит его вслух.
import * as store from '../store.js';
import { speak, stopSpeaking } from '../speech.js';
import { esc, topbar, icons, openSheet, genderClass, dictButton, bindDictButtons, plural, tl } from '../ui.js';
import { posLabel, shuffle } from './lesson.js';
import { listen, listenProblem, stopListening, bestMatch, markedHtml, isBusy, onIdle } from '../listen.js';

// Должно совпадать с WORD_RE в tools/build_data.py (апостроф внутри слова: don't).
const WORD_RE = /[A-Za-zÄÖÜäöüß]+(?:'[A-Za-z]+)*/g;

/** Список сценок по уровням. Закрытые уровни видны, но недоступны. */
export function renderDialogues(root, { data }) {
  root.innerHTML = `${topbar('Диалоги')}<div class="loading">Загрузка…</div>`;
  let alive = true;
  data.dialogues().then((list) => {
    if (!alive) return;
    const open = data.levelIndex(data.openLevel);
    const groups = data.levels.map((lv) => ({ lv, items: list.filter((d) => d.level === lv) })).filter((g) => g.items.length);
    root.innerHTML = `
      ${topbar('Диалоги')}
      <p class="dl-intro">Сценки из жизни. Собеседник говорит — вы выбираете ответ или произносите его вслух. Нажмите на слово, чтобы увидеть перевод.</p>
      ${groups.map(({ lv, items }) => {
        const locked = data.levelIndex(lv) > open;
        return `
          <section class="dl-group">
            <h2 class="dl-level"><span class="level-badge small">${esc(lv)}</span>${locked ? `${icons.lock}<span>Откроется после теста на уровень ${esc(lv)}</span>` : `<span>Уровень ${esc(lv)}</span>`}</h2>
            <div class="dl-list">
              ${items.map((d) => {
                const rec = store.dialogueRecord(d.id);
                const tag = rec ? `<span class="dl-score ${rec.best === rec.total ? 'full' : ''}">${rec.best} / ${rec.total}</span>` : '';
                return locked
                  ? `<div class="dl-item off"><span class="dl-title">${esc(d.title)}</span><span class="dl-goal">${esc(d.goal)}</span></div>`
                  : `<a class="dl-item" href="#/dialogue?id=${encodeURIComponent(d.id)}"><span class="dl-title">${esc(d.title)}${tag}</span><span class="dl-goal">${esc(d.goal)}</span></a>`;
              }).join('')}
            </div>
          </section>`;
      }).join('')}`;
  }).catch((err) => {
    if (!alive) return;
    root.innerHTML = `${topbar('Диалоги')}<section class="empty"><h2>Не удалось загрузить сценки</h2><p>Откройте раздел ещё раз, когда будет интернет.</p><p class="muted">${esc(err.message)}</p></section>`;
  });
  return () => { alive = false; };
}

/** Одна сценка. */
export function renderDialogue(root, ctx) {
  const { data } = ctx;
  const lang = data.tts;
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
  let alive = true;

  root.innerHTML = `${topbar('Диалог')}<div class="loading">Загрузка…</div>`;
  data.dialogues().then((list) => {
    if (!alive) return;
    const scene = list.find((d) => d.id === id);
    if (!scene || data.levelIndex(scene.level) > data.levelIndex(data.openLevel)) { ctx.go('dialogues'); return; }
    play(scene);
  }).catch(() => { if (alive) ctx.go('dialogues'); });

  function play(scene) {
    // Ответы перемешиваем один раз на прохождение.
    const turns = scene.turns.map((t) => ({ npc: t.npc, answers: shuffle(t.answers) }));
    const asked = turns.filter((t) => t.answers.length).length;
    let step = 0;
    let firstTry = 0;
    let tried = new Set(); // неверные ответы текущей реплики
    const history = [{ who: 'npc', line: turns[0].npc }];
    const showTr = new Set();
    let finished = false;
    let listening = false;
    let voiceNote = '';
    let liveText = '';

    function lineHtml(line, h) {
      let out = '';
      let last = 0;
      let k = 0;
      for (const m of line.text.matchAll(WORD_RE)) {
        out += esc(line.text.slice(last, m.index));
        out += `<button type="button" class="tok" data-h="${h}" data-k="${k++}">${esc(m[0])}</button>`;
        last = m.index + m[0].length;
      }
      return out + esc(line.text.slice(last));
    }

    function render() {
      const turn = turns[step];
      const waiting = !finished && turn.answers.length > 0;
      const problem = listenProblem();
      root.innerHTML = `
        ${topbar(scene.title, `<span class="level-badge small">${esc(scene.level)}</span>`)}
        <p class="dl-intro">${esc(scene.goal)}</p>
        <section class="chat" aria-live="polite">
          ${history.map((b, h) => `
            <div class="bubble ${b.who}">
              <p class="bubble-text" lang="${tl()}">${lineHtml(b.line, h)}</p>
              <div class="bubble-tools">
                <button class="mini-chip say" type="button" data-say="${h}" aria-label="Озвучить">${icons.speaker}</button>
                <button class="mini-chip ${showTr.has(h) ? 'on' : ''}" type="button" data-tr="${h}">Перевод реплики</button>
              </div>
              ${b.voice ? `<p class="bubble-voice">${icons.mic}<span>Сказано вслух: ${b.voice.pct}% — <span class="marked" lang="${tl()}">${b.voice.html}</span></span></p>` : ''}
              ${showTr.has(h) ? `<p class="bubble-tr">${esc(data.tr(b.line))}</p>` : ''}
            </div>`).join('')}
        </section>

        ${waiting ? `
          <section class="dl-answer">
            <p class="quiz-ask">Ваш ответ</p>
            <div class="options">
              ${turn.answers.map((a, i) => `
                <button class="option option-sm ${tried.has(i) ? 'wrong' : ''}" type="button" data-a="${i}" lang="${tl()}" ${tried.has(i) ? 'disabled' : ''}>
                  ${esc(a.text)}
                  ${tried.has(i) ? `<small class="opt-tr">${esc(data.tr(a))} — не подходит</small>` : ''}
                </button>`).join('')}
            </div>
            ${problem
              ? `<p class="voice-off">${icons.mic}<span>${esc(problem)}</span></p>`
              : `<button class="btn mic-btn ${listening ? 'on' : ''}" type="button" id="mic" ${listening || isBusy() ? 'disabled' : ''}>${icons.mic}<span>${listening ? 'Слушаю… говорите' : isBusy() ? 'Подождите…' : 'Сказать ответ'}</span></button>
                 ${listening && liveText ? `<p class="voice-live" lang="${tl()}">${esc(liveText)}</p>` : ''}
                 ${voiceNote ? `<div class="voice-note">${voiceNote}</div>` : ''}`}
          </section>` : ''}

        ${finished ? `
          <section class="result dl-result">
            <div class="result-badge">${icons.check}</div>
            <h2>Сценка пройдена!</h2>
            <p>С первой попытки: ${firstTry} из ${asked} ${plural(asked, 'ответа', 'ответов', 'ответов')}.</p>
          </section>
          <div class="actions">
            <a class="btn btn-ghost" href="#/dialogues">Все сценки</a>
            <button class="btn btn-primary" type="button" id="again">Пройти заново</button>
          </div>` : ''}`;

      root.querySelectorAll('.tok').forEach((b) => b.addEventListener('click', () => {
        const line = history[Number(b.dataset.h)].line;
        wordSheet(data, b.textContent, line.map[Number(b.dataset.k)]);
      }));
      root.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => {
        speak(history[Number(b.dataset.say)].line.text, lang, b);
      }));
      root.querySelectorAll('[data-tr]').forEach((b) => b.addEventListener('click', () => {
        const h = Number(b.dataset.tr);
        if (showTr.has(h)) showTr.delete(h); else showTr.add(h);
        render();
      }));
      root.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.a))));
      root.querySelector('#mic')?.addEventListener('click', toggleMic);
      root.querySelector('#again')?.addEventListener('click', () => ctx.go(`dialogue?id=${encodeURIComponent(scene.id)}`));
    }

    function scrollDown() {
      const target = finished ? root.querySelector('.dl-result') : root.querySelector('.dl-answer');
      (target || root.lastElementChild)?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }

    function answer(i, voice = null) {
      if (finished || tried.has(i)) return;
      stopListening();
      listening = false;
      const turn = turns[step];
      const a = turn.answers[i];
      if (!a.ok) {
        tried.add(i);
        if (navigator.vibrate) navigator.vibrate([10, 40, 10]);
        render();
        return;
      }
      if (tried.size === 0) firstTry += 1;
      if (navigator.vibrate) navigator.vibrate(12);
      history.push({ who: 'me', line: a, voice });
      tried = new Set();
      voiceNote = '';
      liveText = '';
      step += 1;
      if (step < turns.length) {
        history.push({ who: 'npc', line: turns[step].npc });
        if (!turns[step].answers.length) finish();
        render();
        scrollDown();
        speak(turns[step].npc.text, lang, root.querySelector(`[data-say="${history.length - 1}"]`));
      } else {
        finish();
        render();
        scrollDown();
      }
    }

    function finish() {
      finished = true;
      store.recordDialogue(scene.id, firstTry, asked);
    }

    function toggleMic() {
      if (listening || isBusy()) return; // закончится само после паузы в речи
      listening = true;
      voiceNote = '';
      liveText = '';
      render();
      listen(lang, {
        onInterim(text) {
          liveText = text;
          const live = root.querySelector('.voice-live');
          if (live) live.textContent = text;
          else render();
        },
        onDone(alts) {
          listening = false;
          if (!alive) return;
          if (!alts.length) {
            voiceNote = '<p class="fb bad">Ничего не услышал. Нажмите «Сказать ответ» и говорите чуть громче — или выберите вариант.</p>';
            render();
            return;
          }
          const turn = turns[step];
          const scored = turn.answers
            .map((a, i) => ({ i, m: bestMatch(a.text, alts) }))
            .filter((x) => !tried.has(x.i))
            .sort((x, y) => y.m.pct - x.m.pct);
          const top = scored[0];
          const second = scored[1];
          if (top && top.m.pct >= 50 && (!second || top.m.pct - second.m.pct >= 15)) {
            const a = turn.answers[top.i];
            voiceNote = `
              <p class="voice-heard">Распознано: «<span lang="${tl()}">${esc(top.m.heard)}</span>» — совпадение ${top.m.pct}%</p>
              <p class="marked" lang="${tl()}">${markedHtml(a.text, top.m, esc)}</p>`;
            if (a.ok) {
              answer(top.i, { pct: top.m.pct, html: markedHtml(a.text, top.m, esc) });
            } else {
              const keep = voiceNote;
              answer(top.i);
              voiceNote = `<p class="fb bad">Вы сказали неподходящий ответ.</p>${keep}`;
              render();
            }
          } else {
            voiceNote = `<p class="fb bad">Распознано: «${esc(alts[0])}». Не похоже ни на один вариант — попробуйте ещё раз или выберите ответ.</p>`;
            render();
          }
        },
        onError(message) {
          listening = false;
          if (!alive) return;
          voiceNote = `<p class="fb bad">${esc(message)}</p>`;
          render();
        },
      });
    }

    offIdle = onIdle(() => { if (alive && !listening && !finished) render(); });
    render();
    speak(turns[0].npc.text, lang, root.querySelector('[data-say="0"]'));
  }

  let offIdle = () => {};
  return () => {
    alive = false;
    offIdle();
    stopListening();
    stopSpeaking();
  };
}

/**
 * Перевод слова по нажатию: entry — из map (лемма, список лемм, { ru: … } или null).
 * Общая для диалогов и рассказов.
 */
export function wordSheet(data, surface, entry) {
  const lang = data.tts;
  let rows;
  if (entry && !Array.isArray(entry) && typeof entry === 'object') {
    rows = `<div class="sheet-row"><p class="sheet-tr">${esc(entry.ru || '')}</p></div>`;
  } else {
    const ids = entry == null ? [] : Array.isArray(entry) ? entry : [entry];
    const words = ids.map((wid) => data.word(wid)).filter(Boolean);
    rows = words.length === 0 ? '<p class="sheet-tr">Имя собственное или название</p>' : words.map((w) => `
      <div class="sheet-row">
        <div class="sheet-row-top">
          ${surface.toLowerCase() !== w.lemma.toLowerCase() ? `<span class="muted">${esc(surface)} →</span>` : ''}
          <b lang="${tl()}" class="${genderClass(w)}">${esc(data.label(w))}</b>
          ${store.isLearned(w.id) ? '<span class="tag">изучено</span>' : ''}
        </div>
        <p class="sheet-tr">${esc(data.tr(w))}</p>
        <p class="sheet-pos">${esc(posLabel(w))}</p>
        <div class="sheet-row-tools">${dictButton(w.id)}</div>
      </div>`).join('');
  }
  const sheet = openSheet(`
    <div class="sheet-head">
      <span class="sheet-word" lang="${tl()}">${esc(surface)}</span>
      <button class="speak" type="button" id="sheet-say" aria-label="Произнести">${icons.speaker}</button>
    </div>
    ${rows}
    <button class="btn btn-ghost sheet-close" type="button" data-close>Закрыть</button>`);
  bindDictButtons(sheet);
  const sayBtn = sheet.querySelector('#sheet-say');
  sayBtn.addEventListener('click', () => speak(surface, lang, sayBtn));
  speak(surface, lang, sayBtn);
}
