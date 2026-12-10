// Чтение: предложения, где все слова уже изучены, кроме одного нового.
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, genderClass, topbar, icons, openSheet, dictButton, bindDictButtons, tl } from '../ui.js';
import { posLabel } from './lesson.js';

export function renderReading(root, { data }) {
  const lang = data.tts;
  const learned = store.learnedIds();
  const items = data.readable(learned);

  if (items.length === 0) {
    const until = data.wordsUntilReadable(learned);
    root.innerHTML = `
      ${topbar('Чтение')}
      <section class="empty">
        <div class="result-badge muted-badge">${icons.book}</div>
        ${until ? `
          <h2>Пока нет предложений</h2>
          <p>Выучите ещё ${until} ${plural(until, 'слово', 'слова', 'слов')} — и появятся первые предложения, где незнакомо только одно слово.</p>` : `
          <h2>Всё прочитано</h2>
          <p>Вы знаете все слова из предложений колоды.</p>`}
      </section>
      <div class="actions">
        <a class="btn btn-ghost" href="#/">На главную</a>
        ${until ? '<a class="btn btn-primary" href="#/lesson">К уроку дня</a>' : ''}
      </div>`;
    return;
  }

  let index = 0;
  let showTr = false;

  function render() {
    const { sentence, newId } = items[index];
    const tokens = data.tokens(sentence);
    root.innerHTML = `
      ${topbar('Чтение', `<span class="step-count">${index + 1} / ${items.length}</span>`)}

      <article class="read-card">
        <p class="read-hint">Новое слово <span class="tok-new legend">выделено</span>. Нажмите на любое слово, чтобы увидеть перевод</p>
        <p class="sentence" lang="${tl()}">${tokens.map((t, i) => {
          if (!t.isWord) return esc(t.text);
          const isNew = t.lemmas.includes(newId);
          return `<button type="button" class="tok ${isNew ? 'tok-new' : ''}" data-i="${i}">${esc(t.text)}</button>`;
        }).join('')}</p>

        <div class="read-tools">
          <button class="chip" type="button" id="say">${icons.speaker}<span>Озвучить</span></button>
          <button class="chip ${showTr ? 'on' : ''}" type="button" id="tr" aria-expanded="${showTr}">Перевод</button>
        </div>
        <p class="sentence-tr" id="tr-text" ${showTr ? '' : 'hidden'}>${esc(data.tr(sentence))}</p>
      </article>


      <div class="actions">
        <button class="btn btn-ghost" type="button" id="prev" ${index === 0 ? 'disabled' : ''}>Назад</button>
        <button class="btn btn-primary" type="button" id="next">${index === items.length - 1 ? 'Готово' : 'Дальше'}</button>
      </div>`;

    root.querySelectorAll('.tok').forEach((b) => {
      b.addEventListener('click', () => {
        const t = tokens[Number(b.dataset.i)];
        openWordSheet(t, newId);
      });
    });
    root.querySelector('#say').addEventListener('click', (e) => speak(sentence.text, lang, e.currentTarget));
    root.querySelector('#tr').addEventListener('click', (e) => {
      showTr = !showTr;
      root.querySelector('#tr-text').hidden = !showTr;
      e.currentTarget.classList.toggle('on', showTr);
      e.currentTarget.setAttribute('aria-expanded', String(showTr));
    });
    root.querySelector('#prev').addEventListener('click', () => { index -= 1; showTr = false; render(); });
    root.querySelector('#next').addEventListener('click', () => {
      // Предложение прочитано — новое слово отправляется в словарь.
      store.addToDict(newId, { auto: true });
      if (index === items.length - 1) { location.hash = '#/'; return; }
      index += 1;
      showTr = false;
      render();
    });
  }

  function openWordSheet(token, newId) {
    const rows = token.lemmas.map((id) => data.word(id)).filter(Boolean);
    const surface = token.text;
    const sheet = openSheet(`
      <div class="sheet-head">
        <span class="sheet-word" lang="${tl()}">${esc(surface)}</span>
        <button class="speak" type="button" id="sheet-say" aria-label="Произнести">${icons.speaker}</button>
      </div>
      ${rows.length === 0 ? '<p class="sheet-tr">Имя собственное или название</p>' : rows.map((w) => `
        <div class="sheet-row">
          <div class="sheet-row-top">
            ${surface.toLowerCase() !== w.lemma.toLowerCase() ? `<span class="muted">${esc(surface)} →</span>` : ''}
            <b lang="${tl()}" class="${genderClass(w)}">${esc(data.label(w))}</b>
            <span class="tag ${w.id === newId ? 'tag-new' : ''}">${w.id === newId ? 'новое слово' : 'изучено'}</span>
          </div>
          <p class="sheet-tr">${esc(data.tr(w))}</p>
          <p class="sheet-pos">${esc(posLabel(w))}</p>
          <div class="sheet-row-tools">${dictButton(w.id)}</div>
        </div>`).join('')}
      <button class="btn btn-ghost sheet-close" type="button" data-close>Закрыть</button>`);
    bindDictButtons(sheet);
    const sayBtn = sheet.querySelector('#sheet-say');
    sayBtn.addEventListener('click', () => speak(surface, lang, sayBtn));
    speak(surface, lang, sayBtn);
  }

  render();
}
