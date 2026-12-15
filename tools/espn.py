"""Read this season's schedules, this week's lineups and the free agents from the league's public ESPN pages.

No password or login is used: the league is set to "viewable to the public".
Only football information is kept (never the ESPN member list).

The local server calls latest() while the site is open. To refresh the saved copy by hand:
    python3 -I "tools/espn.py"
"""
import datetime
import gzip
import json
import os
import sys
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
from sleeper import NICKNAMES, key  # noqa: E402

ROOT = os.path.dirname(HERE)
SNAPSHOT = os.path.join(ROOT, "site", "espn.js")
PLAYERS = os.path.join(ROOT, "League Data", "sleeper", "players.json")

LEAGUE_ID = 1865381540
SEASON = 2026
# ESPN team number -> the team's id on this site.
TEAMS = {
    1: "wyatt", 2: "xavier", 3: "leif", 4: "zane-x-charlie", 5: "adrian", 6: "dalton", 7: "rob-t", 8: "trey",
    9: "robby", 10: "griff-x-lucca", 11: "marco", 12: "ludda", 13: "qasim", 14: "dylan", 15: "will-t", 16: "diego",
}

API = f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{SEASON}"
LEAGUE_URL = f"{API}/segments/0/leagues/{LEAGUE_ID}"
SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"

# ESPN's numbers for lineup slots, in the order its team page lists them.
SLOTS = {0: "QB", 2: "RB", 4: "WR", 6: "TE", 23: "FLEX", 7: "SFLEX", 16: "D/ST", 17: "K", 20: "Bench", 21: "IR"}
POSITIONS = {1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST"}
# Lineup slot to ask for, and how many of that position's top scorers to keep for the auction pool.
RANKED = {0: 100, 2: 200, 4: 250, 6: 150, 17: 60}
INJURIES = {"QUESTIONABLE": "Q", "DOUBTFUL": "D", "OUT": "O", "INJURY_RESERVE": "IR", "SUSPENSION": "SSPD"}

LOCK = threading.Lock()
CACHE = {}


def fetch(url, selection=None):
    headers = {"User-Agent": "MPFFL-site", "Accept-Encoding": "gzip"}
    if selection:  # ESPN's way of asking for part of a list
        headers["x-fantasy-filter"] = json.dumps(selection)
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=25) as response:
        body = response.read()
        if response.headers.get("Content-Encoding") == "gzip":
            body = gzip.decompress(body)
    return json.loads(body)


def cached(name, seconds, make):
    """Reuse something that changes slowly instead of downloading it every time."""
    entry = CACHE.get(name)
    if not entry or time.monotonic() - entry[0] > seconds:
        entry = (time.monotonic(), make())
        CACHE[name] = entry
    return entry[1]


def sleeper_ids():
    """Sleeper's player numbers, looked up by ESPN number or by name, for photos and profiles."""
    by_espn, by_name = {}, {}
    if os.path.exists(PLAYERS):
        with open(PLAYERS, encoding="utf-8") as f:
            for player_id, p in json.load(f).items():
                if p.get("espn_id"):
                    by_espn[int(p["espn_id"])] = player_id
                if p.get("full_name") and p.get("position"):
                    for pos in {p["position"], *(p.get("fantasy_positions") or [])}:
                        by_name.setdefault((key(p["full_name"]), pos), []).append((player_id, p.get("team")))
    return by_espn, by_name


def sleeper_id(ids, espn_id, name, pos, nfl):
    by_espn, by_name = ids
    if espn_id in by_espn:
        return by_espn[espn_id]
    matches = by_name.get((key(NICKNAMES.get(name, name)), pos), [])
    if len(matches) > 1:  # namesakes: take the one on the same NFL team
        matches = [m for m in matches if m[1] == {"WSH": "WAS"}.get(nfl, nfl)]
    return matches[0][0] if len(matches) == 1 else None


def stat(player, source, period, split):
    """Fantasy points from ESPN's list: source 0 is actual, 1 is projected."""
    for s in player.get("stats", []):
        if (s.get("seasonId") == SEASON and s.get("statSourceId") == source
                and s.get("scoringPeriodId") == period and s.get("statSplitTypeId") == split):
            return s
    return None


def points(entry, field="appliedTotal"):
    return None if entry is None or entry.get(field) is None else round(entry[field], 2)


