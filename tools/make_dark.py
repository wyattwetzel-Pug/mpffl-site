"""Writes the dark colors for the whole site: site/dark.css.

It reads site/styles.css and site/profile.css and, for every rule that paints something light (a cream
background, a dark piece of text, a pale border), writes the same rule again under html[data-theme="dark"]
with the color turned into its dark-green counterpart. Nothing is changed in styles.css itself.
Hand-made touches live in site/dark-tweaks.css, which is loaded after this file.
publish.py runs this when the web copy is built, so the web copy is always up to date.
Run by hand with: python3 -I tools/make_dark.py
"""
import colorsys
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
SOURCES = ["styles.css", "profile.css"]
PREFIX = 'html[data-theme="dark"] '
GREEN_HUE = 150 / 360

THEME_VARS = {"bg", "card", "tint", "tone", "edge", "text", "muted", "line", "green", "green-soft", "beige", "accent", "on-green", "bad", "bad-bg", "shadow", "u", "m", "v", "k", "side", "serif", "sans"}
NAMED = {"white": "#ffffff", "black": "#000000"}
COLOR = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|\b(?:white|black)\b")
BG_PROPS = ("background", "background-color", "background-image")
FG_PROPS = ("color", "fill", "stroke", "caret-color", "text-decoration-color")
LINE_PROPS = ("border", "border-top", "border-bottom", "border-left", "border-right", "border-color",
              "border-top-color", "border-bottom-color", "border-left-color", "border-right-color",
              "outline", "outline-color", "column-rule", "border-block", "border-inline")


def parse_color(text):
    """(r, g, b, alpha) from a CSS color, or None."""
    text = NAMED.get(text.lower(), text)
    if text.startswith("#"):
        h = text[1:]
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return r, g, b, a
    m = re.match(r"rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)", text)
    if not m:
        return None
    a = m.group(4)
    alpha = 1.0 if a is None else (float(a[:-1]) / 100 if a.endswith("%") else float(a))
    return float(m.group(1)), float(m.group(2)), float(m.group(3)), alpha


def write_color(r, g, b, a):
    r, g, b = (max(0, min(255, round(v))) for v in (r, g, b))
    if a >= 0.999:
        return f"#{r:02x}{g:02x}{b:02x}"
    return f"rgba({r}, {g}, {b}, {a:.3g})"


