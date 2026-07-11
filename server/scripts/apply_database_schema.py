import argparse
import asyncio

from db import db
from services.database_migrations import apply_database_schema


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Apply Pathify Mongo schema validators and indexes.")
    parser.add_argument("--dry-run", action="store_true", help="Report the migration plan without changing MongoDB.")
    return parser.parse_args()


async def main() -> int:
    args = parse_args()
    if db is None:
        raise RuntimeError("MONGODB_URI must be configured before applying database schema changes")
    result = await apply_database_schema(db, dry_run=args.dry_run)
    print(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
