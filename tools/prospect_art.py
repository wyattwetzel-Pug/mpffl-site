"""Find the school logo and player photo for each rookie prospect in site/prospects.js, from ESPN's public pages.

Only the picture addresses are saved (site/prospect-art.js); the pictures load from ESPN when the page shows them.
Run it again after changing the prospect list:
    python3 -I "tools/prospect_art.py"
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import espn  # noqa: E402
from sleeper import key  # noqa: E402

ROOT = os.path.dirname(HERE)
LIST = os.path.join(ROOT, "site", "prospects.js")
OUTPUT = os.path.join(ROOT, "site", "prospect-art.js")
SCHOOLS = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?limit=1000"
SEARCH = "https://site.web.api.espn.com/apis/common/v3/search?"


def exists(url):
    try:
        request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "MPFFL-site"})
        with urllib.request.urlopen(request, timeout=25):
            return True
    except urllib.error.HTTPError:
        return False


def main():
    with open(LIST, encoding="utf-8") as f:
        text = f.read()
    prospects = json.loads(text[text.index("{"):text.rindex("}") + 1])["players"]
    teams = {}
    for entry in espn.fetch(SCHOOLS)["sports"][0]["leagues"][0]["teams"]:
        teams.setdefault(entry["team"]["location"], entry["team"])
    logos, photos = {}, {}
    for name, _, school in prospects:
        team = teams.get(school)
        if not team:
            print("Check: no logo for", school)
            continue
        logos[school] = team["logos"][0]["href"]
        query = urllib.parse.urlencode({"query": name, "type": "player", "sport": "football", "limit": 10})
        # The photo must belong to a college player with this name at this school, not a namesake.
        found = [item for item in espn.fetch(SEARCH + query).get("items", [])
                 if item.get("league") == "college-football" and key(item.get("displayName", "")) == key(name)
                 and any((t.get("core") or {}).get("id") == team["id"] for t in item.get("teamRelationships", []))]
        photo = (found[0].get("headshot") or {}).get("href") if len(found) == 1 else None
        if photo and exists(photo):
            photos[name] = photo
        else:
            print("Check: no photo for", name, f"({school})")
    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write("// Made by tools/prospect_art.py. Do not edit.\n")
        f.write("window.PROSPECT_ART = " + json.dumps({"schools": logos, "photos": photos}, separators=(",", ":")) + ";\n")
    print(f"{len(logos)} school logos and {len(photos)} of {len(prospects)} photos saved")


if __name__ == "__main__":
    main()
