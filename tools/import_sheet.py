"""Turn the downloaded league sheet into site/data.js.

Run from anywhere:  python3 -I "tools/import_sheet.py"
It reads "League Data/MPFFBL.xlsx" and stops with a message if anything does not add up.
"""
import collections
import datetime
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
from read_xlsx import column_number, load  # noqa: E402

ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "League Data", "MPFFBL.xlsx")
OUTPUT = os.path.join(ROOT, "site", "data.js")

CURRENT_SEASON = 2026
CAP = 500
REGULAR_WEEKS = 14
DIVISIONS = ["Crimson", "Ivory", "Nova", "Opal"]

# Fixes for mistakes in the sheet. Delete a line once the sheet itself is corrected.
# Games where a team's own row has the two scores in reverse order.
REVERSED_SCORES = {("Rob T", 2025, 5), ("Rob T", 2026, 8)}
# Opponents typed wrongly: (team, season, week) -> the right opponent's tab name.
OPPONENT_FIXES = {("Rob T", 2026, 13): "Zane x Charlie"}
# Draft pick status that the sheet shows wrongly: (team, year) -> corrected text.
PICK_FIXES = {("Wyatt", 2028): "2nd"}

# Last season of the contracts signed in 2025: two-year deals (first season only) and three-year deals.
FIRST_SEASON_ENDS = (2026, 2027)

# Players who were on a different team in 2025 than now (the sheet has no trade history).
# Player name as spelled in the sheet -> the 2025 team's tab name.
TEAM_IN_2025 = {
    "Matthew Golden": "Xavier",
    "Rome Odunze": "Rob T",
    "Dalton Kincaid": "Wyatt",
    "Rashee Rice": "Dylan",
    "Tyler Warren": "Dylan",
    "Devon Achane": "Xavier",
    "Ladd McConkey": "Qasim",
    "Rachaad White": "Ludda",
    "Jayden Daniels": "Robby",
    "Caleb Williams": "Rob T",
    "Romeo Doubs": "Wyatt",
    "Jameson Williams": "Robby",
    "Garrett Wilson": "Dalton",
    "Omarion Hampton": "Dalton",
    "Kyle Pitts": "Dalton",
    "Tucker Kraft": "Leif",
    "Sam Darnold": "Wyatt",
    "Lamar Jackson": "Griff x Lucca",
    "Josh Allen": "Ludda",
    "Marvin Harrison": "Robby",
    "Jalen Hurts": "Marco",
    "D'Andre Swift": "Marco",
    "Woody Marks": "Robby",
    "DeVonta Smith": "Will T",
    "Quentin Johnston": "Xavier",
    "Stefon Diggs": "Marco",
    "James Cook": "Xavier",
    "George Pickens": "Marco",
}

# Names used for opponents in the current season that differ from the tab names.
ALIASES = {
    "will": "Will T",
    "rob": "Rob T",
    "griffen": "Griff x Lucca",
    "griffen x lucca": "Griff x Lucca",
    "griff n lucca": "Griff x Lucca",
    "lucca": "Griff x Lucca",
    "evan x adrian": "Adrian",
}


# How the site spells a name the sheet writes differently: Will's tab is "Will T" and Rob's "Rob T"; the site says "Will" and "Rob".
SHOWN_AS = {"Will T": "Will", "Rob T": "Rob"}


def shown(value):
    """A name for the site: also fixes a longer entry that starts with it, such as 'Will T Team Pigskin'."""
    if isinstance(value, str):
        for sheet, site in SHOWN_AS.items():
            if value == sheet or value.startswith(sheet + " "):
                return site + value[len(sheet):]
        return value
    if isinstance(value, list):
        return [shown(v) for v in value]
    if isinstance(value, dict):
        return {k: (v if k in ("id", "photo", "photoFull") else shown(v)) for k, v in value.items()}
    return value


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def grid(cells):
    rows = {}
    for (r, c), (value, _) in cells.items():
        rows.setdefault(r, {})[column_number(c)] = value
    return rows


