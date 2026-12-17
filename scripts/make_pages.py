#!/usr/bin/env python3
"""Genera una pagina per ogni curiosità di facts.json, l'archivio e la sitemap.

    python3 scripts/make_pages.py           scrive c/<id>/index.html, c/index.html e sitemap.xml
    python3 scripts/make_pages.py --check   controlla soltanto che siano aggiornati (per la CI)

Le pagine sono HTML semplice, leggibile senza JavaScript: servono a Google (ogni curiosità
diventa un risultato di ricerca) e ai link condivisi (anteprima con l'immagine della scheda).
Le immagini c/<id>/og.jpg si fanno a parte con `node scripts/make_page_images.js`, che rifà
solo quelle delle curiosità cambiate (lo capisce dal meta cronoteca:hash delle pagine).

L'indirizzo del sito è quello del link canonical di index.html.
"""
import datetime
import hashlib
import json
import math
import os
import re
import sys
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
from check_facts import year_span  # noqa: E402

# tenere allineati con ERA_COLORS, ERA_LABELS e THEME_LABELS in js/core.js (una prova lo verifica)
ERA_COLORS = {'antichita': '#E08A4E', 'medioevo': '#8FB37A', 'rinascimento': '#E3B64C',
              'moderna': '#7FA3D9', 'contemporanea': '#E2716A'}
ERA_LABELS = {'antichita': 'Antichità', 'medioevo': 'Medioevo', 'rinascimento': 'Rinascimento',
              'moderna': 'Età moderna', 'contemporanea': 'Età contemporanea'}
THEME_LABELS = {'scienza': 'Scienza e medicina', 'tecnologia': 'Invenzioni e tecnica', 'arte': 'Arte e cultura',
                'cibo': 'Cibo e bevande', 'guerre': 'Guerre e battaglie', 'politica': 'Politica e potere',
                'religione': 'Religione', 'esplorazioni': 'Viaggi ed esplorazioni', 'economia': 'Economia e commercio',
                'vita': 'Vita quotidiana', 'miti': 'Miti e leggende'}
ERA_MID_YEAR = {'antichita': -500, 'medioevo': 1000, 'rinascimento': 1500, 'moderna': 1700, 'contemporanea': 1950}
NAMED_YEARS = {'antico egitto': -2000, 'età repubblicana': -250, 'medioevo': 1000,
               'seconda guerra mondiale': 1942, 'prima guerra mondiale': 1916, 'guerra fredda': 1965}
MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
          'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
IMG_W, IMG_H = 800, 420


def site_url():
    with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as fh:
        m = re.search(r'<link rel="canonical" href="([^"]+)"', fh.read())
    if not m:
        sys.exit('index.html: manca <link rel="canonical">')
    return m.group(1).rstrip('/') + '/'


def fact_year(f):
    """Come factYear in js/core.js: l'anno usato per mettere in fila le curiosità."""
    span = year_span(str(f.get('year', '')))
    if span:
        y = math.floor((span[0] + span[1]) / 2 + 0.5)  # come Math.round in JavaScript
    else:
        y = NAMED_YEARS.get(str(f.get('year', '')).lower().strip(), ERA_MID_YEAR.get(f['era'], 1500))
    return 1 if y == 0 else y


