#!/usr/bin/env python3
"""Verifica che le voci di Wikipedia indicate nel campo "wiki" di facts.json esistano.

Uso: python3 scripts/check_wiki_links.py [facts.json]

Chiede a it.wikipedia.org, 50 titoli per volta, se ogni voce esiste.
- Voce inesistente: errore. Per aiutare a correggerla, cerca su Wikipedia il titolo
  e propone il primo risultato.
- Pagina di disambiguazione: avviso (il link porta a un elenco di significati).
- Rinvio (redirect) a un'altra voce: va bene, il link ci arriva comunque.
Se Wikipedia non risponde, lo dice e non fa fallire il controllo: un problema di
rete non è un errore di facts.json.

Su GitHub Actions errori e avvisi compaiono anche come annotazioni sul file, e alla
fine c'è un riepilogo con tutte le voci da correggere.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = 'https://it.wikipedia.org/w/api.php'
USER_AGENT = 'CronotecaLinkCheck/1.0 (controllo automatico dei link di facts.json)'
BATCH = 50
ATTEMPTS = 7     # attese di 1, 2, 4, 8, 16, 32 secondi: circa un minuto in tutto
MAX_WAIT = 60
IN_ACTIONS = os.environ.get('GITHUB_ACTIONS') == 'true'


class Unreachable(Exception):
    pass


def api_get(params):
    params = dict(params, format='json', formatversion='2')
    url = API + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    last = None
    for attempt in range(ATTEMPTS):
        wait = 2 ** attempt
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return json.load(res)
        except urllib.error.HTTPError as e:
            last = e
            # troppe richieste o servizio occupato (capita spesso dai server condivisi di
            # GitHub): si aspetta quanto chiede Wikipedia, o sempre di più, e si riprova
            if e.code not in (429, 503):
                break
            wait = max(wait, retry_after(e.headers.get('Retry-After')))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
        if attempt < ATTEMPTS - 1:
            time.sleep(min(wait, MAX_WAIT))
    raise Unreachable(str(last))


def retry_after(value):
    """Secondi indicati dall'intestazione Retry-After (0 se manca o non è un numero)."""
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


def check_titles(titles):
    """Restituisce {titolo: 'ok' | 'missing' | 'disambiguation' | 'invalid'}."""
    result = {}
    for i in range(0, len(titles), BATCH):
        chunk = titles[i:i + BATCH]
        data = api_get({
            'action': 'query', 'titles': '|'.join(chunk), 'redirects': '1',
            'prop': 'pageprops', 'ppprop': 'disambiguation',
        })
        q = data.get('query', {})
        # titolo chiesto -> titolo finale, seguendo normalizzazione e rinvii
        final = {t: t for t in chunk}
        for step in ('normalized', 'redirects'):
            mapping = {m['from']: m['to'] for m in q.get(step, [])}
            for t in chunk:
                if final[t] in mapping:
                    final[t] = mapping[final[t]]
        pages = {p['title']: p for p in q.get('pages', [])}
        for t in chunk:
            p = pages.get(final[t])
            if p is None or p.get('invalid'):
                result[t] = 'invalid'
            elif p.get('missing'):
                result[t] = 'missing'
            elif 'disambiguation' in p.get('pageprops', {}):
                result[t] = 'disambiguation'
            else:
                result[t] = 'ok'
        time.sleep(0.2)
    return result


def suggest(title):
    try:
        data = api_get({'action': 'query', 'list': 'search', 'srsearch': title,
                        'srlimit': '1', 'srnamespace': '0'})
        hits = data.get('query', {}).get('search', [])
        return hits[0]['title'] if hits else None
    except Unreachable:
        return None


def annotate(kind, msg, line, path):
    print(f"{'ERRORE' if kind == 'error' else 'avviso'} riga {line}: {msg}")
    if IN_ACTIONS:
        print(f'::{kind} file={path},line={line}::{msg}')


def main(argv):
    path = argv[0] if argv else 'facts.json'
    with open(path, encoding='utf-8') as fh:
        raw = fh.read()
    facts = json.loads(raw)
    line_of = {}
    for n, text in enumerate(raw.splitlines(), 1):
        m = re.search(r'"id"\s*:\s*"([^"]*)"', text)
        if m:
            line_of.setdefault(m.group(1), n)

    by_title = {}
    for f in facts:
        if isinstance(f, dict) and isinstance(f.get('wiki'), str) and f['wiki'].strip():
            by_title.setdefault(f['wiki'].strip(), []).append(f['id'])
    titles = sorted(by_title)
    print(f'Controllo {len(titles)} voci di Wikipedia per {sum(map(len, by_title.values()))} curiosità…')

    try:
        status = check_titles(titles)
    except Unreachable as e:
        print(f'Wikipedia non raggiungibile ({e}): controllo saltato.')
        if IN_ACTIONS:
            print('::warning::Wikipedia non raggiungibile: controllo dei link saltato')
        return 0

    problems = []
    for t in titles:
        st = status.get(t)
        if st == 'ok':
            continue
        hint = suggest(t)
        for fid in by_title[t]:
            if st == 'disambiguation':
                msg = f'{fid}: «{t}» è una pagina di disambiguazione'
            else:
                msg = f'{fid}: la voce «{t}» non esiste su it.wikipedia'
            if hint and hint != t:
                msg += f' (forse: «{hint}»)'
            annotate('warning' if st == 'disambiguation' else 'error', msg, line_of.get(fid), path)
            problems.append((st, msg))

    errors = sum(1 for st, _ in problems if st != 'disambiguation')
    warnings = len(problems) - errors
    print(f'\n{len(titles)} voci controllate: {errors} inesistenti, {warnings} disambiguazioni.')
    if IN_ACTIONS and problems:
        # le annotazioni singole sono limitate a poche per passo: qui c'è l'elenco completo
        summary = ' | '.join(msg for _, msg in problems)
        print(f'::{"error" if errors else "warning"} title=Riepilogo voci da controllare::{summary}')
        step_summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if step_summary:
            with open(step_summary, 'a', encoding='utf-8') as fh:
                fh.write('## Link a Wikipedia da controllare\n\n')
                fh.writelines(f'- {msg}\n' for _, msg in problems)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