def read_players(rows):
    players = []
    for r in sorted(rows):
        x = rows[r]
        if x.get(1) in ("QB", "RB", "WR", "TE", "K") and 2 in x and 5 in x:
            players.append({
                "pos": x[1], "name": x[2], "nfl": x.get(3, ""), "age": int(float(x.get(4, 0))),
                "salary": int(float(x[5])), "through": int(float(x[6])), "bye": int(float(x.get(7, 0))),
            })
    return players


def read_games(rows):
    """Return {season: [game]} from the two weekly blocks; the left block is the current season."""
    columns = sorted({c for x in rows.values() for c, v in x.items() if v == "Weeks"})
    if len(columns) != 2:
        raise SystemExit(f"Expected two weekly result blocks, found {len(columns)}")
    seasons = {}
    for season, col in zip((CURRENT_SEASON, CURRENT_SEASON - 1), columns):
        games = []
        for r in sorted(rows):
            x = rows[r]
            week = re.fullmatch(r"Week (\d+)", x.get(col, ""))
            round_name = x.get(col, "") if x.get(col) in ("Round 1", "Round 2", "Title") else None
            if not week and not round_name:
                continue
            numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", x.get(col + 2, ""))]
            if round_name and len(numbers) < 2:
                continue  # a bye
            games.append({
                "week": int(week.group(1)) if week else {"Round 1": 15, "Round 2": 16, "Title": 17}[round_name],
                "round": round_name,
                "label": x.get(col + 1, "").strip(),
                "pf": numbers[0] if len(numbers) >= 2 else None,
                "pa": numbers[1] if len(numbers) >= 2 else None,
            })
        seasons[season] = games
    return seasons


def link_opponents(teams):
    """Match each opponent label to a team."""
    by_name = {t["name"].lower(): t["name"] for t in teams}
    by_name.update(ALIASES)
    # Last season used site usernames: work them out from scores that mirror each other.
    votes = collections.defaultdict(collections.Counter)
    previous = CURRENT_SEASON - 1
    for a in teams:
        for g in a["seasons"][previous]:
            for b in teams:
                for h in b["seasons"][previous]:
                    if a is not b and g["week"] == h["week"] and g["pf"] is not None and h["pf"] is not None \
                            and abs(g["pf"] - h["pa"]) < 0.005 and abs(g["pa"] - h["pf"]) < 0.005:
                        votes[g["label"].lower().replace("grypon", "gryphon")][b["name"]] += 1
    for t in teams:
        for season, games in t["seasons"].items():
            for g in games:
                key = g.pop("label").lower().replace("grypon", "gryphon")
                if season == CURRENT_SEASON:
                    name = by_name.get(key)
                else:
                    name = votes[key].most_common(1)[0][0] if votes[key] else None
                name = OPPONENT_FIXES.get((t["name"], season, g["week"]), name)
                if name is None:
                    raise SystemExit(f"Unknown opponent '{key}' for {t['name']} {season} week {g['week']}")
                g["opponent"] = slug(name)


def check_schedule(teams):
    warnings = []
    index = {(t["id"], s, g["week"]): g for t in teams for s, games in t["seasons"].items()
             for g in games if not g["round"]}
    for (team, season, week), g in sorted(index.items()):
        other = index.get((g["opponent"], season, week))
        if other is None or other["opponent"] != team:
            warnings.append(f"{season} week {week}: {team} lists {g['opponent']}, who does not list them back")
        elif g["pf"] is not None and other["pf"] is not None and (g["pf"] > g["pa"]) == (other["pf"] > other["pa"]):
            warnings.append(f"{season} week {week}: {team} and {g['opponent']} disagree on who won")
    return warnings


