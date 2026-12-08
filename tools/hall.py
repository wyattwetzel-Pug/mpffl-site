"""Work out what every player has done for each franchise, for the Hall Of Fame Stats tab (site/hall.js).

    python3 -I "tools/hall.py"           this season, from ESPN's weekly lineups (GitHub runs this before publishing)
    python3 -I "tools/hall.py" --past    rebuild tools/hall-2025.json first (needs League Data/, so only on this Mac)

This season counts each week a player was on a franchise's ESPN roster, bench included.
2025 was played on another site: it counts the players each team bought at the 2025 auction (or, where the league
sheet says so, the team that held them) for the whole season, with standard PPR points from Sleeper's NFL stats.
"""
import collections
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import espn  # noqa: E402
from sleeper import key  # noqa: E402

ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "site", "hall.js")
PAST = os.path.join(HERE, "hall-2025.json")
REGULAR, LAST = 14, 17  # the last regular season week and the title game


def read_js(name):
    with open(os.path.join(ROOT, "site", name), encoding="utf-8") as f:
        text = f.read()
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def past_season():
    league = read_js("data.js")
    weekly, names = collections.defaultdict(dict), {}
    query = "&".join("position%5B%5D=" + p for p in ("QB", "RB", "WR", "TE", "K"))
    for week in range(1, LAST + 1):
        for row in espn.fetch(f"https://api.sleeper.com/stats/nfl/2025/{week}?season_type=regular&{query}"):
            stats, p = row.get("stats") or {}, row.get("player") or {}
            names[row["player_id"]] = (f"{p.get('first_name')} {p.get('last_name')}", p.get("position"))
            if stats.get("gp"):
                weekly[row["player_id"]][week] = stats.get("pts_ppr", 0)
    best = {}
    for player_id, (name, pos) in names.items():
        k = (key(name), pos)
        if k not in best or sum(weekly[player_id].values()) > sum(weekly[best[k]].values()):
            best[k] = player_id

    rosters, team = collections.defaultdict(dict), None
    with open(os.path.join(ROOT, "League Data", "auctions", "2025.txt"), encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line.startswith("="):
                team = line[1:].strip()
            elif team and line.count(";") >= 4:
                _, name, pos = line.split(";")[:3]
                rosters[key(name)] = (team, name, pos)
    for t in league["teams"]:  # the sheet knows where some players ended 2025
        for p in t["players"]:
            if p.get("team2025"):
                rosters[key(p["name"])] = (p["team2025"], p["name"], p["pos"])

    found = collections.defaultdict(list)
    for team, name, pos in rosters.values():
        scored = weekly.get(best.get((key(name), pos)), {})
        playoffs = league["legacy"]["teams"].get(team, {}).get("playoffs")
        found[team].append({
            "name": name, "pos": pos,
            "reg": round(sum(v for w, v in scored.items() if w <= REGULAR), 2),
            "post": round(sum(v for w, v in scored.items() if w > REGULAR), 2) if playoffs else 0,
        })
    with open(PAST, "w", encoding="utf-8") as f:
        json.dump(found, f, indent=1, sort_keys=True)
        f.write("\n")


def this_season():
    status = espn.fetch(espn.LEAGUE_URL + "?view=mStatus")
    latest = min(status["status"]["latestScoringPeriod"], LAST)
    finished = min(status["status"]["currentMatchupPeriod"] - 1, REGULAR)
    byes = {t["id"]: t.get("byeWeek") for t in espn.fetch(espn.API + "?view=proTeamSchedules_wl")["settings"]["proTeams"]}
    players = collections.defaultdict(dict)  # team -> ESPN player number -> what they did there
    playoffs = collections.Counter()  # team -> playoff games played (a bye is not a game)
    for week in range(1, latest + 1):
        page = espn.fetch(f"{espn.LEAGUE_URL}?view=mMatchup&view=mMatchupScore&scoringPeriodId={week}")
        for match in page["schedule"]:
            if match["matchupPeriodId"] != week or (week > REGULAR and match.get("playoffTierType") != "WINNERS_BRACKET"):
                continue
            played = week > REGULAR and match.get("home") and match.get("away")
            for side in (match.get("home"), match.get("away")):
                if played:
                    playoffs[espn.TEAMS[side["teamId"]]] += 1
                for entry in ((side or {}).get("rosterForCurrentScoringPeriod") or {}).get("entries", []):
                    pool = entry["playerPoolEntry"]
                    p = pool["player"]
                    mine = players[espn.TEAMS[side["teamId"]]].setdefault(p["id"], {
                        "name": p["fullName"], "pos": espn.POSITIONS.get(p.get("defaultPositionId"), ""),
                        "reg": 0, "post": 0, "title": 0, "rounds": [], "weeks": 0, "games": 0, "starts": 0, "nfl": p.get("proTeamId"),
                    })
                    scored = pool.get("appliedStatTotal") or 0
                    started = entry.get("lineupSlotId") not in (20, 21)  # not on the bench or IR
                    if week <= REGULAR:
                        mine["reg"] += scored
                        mine["weeks"] += 1
                        if week <= finished and espn.stat(p, 0, week, 1):
                            mine["games"] += 1
                        if week <= finished and started and byes.get(p.get("proTeamId")) != week:
                            mine["starts"] += 1
                    else:
                        mine["post"] += scored
                        if played:
                            mine["rounds"].append(round(scored, 2))
                        if week == LAST and started:
                            mine["title"] = round(scored, 2)
    return latest, finished, byes, players, playoffs


def build():
    latest, finished, byes, players, playoffs = this_season()
    ranks = {}
    for team in (espn.saved() or {}).get("teams", {}).values():
        for p in team["players"]:
            if p.get("rank"):
                ranks[(p["name"], p["pos"])] = p["rank"]
    teams = {}
    for team in espn.TEAMS.values():
        rows = []
        for p in players.get(team, {}).values():
            bye = byes.get(p.pop("nfl"))
            rows.append({**p, "reg": round(p["reg"], 2), "post": round(p["post"], 2),
                         "possible": finished - (1 if bye and bye <= finished else 0),
                         "rank": ranks.get((p["name"], p["pos"]))})
        teams[team] = rows
    with open(PAST, encoding="utf-8") as f:
        past = json.load(f)
    # The champions, which ESPN names once the season is over.
    final = espn.fetch(espn.LEAGUE_URL + "?view=mTeam")["teams"]
    champion = next((espn.TEAMS[t["id"]] for t in final if t.get("rankCalculatedFinal") == 1), None)
    return {"champion": champion, "updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "season": espn.SEASON, "through": latest, "weeks": min(latest, REGULAR), "past": {"2025": past}, "now": teams, "playoffs": playoffs}


def main():
    if "--past" in sys.argv:
        past_season()
    data = build()
    with open(OUT + ".tmp", "w", encoding="utf-8") as f:
        f.write("// Made by tools/hall.py. Do not edit.\nwindow.HALL = " + json.dumps(data, separators=(",", ":")) + ";\n")
    os.replace(OUT + ".tmp", OUT)
    print(f"Hall Of Fame stats saved (through week {data['weeks']}).")


if __name__ == "__main__":
    main()
