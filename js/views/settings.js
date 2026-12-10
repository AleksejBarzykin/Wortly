import * as store from '../store.js';
import { esc, plural, toast, tabbar, icons } from '../ui.js';
import { speak, canSpeak } from '../speech.js';

const rateText = (r) => `${r.toFixed(1).replace('.', ',')}×`;

export function renderSettings(root, { data }) {
  function render() {
    const size = store.getLessonSize();
    root.innerHTML = `
      <header class="dict-top"><h1 class="page-title">Настройки</h1></header>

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

        <div class="setting setting-col">
          <div class="setting-head">
            <div>
              <h2>Скорость речи</h2>
              <p>${canSpeak ? 'Как быстро произносятся слова и предложения.' : 'Озвучка недоступна в этом браузере.'}</p>
            </div>
            <output class="rate-out" id="rate-out">${rateText(store.getSpeechRate())}</output>
          </div>
          <div class="rate-row">
            <span class="muted">🐢</span>
            <input type="range" id="rate" min="${store.SPEECH_MIN}" max="${store.SPEECH_MAX}" step="0.1"
              value="${store.getSpeechRate()}" aria-label="Скорость речи">
            <span class="muted">🐇</span>
          </div>
          <div class="rate-tools">
            <button class="chip" type="button" id="rate-test">${icons.speaker}<span>Послушать</span></button>
            <button class="link" type="button" id="rate-reset">По умолчанию (${rateText(store.SPEECH_DEFAULT)})</button>
          </div>
        </div>

        <div class="setting">
          <div>
            <h2>Язык</h2>
            <p>Сейчас: ${esc(data.name)} · ${data.allWords.length} ${plural(data.allWords.length, 'слово', 'слова', 'слов')}, ${data.allSentences.length} ${plural(data.allSentences.length, 'предложение', 'предложения', 'предложений')}. Открыт уровень ${esc(data.openLevel)}. Сменить язык можно на главном экране.</p>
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
            <p>Удалит изученные слова и серию дней языка «${esc(data.name)}» на этом устройстве. Другой язык не изменится.</p>
          </div>
          <button class="btn btn-no btn-sm" type="button" id="reset">Сбросить</button>
        </div>
      </section>
      ${tabbar('settings')}`;

    const rate = root.querySelector('#rate');
    const sample = () => {
      const w = data.word('Tisch') || data.word('house') || data.words.find((x) => x.pos === 'n') || data.words[0];
      speak(`${data.spoken(w)}. ${data.examples(w)[0]?.text || ''}`, data.tts, root.querySelector('#rate-test'));
    };
    rate.addEventListener('input', () => {
      store.setSpeechRate(Number(rate.value));
      root.querySelector('#rate-out').textContent = rateText(store.getSpeechRate());
    });
    rate.addEventListener('change', sample);
    root.querySelector('#rate-test').addEventListener('click', sample);
    root.querySelector('#rate-reset').addEventListener('click', () => {
      store.setSpeechRate(store.SPEECH_DEFAULT);
      render();
      sample();
    });

    root.querySelector('#minus').addEventListener('click', () => { store.setLessonSize(size - 1); render(); });
    root.querySelector('#plus').addEventListener('click', () => { store.setLessonSize(size + 1); render(); });
    root.querySelector('#reset').addEventListener('click', () => {
      if (!confirm(`Сбросить прогресс языка «${data.name}»? Это нельзя отменить.`)) return;
      store.resetAll();
      toast('Прогресс сброшен');
      render();
    });
  }
  render();
}
