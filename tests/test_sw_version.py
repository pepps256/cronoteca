"""Il nome della cache in sw.js segue i file dell'app (scripts/sw_version.py).

Non si controlla che sia aggiornato: su main lo riscrive la GitHub Action «Versione della cache»."""
import os
import re
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))

import sw_version  # noqa: E402


class SwVersionTest(unittest.TestCase):
    def test_cambia_con_i_file(self):
        with open(os.path.join(ROOT, 'sw.js'), encoding='utf-8') as fh:
            text = fh.read()
        a = sw_version.expected_name(text)
        # cambiare il codice del service worker (non il nome) cambia l'impronta
        self.assertNotEqual(a, sw_version.expected_name(text + '\n// altro'))
        # cambiare solo il nome no: il nome non entra nell'impronta
        self.assertEqual(a, sw_version.expected_name(sw_version.NAME_RE.sub("const CACHE_NAME = 'x';", text)))
        self.assertIn('js/main.js', sw_version.shell_files(text))

    def test_il_codice_arriva_sempre_dalla_rete(self):
        # i file di codice passano prima dalla rete (isCode): se uno restasse fuori, dopo un
        # aggiornamento la pagina nuova potrebbe girare con il codice vecchio preso dalla cache
        with open(os.path.join(ROOT, 'sw.js'), encoding='utf-8') as fh:
            text = fh.read()
        m = re.search(r'const isCode = /(.+)/\.test', text)
        self.assertIsNotNone(m)
        is_code = re.compile(m.group(1).replace('\\/', '/'))
        code = [f for f in sw_version.shell_files(text) if f.endswith('.js')] + ['cloud.js', 'i18n/en.js']
        for f in code:
            self.assertTrue(is_code.search('/cronoteca/' + f.lstrip('./')), f)
        self.assertFalse(is_code.search('/cronoteca/icons/icon.svg'))


if __name__ == '__main__':
    unittest.main()
