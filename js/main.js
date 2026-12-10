import { loadLanguage } from './data.js';
import * as store from './store.js';
import { closeSheet, esc, setTargetLang } from './ui.js';
import { stopSpeaking, setVoicePrefs } from './speech.js';
import { renderHome } from './views/home.js';
import { renderLesson } from './views/lesson.js';
import { renderReview } from './views/review.js';
import { renderReading } from './views/reading.js';
import { renderSettings } from './views/settings.js';
import { renderDictionary } from './views/dictionary.js';
import { renderPuzzle } from './views/puzzle.js';
import { renderArticles } from './views/articles.js';
import { renderTest, renderLevel } from './views/test.js';
import { renderDialogues, renderDialogue } from './views/dialogues.js';
import { renderSpeaking } from './views/speaking.js';
import { renderStories, renderStory } from './views/stories.js';
import { stopListening, setListenLang } from './listen.js';

const root = document.getElementById('view');

const routes = {
  '': renderHome,
  lesson: renderLesson,
  review: (el, ctx) => renderReview(el, ctx, { practice: false }),
  practice: (el, ctx) => renderReview(el, ctx, { practice: true }),
  read: renderReading,
  settings: renderSettings,
  dict: renderDictionary,
  puzzle: renderPuzzle,
  articles: renderArticles,
  test: renderTest,
  level: renderLevel,
  dialogues: renderDialogues,
  dialogue: renderDialogue,
  speak: renderSpeaking,
  stories: renderStories,
  story: renderStory,
};

let ctx = null;
let cleanup = null;

function route() {
  if (!ctx) return;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  closeSheet();
  stopSpeaking();
  stopListening();
  document.getElementById('toast').hidden = true;
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  // У языка без артиклей (английский) раздела «Артикли» нет.
  const view = (name === 'articles' && !ctx.data.hasArticles) ? routes[''] : routes[name] || routes[''];
  root.innerHTML = '';
  root.dataset.view = name || 'home';
  window.scrollTo(0, 0);
  // Материал — только из открытых уровней (уровень мог открыться после теста).
  ctx.data.applyLevel(store.openLevel(ctx.data.levels));
  cleanup = view(root, ctx);
}

/** Настраивает озвучку, распознавание и атрибуты lang под выбранный язык. */
function useLanguage(data) {
  setVoicePrefs(data.tts, data.voices);
  setListenLang(data.code);
  setTargetLang(data.code);
  document.documentElement.dataset.lang = data.code;
}

/** Переключение языка на главном экране: свой прогресс, уровень, словарь и серия дней. */
async function switchLang(code) {
  if (!ctx || code === ctx.data.code) return;
  const data = await loadLanguage(code);
  store.setLang(data.code);
  useLanguage(data);
  ctx.data = data;
  route();
}

async function boot() {
  try {
    const data = await loadLanguage(store.getLang());
    useLanguage(data);
    ctx = {
      data,
      switchLang,
      go: (path) => {
        const target = `#/${path}`;
        if (location.hash === target) route();
        else location.hash = target;
      },
    };
    route();
  } catch (err) {
    console.error(err);
    root.innerHTML = `
      <div class="empty">
        <h2>Не удалось загрузить слова</h2>
        <p>Проверьте подключение к интернету и откройте приложение ещё раз.</p>
        <p class="muted">${esc(err.message)}</p>
      </div>`;
  }
}

window.addEventListener('hashchange', route);

// Новый день мог наступить, пока приложение было свёрнуто: перерисовываем главный экран.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (root.dataset.view === 'home')) route();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW:', err));
  });
}

boot();
