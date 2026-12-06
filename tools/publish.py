"""Build the copy of the site that goes on the web, in dist/.

    python3 -I "tools/publish.py"

It copies site/, switches on the view-only online mode, removes hidden details from photos, and writes
the files the online copy reads in place of the local server. GitHub runs it (.github/workflows/publish.yml)
after fetching fresh scores from ESPN. Nothing here uploads anything.
"""
import os
import shutil
import struct
import importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
_spec = importlib.util.spec_from_file_location("make_dark", os.path.join(ROOT, "tools", "make_dark.py"))
make_dark = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(make_dark)
DIST = os.path.join(ROOT, "dist")
FLAG = "<script>window.MPFFL_ONLINE = true;</script>\n  "
FIRST_SCRIPT = '<script src="data.js"></script>'
# Where a camera or editor notes things such as the device, date or place: JPEG segments and PNG chunks.
JPEG_NOTES = {0xE1, 0xED, 0xFE}
PNG_NOTES = {b"eXIf", b"tEXt", b"iTXt", b"zTXt", b"tIME"}


def clean_jpeg(data):
    kept, at = [data[:2]], 2
    while at + 4 <= len(data) and data[at] == 0xFF and data[at + 1] != 0xDA:
        end = at + 2 + struct.unpack(">H", data[at + 2:at + 4])[0]
        if data[at + 1] not in JPEG_NOTES:
            kept.append(data[at:end])
        at = end
    return b"".join(kept) + data[at:]  # the picture itself starts here


def clean_png(data):
    kept, at = [data[:8]], 8
    while at + 12 <= len(data):
        end = at + 12 + struct.unpack(">I", data[at:at + 4])[0]
        if data[at + 4:at + 8] not in PNG_NOTES:
            kept.append(data[at:end])
        at = end
    return b"".join(kept)


def read(path, mode="r"):
    with open(path, mode, encoding=None if "b" in mode else "utf-8") as f:
        return f.read()


def write(path, content):
    with open(path, "wb" if isinstance(content, bytes) else "w", encoding=None if isinstance(content, bytes) else "utf-8") as f:
        f.write(content)


def main():
    shutil.rmtree(DIST, ignore_errors=True)  # dist/ is only ever made by this script
    shutil.copytree(SITE, DIST, ignore=shutil.ignore_patterns(".*", "*.tmp"))
    make_dark.main(os.path.join(DIST, "dark.css"))  # the dark colors are always rebuilt from the light ones

    photos = 0
    for folder, _, names in os.walk(os.path.join(DIST, "photos")):
        for name in names:
            path = os.path.join(folder, name)
            clean = clean_jpeg if name.lower().endswith((".jpg", ".jpeg")) else clean_png if name.lower().endswith(".png") else None
            if clean:
                write(path, clean(read(path, "rb")))
                photos += 1

    page = os.path.join(DIST, "index.html")
    html = read(page)
    if html.count(FIRST_SCRIPT) != 1:
        raise SystemExit("index.html has changed: publish.py could not switch on the online mode.")
    write(page, html.replace(FIRST_SCRIPT, FLAG + FIRST_SCRIPT))

    # The online copy reads these where the local server would answer.
    for name in ("espn", "transactions"):
        text = read(os.path.join(SITE, f"{name}.js"))
        write(os.path.join(DIST, f"{name}.json"), text[text.index("{"):text.rindex("}") + 1])
    ranks = os.path.join(ROOT, "records", "ranks.json")
    if os.path.exists(ranks):
        shutil.copyfile(ranks, os.path.join(DIST, "ranks.json"))

    print(f"Web copy built in dist/ ({photos} photos cleaned).")


if __name__ == "__main__":
    main()
