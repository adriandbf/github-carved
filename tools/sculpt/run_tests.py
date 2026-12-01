"""Runs the sculpt pipeline's tests inside Blender (field tests need its bundled openvdb).

Usage: blender -b --python-exit-code 1 -P tools/sculpt/run_tests.py
"""

import sys
import unittest
from pathlib import Path

SCULPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCULPT_DIR))

result = unittest.TextTestRunner(verbosity=1).run(
    unittest.defaultTestLoader.discover(str(SCULPT_DIR / "tests"), top_level_dir=str(SCULPT_DIR))
)
if not result.wasSuccessful():
    raise SystemExit(1)
