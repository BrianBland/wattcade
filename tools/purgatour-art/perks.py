"""Perks (post-boss picks): relic icons, the hero's race kits (jersey perks) and kit overlays, and the Domestique drone.

Hand-authored in the master palette with the character conventions (light from the top left, full dark outline):
- relic(kind, fr)       24 x 24 icon, 4 frames (bob + a glint that walks across it); cards, plinths and the HUD use it.
- kit(img, kind, bob)   repaints a finished hero frame in a race kit: the team-blue jersey and cap plus the stance cloth
                        (tabard, hood and cape, scarf, robe) take the kit's ramp; polka dots and rainbow bands are patterns.
- overlay(kind, f, fr)  accessory frames aligned to the 32 x 32 hero frame: ('under', 'over') pairs, so a rotor slung on the
                        back can sit behind the body when the hero faces the camera.
- drone(fr)             the Domestique: a bidon with rotor wings that follows the hero and shoots.
"""
from PIL import Image
from kit2 import R
from chars import outline, hx, KEY
from pal import C, grid
import gear as GR

KITS = ['green', 'polka', 'yellow', 'rainbow']

# ------------------------------------------------------------------ race kits
KIT_RAMP = {
    'yellow': R('#7a5a0c', '#c89a14', '#f4d22c', '#fff39a'),
    'green': R('#16461f', '#23753a', '#3dae4e', '#9ae68a'),
    'polka': [C(8), C(9), C(10), C(11)],
    'rainbow': [C(8), C(9), C(10), C(11)],
}
DOT = [C(19), C(20), C(21)]
# the five world-champion bands, top to bottom: blue, red, black, yellow, green
BANDS = [hx('#2f6ad8'), hx('#d0303a'), hx('#1a1620'), hx('#f4d22c'), hx('#2f9a44')]
# cloth colours a kit repaints, with their step on a 4-step ramp (0 dark .. 3 light); -1 = one step below dark
def _lv():
    G = GR.G; m = {}
    for k, v in (('q', 0), ('j', 1), ('J', 2), ('c', 1), ('C', 2), ('D', 0), ('L', 3)): m[KEY[k][:3]] = v   # team blue jersey and cap
    for k, v in (('u', 0), ('t', 1), ('T', 2)): m[G[k][:3]] = v                                          # Vanguard tabard (and the jersey's red band)
    for k, v in (('O', -1), ('o', 0), ('f', 1), ('F', 2)): m[G[k][:3]] = v                              # Ranger hood and cape
    for k, v in (('I', -1), ('i', 0), ('p', 1), ('P', 2)): m[G[k][:3]] = v                              # Arcanist hood and robe
    for k, v in (('3', 1), ('2', 2), ('1', 3)): m[G[k][:3]] = v                                          # Skirmisher scarf
    return m
CLOTH = _lv()

def _dim(c, k=.62): return (int(c[0] * k), int(c[1] * k), int(c[2] * k), 255)

