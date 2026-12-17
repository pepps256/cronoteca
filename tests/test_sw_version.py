"""Il nome della cache in sw.js segue i file dell'app (scripts/sw_version.py).

Non si controlla che sia aggiornato: su main lo riscrive la GitHub Action «Versione della cache»."""
import os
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


if __name__ == '__main__':
    unittest.main()
