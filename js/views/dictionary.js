// Словарь: слова, которые попали туда после правильных ответов или добавлены вручную.
import * as store from '../store.js';
import { speak } from '../speech.js';
import { esc, plural, genderClass, icons, openSheet, closeSheet, tabbar, bindDictButtons, dictButton, tl, ipaHtml } from '../ui.js';
import { posLabel, highlightSentence } from './lesson.js';

// Запоминаем поиск и сортировку, пока приложение открыто.
let query = '';
let sort = 'alpha'; // 'alpha' | 'date'

/** Для поиска: регистр, умлауты (ä = ae = a), ё = е. */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

const MONTH_FMT = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Текст о следующем повторении для слова. */
export function nextReviewText(id) {
  const r = store.wordRecord(id);
  if (!r) return { short: 'не изучено', long: 'Слово ещё не пройдено в уроке дня, поэтому повторений пока нет.' };
  if (!r.due) return { short: 'выучено', long: 'Слово выучено: все повторения пройдены.' };
  const days = Math.round((parseDay(r.due) - parseDay(store.today())) / 86400000);
  const date = MONTH_FMT.format(parseDay(r.due));
  if (days <= 0) return { short: 'повторить сегодня', long: days < 0 ? `Пора повторить (срок был ${date}).` : 'Сегодня.' };
  if (days === 1) return { short: 'завтра', long: `Завтра, ${date}.` };
  return { short: date, long: `${date[0].toUpperCase()}${date.slice(1)} — через ${days} ${plural(days, 'день', 'дня', 'дней')}.` };
}

export function renderDictionary(root, { data }) {
  const lang = data.tts;

  root.innerHTML = `
    <header class="dict-top">
      <h1 class="page-title">Словарь</h1>
      <span class="step-count" id="dict-count"></span>
    </header>

    <div class="search">
      ${icons.search}
      <input id="q" type="search" placeholder="Поиск по-русски или ${esc(data.inName)}" aria-label="Поиск по словарю"
        autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search" value="${esc(query)}">
    </div>

    <div class="segmented" role="group" aria-label="Сортировка">
      <button type="button" data-sort="alpha">По алфавиту</button>
      <button type="button" data-sort="date">По дате изучения</button>
    </div>

    <ul class="dict-list" id="list"></ul>
    ${tabbar('dict')}`;

  const list = root.querySelector('#list');
  const input = root.querySelector('#q');
  const collator = new Intl.Collator(data.code);

  function items() {
    return store.dictEntries()
      .map(({ id, at }) => ({ w: data.word(id), at }))
      .filter((x) => x.w);
  }

  function renderList() {
    const all = items();
    const q = norm(query);
    let rows = all;
    if (q) {
      rows = all.filter(({ w }) => {
        const hay = [w.lemma, data.label(w), w.display, ...(w.forms || []), data.tr(w)].map(norm).join(' | ');
        return hay.includes(q);
      });
    }
    rows.sort(sort === 'alpha'
      ? (a, b) => collator.compare(a.w.lemma, b.w.lemma)
      : (a, b) => b.at - a.at || collator.compare(a.w.lemma, b.w.lemma));

    root.querySelector('#dict-count').textContent = `${all.length} ${plural(all.length, 'слово', 'слова', 'слов')}`;
    root.querySelectorAll('[data-sort]').forEach((b) => {
      b.classList.toggle('on', b.dataset.sort === sort);
      b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
    });

    if (all.length === 0) {
      list.innerHTML = `
        <li class="dict-empty">
          <div class="result-badge muted-badge">${icons.dict}</div>
          <h2>Словарь пока пуст</h2>
          <p>Слова попадают сюда после правильного ответа на проверке и в режиме «Чтение». Ещё можно нажать «В словарь» на карточке слова.</p>
        </li>`;
      return;
    }
    if (rows.length === 0) {
      list.innerHTML = `<li class="dict-empty"><p>Ничего не найдено по запросу «${esc(query)}».</p></li>`;
      return;
    }

    list.innerHTML = rows.map(({ w }) => `
      <li>
        <button type="button" class="dict-row" data-id="${esc(w.id)}">
          <span class="dict-de" lang="${tl()}">${w.article && !w.display ? `<span class="${genderClass(w)}">${esc(w.article)}</span> ` : ''}<b class="${genderClass(w)}">${esc(w.display || w.lemma)}</b></span>
          <span class="dict-ru">${esc(data.tr(w))}</span>
          <span class="dict-due">${esc(nextReviewText(w.id).short)}</span>
        </button>
      </li>`).join('');
    list.querySelectorAll('.dict-row').forEach((b) => {
      b.addEventListener('click', () => openWord(data.word(b.dataset.id)));
    });
  }

  function openWord(w) {
    const examples = data.examples(w);
    const forms = (w.forms || []).slice(0, 8);
    const review = nextReviewText(w.id);
    const sheet = openSheet(`
      <div class="sheet-head">
        <div class="dw-head" lang="${tl()}">
          ${w.article && !w.display ? `<span class="article ${genderClass(w)}">${esc(w.article)}</span>` : ''}
          <span class="sheet-word ${genderClass(w)}">${esc(w.display || w.lemma)}</span>
        </div>
        <button class="speak" type="button" id="sheet-say" aria-label="Произнести">${icons.speaker}</button>
      </div>
      <div class="dw-body">
        ${w.article ? '' : ipaHtml(w, 'p')}
        <p class="sheet-tr">${esc(data.tr(w))}</p>
        <p class="sheet-pos">${esc(posLabel(w))}${forms.length ? ` · <span lang="${tl()}">${esc(forms.join(', '))}</span>` : ''}</p>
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
        <p class="dw-review">${icons.repeat}<span><b>Следующее повторение:</b> ${esc(review.long)}</span></p>
      </div>
      <div class="sheet-actions">
        ${dictButton(w.id)}
        <button class="btn btn-ghost btn-sm" type="button" data-close>Закрыть</button>
      </div>`);
    const sayBtn = sheet.querySelector('#sheet-say');
    sayBtn.addEventListener('click', () => speak(data.spoken(w), lang, sayBtn));
    sheet.querySelectorAll('[data-ex]').forEach((b) => {
      b.addEventListener('click', () => speak(examples[Number(b.dataset.ex)].text, lang, b));
    });
    bindDictButtons(sheet, (id, isIn) => {
      renderList();
      if (!isIn) closeSheet();
    });
    speak(data.spoken(w), lang, sayBtn);
  }

  input.addEventListener('input', () => { query = input.value; renderList(); });
  root.querySelectorAll('[data-sort]').forEach((b) => {
    b.addEventListener('click', () => { sort = b.dataset.sort; renderList(); });
  });

  renderList();
}
