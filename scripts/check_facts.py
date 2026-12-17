#!/usr/bin/env python3
"""Controlla facts.json prima che arrivi all'app.

Uso: python3 scripts/check_facts.py [facts.json] [--base vecchio-facts.json]

Errori (fanno fallire il controllo): JSON non valido, campi mancanti o vuoti,
id malformati o duplicati, epoche o temi sconosciuti, campi con nomi sbagliati.
Avvisi (non bloccano): anno che non sembra appartenere all'epoca, titoli
ripetuti, schede senza temi o senza voce di Wikipedia, id spariti rispetto
alla versione di partenza (--base).

Su GitHub Actions errori e avvisi compaiono anche come annotazioni sul file.
"""
import json
import os
import re
import sys

# Tenere allineati con ERA_LABELS e THEME_LABELS in js/core.js
ERAS = {'antichita', 'medioevo', 'rinascimento', 'moderna', 'contemporanea'}
THEMES = {'scienza', 'tecnologia', 'arte', 'cibo', 'guerre', 'politica',
          'religione', 'esplorazioni', 'economia', 'vita', 'miti'}
REQUIRED = ('id', 'era', 'year', 'title', 'text')
OPTIONAL = ('themes', 'wiki', 'day', 'place')
MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
          'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
# intervalli larghi apposta: servono a scovare gli errori grossolani, non a discutere i confini
ERA_RANGE = {
    'antichita': (-100000, 600),
    'medioevo': (400, 1550),
    'rinascimento': (1350, 1700),
    'moderna': (1550, 1920),
    'contemporanea': (1850, 2100),
}
ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100, 'M': 1000}
IN_ACTIONS = os.environ.get('GITHUB_ACTIONS') == 'true'

errors = 0
warnings = 0


def report(kind, msg, line=None, path='facts.json'):
    global errors, warnings
    if kind == 'error':
        errors += 1
    else:
        warnings += 1
    where = f'riga {line}: ' if line else ''
    print(f"{'ERRORE' if kind == 'error' else 'avviso'} {where}{msg}")
    if IN_ACTIONS:
        loc = f'file={path}' + (f',line={line}' if line else '')
        print(f'::{kind} {loc}::{msg}')


def roman_to_int(s):
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN[ch]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total


def year_span(year):
    """Intervallo di anni (min, max) ricavato dal campo year, o None se non si capisce."""
    bc = 'a.C' in year
    sign = -1 if bc else 1
    vals = []
    clean = re.sub(r'\b[ad]\.\s?C\.?', ' ', year)  # la C di a.C./d.C. non è un numero romano
    centuries = re.findall(r'\b([IVXLC]+)\b', clean)
    if centuries and ('sec' in year or 'millennio' in year):
        mult = 1000 if 'millennio' in year else 100
        for r in centuries:
            c = roman_to_int(r)
            lo, hi = (c - 1) * mult + 1, c * mult
            vals += [sign * lo, sign * hi]
    else:
        vals += [sign * int(n) for n in re.findall(r'\b\d{1,5}\b', clean)]
    if not vals:
        return None
    return min(vals), max(vals)


