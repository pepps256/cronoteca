"""Prove degli script di controllo (non serve la rete).

python3 -m unittest discover -s tests -p "test_*.py"
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
os.environ.pop('GITHUB_ACTIONS', None)

import check_facts  # noqa: E402
import check_wiki_links  # noqa: E402

GOOD = {'id': 'f-1', 'era': 'medioevo', 'year': '1200', 'title': 'Titolo', 'text': 'Testo.',
        'themes': ['arte'], 'wiki': 'Voce'}


def run(module, facts, *extra, raw=None):
    """Lancia lo script su un facts.json temporaneo; restituisce (codice di uscita, testo stampato)."""
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, 'facts.json')
        with open(path, 'w', encoding='utf-8') as fh:
            fh.write(raw if raw is not None else json.dumps(facts, ensure_ascii=False, indent=0))
        out = io.StringIO()
        if module is check_facts:
            module.errors = module.warnings = 0
        with contextlib.redirect_stdout(out):
            code = module.main([path, *extra])
        return code, out.getvalue()


def fact(**changes):
    f = dict(GOOD)
    for k, v in changes.items():
        if v is None:
            f.pop(k, None)
        else:
            f[k] = v
    return f


class CheckFactsTest(unittest.TestCase):
    def test_il_file_vero_e_valido(self):
        self.check_facts_module_reset()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = check_facts.main([os.path.join(ROOT, 'facts.json')])
        self.assertEqual(code, 0, out.getvalue())
        self.assertIn('0 errori, 0 avvisi', out.getvalue())

    def check_facts_module_reset(self):
        check_facts.errors = check_facts.warnings = 0

    def test_giorno_dell_anniversario(self):
        code, out = run(check_facts, [fact(day='07-14')])
        self.assertEqual(code, 0, out)
        for bad in ('7-14', '13-01', '02-30', 714):
            code, out = run(check_facts, [fact(day=bad)])
            self.assertEqual(code, 1, bad)
            self.assertIn('"day" deve essere una data valida', out)
        # niente giorno per un secolo o un intervallo
        code, out = run(check_facts, [fact(year='XIII sec.', day='07-14')])
        self.assertIn('solo con un anno preciso', out)
        # se il testo nomina il giorno di quell'anno, deve coincidere
        code, out = run(check_facts, [fact(text='Accadde il 14 luglio 1200.', day='07-15')])
        self.assertEqual(code, 1)
        self.assertIn('il testo dice «14 luglio 1200»', out)
        code, out = run(check_facts, [fact(text='Accadde il 1° luglio 1200.', day='07-01')])
        self.assertEqual(code, 0, out)

    def test_scheda_corretta(self):
        code, out = run(check_facts, [GOOD])
        self.assertEqual(code, 0, out)

    def test_luogo(self):
        code, out = run(check_facts, [fact(place={'name': 'Roma', 'lat': 41.89, 'lon': 12.49})])
        self.assertEqual(code, 0, out)

    def test_errori(self):
        casi = {
            'JSON non valido': (None, '[{"id": "f-1",}]'),
            'epoca sconosciuta': ([fact(era='antica')], None),
            'id duplicato': ([GOOD, fact(title='Altro')], None),
            'id non valido': ([fact(id='x-1')], None),
            'tema sconosciuto': ([fact(themes=['sport'])], None),
            'campo sconosciuto': ([fact(tema=['arte'])], None),
            'manca il campo "text"': ([fact(text='')], None),
            'deve essere un elenco': ([fact(themes='arte')], None),
            '"place" deve essere': ([fact(place={'name': 'Roma'})], None),
            'fuori scala': ([fact(place={'name': 'Roma', 'lat': 141.9, 'lon': 12.5})], None),
        }
        for attesa, (facts, raw) in casi.items():
            with self.subTest(attesa):
                code, out = run(check_facts, facts, raw=raw)
                self.assertEqual(code, 1, out)
                self.assertIn(attesa, out)

    def test_avvisi_non_bloccano(self):
        casi = {
            'non sembra appartenere': [fact(year='1990')],
            'nessun tema': [fact(themes=None)],
            'nessuna voce di Wikipedia': [fact(wiki=None)],
            'titolo uguale': [GOOD, fact(id='f-2')],
        }
        for attesa, facts in casi.items():
            with self.subTest(attesa):
                code, out = run(check_facts, facts)
                self.assertEqual(code, 0, out)
                self.assertIn(attesa, out)

    def test_id_tolto_rispetto_alla_base(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = os.path.join(tmp, 'base.json')
            with open(base, 'w', encoding='utf-8') as fh:
                json.dump([GOOD, fact(id='f-2', title='Due')], fh)
            code, out = run(check_facts, [GOOD], '--base', base)
        self.assertEqual(code, 0, out)
        self.assertIn('f-2 è stato tolto', out)

    def test_anni(self):
        self.assertEqual(check_facts.year_span('XIV-XVI sec.'), (1301, 1600))
        self.assertEqual(check_facts.year_span('I sec. d.C.'), (1, 100))
        self.assertEqual(check_facts.year_span('73-71 a.C.'), (-73, -71))
        self.assertEqual(check_facts.year_span('III millennio a.C.'), (-3000, -2001))
        self.assertIsNone(check_facts.year_span('Medioevo'))


def fake_api(missing=(), disambiguation=(), redirects=None, down=False):
    """Una finta API di Wikipedia per check_wiki_links."""
    redirects = redirects or {}

    def api_get(params):
        if down:
            raise check_wiki_links.Unreachable('rete assente')
        if params.get('list') == 'search':
            return {'query': {'search': [{'title': params['srsearch'] + ' (corretto)'}]}}
        titles = params['titles'].split('|')
        pages = []
        for t in titles:
            final = redirects.get(t, t)
            page = {'title': final}
            if final in missing:
                page['missing'] = True
            if final in disambiguation:
                page['pageprops'] = {'disambiguation': ''}
            pages.append(page)
        return {'query': {
            'redirects': [{'from': a, 'to': b} for a, b in redirects.items() if a in titles],
            'pages': pages,
        }}
    return api_get


class CheckWikiLinksTest(unittest.TestCase):
    facts = [fact(id='f-1', wiki='Esiste'), fact(id='f-2', title='Due', wiki='Non esiste'),
             fact(id='f-3', title='Tre', wiki='Ambigua'), fact(id='f-4', title='Quattro', wiki='Vecchio nome')]

    def run_with(self, **kw):
        with mock.patch.object(check_wiki_links, 'api_get', fake_api(**kw)), \
             mock.patch.object(check_wiki_links.time, 'sleep'):
            return run(check_wiki_links, self.facts)

    def test_voci_inesistenti_e_disambiguazioni(self):
        code, out = self.run_with(missing={'Non esiste'}, disambiguation={'Ambigua'},
                                  redirects={'Vecchio nome': 'Nome nuovo'})
        self.assertEqual(code, 1, out)
        self.assertIn('f-2: la voce «Non esiste» non esiste', out)
        self.assertIn('forse: «Non esiste (corretto)»', out)
        self.assertIn('f-3: «Ambigua» è una pagina di disambiguazione', out)
        self.assertNotIn('f-4', out)  # un rinvio va bene
        self.assertNotIn('f-1', out)

    def test_solo_disambiguazioni_non_bloccano(self):
        code, out = self.run_with(disambiguation={'Ambigua'})
        self.assertEqual(code, 0, out)

    def test_wikipedia_irraggiungibile_non_blocca(self):
        code, out = self.run_with(down=True)
        self.assertEqual(code, 0, out)
        self.assertIn('controllo saltato', out)


class ApiGetTest(unittest.TestCase):
    """Le risposte «troppe richieste» si riprovano, aspettando quanto chiede Wikipedia."""

    def http_error(self, code, retry=None):
        import email.message
        import urllib.error
        headers = email.message.Message()
        if retry is not None:
            headers['Retry-After'] = retry
        return urllib.error.HTTPError(check_wiki_links.API, code, 'errore', headers, None)

    def test_429_si_riprova(self):
        import io
        ok = mock.MagicMock()
        ok.__enter__.return_value = io.BytesIO(b'{"query": {}}')
        calls = [self.http_error(429, '5'), self.http_error(429), ok]

        def urlopen(req, timeout):
            r = calls.pop(0)
            if isinstance(r, Exception):
                raise r
            return r
        with mock.patch.object(check_wiki_links.urllib.request, 'urlopen', urlopen), \
             mock.patch.object(check_wiki_links.time, 'sleep') as sleep:
            self.assertEqual(check_wiki_links.api_get({'action': 'query'}), {'query': {}})
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [5, 2])

    def test_altri_errori_http_non_si_riprovano(self):
        def urlopen(req, timeout):
            raise self.http_error(404)
        with mock.patch.object(check_wiki_links.urllib.request, 'urlopen', urlopen), \
             mock.patch.object(check_wiki_links.time, 'sleep') as sleep:
            with self.assertRaises(check_wiki_links.Unreachable):
                check_wiki_links.api_get({'action': 'query'})
        sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main()
