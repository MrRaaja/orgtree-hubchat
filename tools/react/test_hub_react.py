"""python3 -m unittest tools/react/test_hub_react.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hub_react import line  # noqa: E402


class Line(unittest.TestCase):
    def test_the_strict_form(self):
        self.assertEqual(line('👍', 'Shall I ship it?'), '👍 to: Shall I ship it?')
        self.assertEqual(line('👀'), '👀')
        self.assertEqual(line('✅', '  done\nand more'), '✅ to: done')
        self.assertEqual(len(line('😂', 'x' * 300)), len('😂 to: ') + 120)

    def test_not_an_emoji(self):
        for bad in ['', 'ok', '👍 👍', ':+1:']:
            with self.assertRaises(ValueError, msg=bad):
                line(bad, 'x')


if __name__ == '__main__':
    unittest.main()
