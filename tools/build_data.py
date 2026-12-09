#!/usr/bin/env python3
"""Собирает data/<lang>/words.json и sentences.json из content/<lang>/.

Запуск:  python tools/build_data.py [lang ...]   (по умолчанию — все языки из content/)

Исходники:
  content/<lang>/meta.json      — название, голос озвучки, слитные предлоги, имена собственные
  content/<lang>/words.txt      — словарь по частотности (формат описан в начале файла);
                                  строка «@level A2» задаёт уровень для следующих слов

  content/<lang>/sentences.txt  — «предложение | перевод», по одному на строку

Скрипт сам находит базовую форму каждого слова в предложении (trinke → trinken)
и падает с ошибкой, если слово не найдено в словаре или его можно понять двояко.
Подсказка для неоднозначного слова: Wort{lemma}, для слитной формы: im{in+der}.
"""
import hashlib
import json
import pathlib
import re
import sys
from collections import Counter, defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
OUT = ROOT / "data"
UI_LANG = "ru"

# То же выражение использует js/data.js, чтобы сопоставлять слова текста с map.
WORD_RE = re.compile(r"[A-Za-zÄÖÜäöüß]+")
TOKEN_RE = re.compile(r"([A-Za-zÄÖÜäöüß]+)(\{([^}]*)\})?")

ARTICLES = {"n.m": "der", "n.f": "die", "n.n": "das", "n.pl": "die"}
ADJ_ENDINGS = ["e", "en", "er", "es", "em"]
POS_NAMES = {"pron", "v", "conj", "part", "art", "det", "adv", "adj", "prep", "intj", "num", "n"} | set(ARTICLES)


class BuildError(Exception):
    pass


def regular_present(inf):
    stem = inf[:-2] if inf.endswith("en") else inf[:-1]
    e = "e" if stem[-1] in "td" else ""
    du = stem + ("t" if stem[-1] in "sßzx" else e + "st")
    return {stem + "e", du, stem + e + "t", inf}


def parse_words(path, levels):
    words = []
    seen = set()
    level = levels[0]
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("@level"):
            level = line.split()[1] if len(line.split()) > 1 else ""
            if level not in levels:
                raise BuildError(f"{path.name}:{lineno}: неизвестный уровень {level!r}, есть: {', '.join(levels)}")
            continue
        parts = [p.strip() for p in line.split("|")]
        if len(parts) < 3:
            raise BuildError(f"{path.name}:{lineno}: нужно минимум 3 поля")
        lemma, pos, ru = parts[:3]
        forms_raw = parts[3] if len(parts) > 3 else ""
        display = parts[4] if len(parts) > 4 and parts[4] else None
        if pos not in POS_NAMES:
            raise BuildError(f"{path.name}:{lineno}: неизвестная часть речи {pos!r}")
        if lemma in seen:
            raise BuildError(f"{path.name}:{lineno}: повтор леммы {lemma!r}")
        seen.add(lemma)

        explicit_only = forms_raw.startswith("=")
        listed = [f.strip() for f in forms_raw.lstrip("=").split(",") if f.strip()]
        forms = set(listed)
        if not explicit_only:
            if pos == "v":
                forms |= regular_present(lemma)
            elif pos in ("adj", "det"):
                forms |= {lemma + end for end in ADJ_ENDINGS}
        forms.add(lemma)

        entry = {
            "id": lemma,
            "lemma": lemma,
            "pos": pos.split(".")[0] if pos.startswith("n") else pos,
            "rank": len(words) + 1,
            "level": level,
            "tr": {UI_LANG: ru},
        }
        if pos in ARTICLES:
            entry["article"] = ARTICLES[pos]
        if pos == "n.pl":
            entry["plural"] = True
        if display:
            entry["display"] = display
        # Формы для подсказки в уроке: у глаголов и местоимений — как есть, у существительных — мн. ч.
        if pos in ("v", "pron") or pos.startswith("n"):
            shown = [f for f in listed if f != lemma]
            if shown:
                entry["forms"] = shown
        entry["_forms"] = forms
        words.append(entry)
    return words


def build_form_index(words):
    index = defaultdict(set)
    for w in words:
        for f in w["_forms"]:
            index[f].add(w["id"])
    return index


def lemmatize(text, index, meta, ids, where):
    names = set(meta.get("names", []))
    contractions = meta.get("contractions", {})
    clean = TOKEN_RE.sub(lambda m: m.group(1), text)
    mapping = []
    pos = 0
    for m in TOKEN_RE.finditer(text):
        tok, hint = m.group(1), m.group(3)
        before = TOKEN_RE.sub(lambda x: x.group(1), text[: m.start()]).rstrip()
        initial = before == "" or before[-1] in ".!?"
        if hint is not None:
            parts = [p for p in hint.split("+") if p]
            for p in parts:
                if p not in ids:
                    raise BuildError(f"{where}: подсказка {{{hint}}} — нет леммы {p!r}")
            mapping.append(parts[0] if len(parts) == 1 else parts)
            continue
        if tok in names:
            mapping.append(None)
            continue
        low = tok.lower()
        if low in contractions or (initial and low in contractions):
            mapping.append(list(contractions[low]))
            continue
        cands = set(index.get(tok, ()))
        if initial or not cands:
            cands |= index.get(low, set())
        if not cands:
            raise BuildError(f"{where}: слово {tok!r} не найдено в словаре")
        if len(cands) > 1:
            # Совпадение с самой леммой важнее автоматической формы (heißen — глагол, а не «heiß» + en).
            exact = {c for c in cands if c in (tok, low)}
            if len(exact) == 1:
                cands = exact
        if len(cands) > 1:
            raise BuildError(f"{where}: слово {tok!r} неоднозначно: {sorted(cands)}; добавьте подсказку {tok}{{лемма}}")
        mapping.append(next(iter(cands)))
    if len(mapping) != len(WORD_RE.findall(clean)):
        raise BuildError(f"{where}: не совпало число слов")
    return clean, mapping


