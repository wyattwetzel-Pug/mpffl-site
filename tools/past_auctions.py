"""Make site/past.js: what the Auction page shows for earlier seasons.

Each "League Data/auctions/<year>.txt" holds that season's auction. Players get their fantasy points from the
season before (what owners knew when they bid), with the league's scoring, read from ESPN's public pages.
It also saves what everyone scored in each finished season, which colors that season's contract salaries.
Run it again after adding or correcting a list:
    python3 -I "tools/past_auctions.py"
It uses Sleeper's saved files in "League Data/sleeper" (see sleeper.py).
"""
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import espn  # noqa: E402
from sleeper import key  # noqa: E402

ROOT = os.path.dirname(HERE)
LISTS = os.path.join(ROOT, "League Data", "auctions")
OUTPUT = os.path.join(ROOT, "site", "past.js")
HELD = {2026: "August 8, 2026"}
FIRST = 2025  # the league was not on ESPN the season before, so those points come from ESPN's general pages
# ESPN's general player pages, for seasons before the league was on ESPN.
SEASON_PLAYERS = ("https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{}"
                  "/segments/0/leaguedefaults/3?view=kona_player_info")
# How many players to read at each position, by ESPN's number for the lineup slot.
DEPTH = {0: 150, 2: 300, 4: 450, 6: 250, 17: 100}
# Draft board name -> ESPN's name for the same player.
ESPN_NAMES = {
    "Andres Borregales": "Andy Borregales", "Cameron Skattebo": "Cam Skattebo", "Josh Palmer": "Joshua Palmer", "Chigoziem Okonkwo": "Chig Okonkwo",
    "Kenneth Gainwell": "Kenny Gainwell", "Marquise Brown": "Hollywood Brown",
}


def read_list(path):
    players, team = [], None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("="):
                team = line[1:].split("|")[0].strip()
                if team not in espn.TEAMS.values():
                    raise ValueError(f"{path}: there is no team '{team}'")
                continue
            pick, name, pos, nfl, bid = line.split(";")
            players.append({"pick": int(pick), "name": name, "pos": pos, "nfl": nfl, "bid": int(bid), "team": team})
    picks = sorted(p["pick"] for p in players)
    if picks != list(range(1, len(players) + 1)):
        raise ValueError(f"{path}: a pick number is missing or repeated")
    return sorted(players, key=lambda p: p["pick"])


def top_players(url, season):
    """Every player ESPN has numbers for in a season, once each, at the positions the league uses."""
    found = {}
    for slot, limit in DEPTH.items():
        selection = {"players": {
            "filterSlotIds": {"value": [slot]}, "limit": limit,
            "sortAppliedStatTotal": {"sortAsc": False, "sortPriority": 1, "value": f"00{season}"},
            "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [0]},
        }}
        returned = espn.fetch(url, selection)["players"]
        if len(returned) >= limit:
            print(f"Check: ESPN may have more than {limit} players for slot {slot} in {season}")
        for entry in returned:
            player = entry["player"]
            if espn.POSITIONS.get(player.get("defaultPositionId")) in ("QB", "RB", "WR", "TE", "K"):
                found[player["id"]] = player
    return list(found.values())


def season_total(player, season):
    return next((s for s in player.get("stats", []) if s.get("seasonId") == season
                 and s.get("statSourceId") == 0 and s.get("statSplitTypeId") == 0), None)


def teams_in(season):
    """Each player's NFL team in his first game of a season, by Sleeper number."""
    teams = {}
    for path in sorted(glob.glob(os.path.join(ROOT, "League Data", "sleeper", "week-*.json"))):
        with open(path, encoding="utf-8") as f:
            for row in json.load(f):
                if row.get("team") and row.get("season") == str(season):
                    teams.setdefault(row["player_id"], row["team"])
    return teams


