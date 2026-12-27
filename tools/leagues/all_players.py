"""Make the list of NFL players, retired ones too, that pop up when a past award is added to a league.

For an up-to-date list, download https://api.sleeper.app/v1/players/nfl and run:
    python3 -I tools/leagues/all_players.py <the downloaded file>
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUTPUT = os.path.join(ROOT, "site", "leagues", "all-players.js")
POSITIONS = ("QB", "RB", "WR", "TE", "K")

with open(sys.argv[1], encoding="utf-8") as f:
    everyone = json.load(f)
rows = []
for number, p in everyone.items():
    position = next((pos for pos in [p.get("position"), *(p.get("fantasy_positions") or [])] if pos in POSITIONS), None)
    name = (p.get("full_name") or "").strip()
    if position and name and number.isdigit() and "duplicate" not in name.lower() and "invalid" not in name.lower():
        rows.append((p.get("search_rank") or 9_999_999, -(p.get("years_exp") or 0), name, position, p.get("team") or "", number))
rows.sort()
with open(OUTPUT, "w", encoding="utf-8") as f:
    f.write("// Made by tools/leagues/all_players.py. Do not edit. [name, position, NFL team, Sleeper number], best known first, then the longest careers.\n")
    f.write("export default " + json.dumps([list(r[2:]) for r in rows], separators=(",", ":"), ensure_ascii=False) + ";\n")
print(len(rows), "players")
