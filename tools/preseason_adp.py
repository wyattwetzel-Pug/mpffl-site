"""Saves the 2026 preseason superflex draft rankings (average draft position) for site/preseason.js.

    python3 -I tools/preseason_adp.py

The numbers come from Fantasy Football Calculator's public list for 2 QB (superflex) leagues. Each player is saved with
his position and his place among the players of that position, plus how many players at the position were ranked, so
the site can tell how far a player has risen since the start of the season (Awards Voting, League Winner of the Year).
"""
import json
import os
import re
import urllib.request

YEAR = 2026
URL = f"https://fantasyfootballcalculator.com/api/v1/adp/2qb?teams=12&year={YEAR}"
KEEP = ("QB", "RB", "WR", "TE")


def key(name):
    """The same plain form of a name the website makes, so the two always match."""
    name = re.sub(r"[^a-z ]", "", name.lower().replace("-", " "))
    return re.sub(r"\s+(jr|sr|ii|iii|iv|v)$", "", name.strip())


def main():
    request = urllib.request.Request(URL, headers={"User-Agent": "mpffl-site"})
    with urllib.request.urlopen(request, timeout=30) as reply:
        data = json.load(reply)
    seen = {}
    ranks = {}
    for player in sorted(data["players"], key=lambda p: p["adp"]):
        pos = player["position"]
        if pos not in KEEP:
            continue
        ranks[pos] = ranks.get(pos, 0) + 1
        seen[key(player["name"])] = [pos, ranks[pos]]
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "site", "preseason.js")
    with open(out, "w", encoding="utf-8") as f:
        f.write(f"// Made by tools/preseason_adp.py. Do not edit. {YEAR} preseason superflex draft rankings: name -> [position, rank at the position].\n")
        f.write("window.PRESEASON = " + json.dumps({"ranked": ranks, "players": seen}, separators=(",", ":")) + ";\n")
    print(f"Saved {len(seen)} players ({ranks}) to site/preseason.js")


main()
