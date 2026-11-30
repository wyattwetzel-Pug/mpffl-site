"""Read an .xlsx with the standard library and dump each sheet's cells as text."""
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def load(path):
    """Return a list of (sheet name, {(row, column letters): (value, formula)})."""
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    sheets = []
    for s in ET.fromstring(z.read("xl/workbook.xml")).find("m:sheets", NS):
        target = rels[s.get(RID)].lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        cells = {}
        for c in ET.fromstring(z.read(target)).iter("{%s}c" % NS["m"]):
            col, row = re.match(r"([A-Z]+)(\d+)", c.get("r")).groups()
            v = c.find("m:v", NS)
            f = c.find("m:f", NS)
            kind = c.get("t")
            if kind == "inlineStr":
                value = "".join(t.text or "" for t in c.iter("{%s}t" % NS["m"]))
            elif v is None:
                value = ""
            elif kind == "s":
                value = shared[int(v.text)]
            else:
                value = v.text or ""
                if re.fullmatch(r"-?\d+\.\d+(E-?\d+)?", value):
                    value = "%g" % round(float(value), 4)
            if value.strip():
                cells[(int(row), col)] = (value.strip(), f.text if f is not None else None)
        sheets.append((s.get("name"), cells))
    return sheets


def column_number(col):
    n = 0
    for ch in col:
        n = n * 26 + ord(ch) - 64
    return n


if __name__ == "__main__":
    wanted = sys.argv[2:]
    for name, cells in load(sys.argv[1]):
        if wanted and name.strip() not in wanted:
            continue
        formulas = sum(1 for _, f in cells.values() if f)
        print(f"=== {name} ({len(cells)} cells, {formulas} formulas)")
        for row in sorted({r for r, _ in cells}):
            items = sorted(((column_number(c), c, cells[(r, c)][0]) for r, c in cells if r == row))
            print(row, " | ".join(f"{c}:{v}" for _, c, v in items))