def read_picks(book, names):
    years = None
    held = collections.defaultdict(list)
    owner_of = {n.split()[0].lower(): n for n in names}
    for name, cells in book:
        if name not in names:
            continue
        rows = grid(cells)
        header = next(r for r, x in rows.items() if x.get(1) == "2027" and x.get(2) == "2028")
        years = [int(rows[header][c]) for c in sorted(rows[header]) if c <= 7]
        for col, year in enumerate(years, start=1):
            entries = [rows[r][col] for r in sorted(rows) if r > header and col in rows[r]
                       and re.search(r"1st|2nd|N/A", rows[r][col])]
            if not entries:
                raise SystemExit(f"No {year} pick status for {name}")
            own = PICK_FIXES.get((name, year), entries[0])
            for number, word in ((1, "1st"), (2, "2nd")):
                if word in own:
                    held[(year, number, name)].append(name)
            for extra in entries[1:]:
                match = re.fullmatch(r"(\w+?)(?:'?s)? (1st|2nd)", extra)
                origin = match and (owner_of.get(match.group(1).lower()) or owner_of.get(match.group(1).lower() + "s"))
                if not origin:
                    raise SystemExit(f"Cannot read pick '{extra}' on {name}'s tab")
                held[(year, 1 if match.group(2) == "1st" else 2, origin)].append(name)
    picks = {}
    for year in years:
        picks[year] = []
        for number in (1, 2):
            for origin in names:
                holders = held.get((year, number, origin), [])
                if len(holders) != 1:
                    raise SystemExit(f"{year} round {number} pick of {origin} is held by {holders or 'nobody'}")
                picks[year].append({"round": number, "from": slug(origin), "holder": slug(holders[0])})
    return picks


# The award blocks on the Awards tab, left to right. Each starts with a "Year" column.
AWARD_TITLES = [
    "Champion", "MVP", "Coach of the Year", "Super Bowl MVP",
    "League Winner of the Year", "Game of the Year", "Comeback Team of the Year",
]
HEADINGS = {"Pre": "Preseason", "End": "End of season"}
# Winners the admin changed or added after the sheet was filled in, by award and year. They replace the sheet's
# entry, or add one where the sheet has none; remove one once the sheet says the same.
AWARD_CHANGES = {
    ("League Winner of the Year", "2025"): {"Player": "Jaxon Smith-Njigba", "Preseason": "14", "End of season": "2"},
    ("Game of the Year", "2025"): {"Winner": "Wyatt", "Game": "Week 16, 115.09\u2013114.23", "Loser": "Will T"},
}
RECORD_HEADINGS = ("Record", "This Season", "Last Season")


def as_record(value):
    """Sheets stores a typed record such as 10-4 as a date; turn it back."""
    if re.fullmatch(r"4\d{4}", value):
        day = datetime.date(1899, 12, 30) + datetime.timedelta(days=int(value))
        return f"{day.month}-{day.day}"
    return value


def read_awards(book):
    rows = grid(next(cells for name, cells in book if name == "Awards"))
    header_row = next(r for r in sorted(rows) if "Year" in rows[r].values())
    header = rows[header_row]
    starts = sorted(c for c, v in header.items() if v == "Year")
    if len(starts) != len(AWARD_TITLES):
        raise SystemExit(f"Expected {len(AWARD_TITLES)} awards on the Awards tab, found {len(starts)}")
    awards = []
    for title, start, end in zip(AWARD_TITLES, starts, starts[1:] + [max(header) + 1]):
        columns = [c for c in range(start, end) if c in header]
        names = [HEADINGS.get(header[c], header[c]) for c in columns]
        entries = []
        for r in sorted(rows):
            if r <= header_row or start not in rows[r]:
                continue
            values = [rows[r].get(c, "") for c in columns]
            values = [as_record(v) if header[c] in RECORD_HEADINGS else v for c, v in zip(columns, values)]
            if any(v not in ("", "N/A") for v in values[1:]):
                changes = AWARD_CHANGES.get((title, values[0]), {})
                entries.append([changes.get(name, value) for name, value in zip(names, values)])
        for (award, year), changes in AWARD_CHANGES.items():
            if award == title and not any(entry[0] == year for entry in entries):
                entries.append([year if name == "Year" else changes.get(name, "") for name in names])
        awards.append({"title": title, "columns": names, "rows": entries})
    return awards


