import * as store from '../store.js';
import { esc, plural, topbar, toast } from '../ui.js';

export function renderSettings(root, { data }) {
  function render() {
    const size = store.getLessonSize();
    root.innerHTML = `
      ${topbar('Настройки')}

      <section class="settings">
        <div class="setting">
          <div>
            <h2>Новых слов в уроке</h2>
            <p>От ${store.LESSON_MIN} до ${store.LESSON_MAX}. Слова идут по частотности.</p>
          </div>
          <div class="stepper" role="group" aria-label="Новых слов в уроке">
            <button type="button" id="minus" aria-label="Меньше" ${size <= store.LESSON_MIN ? 'disabled' : ''}>−</button>
            <output id="size" aria-live="polite">${size}</output>
            <button type="button" id="plus" aria-label="Больше" ${size >= store.LESSON_MAX ? 'disabled' : ''}>+</button>
          </div>
        </div>

        <div class="setting">
          <div>
            <h2>Язык</h2>
            <p>${esc(data.name)} · ${data.words.length} ${plural(data.words.length, 'слово', 'слова', 'слов')}, ${data.sentences.length} ${plural(data.sentences.length, 'предложение', 'предложения', 'предложений')}</p>
          </div>
        </div>

        <div class="setting">
          <div>
            <h2>Повторение</h2>
            <p>Слово возвращается через 1, 3, 7, 14 и 30 дней. Ошибка — расписание начинается сначала.</p>
          </div>
        </div>

        <div class="setting danger">
          <div>
            <h2>Сбросить прогресс</h2>
            <p>Удалит изученные слова и серию дней на этом устройстве.</p>
          </div>
          <button class="btn btn-no btn-sm" type="button" id="reset">Сбросить</button>
        </div>
      </section>`;

    root.querySelector('#minus').addEventListener('click', () => { store.setLessonSize(size - 1); render(); });
    root.querySelector('#plus').addEventListener('click', () => { store.setLessonSize(size + 1); render(); });
    root.querySelector('#reset').addEventListener('click', () => {
      if (!confirm('Сбросить весь прогресс? Это нельзя отменить.')) return;
      store.resetAll();
      toast('Прогресс сброшен');
      render();
    });
  }
  render();
}
