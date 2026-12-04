"""Paint the green helmet's shell in other colors: writes site/art/helmets/<color>.png.

The gold face mask, the gold laurel, the white stripe and the shading stay as they are. To change or add a
color, edit SHELLS, run this, and give a team the color in site/helmets.js. Needs Pillow.
"""
import colorsys
import os

from PIL import Image

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site", "art", "helmets")

SHELLS = {
    "red": (196, 30, 40),
    "orange": (232, 110, 20),
    "yellow": (242, 205, 30),
    "lime": (122, 200, 40),
    "teal": (0, 138, 140),
    "sky": (90, 180, 232),
    "blue": (28, 84, 196),
    "navy": (22, 36, 84),
    "purple": (98, 46, 150),
    "pink": (232, 92, 160),
    "maroon": (112, 24, 44),
    "brown": (112, 70, 36),
    "black": (28, 28, 30),
    "silver": (160, 167, 176),
}


def green_ness(r, g, b):
    """How much a pixel belongs to the green shell, 0 to 1."""
    hue, saturation, value = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    degrees = hue * 360
    by_hue = min(1, max(0, (degrees - 62) / 16), max(0, (200 - degrees) / 20))
    return by_hue * min(1, max(0, (saturation - 0.10) / 0.15)) * min(1, max(0, (0.82 - value) / 0.12))


def save(picture, name):
    """256 colors are plenty at the size a helmet is shown, and keep each file small."""
    picture.quantize(256, method=Image.Quantize.FASTOCTREE).save(os.path.join(ART, f"{name}.png"), optimize=True)


def main():
    base = Image.open(os.path.join(ART, "green.png")).convert("RGBA")
    pixels = list(base.getdata())
    weights = [green_ness(r, g, b) if a else 0 for r, g, b, a in pixels]
    light = sorted(0.3 * p[0] + 0.6 * p[1] + 0.1 * p[2] for p, w in zip(pixels, weights) if w > 0.9)
    middle = light[len(light) // 2]  # the shell's ordinary brightness
    for name, color in SHELLS.items():
        painted = []
        for (r, g, b, a), weight in zip(pixels, weights):
            if not weight:
                painted.append((r, g, b, a))
                continue
            shade = (0.3 * r + 0.6 * g + 0.1 * b) / middle
            if shade <= 1:
                new = [c * shade for c in color]
            else:  # shine: toward white
                shine = min(0.75, (shade - 1) * 0.3)
                new = [c + (255 - c) * shine for c in color]
            painted.append(tuple(round(old + (min(255, n) - old) * weight) for old, n in zip((r, g, b), new)) + (a,))
        out = Image.new("RGBA", base.size)
        out.putdata(painted)
        save(out, name)
    print(f"{len(SHELLS)} helmets painted.")


if __name__ == "__main__":
    main()
