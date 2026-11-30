#!/bin/sh
# Double-click to open the MPFFL site and record trades and cuts.
cd "$(dirname "$0")" && exec python3 -I tools/server.py --open