def hsl_of(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    return h, s, l


def from_hsl(h, s, l, a):
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return write_color(r * 255, g * 255, b * 255, a)


def is_cream(h, s, l):
    """Pale warm or grey colors: the page's own cream, which becomes the deep green."""
    return s < 0.18 or (0.04 < h < 0.20 and l > 0.8)


def dark_background(c):
    r, g, b, a = c
    h, s, l = hsl_of(r, g, b)
    if l < 0.55:
        return None  # already dark (the green banners and buttons): they stay
    if s > 0.5 and 0.45 <= l <= 0.88:
        return None  # a vivid color such as gold: it stays
    new_l = 0.07 + (1 - l) * 0.30 + (0.04 if l < 0.8 else 0)
    if is_cream(h, s, l):
        return from_hsl(GREEN_HUE, 0.34, new_l, a)
    return from_hsl(h, min(s, 0.55) * 0.8, new_l + 0.03, a)


def light_text(c):
    r, g, b, a = c
    h, s, l = hsl_of(r, g, b)
    if l >= 0.5:
        return None  # already light
    new_l = 0.94 - 0.55 * l
    if s < 0.2:
        return from_hsl(GREEN_HUE, 0.14, new_l, a)
    return from_hsl(h, min(s, 0.6), min(new_l, 0.78), a)


def dark_line(c):
    r, g, b, a = c
    h, s, l = hsl_of(r, g, b)
    if l < 0.5:
        return None
    return from_hsl(GREEN_HUE, 0.26, 0.07 + (1 - l) * 0.55, a) if is_cream(h, s, l) else from_hsl(h, s * 0.7, 0.22, a)


def split_top(text, sep):
    """Splits on sep outside of brackets and quotes."""
    parts, depth, quote, cur = [], 0, "", ""
    for ch in text:
        if quote:
            cur += ch
            if ch == quote:
                quote = ""
        elif ch in "\"'":
            quote = ch
            cur += ch
        elif ch in "([":
            depth += 1
            cur += ch
        elif ch in ")]":
            depth -= 1
            cur += ch
        elif ch == sep and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    if cur.strip():
        parts.append(cur)
    return parts


def convert(prop, value, siblings):
    """The dark value for one declaration, or None when it needs none."""
    if "var(--" in value and not COLOR.search(value):
        # A color from a per-item variable (such as a salary color) must keep winning over the dark rules above it.
        if (prop in BG_PROPS or prop in FG_PROPS) and "url(" not in value and any(n not in THEME_VARS for n in re.findall(r"var\(--([\w-]+)", value)):
            return value
        return None
    if prop.startswith("--"):
        if re.search(r"text|ink|muted|fg|color|on-", prop):
            fn, kind = light_text, "fg"
        elif re.search(r"line|border|rule", prop):
            fn, kind = dark_line, "line"
        else:
            fn, kind = dark_background, "bg"
    elif prop in BG_PROPS:
        fn, kind = dark_background, "bg"
    elif prop in FG_PROPS:
        fn, kind = light_text, "fg"
    elif prop in LINE_PROPS:
        fn, kind = dark_line, "line"
    else:
        return None
    changed = False

    def swap(m):
        nonlocal changed
        c = parse_color(m.group(0))
        if not c:
            return m.group(0)
        new = fn(c)
        if new is None:
            return m.group(0)
        changed = True
        return new

    out = COLOR.sub(swap, value)
    if kind == "fg" and changed:
        # Dark text sitting on a vivid color (a gold button) keeps its color.
        for other, v in siblings:
            if other in BG_PROPS:
                # A background taken from a variable the page sets per item (a salary color) keeps its dark text.
                for name in re.findall(r"var\(--([\w-]+)", v):
                    if name not in THEME_VARS:
                        return None
                for t in COLOR.findall(v):
                    c = parse_color(t)
                    if c and dark_background(c) is None and hsl_of(*c[:3])[2] >= 0.55:
                        return None
    return out if changed else None


def parse_blocks(text, pos=0):
    """Reads rules from text starting at pos until a closing brace. Returns (items, pos)."""
    items = []
    n = len(text)
    while pos < n:
        while pos < n and text[pos] in " \t\r\n":
            pos += 1
        if pos >= n:
            break
        if text.startswith("/*", pos):
            pos = text.index("*/", pos) + 2
            continue
        if text[pos] == "}":
            return items, pos + 1
        start = pos
        # the header runs up to the next { or ; (outside quotes and brackets)
        depth, quote = 0, ""
        while pos < n:
            ch = text[pos]
            if quote:
                if ch == quote:
                    quote = ""
            elif ch in "\"'":
                quote = ch
            elif ch in "([":
                depth += 1
            elif ch in ")]":
                depth -= 1
            elif depth == 0 and ch in "{;":
                break
            pos += 1
        header = text[start:pos].strip()
        if pos >= n:
            break
        if text[pos] == ";":
            pos += 1
            items.append(("raw", header + ";"))
            continue
        pos += 1  # the {
        if header.startswith("@media") or header.startswith("@supports"):
            children, pos = parse_blocks(text, pos)
            items.append(("at", header, children))
        elif header.startswith("@"):
            depth = 1  # @font-face, @keyframes: skipped whole
            while pos < n and depth:
                if text[pos] == "{":
                    depth += 1
                elif text[pos] == "}":
                    depth -= 1
                pos += 1
        else:
            end = pos
            depth, quote = 0, ""
            while end < n:
                ch = text[end]
                if quote:
                    if ch == quote:
                        quote = ""
                elif ch in "\"'":
                    quote = ch
                elif ch in "([":
                    depth += 1
                elif ch in ")]":
                    depth -= 1
                elif depth == 0 and ch == "}":
                    break
                end += 1
            items.append(("rule", header, text[pos:end]))
            pos = end + 1
    return items, pos


def prefixed(selector):
    out = []
    for part in split_top(selector, ","):
        part = part.strip()
        if not part or part.startswith(":root") or part == "html":
            continue
        out.append(part if part.startswith("html[") else PREFIX + part)
    return ", ".join(out)


def emit(items, indent=""):
    lines = []
    for item in items:
        if item[0] == "rule":
            _, selector, body = item
            sel = prefixed(selector)
            if not sel:
                continue
            decls = []
            for d in split_top(body, ";"):
                if ":" not in d:
                    continue
                prop, value = d.split(":", 1)
                decls.append((prop.strip().lower(), value.strip()))
            kept = []
            for prop, value in decls:
                new = convert(prop, value, decls)
                if new is not None:
                    kept.append(f"{prop}: {new}")
            if kept:
                lines.append(f"{indent}{sel} {{ {'; '.join(kept)}; }}")
        elif item[0] == "at":
            inner = emit(item[2], indent + "  ")
            if inner:
                lines.append(f"{indent}{item[1]} {{")
                lines.extend(inner)
                lines.append(f"{indent}}}")
    return lines


def build():
    out = ["/* Made by tools/make_dark.py from styles.css and profile.css. Do not edit; put changes in dark-tweaks.css. */"]
    for name in SOURCES:
        with open(os.path.join(SITE, name), encoding="utf-8") as f:
            items, _ = parse_blocks(f.read())
        out.append(f"/* from {name} */")
        out.extend(emit(items))
    return "\n".join(out) + "\n"


def main(target=None):
    css = build()
    path = target or os.path.join(SITE, "dark.css")
    with open(path, "w", encoding="utf-8") as f:
        f.write(css)
    return len(css)


if __name__ == "__main__":
    print(f"dark.css: {main()} characters")
