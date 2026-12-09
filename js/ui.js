// Мелкие помощники интерфейса: экранирование, иконки, всплывашки, нижняя панель.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Русское множественное число: plural(5, 'слово', 'слова', 'слов'). */
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export const icons = {
  speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M4 9v6h4l5 4V5L8 9H4z"/><path class="wave" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="line" cx="12" cy="12" r="3"/><path class="line" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  flame: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M12 2c.6 3.2-1 5-2.6 6.8C7.8 10.6 6 12.5 6 15.5A6 6 0 0 0 12 22a6 6 0 0 0 6-6.3c0-2.3-1-4.1-2.2-5.6-.3 1.6-1.1 2.7-2.3 3.2.4-3.7-.2-8.4-1.5-11.3z"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M17 2l4 4-4 4"/><path class="line" d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path class="line" d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/><path class="fill" d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M5 12.5l4.5 4.5L19 7"/></svg>',
};

export function speakButton(id, label, extraClass = '') {
  return `<button class="speak ${extraClass}" type="button" ${id ? `id="${id}"` : ''} aria-label="${esc(label)}">${icons.speaker}</button>`;
}

/** Цветовой класс рода: g-der / g-die / g-das. */
export function genderClass(w) {
  return w && w.article ? `g-${w.article}` : '';
}

let toastTimer = null;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

/** Нижняя панель (на iPhone — как системный «лист»). Возвращает её корневой элемент. */
export function openSheet(html) {
  closeSheet();
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grip" aria-hidden="true"></div>${html}</div>`;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close]')) closeSheet();
  });
  document.body.appendChild(backdrop);
  void backdrop.offsetWidth; // reflow, чтобы панель выехала с анимацией
  backdrop.classList.add('open');
  return backdrop.querySelector('.sheet');
}

export function closeSheet() {
  document.querySelectorAll('.sheet-backdrop').forEach((b) => b.remove());
}

/** Верхняя панель экрана с кнопкой «назад». */
export function topbar(title, right = '') {
  return `
    <header class="topbar">
      <a class="icon-btn" href="#/" aria-label="На главную">${icons.back}</a>
      <h1 class="topbar-title">${esc(title)}</h1>
      <div class="topbar-right">${right}</div>
    </header>`;
}
