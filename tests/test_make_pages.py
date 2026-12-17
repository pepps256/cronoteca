import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import make_pages  # noqa: E402


def js_object(src, name):
    body = re.search(r'const ' + name + r' = \{(.*?)\};', src, re.S).group(1)
    return dict(re.findall(r"(\w+):\s*'([^']*)'", body))


class MakePages(unittest.TestCase):
    def test_pagine_aggiornate(self):
        # se fallisce: python3 scripts/make_pages.py e node scripts/make_page_images.js
        r = subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'make_pages.py'), '--check'],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_nomi_uguali_all_app(self):
        with open(os.path.join(ROOT, 'js', 'core.js'), encoding='utf-8') as fh:
            src = fh.read()
        self.assertEqual(js_object(src, 'ERA_LABELS'), make_pages.ERA_LABELS)
        self.assertEqual(js_object(src, 'ERA_COLORS'), make_pages.ERA_COLORS)
        self.assertEqual(js_object(src, 'THEME_LABELS'), make_pages.THEME_LABELS)

    def test_anni_come_nell_app(self):
        casi = {'I sec. d.C.': 51, '753 a.C.': -753, '1501-1504': 1503, 'Antico Egitto': -2000, 'V sec. a.C.': -450, 'IV sec. a.C.': -350}
        for year, atteso in casi.items():
            with self.subTest(year):
                self.assertEqual(make_pages.fact_year({'year': year, 'era': 'antichita'}), atteso)

    def test_descrizione_corta(self):
        d = make_pages.describe('parola ' * 60)
        self.assertLessEqual(len(d), 156)
        self.assertTrue(d.endswith('…'))


if __name__ == '__main__':
    unittest.main()