def minutes_left(status):
    """Playing time left in a game, counting 60 minutes before it starts and the clock alone in overtime."""
    state = status["type"]["state"]
    if state != "in":
        return 60 if state == "pre" else 0
    quarters_after = max(0, 4 - status.get("period", 4))
    return round(quarters_after * 15 + status.get("clock", 0) / 60, 2)


def nfl_week(week):
    """This week's NFL games for each team: kickoff, opponent and the live score."""
    pro = cached("pro", 6 * 3600, lambda: fetch(f"{API}?view=proTeamSchedules_wl"))["settings"]["proTeams"]
    board = fetch(f"{SCOREBOARD}?dates={SEASON}&seasontype=2&week={week}")
    live = {}
    for event in board.get("events", []):
        status = event["status"]["type"]
        left = minutes_left(event["status"])
        scores = {int(c["team"]["id"]): int(c.get("score") or 0) for c in event["competitions"][0]["competitors"]}
        live[int(event["id"])] = (status["state"], status.get("shortDetail", ""), scores, left)
    codes = {t["id"]: t["abbrev"].upper() for t in pro}
    games = {}
    for team in pro:
        for g in team.get("proGamesByScoringPeriod", {}).get(str(week), []):
            home = g["homeProTeamId"] == team["id"]
            other = g["awayProTeamId"] if home else g["homeProTeamId"]
            state, detail, scores, left = live.get(g["id"], ("pre", "", {}, 60))
            games[team["id"]] = {
                "opponent": other, "opp": ("" if home else "@") + codes.get(other, "?"), "start": g["date"],
                "state": state, "detail": detail, "us": scores.get(team["id"]), "them": scores.get(other), "left": left,
            }
    return codes, games


def rankings(ids):
    """This season's fantasy points (total, per game) for the top players, by Sleeper number."""
    found = {}
    for slot, limit in RANKED.items():
        selection = {"players": {
            "filterSlotIds": {"value": [slot]}, "limit": limit,
            "sortAppliedStatTotal": {"sortAsc": False, "sortPriority": 1, "value": f"00{SEASON}"},
            "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [0]},
        }}
        for entry in fetch(LEAGUE_URL + "?view=kona_player_info", selection).get("players", []):
            p = entry["player"]
            season = stat(p, 0, 0, 0)
            pos = POSITIONS.get(p.get("defaultPositionId"), "")
            player_id = sleeper_id(ids, p["id"], p["fullName"], pos, "")
            if player_id and season and season.get("appliedTotal", 0) > 0:
                found[player_id] = [points(season), points(season, "appliedAverage")]
    return found


def best_unowned():
    """The season points of the top scorers nobody has, at each position: they count in the position ranks too."""
    found = {}
    for slot, pos in ((0, "QB"), (2, "RB"), (4, "WR"), (6, "TE"), (17, "K")):
        selection = {"players": {
            "filterStatus": {"value": ["FREEAGENT", "WAIVERS"]}, "filterSlotIds": {"value": [slot]}, "limit": 150,
            "sortAppliedStatTotal": {"sortAsc": False, "sortPriority": 1, "value": f"00{SEASON}"},
            "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [0]},
        }}
        entries = fetch(LEAGUE_URL + "?view=kona_player_info", selection).get("players", [])
        players = [entry["player"] for entry in entries]
        found[pos] = [points(stat(p, 0, 0, 0)) or 0 for p in players if POSITIONS.get(p.get("defaultPositionId")) == pos]
    return found


def rank_by_points(teams, unowned):
    """Each player's place at their position by season points. ESPN's own rank is only redone after a week is over."""
    scores = {pos: list(found) for pos, found in unowned.items()}
    players = [p for team in teams.values() for p in team["players"] if p["pos"] in scores]
    for p in players:
        scores[p["pos"]].append(p["total"] or 0)
    for p in players:
        total = p["total"] or 0
        p["rank"] = 1 + sum(score > total for score in scores[p["pos"]]) if total > 0 else None