def main(argv):
    path = 'facts.json'
    base = None
    args = list(argv)
    if '--base' in args:
        i = args.index('--base')
        base = args[i + 1]
        del args[i:i + 2]
    if args:
        path = args[0]

    with open(path, encoding='utf-8') as fh:
        raw = fh.read()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        report('error', f'JSON non valido: {e.msg} (colonna {e.colno})', e.lineno, path)
        return 1
    if not isinstance(data, list):
        report('error', 'il file deve contenere un elenco [ ... ] di curiosità', 1, path)
        return 1

    # numero di riga di ogni id, per indicare dove sta il problema
    lines_of = {}
    for n, text in enumerate(raw.splitlines(), 1):
        m = re.search(r'"id"\s*:\s*"([^"]*)"', text)
        if m:
            lines_of.setdefault(m.group(1), []).append(n)

    ids = {}
    titles = {}
    for idx, f in enumerate(data):
        if not isinstance(f, dict):
            report('error', f'la voce n. {idx + 1} non è un oggetto {{ ... }}', None, path)
            continue
        fid = f.get('id')
        line = lines_of[fid].pop(0) if isinstance(fid, str) and lines_of.get(fid) else None
        label = fid if isinstance(fid, str) else f'voce n. {idx + 1}'

        for k in REQUIRED:
            if not isinstance(f.get(k), str) or not f.get(k).strip():
                report('error', f'{label}: manca il campo "{k}" o è vuoto', line, path)
        for k in f:
            if k not in REQUIRED and k not in OPTIONAL:
                report('error', f'{label}: campo sconosciuto "{k}" (forse un errore di battitura?)', line, path)

        if isinstance(fid, str):
            if not re.fullmatch(r'f-[1-9]\d*', fid):
                report('error', f'{label}: id non valido, deve essere del tipo f-123', line, path)
            if fid in ids:
                report('error', f'{label}: id duplicato (già usato alla riga {ids[fid]})', line, path)
            else:
                ids[fid] = line

        era = f.get('era')
        if isinstance(era, str) and era and era not in ERAS:
            report('error', f'{label}: epoca sconosciuta "{era}" (valide: {", ".join(sorted(ERAS))})', line, path)

        themes = f.get('themes')
        if themes is None:
            report('warning', f'{label}: nessun tema', line, path)
        elif not isinstance(themes, list) or not themes:
            report('error', f'{label}: "themes" deve essere un elenco non vuoto, per esempio ["arte"]', line, path)
        else:
            for t in themes:
                if t not in THEMES:
                    report('error', f'{label}: tema sconosciuto "{t}" (validi: {", ".join(sorted(THEMES))})', line, path)
            if len(set(map(str, themes))) != len(themes):
                report('error', f'{label}: tema ripetuto', line, path)

        wiki = f.get('wiki')
        if wiki is None:
            report('warning', f'{label}: nessuna voce di Wikipedia', line, path)
        elif not isinstance(wiki, str) or not wiki.strip():
            report('error', f'{label}: "wiki" deve essere il titolo di una voce', line, path)
        elif '_' in wiki or wiki.startswith('http'):
            report('warning', f'{label}: "wiki" dovrebbe essere il titolo della voce, con gli spazi, non un indirizzo', line, path)

        title = f.get('title')
        if isinstance(title, str) and title.strip():
            key = title.strip().lower()
            if key in titles:
                report('warning', f'{label}: titolo uguale a quello di {titles[key]}', line, path)
            else:
                titles[key] = label

        year = f.get('year')
        if isinstance(year, str) and era in ERA_RANGE:
            span = year_span(year)
            lo, hi = ERA_RANGE[era]
            if span and (span[1] < lo or span[0] > hi):
                report('warning', f'{label}: l\'anno "{year}" non sembra appartenere all\'epoca "{era}"', line, path)

        # giorno dell'anniversario: "MM-GG", solo per un anno preciso
        day = f.get('day')
        if day is not None:
            m = re.fullmatch(r'(\d\d)-(\d\d)', day) if isinstance(day, str) else None
            if not m or not (1 <= int(m.group(1)) <= 12) or not (1 <= int(m.group(2)) <= DAYS_IN_MONTH[int(m.group(1)) - 1]):
                report('error', f'{label}: "day" deve essere una data valida nel formato MM-GG, per esempio "07-14"', line, path)
            else:
                span = year_span(year) if isinstance(year, str) else None
                if not span or span[0] != span[1]:
                    report('error', f'{label}: "day" ha senso solo con un anno preciso, non con "{year}"', line, path)
                # se il testo nomina un giorno di quell'anno, deve essere lo stesso
                text = f.get('text') if isinstance(f.get('text'), str) else ''
                said = re.search(r'\b(1°|\d{1,2})\s+(' + '|'.join(MONTHS) + r')\s+(\d{1,4})\b', text)
                if said and span and int(said.group(3)) == span[0]:
                    d = 1 if said.group(1) == '1°' else int(said.group(1))
                    if (MONTHS.index(said.group(2)) + 1, d) != (int(m.group(1)), int(m.group(2))):
                        report('error', f'{label}: "day" è {day} ma il testo dice «{said.group(0)}»', line, path)

        # luogo: {"name": "Roma", "lat": 41.89, "lon": 12.49}, serve per la mappa
        place = f.get('place')
        if place is not None:
            ok = (isinstance(place, dict) and set(place) == {'name', 'lat', 'lon'}
                  and isinstance(place['name'], str) and place['name'].strip()
                  and all(isinstance(place[k], (int, float)) and not isinstance(place[k], bool) for k in ('lat', 'lon')))
            if not ok:
                report('error', f'{label}: "place" deve essere {{"name": "Roma", "lat": 41.89, "lon": 12.49}}', line, path)
            elif not (-90 <= place['lat'] <= 90 and -180 <= place['lon'] <= 180):
                report('error', f'{label}: coordinate di "place" fuori scala (lat da -90 a 90, lon da -180 a 180)', line, path)

    if base:
        try:
            with open(base, encoding='utf-8') as fh:
                old = json.load(fh)
            old_ids = {f.get('id') for f in old if isinstance(f, dict)}
            for gone in sorted(old_ids - set(ids), key=lambda s: (len(str(s)), str(s))):
                report('warning', f'{gone} è stato tolto: non riusare questo id per una curiosità nuova, '
                                  'chi l\'aveva salvato la ritroverebbe cambiata', None, path)
        except (OSError, ValueError):
            print('(versione di partenza non leggibile, salto il confronto)')

    nums = [int(i[2:]) for i in ids if re.fullmatch(r'f-[1-9]\d*', i)]
    print(f'\n{len(data)} curiosità, {errors} errori, {warnings} avvisi. '
          f'Prossimo id libero: f-{max(nums, default=0) + 1}')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