def whole_pool(season, ids):
    """Everyone who played the season before, with points under the league's scoring, then that season's rookies."""
    before = season - 1
    # ESPN counts each statistic; the league says what each one is worth.
    scoring = espn.fetch(espn.LEAGUE_URL + "?view=mSettings")["settings"]["scoringSettings"]["scoringItems"]
    nfl = teams_in(season)
    with open(espn.PLAYERS, encoding="utf-8") as f:
        sleeper = json.load(f)

    def entry(player):
        pos = espn.POSITIONS[player["defaultPositionId"]]
        # Sleeper may use either of a player's two names for photos.
        names = [player["fullName"], *(other for pair in ESPN_NAMES.items() if player["fullName"] in pair for other in pair)]
        player_id = next(filter(None, (espn.sleeper_id(ids, player["id"], name, pos, "") for name in names)), "")
        return {"name": player["fullName"], "pos": pos, "nfl": nfl.get(player_id, ""), "sleeper": player_id}

    players, seen = [], set()
    for player in top_players(SEASON_PLAYERS.format(before), before):
        stats = (season_total(player, before) or {}).get("stats", {})
        games = stats.get("210")  # ESPN's number for games played
        if games:
            total = sum(stats.get(str(item["statId"]), 0) * item["points"] for item in scoring)
            players.append(dict(entry(player), points=round(total, 2), average=round(total / games, 2)))
            seen.add(player["id"])
    for player in top_players(espn.LEAGUE_URL + "?view=kona_player_info", season):
        if player["id"] in seen or not (season_total(player, season) or {}).get("stats", {}).get("210"):
            continue
        row = entry(player)
        if (sleeper.get(row["sleeper"], {}).get("metadata") or {}).get("rookie_year") == str(season):
            players.append(dict(row, rookie=True))
    return players


def espn_players(season):
    """ESPN's players with their points in the given season, looked up by name and position."""
    found = {}
    for slot, limit in DEPTH.items():
        selection = {"players": {
            "filterSlotIds": {"value": [slot]}, "limit": limit,
            "sortAppliedStatTotal": {"sortAsc": False, "sortPriority": 1, "value": f"00{season}"},
            "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [0]},
        }}
        for entry in espn.fetch(espn.LEAGUE_URL + "?view=kona_player_info", selection)["players"]:
            player = entry["player"]
            pos = espn.POSITIONS.get(player.get("defaultPositionId"), "")
            total = next((s for s in player.get("stats", []) if s.get("seasonId") == season
                          and s.get("statSourceId") == 0 and s.get("statSplitTypeId") == 0), None)
            record = (player["id"], total)
            # A two-way player is found under the position the auction lists him at, too.
            for spot in {pos, espn.SLOTS.get(slot, "")}:
                found.setdefault((key(player["fullName"]), spot), {})[player["id"]] = record
    return found


def main():
    ids = espn.sleeper_ids()
    auctions = {}
    for filename in sorted(os.listdir(LISTS)):
        year, extension = os.path.splitext(filename)
        if extension != ".txt" or not year.isdigit():
            continue
        year = int(year)
        players = read_list(os.path.join(LISTS, filename))
        if year == FIRST:
            general = {(key(p["name"]), p["pos"]): p for p in whole_pool(year, ids)}
        else:
            known = espn_players(year - 1)
        for p in players:
            name = ESPN_NAMES.get(p["name"], p["name"])
            if year == FIRST:
                found = general.get((key(name), p["pos"]), {})
                p.update({field: found[field] for field in ("points", "average") if field in found})
                p["sleeper"] = found.get("sleeper") or espn.sleeper_id(ids, None, name, p["pos"], p["nfl"]) or ""
            else:
                matches = list(known.get((key(name), p["pos"]), {}).values())
                if len(matches) > 1:
                    print(f"Check: more than one ESPN player is called {name}")
                espn_id, total = matches[0] if len(matches) == 1 else (None, None)
                # Someone who did not play that season has no points to show.
                if total and (total.get("appliedTotal") or total.get("appliedAverage")):
                    p["points"] = espn.points(total)
                    p["average"] = espn.points(total, "appliedAverage")
                p["sleeper"] = (espn.sleeper_id(ids, espn_id, p["name"], p["pos"], p["nfl"])
                                or espn.sleeper_id(ids, None, name, p["pos"], p["nfl"]) or "")
            if not p["sleeper"]:
                print("Check: no photo match for", p["name"])
        auctions[year] = {"held": HELD.get(year, ""), "statsSeason": year - 1, "players": players}
        scored = sum(1 for p in players if "points" in p)
        print(f"{year}: {len(players)} players, {scored} with {year - 1} points")
    # A finished season's production: the one each later auction was held after.
    seasons = {year - 1: [{k: p[k] for k in ("name", "pos", "points", "average")}
                          for p in whole_pool(year, ids) if "points" in p]
               for year in auctions if year > FIRST}
    for year, players in seasons.items():
        print(f"{year}: points saved for {len(players)} players")
    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write("// Made by tools/past_auctions.py. Do not edit.\n")
        f.write("window.PAST = " + json.dumps({"auctions": auctions, "seasons": seasons}, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main()