# The Legacy Tab's columns: sheet heading -> (name on the site, kind of value).
LEGACY_COLUMNS = {
    "Total Wins": ("wins", "count"), "Total Losses": ("losses", "count"), "Win %": ("winPct", "number"),
    "Points Scored": ("pf", "number"), "Points Against": ("pa", "number"),
    "Highest Scorer SZNs": ("highScorer", "count"), "Playoff Appearences": ("playoffs", "count"),
    "Playoff Record": ("playoffRecord", "record"), "1 Seed Appearences": ("oneSeed", "count"),
    "Title Appearences": ("titleGames", "count"), "Title Wins": ("titles", "count"),
    "BPOTYA": ("bpoty", "count"), "COTY": ("coty", "count"), "GOTW Record": ("gotw", "record"),
}
LEGACY_THROUGH = 2025  # the last season the Legacy Tab's numbers include


def sheet_record(value):
    """A wins-losses record. Sheets turns "5-4" into the date May 4, so a date is turned back."""
    if value.isdigit() and int(value) > 40000:
        day = datetime.date(1899, 12, 30) + datetime.timedelta(days=int(value))
        return f"{day.month}-{day.day}"
    return value


def matching_teams(label, names):
    """The teams a row or column name such as "wyatt w" or "trey o" can mean: the full name, then its start."""
    return ([n for n in names if n.lower() == label] or [ALIASES[label]] if label in ALIASES else
            [n for n in names if n.lower() == label] or
            [n for n in names if label.startswith(n.lower() + " ") and len(label.split()[-1]) == 1] or
            [n for n in names if n.lower().startswith(label.split()[0])])


# Row name on the Divisonal tab -> (field on the site, kind of value).
DIVISION_ROWS = {
    "Wins": ("wins", "count"), "Losses": ("losses", "count"), "Points Scored": ("pf", "points"),
    "Points Against": ("pa", "points"), "Playoffs Made": ("playoffs", "count"),
    "Playoff Record": ("playoffRecord", "record"), "Titles Made": ("titleGames", "count"),
    "Titles Won": ("titles", "count"), "Awards Won": ("awards", "count"),
}


def read_divisions(book, names):
    """Each block of the Divisonal tab is one division: a "Stats" heading, four team columns and a Total."""
    rows = grid(next(cells for name, cells in book if name == "Divisonal"))
    blocks, teams = [], {}
    for r in sorted(rows):
        for start in [c for c, value in rows[r].items() if value.strip() == "Stats"]:
            columns = []
            c = start + 1
            while rows[r].get(c, "").strip() not in ("", "Total"):
                found = matching_teams(rows[r][c].strip().lower(), names)
                if len(found) != 1 or slug(found[0]) in teams:
                    raise SystemExit(f"Divisonal tab: which team is '{rows[r][c]}'?")
                columns.append((c, slug(found[0])))
                teams[slug(found[0])] = {}
                c += 1
            below = r + 1
            while rows.get(below, {}).get(start, "").strip() in DIVISION_ROWS:
                field, kind = DIVISION_ROWS[rows[below][start].strip()]
                for column, team in columns:
                    value = rows[below].get(column, "").strip()
                    if kind == "record":
                        teams[team][field] = "" if value == "N/A" else sheet_record(value)
                    elif kind == "count":
                        teams[team][field] = int(float(value or 0))
                    else:
                        teams[team][field] = float(value or 0)
                below += 1
            blocks.append([team for _, team in columns])
    if len(teams) != len(names) or any(len(t) != len(DIVISION_ROWS) for t in teams.values()):
        raise SystemExit("Divisonal tab: some teams or rows are missing")
    return {"through": LEGACY_THROUGH, "blocks": blocks, "teams": teams}


def read_legacy(book, names):
    rows = grid(next(cells for name, cells in book if name == "Legacy Tab"))
    header_row = next(r for r in sorted(rows) if "Teams" in rows[r].values())
    columns = {value.strip(): c for c, value in rows[header_row].items()}
    missing = [heading for heading in ["Teams", *LEGACY_COLUMNS] if heading not in columns]
    if missing:
        raise SystemExit(f"Legacy Tab: column not found: {', '.join(missing)}")
    legacy = {}
    for r in sorted(r for r in rows if r > header_row):
        label = rows[r].get(columns["Teams"], "").strip().lower()
        if not label:
            continue
        found = matching_teams(label, names)
        if len(found) != 1 or slug(found[0]) in legacy:
            raise SystemExit(f"Legacy Tab: which team is '{label}'?")
        entry = {}
        for heading, (field, kind) in LEGACY_COLUMNS.items():
            value = rows[r].get(columns[heading], "").strip()
            if kind == "record":
                entry[field] = sheet_record(value)
            elif kind == "count":
                entry[field] = int(float(value or 0))
            else:
                entry[field] = float(value or 0)
        legacy[slug(found[0])] = entry
    if len(legacy) != len(names):
        raise SystemExit(f"Legacy Tab: expected {len(names)} teams, found {len(legacy)}")
    return {"through": LEGACY_THROUGH, "teams": legacy}