def free_agents(ids, week, codes, games):
    """Everyone nobody in the league has (free agents and players on waivers), with this week's projection.

    Players with no NFL team and no projection are left out.
    """
    found = {}
    for slot in (0, 2, 4, 6, 17):  # QB, RB, WR, TE, K
        selection = {"players": {
            "filterStatus": {"value": ["FREEAGENT", "WAIVERS"]}, "filterSlotIds": {"value": [slot]}, "limit": 1000,
            "sortPercOwned": {"sortPriority": 1, "sortAsc": False},
            "filterStatsForTopScoringPeriodIds": {"value": 1, "additionalValue": [f"00{SEASON}", f"11{SEASON}{week}"]},
        }}
        for entry in fetch(f"{LEAGUE_URL}?view=kona_player_info&scoringPeriodId={week}", selection).get("players", []):
            p = entry["player"]
            pos = POSITIONS.get(p.get("defaultPositionId"), "")
            projected = points(stat(p, 1, week, 1)) or 0
            team = p.get("proTeamId") or 0
            if pos not in ("QB", "RB", "WR", "TE", "K") or not (team or projected):
                continue
            nfl = codes.get(team, "FA") if team else "FA"
            season = stat(p, 0, 0, 0)
            game = games.get(team)
            found[p["id"]] = {
                "id": p["id"], "name": p["fullName"], "pos": pos, "nfl": nfl,
                "sleeper": sleeper_id(ids, p["id"], p["fullName"], pos, nfl),
                "injury": INJURIES.get(p.get("injuryStatus"), ""),
                "waivers": entry.get("status") == "WAIVERS",
                "proj": projected, "points": points(stat(p, 0, week, 1)),
                "total": points(season), "average": points(season, "appliedAverage"),
                "game": {k: game[k] for k in ("opp", "start", "state", "detail")} if game else None,
            }
    return sorted(found.values(), key=lambda player: -player["proj"])


def schedules(league):
    """Each team's games in the same shape as the sheet's schedules. Unfinished games have no score."""
    regular = league["settings"]["scheduleSettings"]["matchupPeriodCount"]
    games = {team: [] for team in TEAMS.values()}
    for match in sorted(league.get("schedule", []), key=lambda m: m["matchupPeriodId"]):
        sides = [match.get("home"), match.get("away")]
        if not all(sides):  # a playoff bye
            continue
        week = match["matchupPeriodId"]
        done = match.get("winner", "UNDECIDED") != "UNDECIDED"
        playoff = None
        if week > regular:
            # Only the winners' bracket counts toward the title; the site names these three rounds.
            rounds = ("Round 1", "Round 2", "Title")
            winners = match.get("playoffTierType") == "WINNERS_BRACKET" and week - regular <= len(rounds)
            playoff = rounds[week - regular - 1] if winners else "Consolation"
        for mine, theirs in (sides, sides[::-1]):
            game = {
                "week": week,
                "opponent": TEAMS[theirs["teamId"]],
                "pf": round(mine["totalPoints"], 2) if done else None,
                "pa": round(theirs["totalPoints"], 2) if done else None,
            }
            if playoff:
                game["round"] = playoff
            games[TEAMS[mine["teamId"]]].append(game)
    return games


