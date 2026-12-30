"""Process one bounded batch of eligible ILMS notification jobs."""
import argparse
import sys

from app.ilms.comms.delivery import SmsProvider, configured_gateway
from app.ilms.comms.notifications import process_one


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--send", action="store_true", required=True)
    parser.add_argument("--limit", type=int, default=25, choices=range(1, 101), metavar="1..100")
    args = parser.parse_args(argv)
    gateway = configured_gateway()
    if gateway is None:
        print("Notification SMS disabled or configuration invalid.", file=sys.stderr)
        return 2
    count = 0
    try:
        from app.database.session import SessionLocal

        with SessionLocal() as db:
            providers = {"sms": SmsProvider(db, gateway)}
            while count < args.limit and process_one(db, providers):
                count += 1
    except Exception:
        print("Notification batch interrupted.", file=sys.stderr)
        return 1
    print(f"Jobs processed: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
