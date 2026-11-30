"""Match the league's players to Sleeper's public data.

Writes ids.json (each contracted player's Sleeper number, used for photos) and
2025.json (first-season players' 2025 NFL team, age and bye week).

Run:  python3 -I "tools/sleeper.py"   then   python3 -I "tools/import_sheet.py"
Reads the files in "League Data/sleeper" and writes its results there.
  players.json        https://api.sleeper.app/v1/players/nfl
  schedule-2025.json  https://api.sleeper.com/schedule/nfl/regular/2025
  week-01.json ...    https://api.sleeper.com/stats/nfl/2025/<week>?season_type=regular&position[]=QB (also RB, WR, TE, K)
"""
import datetime
import difflib
import glob
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLDER = os.path.join(ROOT, "League Data", "sleeper")
SEASON_START = datetime.date(2025, 9, 4)
# Names in the sheet that Sleeper knows by a nickname.
NICKNAMES = {"Chigoziem Okonkwo": "Chig Okonkwo"}


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def key(name):
    words = re.sub(r"[^a-z ]", "", name.lower()).split()
    return "".join(w for w in words if w not in ("jr", "sr", "ii", "iii", "iv", "v"))


def main():
    data = open(os.path.join(ROOT, "site", "data.js"), encoding="utf-8").read()
    league = json.loads(data[data.index("{"):data.rindex("}") + 1])
    wanted = sorted({(p["name"], p["pos"]) for t in league["teams"] for p in t["players"] if p["through"] in (2026, 2027)})

    byes = {}
    games = load(os.path.join(FOLDER, "schedule-2025.json"))
    weeks = {g["week"] for g in games}
    for team in {g["home"] for g in games}:
        off = weeks - {g["week"] for g in games if team in (g["home"], g["away"])}
        if len(off) != 1:
            raise SystemExit(f"Could not work out one bye week for {team}: {sorted(off)}")
        byes[team] = off.pop()

    # A player's 2025 team is the one in the first week he appears.
    team_in_2025 = {}
    for path in sorted(glob.glob(os.path.join(FOLDER, "week-*.json"))):
        for row in load(path):
            if row.get("team"):
                team_in_2025.setdefault(row["player_id"], row["team"])

    everyone = {}
    for player_id, p in load(os.path.join(FOLDER, "players.json")).items():
        if p.get("position") and p.get("full_name"):
            everyone.setdefault((key(p["full_name"]), p["position"]), []).append((player_id, p))

    def candidates(name, pos):
        """Sleeper players with this name and position, allowing for a spelling slip in the sheet."""
        name = NICKNAMES.get(name, name)
        matches = everyone.get((key(name), pos), [])
        if not matches:
            names = [k for k, q in everyone if q == pos]
            close = difflib.get_close_matches(key(name), names, n=1, cutoff=0.85)
            matches = everyone.get((close[0], pos), []) if close else []
        return matches

    ids, unsure = {}, []
    for player in (p for t in league["teams"] for p in t["players"]):
        matches = candidates(player["name"], player["pos"])
        # With namesakes, prefer the one on the same NFL team, then one who is on any team.
        for narrower in ([m for m in matches if m[1].get("team") == player["nfl"]],
                         [m for m in matches if m[1].get("team")]):
            if len(matches) > 1 and narrower:
                matches = narrower
        if len(matches) == 1:
            ids[player["name"]] = matches[0][0]
            if key(matches[0][1]["full_name"]) != key(player["name"]):
                unsure.append(f"{player['name']}: photo matched to {matches[0][1]['full_name']} (spelling differs)")
        else:
            unsure.append(f"{player['name']}: {len(matches)} possible players, no photo")
    # Award winners need a photo even when nobody has them under contract.
    award_names = {value for award in league.get("awards", []) for values in award["rows"]
                   for column, value in zip(award["columns"], values) if column in ("Player", "Best Player")}
    for name in sorted(award_names - set(ids)):
        matches = [m for pos in ("QB", "RB", "WR", "TE", "K") for m in candidates(name, pos)]
        on_a_team = [m for m in matches if m[1].get("team")]
        if len(matches) > 1 and on_a_team:
            matches = on_a_team
        if len(matches) == 1:
            ids[name] = matches[0][0]
        else:
            unsure.append(f"{name}: {len(matches)} possible players, no photo")
    with open(os.path.join(FOLDER, "ids.json"), "w", encoding="utf-8") as f:
        json.dump(ids, f, indent=1, sort_keys=True)
    print(f"{len(ids)} players matched for photos")

    found, problems = {}, unsure
    for name, pos in wanted:
        matches = candidates(name, pos)
        played = [m for m in matches if m[0] in team_in_2025]
        if len(played) > 1:
            problems.append(f"{name}: more than one Sleeper player fits, left blank")
            continue
        if not matches:
            problems.append(f"{name}: not found in Sleeper")
            continue
        player_id, p = (played or matches)[0]
        entry = {}
        if player_id in team_in_2025:
            entry["nfl"] = team_in_2025[player_id]
            entry["bye"] = byes[entry["nfl"]]
        else:
            problems.append(f"{name}: no 2025 game found, team and bye left blank")
        if p.get("birth_date"):
            born = datetime.date.fromisoformat(p["birth_date"])
            entry["age"] = SEASON_START.year - born.year - ((SEASON_START.month, SEASON_START.day) < (born.month, born.day))
        else:
            problems.append(f"{name}: no birth date, age left blank")
        found[name] = entry

    with open(os.path.join(FOLDER, "2025.json"), "w", encoding="utf-8") as f:
        json.dump(found, f, indent=1, sort_keys=True)
    full = sum(1 for e in found.values() if len(e) == 3)
    print(f"{len(wanted)} players on contracts from 2025, {full} complete")
    for line in problems:
        print("Check:", line)


if __name__ == "__main__":
    main()
