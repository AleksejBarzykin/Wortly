// Загрузка словаря и предложений выбранного языка, индексы для быстрого поиска.

// Должно совпадать с WORD_RE в tools/build_data.py. Апостроф внутри слова — часть слова (don't).
const WORD_RE = /[A-Za-zÄÖÜäöüß]+(?:'[A-Za-z]+)*/g;

let registryPromise = null;

/** Список языков из data/languages.json: [{ code, name, … }]. */
export async function languageList() {
  if (!registryPromise) registryPromise = fetchJson('data/languages.json').catch((err) => { registryPromise = null; throw err; });
  return registryPromise;
}

const loaded = new Map();

export async function loadLanguage(code) {
  const registry = await languageList();
  const meta = registry.languages.find((l) => l.code === code) || registry.languages[0];
  if (loaded.has(meta.code)) return loaded.get(meta.code);
  const [wordsFile, sentencesFile] = await Promise.all([fetchJson(meta.words), fetchJson(meta.sentences)]);
  const data = new LanguageData(meta, registry.ui, wordsFile.words, sentencesFile.sentences);
  data.languages = registry.languages.map((l) => ({ code: l.code, name: l.name }));
  loaded.set(meta.code, data);
  return data;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

export class LanguageData {
  constructor(meta, ui, words, sentences) {
    this.code = meta.code;
    this.name = meta.name;
    this.tts = meta.tts;
    /** Голоса озвучки по порядку предпочтения: en-US, если нет — en-GB. */
    this.voices = meta.voices && meta.voices.length ? meta.voices : [meta.tts];
    /** Есть ли у существительных артикли-роды (der/die/das). Без поля — как раньше, есть. */
    this.hasArticles = meta.articles !== false;
    /** «по-немецки», «по-английски». */
    this.inName = meta.inName || `на языке «${meta.name}»`;
    this.dialoguesUrl = meta.dialogues || null;
    this.storiesUrl = meta.stories || null;
    this.ui = ui;
    this.levels = meta.levels && meta.levels.length ? meta.levels : ['A1'];
    // Все слова и предложения языка. Для старых данных без поля level считаем их первым уровнем.
    this.allWords = [...words].sort((a, b) => a.rank - b.rank);
    for (const w of this.allWords) if (!w.level) w.level = this.levels[0];
    for (const s of sentences) if (!s.level) s.level = this.levels[0];
    this.allSentences = sentences;
    this.byId = new Map(this.allWords.map((w) => [w.id, w]));
    this.sentenceById = new Map(sentences.map((s) => [s.id, s]));
    this.applyLevel(this.levels[0]);
  }

  /** Диалоги-сценки грузим только при открытии раздела. */
  async dialogues() {
    if (!this.dialoguesUrl) return [];
    if (!this._dialogues) this._dialogues = fetchJson(this.dialoguesUrl).then((f) => f.dialogues);
    try {
      return await this._dialogues;
    } catch (err) {
      this._dialogues = null;
      throw err;
    }
  }

  /** Мини-рассказы тоже грузим только при открытии раздела. */
  async stories() {
    if (!this.storiesUrl) return [];
    if (!this._stories) this._stories = fetchJson(this.storiesUrl).then((f) => f.stories);
    try {
      return await this._stories;
    } catch (err) {
      this._stories = null;
      throw err;
    }
  }

  levelIndex(level) {
    const i = this.levels.indexOf(level);
    return i < 0 ? 0 : i;
  }

  /**
   * Открытые уровни: words, rankedIds и sentences содержат только их.
   * Поэтому урок, чтение и пазл сами берут материал только из открытых уровней.
   */
  applyLevel(openLevel) {
    const max = this.levelIndex(openLevel);
    this.openLevel = this.levels[max];
    this.words = this.allWords.filter((w) => this.levelIndex(w.level) <= max);
    this.rankedIds = this.words.map((w) => w.id);
    this.sentences = this.allSentences.filter((s) => this.levelIndex(s.level) <= max);
  }

  /** Слова одного уровня. */
  levelWords(level) {
    return this.allWords.filter((w) => w.level === level);
  }

  word(id) {
    return this.byId.get(id);
  }

  tr(obj) {
    return obj.tr[this.ui] || '';
  }

  /** «der Hund», «ein / eine», «sein». */
  label(w) {
    if (w.display) return w.display;
    return w.article ? `${w.article} ${w.lemma}` : w.lemma;
  }

  /** То, что произносим: слово с артиклем. Для «der / die / das» — все три. */
  spoken(w) {
    return this.label(w).replace(/\s*\/\s*/g, ', ');
  }

  examples(w) {
    return (w.examples || []).map((id) => this.sentenceById.get(id)).filter(Boolean);
  }

  /** Разбивает предложение на слова и промежутки; у слова — его леммы из map. */
  tokens(sentence) {
    const out = [];
    let last = 0;
    let i = 0;
    for (const m of sentence.text.matchAll(WORD_RE)) {
      if (m.index > last) out.push({ text: sentence.text.slice(last, m.index) });
      const entry = sentence.map[i++];
      const lemmas = entry == null ? [] : Array.isArray(entry) ? entry : [entry];
      out.push({ text: m[0], lemmas, isWord: true });
      last = m.index + m[0].length;
    }
    if (last < sentence.text.length) out.push({ text: sentence.text.slice(last) });
    return out;
  }

  /** Предложения (от двух слов), где неизучено ровно одно слово. Сначала те, чьё новое слово ближе по очереди. */
  readable(learned) {
    const list = [];
    for (const s of this.sentences) {
      if (s.lemmas.length < 2) continue; // «Danke!» — читать нечего
      const unknown = s.lemmas.filter((l) => !learned.has(l));
      if (unknown.length === 1) list.push({ sentence: s, newId: unknown[0] });
    }
    const rank = (id) => this.byId.get(id)?.rank ?? Infinity;
    list.sort((a, b) => rank(a.newId) - rank(b.newId) || a.sentence.text.length - b.sentence.text.length);
    return list;
  }

  /**
   * Сколько ещё слов (в порядке уроков) нужно выучить, чтобы появилось
   * хотя бы одно предложение с ровно одним новым словом. null — таких не будет.
   */
  wordsUntilReadable(learned) {
    const queue = this.rankedIds.filter((id) => !learned.has(id));
    const pos = new Map(queue.map((id, i) => [id, i]));
    let best = null;
    for (const s of this.sentences) {
      if (s.lemmas.length < 2) continue;
      const unknown = s.lemmas.filter((l) => !learned.has(l)).map((l) => pos.get(l));
      if (unknown.length < 2) continue;
      unknown.sort((a, b) => a - b);
      const need = unknown[unknown.length - 2] + 1;
      if (best === null || need < best) best = need;
    }
    return best;
  }
}