def build():
    views = ("mRoster", "mMatchupScore", "mScoreboard", "mTeam", "mStatus", "mSettings")
    league = fetch(LEAGUE_URL + "?" + "&".join("view=" + v for v in views))
    status = league["status"]
    week = min(league["scoringPeriodId"], status.get("finalScoringPeriod", 18))
    ratings = cached(f"ratings-{week}", 3600, lambda: fetch(LEAGUE_URL + "?view=mPositionalRatings"))
    ratings = ratings.get("positionAgainstOpponent", {}).get("positionalRatings", {})
    codes, games = nfl_week(week)
    ids = cached("sleeper", 24 * 3600, sleeper_ids)
    try:
        ranked = cached("rankings", 3600, lambda: rankings(ids))
    except Exception as problem:  # the rest of the site does not depend on it
        print(f"Could not read ESPN rankings: {problem}")
        ranked = (saved() or {}).get("rankings", {})
    try:  # the list is long, so it is read less often than the scores
        free = cached(f"free-{week}", 180, lambda: free_agents(ids, week, codes, games))
    except Exception as problem:
        print(f"Could not read ESPN free agents: {problem}")
        old = saved() or {}
        free = old.get("free") if old.get("week") == week else None

    teams = {}
    games_by_team = schedules(league)
    for team in league["teams"]:
        if team["id"] not in TEAMS:
            raise ValueError(f"ESPN team {team['id']} is not matched to a team on this site")
        players = []
        for entry in team.get("roster", {}).get("entries", []):
            pool = entry["playerPoolEntry"]
            p = pool["player"]
            pos = POSITIONS.get(p.get("defaultPositionId"), "")
            game = games.get(p.get("proTeamId"))
            against = ratings.get(str(p.get("defaultPositionId")), {}).get("ratingsByOpponent", {})
            season = stat(p, 0, 0, 0)
            nfl = codes.get(p.get("proTeamId"), "FA")
            owned = p.get("ownership", {})
            player = {
                "id": p["id"], "name": p["fullName"],
                "slot": SLOTS.get(entry["lineupSlotId"], "Bench"),
                "pos": pos,
                "nfl": nfl,
                "injury": INJURIES.get(p.get("injuryStatus"), ""),
                "sleeper": sleeper_id(ids, p["id"], p["fullName"], pos, nfl),
                "proj": points(stat(p, 1, week, 1)),
                "points": points(stat(p, 0, week, 1)),
                "last": points(stat(p, 0, week - 1, 1)),
                "total": points(season),
                "average": points(season, "appliedAverage"),
                "rank": pool.get("ratings", {}).get("0", {}).get("positionalRanking") or None,
                "started": owned.get("percentStarted"),
                "rostered": owned.get("percentOwned"),
                "change": owned.get("percentChange"),
            }
            if game:
                player["game"] = {k: v for k, v in game.items() if k != "opponent"}
                player["against"] = against.get(str(game["opponent"]), {}).get("rank")
            players.append(player)
        record = team.get("record", {}).get("overall", {})
        teams[TEAMS[team["id"]]] = {
            "name": (team.get("name") or "").strip(),  # what the owner calls the team on ESPN
            "record": [record.get("wins", 0), record.get("losses", 0), record.get("ties", 0)],
            "seed": team.get("playoffSeed", 0),  # ESPN's playoff seed, its own tie-breakers applied
            "players": players,
            "schedule": games_by_team[TEAMS[team["id"]]],
            "url": f"https://fantasy.espn.com/football/team?leagueId={LEAGUE_ID}&teamId={team['id']}",
        }

    try:
        rank_by_points(teams, best_unowned())
    except Exception as problem:  # ESPN's own ranks stay
        print(f"Could not rank by points: {problem}")

    matchups = []
    for match in league.get("schedule", []):
        if match.get("matchupPeriodId") != status["currentMatchupPeriod"]:
            continue
        sides = []
        for name in ("home", "away"):
            side = match.get(name)
            if side:
                score = side.get("totalPointsLive")
                sides.append({
                    "team": TEAMS[side["teamId"]],
                    "score": round(side.get("totalPoints", 0) if score is None else score, 2),
                    "proj": side.get("totalProjectedPointsLive"),
                    "win": side.get("winProbability"),
                })
        matchups.append({"sides": sides, "decided": match.get("winner", "UNDECIDED") != "UNDECIDED"})

    counts = league["settings"]["rosterSettings"]["lineupSlotCounts"]
    now = datetime.datetime.now(datetime.timezone.utc)
    return {
        "updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "season": SEASON,
        "week": week,
        "slots": [[label, counts[str(n)]] for n, label in SLOTS.items() if counts.get(str(n))],
        "teams": teams,
        "matchups": matchups,
        "rankings": ranked,
        "free": free,
    }


def save(data):
    """A copy the site can show when it is opened without the local server."""
    text = "// Made by tools/espn.py. Do not edit.\nwindow.ESPN = " + json.dumps(data, separators=(",", ":")) + ";\n"
    with open(SNAPSHOT + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(SNAPSHOT + ".tmp", SNAPSHOT)


def saved():
    if not os.path.exists(SNAPSHOT):
        return None
    with open(SNAPSHOT, encoding="utf-8") as f:
        text = f.read()
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def latest(max_age=60):
    """Fresh data from ESPN, at most once a minute. Falls back to the last copy, marked stale."""
    with LOCK:
        def refresh():
            try:
                data = build()
                save(data)
                return data
            except Exception as problem:  # network trouble or a change at ESPN
                print(f"Could not read ESPN: {problem}")
                old = saved()
                if old is None:
                    raise
                return dict(old, stale=True)
        return cached("latest", max_age, refresh)


def main():
    data = build()
    save(data)
    players = [p for t in data["teams"].values() for p in t["players"]]
    print(f"Week {data['week']}: {len(data['teams'])} teams, {len(players)} players, {len(data['matchups'])} matchups saved")
    for p in players:
        if not p["sleeper"]:
            print("Check: no photo match for", p["name"])


if __name__ == "__main__":
    main()
