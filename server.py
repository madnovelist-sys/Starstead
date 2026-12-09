#!/usr/bin/env python3
"""Start the Starstead household server:  python3 server.py  (add --host 0.0.0.0 for Wi-Fi play)."""
import sys

if sys.version_info < (3, 9):
    sys.exit("Starstead needs Python 3.9 or newer. You have " + sys.version.split()[0] + ".")

from starstead.web import main

if __name__ == "__main__":
    sys.exit(main())
