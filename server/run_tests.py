import os
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parent
TESTS_DIR = ROOT / "tests"


def main() -> int:
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))

    loader = unittest.defaultTestLoader
    suite = loader.discover(str(TESTS_DIR))

    print("Pathify backend test runner")
    print(f"Python: {sys.executable}")
    print(f"Tests:  {TESTS_DIR}")
    print("-" * 60)

    result = unittest.TextTestRunner(verbosity=1).run(suite)

    passed = result.testsRun - len(result.failures) - len(result.errors) - len(result.skipped)

    print("-" * 60)
    print("Summary")
    print(f"Passed : {passed}")
    print(f"Failed : {len(result.failures)}")
    print(f"Errors : {len(result.errors)}")
    print(f"Skipped: {len(result.skipped)}")

    if result.wasSuccessful():
        print("Status : OK")
        return 0

    print("Status : FAILED")
    return 1


if __name__ == "__main__":
    os.chdir(ROOT)
    raise SystemExit(main())
