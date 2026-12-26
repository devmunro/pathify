import argparse
import os
import sys
import unittest
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parent
TESTS_DIR = ROOT / "tests"


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the Pathify backend test suite.")
    parser.add_argument(
        "--require-mongo-integration",
        action="store_true",
        help="fail unless the real-Mongo integration environment is enabled and no test is skipped",
    )
    args = parser.parse_args()

    if args.require_mongo_integration and os.getenv("RUN_MONGO_INTEGRATION") != "1":
        parser.error("--require-mongo-integration requires RUN_MONGO_INTEGRATION=1")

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
    for reason, count in Counter(reason for _, reason in result.skipped).items():
        print(f"  {count} skipped because {reason}")

    required_integration_missing = args.require_mongo_integration and bool(result.skipped)
    if required_integration_missing:
        print("Status : FAILED (required Mongo integration test was skipped)")
        return 1

    if result.wasSuccessful():
        print("Status : OK (partial coverage)" if result.skipped else "Status : OK")
        return 0

    print("Status : FAILED")
    return 1


if __name__ == "__main__":
    os.chdir(ROOT)
    raise SystemExit(main())
