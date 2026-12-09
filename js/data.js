// Загрузка словаря и предложений выбранного языка, индексы для быстрого поиска.

// Должно совпадать с WORD_RE в tools/build_data.py.
const WORD_RE = /[A-Za-zÄÖÜäöüß]+/g;

export async function loadLanguage(code) {
  const registry = await fetchJson('data/languages.json');
  const meta = registry.languages.find((l) => l.code === code) || registry.languages[0];
  const [wordsFile, sentencesFile] = await Promise.all([fetchJson(meta.words), fetchJson(meta.sentences)]);
  return new LanguageData(meta, registry.ui, wordsFile.words, sentencesFile.sentences);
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
    this.ui = ui;
    this.words = [...words].sort((a, b) => a.rank - b.rank);
    this.rankedIds = this.words.map((w) => w.id);
    this.byId = new Map(this.words.map((w) => [w.id, w]));
    this.sentences = sentences;
    this.sentenceById = new Map(sentences.map((s) => [s.id, s]));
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
