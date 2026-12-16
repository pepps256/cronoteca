#!/usr/bin/env python3
"""Aggiorna da solo il numero della cache in sw.js.

Il nome della cache (CACHE_NAME) diventa un'impronta dei file dell'app (quelli di APP_SHELL
e sw.js stesso): se cambia anche un solo file, cambia il nome, il browser vede un sw.js
diverso e installa il service worker nuovo, che porta agli utenti i file aggiornati.

    python3 scripts/sw_version.py          # riscrive CACHE_NAME se serve
    python3 scripts/sw_version.py --check  # esce con errore se CACHE_NAME non è aggiornato
"""
import hashlib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SW = ROOT / 'sw.js'
NAME_RE = re.compile(r"^const CACHE_NAME = '[^']*';$", re.M)


def shell_files(sw_text):
    block = re.search(r'const APP_SHELL = \[(.*?)\];', sw_text, re.S).group(1)
    paths = re.findall(r"'\./([^']*)'", block)
    return sorted(p for p in paths if p)  # './' è la stessa pagina di index.html


def expected_name(sw_text):
    h = hashlib.sha256()
    h.update(NAME_RE.sub('', sw_text).encode())
    for rel in shell_files(sw_text):
        h.update(rel.encode() + b'\0')
        h.update((ROOT / rel).read_bytes())
    return 'cronoteca-' + h.hexdigest()[:10]


def main(argv):
    text = SW.read_text(encoding='utf-8')
    if not NAME_RE.search(text):
        sys.exit("sw.js: non trovo la riga const CACHE_NAME = '…';")
    want = f"const CACHE_NAME = '{expected_name(text)}';"
    current = NAME_RE.search(text).group(0)
    if current == want:
        print('sw.js: CACHE_NAME è già aggiornato')
        return 0
    if '--check' in argv:
        print(f'sw.js: CACHE_NAME non è aggiornato, lancia python3 scripts/sw_version.py\n'
              f'  ora:     {current}\n  dovrebbe: {want}')
        return 1
    SW.write_text(NAME_RE.sub(want, text), encoding='utf-8')
    print('sw.js: ' + want)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
