"""Check that both built-in common translation catalogs share the same API."""

import json
from pathlib import Path
import re
import unittest


LOCALES = Path(__file__).resolve().parents[1] / "src" / "locales"
INTERPOLATION = re.compile(r"{{\s*(?:-\s*)?([^,{}]+?)(?:,[^{}]*)?\s*}}")


def load_catalog(language):
    path = LOCALES / language / "common.json"

    def flatten(node, key=()):
        if isinstance(node, dict):
            for name, value in node.items():
                yield from flatten(value, (*key, name))
        elif key and isinstance(node, str):
            yield key, node
        else:
            raise ValueError(f"{path}: expected a translation string at {'.'.join(key) or '<root>'}")

    return dict(flatten(json.loads(path.read_text(encoding="utf-8"))))


def variables(message):
    return {name.strip() for name in INTERPOLATION.findall(message)}


class LocaleCatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.en = load_catalog("en")
        cls.tr = load_catalog("tr")

    def test_translation_keys_match(self):
        missing = sorted(".".join(key) for key in self.en.keys() - self.tr.keys())
        extra = sorted(".".join(key) for key in self.tr.keys() - self.en.keys())
        self.assertFalse(missing or extra, f"Missing in tr: {missing}; missing in en: {extra}")

    def test_interpolation_variables_match(self):
        for key in sorted(self.en.keys() & self.tr.keys()):
            with self.subTest(key=".".join(key)):
                self.assertEqual(variables(self.en[key]), variables(self.tr[key]))


if __name__ == "__main__":
    unittest.main()
