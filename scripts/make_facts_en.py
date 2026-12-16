#!/usr/bin/env python3
"""Crea facts.en.json, le curiosità in inglese, da facts.json e dalle traduzioni in i18n/.

    python3 scripts/make_facts_en.py          # riscrive facts.en.json
    python3 scripts/make_facts_en.py --check  # controlla soltanto (per la GitHub Action)

Da dove viene ogni campo:
  - title e text: i18n/facts-en.json, un oggetto {id: {"title": …, "text": …}}. Quando una
    curiosità di facts.json cambia, va aggiornata anche qui; una curiosità senza traduzione
    resta in italiano e --check lo segnala.
  - year: convertito da sé ("XVI sec." → "16th century", "44 a.C." → "44 BC", "1500 circa" → "c. 1500");
    i nomi come "Medioevo" stanno in NAMED_YEARS qui sotto.
  - place.name: i18n/places-en.json (solo i nomi che in inglese cambiano).
  - wiki: i18n/wiki-en.json, il titolo della voce di Wikipedia in inglese (dai collegamenti tra lingue).
  - il resto (id, era, themes, day, coordinate) è lo stesso di facts.json.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N = ROOT / 'i18n'

NAMED_YEARS = {
    'Medioevo': 'Middle Ages',
    'Seconda guerra mondiale': 'World War II',
    'Prima guerra mondiale': 'World War I',
    'Guerra Fredda': 'Cold War',
    'Antico Egitto': 'Ancient Egypt',
    'Età repubblicana': 'Roman Republic',
}
ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100, 'M': 1000}


def roman_to_int(s):
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN[ch]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total


def ordinal(n):
    if 11 <= n % 100 <= 13:
        return f'{n}th'
    return f'{n}' + {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')


def year_en(year):
    """L'anno scritto all'inglese, con lo stesso significato (lo verificano i test)."""
    y = str(year).strip()
    if y in NAMED_YEARS:
        return NAMED_YEARS[y]
    bc = bool(re.search(r'a\.\s?C\.', y))
    ad = bool(re.search(r'd\.\s?C\.', y))
    circa = 'circa' in y
    late = y.startswith('Fine ')
    core = re.sub(r'\s*\b[ad]\.\s?C\.|\bcirca\b|^Fine\s+', ' ', y).strip()
    m = re.fullmatch(r'([IVXLC]+)(?:\s*-\s*([IVXLC]+))?\s+(sec\.|millennio)', core)
    if m:
        nums = [ordinal(roman_to_int(r)) for r in m.groups()[:2] if r]
        unit = 'century' if m.group(3) == 'sec.' else 'millennium'
        out = '–'.join(nums) + ' ' + unit
        if late:
            out = 'late ' + out
        if bc:
            out += ' BC'
        elif ad:
            out += ' AD'
        return out[0].upper() + out[1:] if late else out
    if re.fullmatch(r'\d{1,4}(\s*[-–]\s*\d{1,4})?|\d{1,4} e \d{1,4}', core):
        out = core.replace(' e ', ' and ').replace(' - ', '–')
        out = re.sub(r'(\d)-(\d)', r'\1–\2', out)
        if bc:
            out += ' BC'
        elif ad:
            out += ' AD'
        return ('c. ' + out) if circa else out
    raise ValueError(f'anno non riconosciuto: {year!r}')


def build():
    facts = json.loads((ROOT / 'facts.json').read_text(encoding='utf-8'))
    texts = json.loads((I18N / 'facts-en.json').read_text(encoding='utf-8'))
    places = json.loads((I18N / 'places-en.json').read_text(encoding='utf-8'))
    wiki = json.loads((I18N / 'wiki-en.json').read_text(encoding='utf-8'))
    out, missing = [], []
    for f in facts:
        g = dict(f)
        t = texts.get(f['id'])
        if t and t.get('title') and t.get('text'):
            g['title'], g['text'] = t['title'], t['text']
        else:
            missing.append(f['id'])
        g['year'] = year_en(f['year'])
        if f.get('place'):
            g['place'] = dict(f['place'], name=places.get(f['place']['name'], f['place']['name']))
        if f.get('wiki') and wiki.get(f['wiki']):
            g['wiki'] = wiki[f['wiki']]
        out.append(g)
    return out, missing


def dump(facts):
    # come facts.json: una curiosità per riga
    return '[\n' + ',\n'.join(json.dumps(f, ensure_ascii=False) for f in facts) + '\n]\n'


def main():
    check = '--check' in sys.argv
    facts, missing = build()
    text = dump(facts)
    target = ROOT / 'facts.en.json'
    if missing:
        print(f'{len(missing)} curiosità senza traduzione in i18n/facts-en.json: {", ".join(missing[:20])}'
              + (' …' if len(missing) > 20 else ''))
    if check:
        current = target.read_text(encoding='utf-8') if target.exists() else ''
        if current != text:
            print('facts.en.json non è aggiornato: esegui python3 scripts/make_facts_en.py')
            return 1
        return 1 if missing else 0
    target.write_text(text, encoding='utf-8')
    print(f'facts.en.json: {len(facts)} curiosità')
    return 0


if __name__ == '__main__':
    sys.exit(main())