def main():
    book = [(name.strip(), cells) for name, cells in load(SOURCE)]
    order = [name for name, _ in book]
    names = order[order.index("Wyatt"):order.index("Griff x Lucca") + 1]
    teams = []
    for name, cells in book:
        if name not in names:
            continue
        rows = grid(cells)
        label_row = next(r for r, x in rows.items() if x.get(1) == "Contracts")
        labels = {v: c for c, v in rows[label_row].items() if c <= 8}
        seasons = read_games(rows)
        for season, games in seasons.items():
            for g in games:
                if (name, season, g["week"]) in REVERSED_SCORES:
                    g["pf"], g["pa"] = g["pa"], g["pf"]
        teams.append({
            "id": slug(name), "name": name,
            "division": rows[label_row + 1][labels["Divison"]],
            "players": read_players(rows), "seasons": seasons,
        })
    if len(teams) != 16:
        raise SystemExit(f"Expected 16 teams, found {len(teams)}")
    # 2025 NFL team, age and bye for first-season contracts, made by tools/sleeper.py from Sleeper's data.
    past_file = os.path.join(ROOT, "League Data", "sleeper", "2025.json")
    if os.path.exists(past_file):
        with open(past_file, encoding="utf-8") as f:
            past = json.load(f)
        for t in teams:
            for player in t["players"]:
                if player["through"] in FIRST_SEASON_ENDS and player["name"] in past:
                    player["y2025"] = past[player["name"]]
    ids_file = os.path.join(ROOT, "League Data", "sleeper", "ids.json")
    ids = {}
    if os.path.exists(ids_file):
        with open(ids_file, encoding="utf-8") as f:
            ids = json.load(f)
        for player in (p for t in teams for p in t["players"]):
            if player["name"] in ids:
                player["sleeper"] = ids[player["name"]]
    # Owner photos in site/photos: <team id>.jpg is a square crop for the small circles,
    # <team id>-full.jpg shows the whole person on the team page.
    for t in teams:
        for field, suffix in (("photo", ".jpg"), ("photoFull", "-full.jpg")):
            if os.path.exists(os.path.join(ROOT, "site", "photos", t["id"] + suffix)):
                t[field] = f"photos/{t['id']}{suffix}"
    first_contracts = {p["name"]: p for t in teams for p in t["players"] if p["through"] in FIRST_SEASON_ENDS}
    for name, owner in TEAM_IN_2025.items():
        if name not in first_contracts or owner not in names:
            raise SystemExit(f"TEAM_IN_2025: check '{name}' (a contract signed in 2025) and '{owner}' (a team tab)")
        first_contracts[name]["team2025"] = slug(owner)
    link_opponents(teams)
    warnings = check_schedule(teams)
    saved = datetime.date.fromtimestamp(os.path.getmtime(SOURCE))
    data = {
        "updated": saved.isoformat(), "season": CURRENT_SEASON, "cap": CAP,
        "regularWeeks": REGULAR_WEEKS, "divisions": DIVISIONS,
        "teams": teams, "picks": read_picks(book, names), "awards": read_awards(book), "photos": ids,
        "legacy": read_legacy(book, names),
        "divisional": read_divisions(book, names),
    }
    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write("// Made by tools/import_sheet.py from the league sheet. Do not edit by hand.\n")
        f.write("window.LEAGUE = " + json.dumps(shown(data), indent=1) + ";\n")
    print(f"Wrote {OUTPUT}: {len(teams)} teams, {sum(len(t['players']) for t in teams)} contracted players")
    for w in warnings:
        print("Check:", w)


if __name__ == "__main__":
    main()