def fact_hash(f):
    return hashlib.sha1(json.dumps(f, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def wiki_url(title):
    return ('https://it.wikipedia.org/w/index.php?search=' + quote(title, safe='') +
            '&title=Speciale%3ARicerca&go=Vai')


def day_label(day):
    m, d = (int(x) for x in day.split('-'))
    return f'{d} {MONTHS[m - 1]}'


def describe(text, limit=155):
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(' ', 1)[0].rstrip(',;:')
    return cut + '…'


def e(s):
    """Testo sicuro dentro HTML e attributi tra virgolette doppie (gli apostrofi restano leggibili)."""
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def page_html(f, base, prev, nxt):
    url = f'{base}c/{f["id"]}/'
    title, year = f['title'], str(f['year'])
    when = ' · '.join(x for x in [ERA_LABELS[f['era']], year,
                                  day_label(f['day']) if f.get('day') else '',
                                  f['place']['name'] if f.get('place') else ''] if x)
    themes = ', '.join(THEME_LABELS[t] for t in f.get('themes', []))
    desc = describe(f['text'])
    ld = {
        '@context': 'https://schema.org', '@type': 'Article', 'headline': title,
        'description': desc, 'inLanguage': 'it', 'image': url + 'og.jpg', 'url': url,
        'isPartOf': {'@type': 'WebSite', 'name': 'Cronoteca', 'url': base},
    }
    if f.get('place'):
        ld['contentLocation'] = {'@type': 'Place', 'name': f['place']['name'],
                                 'geo': {'@type': 'GeoCoordinates', 'latitude': f['place']['lat'],
                                         'longitude': f['place']['lon']}}
    ld_json = json.dumps(ld, ensure_ascii=False).replace('</', '<\\/')

    def hop(g, label, cls):
        if not g:
            return ''
        return (f'<a class="hop {cls}" href="../{e(g["id"])}/"><span class="hop-k">{label} · {e(str(g["year"]))}</span>'
                f'<span class="hop-t">{e(g["title"])}</span></a>')

    source = (f'<p class="src">Fonte: <a href="{e(wiki_url(f["wiki"]))}" rel="noopener">Wikipedia · {e(f["wiki"])}</a></p>'
              if f.get('wiki') else '')
    return f'''<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)} ({e(year)}) — Cronoteca</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{e(url)}">
<meta name="cronoteca:hash" content="{fact_hash(f)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Cronoteca">
<meta property="og:locale" content="it_IT">
<meta property="og:url" content="{e(url)}">
<meta property="og:title" content="{e(title)} ({e(year)})">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{e(url)}og.jpg">
<meta property="og:image:width" content="{IMG_W}">
<meta property="og:image:height" content="{IMG_H}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#14111A">
<link rel="icon" href="../../icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../page.css">
<script type="application/ld+json">{ld_json}</script>
</head>
<body style="--c:{ERA_COLORS[f['era']]}">
<main class="page">
  <a class="brand" href="../../">Cronoteca</a>
  <article>
    <img class="pic" src="og.jpg" width="{IMG_W}" height="{IMG_H}" alt="">
    <p class="when">{e(when)}</p>
    <h1>{e(title)}</h1>
    <p class="text">{e(f['text'])}</p>
    {f'<p class="themes">Temi: {e(themes)}</p>' if themes else ''}
    {source}
    <a class="go" href="../../?scheda={e(f['id'])}">Apri la scheda nell'app</a>
  </article>
  <nav class="more" aria-label="Altre curiosità">
    {hop(prev, 'Prima', 'prev')}
    {hop(nxt, 'Dopo', 'next')}
    <a class="all" href="../">Tutte le curiosità</a>
  </nav>
</main>
</body>
</html>
'''


def archive_html(facts, base):
    url = base + 'c/'
    parts = []
    for era, label in ERA_LABELS.items():
        rows = [f for f in facts if f['era'] == era]
        if not rows:
            continue
        items = '\n'.join(f'      <li><a href="{e(f["id"])}/"><span class="y">{e(str(f["year"]))}</span> {e(f["title"])}</a></li>'
                          for f in rows)
        parts.append(f'  <section style="--c:{ERA_COLORS[era]}">\n    <h2>{label}</h2>\n    <ul>\n{items}\n    </ul>\n  </section>')
    sections = '\n'.join(parts)
    desc = f'Tutte le {len(facts)} curiosità storiche illustrate di Cronoteca, dall\'antichità a oggi.'
    return f'''<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tutte le curiosità — Cronoteca</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{e(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Cronoteca">
<meta property="og:url" content="{e(url)}">
<meta property="og:title" content="Tutte le curiosità — Cronoteca">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{e(base)}icons/og-image.png">
<meta name="theme-color" content="#14111A">
<link rel="icon" href="../icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="page.css">
</head>
<body>
<main class="page archive">
  <a class="brand" href="../">Cronoteca</a>
  <h1>Tutte le curiosità</h1>
  <p class="intro">{e(desc)} <a href="../">Apri l'app</a> per scorrerle una alla volta e viaggiare nel tempo.</p>
{sections}
</main>
</body>
</html>
'''


def sitemap_xml(urls):
    body = '\n'.join(f'  <url>\n    <loc>{e(u)}</loc>\n    <lastmod>{d}</lastmod>\n  </url>' for u, d in urls)
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<!-- Generato da scripts/make_pages.py: l'app, l'archivio e una pagina per curiosità. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
{body}
</urlset>
'''


def read(path):
    try:
        with open(path, encoding='utf-8') as fh:
            return fh.read()
    except OSError:
        return None


def build(facts, base, today):
    """Restituisce {percorso relativo: contenuto} di tutti i file generati."""
    local = [f for f in facts if re.fullmatch(r'f-\d+', f.get('id', ''))]
    ordered = sorted(local, key=lambda f: (fact_year(f), int(f['id'][2:])))
    old_map = read(os.path.join(ROOT, 'sitemap.xml')) or ''
    old_dates = dict(re.findall(r'<loc>([^<]+)</loc>\s*<lastmod>([^<]+)</lastmod>', old_map))
    out, urls = {}, []

    def add(rel, content, url):
        out[rel] = content
        # la data cambia solo se la pagina è cambiata davvero
        same = read(os.path.join(ROOT, rel)) == content
        urls.append((url, old_dates.get(url, today) if same else today))

    add('c/index.html', archive_html(ordered, base), base + 'c/')
    for i, f in enumerate(ordered):
        prev = ordered[i - 1] if i > 0 else None
        nxt = ordered[i + 1] if i + 1 < len(ordered) else None
        add(f'c/{f["id"]}/index.html', page_html(f, base, prev, nxt), f'{base}c/{f["id"]}/')
    app_date = old_dates.get(base, today)
    urls.insert(0, (base, app_date))
    out['sitemap.xml'] = sitemap_xml(urls)
    return out


def main(argv):
    check = '--check' in argv
    with open(os.path.join(ROOT, 'facts.json'), encoding='utf-8') as fh:
        facts = json.load(fh)
    files = build(facts, site_url(), datetime.date.today().isoformat())
    wanted = {rel for rel in files if rel.startswith('c/')}
    existing = set()
    for d in os.listdir(os.path.join(ROOT, 'c')) if os.path.isdir(os.path.join(ROOT, 'c')) else []:
        if os.path.isfile(os.path.join(ROOT, 'c', d, 'index.html')):
            existing.add(f'c/{d}/index.html')
    stale = sorted(existing - wanted)
    if check:
        bad = [rel for rel, content in files.items()
               if rel != 'sitemap.xml' and read(os.path.join(ROOT, rel)) != content]
        old_map = read(os.path.join(ROOT, 'sitemap.xml')) or ''
        if re.findall(r'<loc>([^<]+)</loc>', old_map) != re.findall(r'<loc>([^<]+)</loc>', files['sitemap.xml']):
            bad.append('sitemap.xml')
        missing_img = [rel for rel in wanted if rel != 'c/index.html'
                       and not os.path.isfile(os.path.join(ROOT, os.path.dirname(rel), 'og.jpg'))]
        for rel in bad + stale:
            print(f'::error file={rel}::da rigenerare: python3 scripts/make_pages.py')
        for rel in missing_img:
            print(f'::error file={rel}::manca l\'immagine: node scripts/make_page_images.js')
        problems = len(bad) + len(stale) + len(missing_img)
        print(f'{len(files)} file controllati, {problems} da sistemare')
        return 1 if problems else 0
    changed = 0
    for rel, content in files.items():
        path = os.path.join(ROOT, rel)
        if read(path) != content:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'w', encoding='utf-8') as fh:
                fh.write(content)
            changed += 1
    for rel in stale:
        d = os.path.join(ROOT, os.path.dirname(rel))
        for name in os.listdir(d):
            os.remove(os.path.join(d, name))
        os.rmdir(d)
    print(f'{len(files)} file, {changed} aggiornati, {len(stale)} pagine tolte')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
