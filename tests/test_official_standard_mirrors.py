import importlib.util
from pathlib import Path
import unittest


path = Path(__file__).resolve().parents[1] / 'tools/classify-deck-search.py'
spec = importlib.util.spec_from_file_location('classify_deck_search', path)
classifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(classifier)


def card(name, image, source):
    return ({'cardNameAltText': name, 'cardThumbFile': image}, {'url': source})


class OfficialStandardMirrorSearchTests(unittest.TestCase):
    def test_merge_preserves_all_exact_ids_and_deduplicates_overlap(self):
        base = {'1': card('A', '/a.jpg', 'base')}
        mirror = {'1': card('A', '/a.jpg', 'mirror'), '2': card('A', '/b.jpg', 'mirror')}
        merged = classifier.merge_snapshots(base, mirror)
        self.assertEqual(merged, {**base, '2': mirror['2']})

    def test_conflicting_print_evidence_fails_closed(self):
        base = {'1': card('A', '/a.jpg', 'base')}
        mirror = {'1': card('A', '/b.jpg', 'mirror')}
        with self.assertRaisesRegex(AssertionError, 'OFFICIAL_SEARCH_IDENTITY_CONFLICT:1'):
            classifier.merge_snapshots(base, mirror)


if __name__ == '__main__':
    unittest.main()
