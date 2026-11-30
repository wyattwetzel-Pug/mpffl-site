"""Make the list of NFL players the auction can search, from Sleeper's public player file.

For an up-to-date list (before an auction), first download a fresh
https://api.sleeper.app/v1/players/nfl to "League Data/sleeper/players.json", then run:
    python3 -I "tools/players.py"
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "League Data", "sleeper", "players.json")
OUTPUT = os.path.join(ROOT, "site", "players.js")
POSITIONS = ("QB", "RB", "WR", "TE", "K")
# Sleeper still lists some retired players. They are recognized by having had no news for this long.
DAY = 24 * 3600 * 1000  # in the file's milliseconds
UNSIGNED_NEWS = 365 * DAY
ON_A_TEAM_NEWS = 2 * 365 * DAY


def main():
    with open(SOURCE, encoding="utf-8") as f:
        everyone = json.load(f)
    newest = max(p.get("news_updated") or 0 for p in everyone.values())
    rows = []
    for player_id, p in everyone.items():
        rank = p.get("search_rank") or 9_999_999
        # A two-way player (listed on defense) still counts at the position he scores at in fantasy.
        position = next((pos for pos in [p.get("position"), *(p.get("fantasy_positions") or [])] if pos in POSITIONS), None)
        quiet = newest - (p.get("news_updated") or 0)
        # Players on an NFL team, plus well-known unsigned ones; rookies may have no news yet.
        current = p.get("years_exp") == 0 or quiet < (ON_A_TEAM_NEWS if p.get("team") else UNSIGNED_NEWS)
        if (position and p.get("full_name") and p.get("active") and current
                and (p.get("team") or rank < 1000)):
            rookie_year = (p.get("metadata") or {}).get("rookie_year") or ""
            rows.append((rank, p["full_name"], position, p.get("team") or "FA", player_id,
                         int(rookie_year) if rookie_year.isdigit() else 0))
    rows.sort()
    players = [list(row[1:]) for row in rows]
    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write("// Made by tools/players.py. Do not edit. [name, position, NFL team, Sleeper number, rookie season], best known first.\n")
        f.write("window.PLAYERS = " + json.dumps(players, separators=(",", ":")) + ";\n")
    print(f"{len(players)} players written to {OUTPUT}")


if __name__ == "__main__":
    main()
