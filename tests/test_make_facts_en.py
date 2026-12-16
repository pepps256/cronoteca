"""Prove di scripts/make_facts_en.py: anni in inglese e facts.en.json aggiornato."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import make_facts_en  # noqa: E402


class YearTest(unittest.TestCase):
    def test_formati(self):
        casi = {
            '1492': '1492',
            '44 a.C.': '44 BC',
            '79 d.C.': '79 AD',
            '1500 circa': 'c. 1500',
            '2560 a.C. circa': 'c. 2560 BC',
            '1914-1918': '1914–1918',
            '1274 e 1281': '1274 and 1281',
            'XVI sec.': '16th century',
            'I sec. d.C.': '1st century AD',
            'XV-XVI sec.': '15th–16th century',
            'III millennio a.C.': '3rd millennium BC',
            'XI sec.': '11th century',
            'XII sec.': '12th century',
            'XXI sec.': '21st century',
            'Fine XIII sec.': 'Late 13th century',
            'Medioevo': 'Middle Ages',
        }
        for it, en in casi.items():
            self.assertEqual(make_facts_en.year_en(it), en, it)

    def test_anno_sconosciuto(self):
        with self.assertRaises(ValueError):
            make_facts_en.year_en('un tempo lontano')


class FileTest(unittest.TestCase):
    def test_aggiornato_e_completo(self):
        r = subprocess.run([sys.executable, str(ROOT / 'scripts' / 'make_facts_en.py'), '--check'],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_stessi_id_e_campi(self):
        it = json.loads((ROOT / 'facts.json').read_text(encoding='utf-8'))
        en = json.loads((ROOT / 'facts.en.json').read_text(encoding='utf-8'))
        self.assertEqual([f['id'] for f in it], [f['id'] for f in en])
        for a, b in zip(it, en):
            self.assertEqual(a['era'], b['era'])
            self.assertEqual(a.get('day'), b.get('day'))
            self.assertEqual(a.get('themes'), b.get('themes'))
            self.assertNotEqual(a['text'], b['text'], a['id'])


if __name__ == '__main__':
    unittest.main()
