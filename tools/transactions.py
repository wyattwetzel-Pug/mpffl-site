"""Read this season's adds, drops, waiver claims and trades from the league's public ESPN pages.

No password or login is used, and only team numbers and players are kept (never the ESPN member list).
The local server calls latest() while the site is open. To refresh the saved copy by hand:
    python3 -I "tools/transactions.py"
"""
import datetime
import json
import os
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import espn  # noqa: E402

SNAPSHOT = os.path.join(espn.ROOT, "site", "transactions.js")
BATCH = 50  # players asked about at a time
LOCK = threading.Lock()


def week_list(week):
    """One week's raw transaction records. Earlier weeks hardly change, so they are read less often."""
    return espn.fetch(f"{espn.LEAGUE_URL}?view=mTransactions2&scoringPeriodId={week}").get("transactions", [])


def player_cards(player_ids):
    """Each player's details and ESPN's history of them, which is where the players in a trade are listed."""
    cards = []
    for start in range(0, len(player_ids), BATCH):
        selection = {"players": {"filterIds": {"value": player_ids[start:start + BATCH]}}}
        cards += espn.fetch(espn.LEAGUE_URL + "?view=kona_playercard", selection).get("players", [])
    return cards


def completed(records):
    """The records that actually changed a roster, newest first.

    Returns tuples of (record, kind), where kind is "trade", "waiver", "free" or "drop".
    """
    # Owners' objections are also recorded as vetoes, so a trade is only called off if it was never upheld.
    upheld = {r.get("relatedTransactionId") for r in records if r.get("type") == "TRADE_UPHOLD"}
    vetoed = {r.get("relatedTransactionId") for r in records if r.get("type") == "TRADE_VETO"} - upheld
    found, trades = [], set()
    for r in records:
        moves = {item["type"] for item in r.get("items") or []}
        if r.get("status") != "EXECUTED":
            continue
        if r.get("type") == "TRADE_ACCEPT" and "TRADE" in moves:
            same = r.get("relatedTransactionId") or r["id"]
            if same in vetoed or r["id"] in vetoed or same in trades:
                continue
            trades.add(same)
            found.append((r, "trade"))
        elif r.get("type") in ("WAIVER", "FREEAGENT", "ROSTER") and moves & {"ADD", "DROP"}:
            kind = "waiver" if r["type"] == "WAIVER" else "free" if "ADD" in moves else "drop"
            found.append((r, kind))
    return sorted(found, key=lambda pair: -when(pair[0]))


def when(record):
    return record.get("processDate") or record.get("proposedDate") or 0


def sides(record, kind, players):
    """What each team involved got and gave up."""
    teams = {}
    for item in record.get("items") or []:
        move = item["type"]
        number = item.get("toTeamId") if move in ("ADD", "TRADE") else item.get("fromTeamId")
        if move not in ("ADD", "DROP", "TRADE") or number not in espn.TEAMS:
            continue
        side = teams.setdefault(number, {"team": espn.TEAMS[number], "got": [], "dropped": []})
        side["dropped" if move == "DROP" else "got"].append(players.get(item["playerId"], {"name": "Unknown player", "pos": "", "nfl": ""}))
    if kind == "trade":  # a team that only sent players still appears, with nothing received
        for item in record.get("items") or []:
            number = item.get("fromTeamId")
            if item["type"] == "TRADE" and number in espn.TEAMS:
                teams.setdefault(number, {"team": espn.TEAMS[number], "got": [], "dropped": []})
    return list(teams.values())


def build():
    status = espn.fetch(espn.LEAGUE_URL + "?view=mStatus")
    week = min(status["scoringPeriodId"], status["status"].get("finalScoringPeriod", 18))
    records = {}
    for number in range(1, week + 1):
        age = 300 if number >= week - 1 else 6 * 3600
        for r in espn.cached(f"transactions-{number}", age, lambda n=number: week_list(n)):
            records[r["id"]] = r
    # Players in any record, plus everyone drafted or on a roster: a trade can involve one with no other move.
    named = {item["playerId"] for r in records.values() for item in r.get("items") or []}
    league = espn.fetch(espn.LEAGUE_URL + "?view=mRoster&view=mDraftDetail")
    named |= {entry["playerId"] for team in league["teams"] for entry in team["roster"]["entries"]}
    named |= {pick["playerId"] for pick in league.get("draftDetail", {}).get("picks", [])}
    involved = sorted(player for player in named if player > 0)
    pro = espn.cached("pro", 6 * 3600, lambda: espn.fetch(f"{espn.API}?view=proTeamSchedules_wl"))["settings"]["proTeams"]
    codes = {t["id"]: t["abbrev"].upper() for t in pro}
    ids = espn.cached("sleeper", 24 * 3600, espn.sleeper_ids)
    players = {}
    for card in player_cards(involved):
        p = card["player"]
        pos = espn.POSITIONS.get(p.get("defaultPositionId"), "")
        nfl = codes.get(p.get("proTeamId"), "FA") if p.get("proTeamId") else "FA"
        players[p["id"]] = {"name": p["fullName"], "pos": pos, "nfl": nfl,
                            "sleeper": espn.sleeper_id(ids, p["id"], p["fullName"], pos, nfl)}
        for r in card.get("transactions") or []:
            # The history's copy of a trade lists the players; the weekly list's copy may not.
            if r.get("type") == "TRADE_ACCEPT" and r.get("items") and not records.get(r["id"], {}).get("items"):
                records[r["id"]] = r
    entries = []
    for record, kind in completed(list(records.values())):
        involved_sides = sides(record, kind, players)
        if involved_sides:
            entries.append({"id": record["id"], "at": when(record), "week": record.get("scoringPeriodId"), "kind": kind, "sides": involved_sides})
    # Anything ESPN marked as upheld whose players could not be found, so the page can say so.
    shown = {r.get("relatedTransactionId") for r, kind in completed(list(records.values())) if kind == "trade"}
    upheld = {r.get("relatedTransactionId") for r in records.values() if r.get("type") == "TRADE_UPHOLD"}
    now = datetime.datetime.now(datetime.timezone.utc)
    return {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "season": espn.SEASON, "entries": entries,
            "missingTrades": len(upheld - shown - {None})}


def save(data):
    """A copy the site can show when it is opened without the local server."""
    text = "// Made by tools/transactions.py. Do not edit.\nwindow.TRANSACTIONS = " + json.dumps(data, separators=(",", ":")) + ";\n"
    with open(SNAPSHOT + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(SNAPSHOT + ".tmp", SNAPSHOT)


def saved():
    if not os.path.exists(SNAPSHOT):
        return None
    with open(SNAPSHOT, encoding="utf-8") as f:
        text = f.read()
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def latest(max_age=300):
    """Fresh transactions from ESPN, at most every few minutes. Falls back to the last copy, marked stale."""
    with LOCK:
        def refresh():
            try:
                data = build()
                save(data)
                return data
            except Exception as problem:  # network trouble or a change at ESPN
                print(f"Could not read ESPN transactions: {problem}")
                old = saved()
                if old is None:
                    raise
                return dict(old, stale=True)
        return espn.cached("transaction-list", max_age, refresh)


def main():
    data = build()
    save(data)
    kinds = {}
    for entry in data["entries"]:
        kinds[entry["kind"]] = kinds.get(entry["kind"], 0) + 1
    print(f"{len(data['entries'])} transactions saved: {kinds}; trades without players: {data['missingTrades']}")


if __name__ == "__main__":
    main()