def kit(img, kind, bob=0):
    """Repaint a hero frame in a race kit. bob = 1 on the raised walk frames (patterns follow the body)."""
    im = img.copy(); px = im.load(); ramp = KIT_RAMP[kind]
    for y in range(im.height):
        for x in range(im.width):
            p = px[x, y]
            if not p[3]: continue
            lv = CLOTH.get(p[:3])
            if lv is None: continue
            c = _dim(ramp[0]) if lv < 0 else ramp[lv]
            yy = y + bob   # body-relative row
            if kind == 'polka' and lv >= 1 and yy >= 14 and (x + 2 * ((yy - 14) // 3 % 2)) % 4 == 1 and (yy - 14) % 3 == 1:
                c = DOT[min(2, lv)]
            if kind == 'polka' and lv >= 0 and yy < 12 and (x + yy) % 4 == 0 and yy % 2 == 0:
                c = DOT[1]
            if kind == 'rainbow' and 17 <= yy <= 21:
                c = BANDS[yy - 17] if lv >= 1 else _dim(BANDS[yy - 17], .7)
            px[x, y] = c
    return im

# ------------------------------------------------------------------ kit overlays, aligned to the hero frame
# stamps in the hero's head/body box; keys below. Drawn then outlined so they read against the body.
OK = {'w': C(11), 'W': C(10), 'v': C(9), 'n': C(7), 'm': C(5), 'k': C(2), 'e': C(0),
      'g': C(22), 'G': C(23), 'Y': C(24), 'y': C(25), 'b': hx('#1e3048'), 'B': hx('#36557a'), 'u': hx('#6a93b8'), 'U': hx('#cfe8ff'),
      'r': C(20), 'R': C(21), 'L': hx('#fff4c0'), 'l': hx('#ffd45a'), 'c': C(9), 'a': C(14), 'A': C(16), 'x': C(13), 's': C(10), 'S': C(11)}
OV = {
    # aero helmet: a long teardrop shell over the cap with a smoked visor
    'aero': {
        'd': ('over', (8, 2), ["....nvwwwvn.....", "...nvwwWWwvn....", "..nvwWWWWWWvn...", "..mnvvvvvvvvm...", "..bBBuUUBBBBb...", "..kbbbbbbbbbk..."]),
        'r': ('over', (4, 2), [".......nvwwwvn...", "....nnvwwWWWwvn..", ".mnnvvwWWWWWWWvn.", "mmnnvvvvvvvvvvvm.", "......kbbBuUUb...", ".......kbbbbb...."]),
        'u': ('over', (8, 2), ["....nvwwwvn.....", "...nvwwWWwvn....", "..nvwWWWWWWvn...", "..mnvvwWWvvvm...", "...mnnvvvvnm....", ".....mnnnnm.....", "......mnnm......", ".......mm......."]),
    },
    # helmet lamp: gold-rimmed lamp on the brow; battery pack with a red tell-tale on the back
    'headlamp': {
        'd': ('over', (12, 4), ["kGYYGk..", "GlLLlG..", "gYllYg..", ".kggk..."]),
        'r': ('over', (17, 4), ["kGYG", "GLLl", "gYlY", ".kg."]),
        'u': ('over', (14, 5), ["kmmk", "kmRk"]),
    },
    # musette: a cotton feed bag on a strap across the body
    'musette': {
        'd': ('over', (10, 16), ["a.........", ".a........", "..a.......", "...a......", "....a.....", ".....aSSSs", ".....SSSSs", ".....RRRRr", ".....SSSSs", ".....sssss"]),
        'r': ('under', (8, 17), ["...a", "..a.", "SSs.", "SSs.", "RRr.", "SSs.", "sss."]),
        'u': ('over', (8, 16), [".........a", "........a.", ".......a..", "......a...", ".....a....", "SSSsa.....", "SSSs......", "RRRr......", "SSSs......", "ssss......"]),
    },
    # Disc Brakes: a steel rotor slung on the back; seen behind the shoulders from the front
    'discs': {
        'd': ('under', (9, 13), ["...nvvvvn...", ".nvwnnnnwvn.", "nvn......nvn", "vn........nv", "n..........n"]),
        'r': ('under', (6, 15), [".nvvn.", "nvgGvn", "vgkkGv", "vGkkgn", "nvggvm", ".nmmm."]),
        'u': ('over', (10, 14), ["...nvvvvn...", ".nvwvnnvwvn.", "nvwkvggvkwvn", "vwvgGkkGgvvm", "vvkGkeekGkvm", "nvvgGkkGgvmm", "nvkvggggvkmm", ".nvvvkkvvmm.", "...nmmmmm..."]),
    },
}

def overlay(kind, f, fr=0):
    """(under, over) 32 x 32 images for an accessory perk on facing f ('d', 'r', 'u') and walk frame fr."""
    bob = 1 if fr in (1, 3) else 0
    under = Image.new('RGBA', (32, 32)); over = Image.new('RGBA', (32, 32))
    layer, (x, y), rows = OV[kind][f]
    tgt = under if layer == 'under' else over
    grid(rows, OK, at=(x + (1 if f == 'r' else 0), y - bob), img=tgt)
    return outline(under), outline(over)
