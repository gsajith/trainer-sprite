"""Says which database DATABASE_URL names, and stops a script that didn't mean to write there. For the load-*.py scripts."""
import os, re, sys
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict


def server(url):
    """The host an address connects to, and its hostaddr when it names one. Never the password."""
    try:
        parts = conninfo_to_dict(url)
    except psycopg.Error:  # its message quotes the address
        sys.exit("DATABASE_URL isn't a database address. It starts with postgres:// or postgresql://.")
    return " at ".join(str(parts[name]) for name in ("host", "hostaddr") if name in parts)


def checked_host(yes):
    """Prints the host and returns it. Any host but the dev database's, which .env.local names, needs yes."""
    host = server(os.environ["DATABASE_URL"])
    local = Path(__file__).parent.parent / ".env.local"
    dev = re.search(r"^DATABASE_URL=[\"']?([^\"'\n]+)", local.read_text() if local.exists() else "", re.M)
    is_dev = bool(dev) and host == server(dev[1])
    print(f"Database host: {host}, {'the dev database' if is_dev else 'NOT the dev database'}", flush=True)
    if not is_dev and not yes:
        sys.exit("Nothing written. Add --yes to write there.")
    return host
