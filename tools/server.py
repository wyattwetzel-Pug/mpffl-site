"""Run the MPFFL site on this computer and save recorded trades, cuts, the auction, the rookie draft and team ranks.

Start it by double-clicking "Start MPFFL.command". Only this computer can reach it.
While it runs, this week's lineups, matchups and free agents are read from ESPN (see espn.py), and the
season's transactions (see transactions.py).
Records are kept in records/moves.json, auction.json, draft.json and ranks.json, with a backup made before every change.
"""
import argparse
import datetime
import functools
import http.server
import json
import os
import sys
import threading
import webbrowser

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import espn  # noqa: E402
import transactions  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
RECORDS = os.path.join(ROOT, "records")
MOVES = os.path.join(RECORDS, "moves.json")
# Saved as a whole after each change: the part of the request that holds it, and what a sound one contains.
SAVED = {"auction": ("sales", list), "draft": ("drafts", dict), "ranks": ("teams", dict)}
BACKUPS = 200  # these save after every bid, pick or rank, so only the newest copies are kept
LOCK = threading.Lock()
LIMIT = 2_000_000


def read_records():
    if not os.path.exists(MOVES):
        return {"revision": 0, "moves": []}
    with open(MOVES, encoding="utf-8") as f:
        return json.load(f)


def write_file(path, text):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)


def save_records(records):
    os.makedirs(os.path.join(RECORDS, "backups"), exist_ok=True)
    if os.path.exists(MOVES):
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        with open(MOVES, encoding="utf-8") as f:
            write_file(os.path.join(RECORDS, "backups", f"moves-{stamp}.json"), f.read())
    text = json.dumps(records, indent=1)
    write_file(MOVES, text)
    publish(text)


def read_saved(kind):
    path = os.path.join(RECORDS, f"{kind}.json")
    if not os.path.exists(path):
        return {"revision": 0, kind: None}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_saved(kind, saved):
    path = os.path.join(RECORDS, f"{kind}.json")
    folder = os.path.join(RECORDS, "backups")
    os.makedirs(folder, exist_ok=True)
    if os.path.exists(path):
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        with open(path, encoding="utf-8") as f:
            write_file(os.path.join(folder, f"{kind}-{stamp}.json"), f.read())
        old = sorted(name for name in os.listdir(folder) if name.startswith(f"{kind}-") and name.endswith(".json"))
        for name in old[:-BACKUPS]:
            os.remove(os.path.join(folder, name))
    write_file(path, json.dumps(saved, indent=1))


def publish(text):
    """A copy the site can read even when opened by double-clicking index.html."""
    write_file(os.path.join(SITE, "moves.js"), f"// Made by tools/server.py. Do not edit.\nwindow.MOVES = {text};\n")


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def local_request(self):
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (origin is None or origin in {f"http://{h}" for h in hosts})

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not self.local_request():
            return self.reply(403, {"error": "This site only answers this computer."})
        if self.path.split("?")[0] == "/api/moves":
            with LOCK:
                return self.reply(200, read_records())
        kind = self.path.split("?")[0][len("/api/"):]
        if self.path.startswith("/api/") and kind in SAVED:
            with LOCK:
                return self.reply(200, read_saved(kind))
        if self.path.split("?")[0] == "/api/espn":
            try:
                data = espn.latest()
            except Exception:
                return self.reply(502, {"error": "ESPN could not be read."})
            return self.reply(200, data)
        if self.path.split("?")[0] == "/api/transactions":
            try:
                data = transactions.latest()
            except Exception:
                return self.reply(502, {"error": "ESPN could not be read."})
            return self.reply(200, data)
        return super().do_GET()

    def do_POST(self):
        if not self.local_request() or self.headers.get("Content-Type") != "application/json":
            return self.reply(403, {"error": "Request refused."})
        kind = self.path[len("/api/"):]
        if self.path != "/api/moves" and not (self.path.startswith("/api/") and kind in SAVED):
            return self.reply(404, {"error": "Not found."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= LIMIT:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if kind in SAVED:
                return self.post_saved(kind, body)
            moves = body["moves"]
            if not isinstance(moves, list) or not all(isinstance(m, dict) and "id" in m for m in moves):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {"error": "The record could not be read."})
        with LOCK:
            current = read_records()
            if body.get("revision") != current["revision"]:
                return self.reply(409, {"error": "The records changed in another window. Reload the page and try again."})
            records = {"revision": current["revision"] + 1, "moves": moves}
            save_records(records)
        return self.reply(200, records)

    def post_saved(self, kind, body):
        content = body[kind]
        part, shape = SAVED[kind]
        if not isinstance(content, dict) or not isinstance(content.get(part), shape):
            raise ValueError
        with LOCK:
            current = read_saved(kind)
            if body.get("revision") != current["revision"]:
                return self.reply(409, {"error": f"The {kind} changed in another window.", **current})
            saved = {"revision": current["revision"] + 1, kind: content}
            write_saved(kind, saved)
        return self.reply(200, {"revision": saved["revision"]})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8130)
    parser.add_argument("--open", action="store_true", help="open the site in the web browser")
    args = parser.parse_args()
    publish(json.dumps(read_records(), indent=1))
    address = f"http://127.0.0.1:{args.port}/"
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), functools.partial(Handler, directory=SITE))
    except OSError:
        print(f"The site may already be running. Opening {address}")
        if args.open:
            webbrowser.open(address)
        return
    print(f"MPFFL is running at {address}\nKeep this window open. Press Control-C to stop.")
    if args.open:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