def parse_sentences(path, index, meta, ids, word_level, levels):
    sentences = []
    seen = {}
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.count("|") != 1:
            raise BuildError(f"{path.name}:{lineno}: нужен формат «предложение | перевод»")
        de, ru = (p.strip() for p in line.split("|"))
        if not de or not ru:
            raise BuildError(f"{path.name}:{lineno}: пустое поле")
        text, mapping = lemmatize(de, index, meta, ids, f"{path.name}:{lineno}")
        if text in seen:
            raise BuildError(f"{path.name}:{lineno}: повтор предложения (см. строку {seen[text]})")
        seen[text] = lineno
        lemmas = []
        for m in mapping:
            for l in ([m] if isinstance(m, str) else (m or [])):
                if l not in lemmas:
                    lemmas.append(l)
        sid = "s" + hashlib.sha1(text.encode("utf-8")).hexdigest()[:8]
        # Уровень предложения — самый высокий уровень его слов.
        level = max((word_level[l] for l in lemmas), key=levels.index, default=levels[0])
        sentences.append({"id": sid, "text": text, "tr": {UI_LANG: ru}, "level": level,
                          "lemmas": lemmas, "map": mapping})
    return sentences


def pick_examples(words, sentences, levels, per_word=2):
    rank = {w["id"]: w["rank"] for w in words}
    lvl = levels.index
    by_lemma = defaultdict(list)
    for s in sentences:
        for l in s["lemmas"]:
            by_lemma[l].append(s)
    for w in words:
        def score(s):
            others = [rank[l] for l in s["lemmas"] if l != w["id"]]
            # Пример не сложнее уровня самого слова.
            return (lvl(s["level"]) > lvl(w["level"]), max(others, default=0), len(s["text"]))
        cands = sorted(by_lemma[w["id"]], key=score)
        w["examples"] = [s["id"] for s in cands[:per_word]]


def coverage_report(words, sentences, lesson_size=5):
    order = [w["id"] for w in words]
    lines = []
    for k in range(lesson_size, len(order) + 1, lesson_size):
        learned = set(order[:k])
        n = sum(1 for s in sentences
                if len(s["lemmas"]) >= 2 and len([l for l in s["lemmas"] if l not in learned]) == 1)
        lines.append(f"{k:>3}:{n:<4}")
    return lines


def build(lang):
    src = CONTENT / lang
    meta = json.loads((src / "meta.json").read_text(encoding="utf-8"))
    levels = meta.get("levels") or ["A1"]
    words = parse_words(src / "words.txt", levels)
    ids = {w["id"] for w in words}
    index = build_form_index(words)
    word_level = {w["id"]: w["level"] for w in words}
    sentences = parse_sentences(src / "sentences.txt", index, meta, ids, word_level, levels)

    usage = Counter(l for s in sentences for l in s["lemmas"])
    missing = [w["id"] for w in words if usage[w["id"]] == 0]
    if missing:
        raise BuildError(f"нет ни одного предложения со словами: {', '.join(missing)}")
    single = [w["id"] for w in words if usage[w["id"]] == 1]

    pick_examples(words, sentences, levels)
    for w in words:
        del w["_forms"]

    out = OUT / lang
    out.mkdir(parents=True, exist_ok=True)
    dump = lambda obj: json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    (out / "words.json").write_text(
        dump({"lang": lang, "ui": UI_LANG, "words": words}) + "\n", encoding="utf-8")
    (out / "sentences.json").write_text(
        dump({"lang": lang, "ui": UI_LANG, "sentences": sentences}) + "\n", encoding="utf-8")

    print(f"[{lang}] слов: {len(words)}, предложений: {len(sentences)}")
    for lv in levels:
        nw = sum(1 for w in words if w["level"] == lv)
        ns = sum(1 for s in sentences if s["level"] == lv)
        print(f"[{lang}]   {lv}: слов {nw}, предложений {ns}")
    if single:
        print(f"[{lang}] только одно предложение: {', '.join(single)}")
    print(f"[{lang}] доступно для чтения после N слов (N:предложений):")
    cov = coverage_report(words, sentences)
    for i in range(0, len(cov), 10):
        print("   " + " ".join(cov[i:i + 10]))
    return {"code": lang, "name": meta["name"], "tts": meta["tts"], "levels": levels,
            "words": f"data/{lang}/words.json", "sentences": f"data/{lang}/sentences.json"}


def main(argv):
    langs = argv or sorted(p.name for p in CONTENT.iterdir() if (p / "meta.json").exists())
    try:
        entries = [build(lang) for lang in langs]
    except BuildError as e:
        print(f"ОШИБКА: {e}", file=sys.stderr)
        return 1
    registry = OUT / "languages.json"
    existing = {}
    if registry.exists() and argv:
        existing = {l["code"]: l for l in json.loads(registry.read_text(encoding="utf-8"))["languages"]}
    existing.update({e["code"]: e for e in entries})
    registry.write_text(json.dumps({"ui": UI_LANG, "languages": sorted(existing.values(), key=lambda l: l["code"])},
                                   ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
