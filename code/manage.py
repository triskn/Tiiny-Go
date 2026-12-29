"""Print one five-minute launch link only to the calling operator's terminal."""
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from settings import Settings
from storage import folder, _read
from owner import issue

def main():
    os.umask(0o077)
    if sys.argv[1:] != ["link"] or os.getuid() == 0:
        raise SystemExit("Run manage.py link as the app user.")
    settings, storage = Settings(), folder()
    identity = _read(storage / "fingerprint").decode("ascii")
    print("Verify the HTTPS SHA-256 fingerprint on a trusted screen.", file=sys.stderr)
    print(identity, file=sys.stderr)
    print("Private single-use manager link, valid for five minutes.", file=sys.stderr)
    print(issue(storage, settings.origins["lan"]))

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError):
        raise SystemExit("Check the running service and private volume.") from None
