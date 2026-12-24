"""Pickups and enemy projectiles in the round-14 style (master palette, top-left light, selective outlines)."""
import os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from pal import *
from PIL import Image

def hexc(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) + (255,)
LK = {'k': 1, 'm': 4, 'n': 6, 'v': 9, 'w': 11, 'W': 10, 'p': 27, 'q': 28, 'u': 29, 'r': 19, 'R': 21, 'D': 20, 'g': 22, 'G': 23, 'Y': 24, 'y': 25,
      'b': 13, 'B': 15, 'f': 30, 'F': 31}
def art_l(rows):
    h = len(rows); w = max(len(r) for r in rows); im = Image.new('RGBA', (w, h)); px = im.load()
    for y, r in enumerate(rows):
        for x, ch in enumerate(r):
            if ch not in '. ': px[x, y] = C(LK[ch]) if isinstance(LK[ch], int) else hexc(LK[ch])
    return selout(pad(im))

def shade(nx, ny, ramp):
    """stepped top-left light on a surface normal; ramp dark..bright"""
    l = -nx * .7 - ny * .7
    return ramp[0] if l < -.35 else ramp[1] if l < .25 else ramp[2] if l < .7 else ramp[3]

# --- bidon (heal): blue bottle, white label band with a red stripe
BIDON = ["..nv...",
         "..nv...",
         ".nvwvn.",
         "nvwwvvn",
         "mnnnnnm",
         "quuuuqp",
         "quwuuqp",
         "quwuuqp",
         "vwwwwvn",
         "vRRRRDr",
         "vwwwwvn",
         "quwuuqp",
         "quuuuqp",
         "pqqqqpp"]

# --- key (gold)
KEY = [".GYYG..",
       "GY..gG.",
       "Y....g.",
       "G....g.",
       "gG..gg.",
       ".gGGg..",
       "..YG...",
       "..YG...",
       "..YGgg.",
       "..YG...",
       "..YGgG.",
       "..YGg..",
       "..gg..."]

# --- gear: jersey (armor), cycling shoe (boots); helmet and ring are generated
JERSEY = ["..qqu...uqp..",
          ".quuuw.wuuup.",
          "quuuuuwuuuuup",
          "quuuuuvuuuuup",
          "wwwwwwvwwwwwv",
          "RRRRRRvRRRRRD",
          "pp.quuvuup.pp",
          "...quuvuup...",
          "...quuvuup...",
          "...quuvuup...",
          "...vwwvwwv...",
          "...pqqqqqp..."]
SHOE = ["..vw.........",
        ".vwwvn.......",
        ".vwmwwvn.....",
        ".wwwwwwwwvn..",
        ".wwRRRwwwwvn.",
        ".wwwwwwwwwwwn",
        "kkkkkkkkkkkkk",
        "...mnm..mnm.."]

def helmet():
    W, H = 15, 10; im = Image.new('RGBA', (W, H)); px = im.load(); cx, cy = 7, 8.6
    red = [C(19), C(20), C(21), hexc('#ff7a6a')]
    for y in range(H):
        for x in range(W):
            dx, dy = (x + .5 - cx) / 7.2, (y + .5 - cy) / 8.2
            if dx * dx + dy * dy > 1 or y > 8: continue
            c = shade(dx, dy, red)
            if y in (3, 4, 5) and (x - 1) % 3 == 0 and 2 < x < 13 and dx * dx + dy * dy < .7: c = C(2)   # vents
            if y == 8: c = C(4)                                                                         # rim
            px[x, y] = c
    for x in (3, 4, 10, 11): px[x, 9] = C(6)   # strap stubs
    return selout(pad(im))

def ring():
    W = 11; im = Image.new('RGBA', (W, W)); px = im.load(); c0 = 5
    gold = [C(22), C(23), C(24), C(25)]
    for y in range(W):
        for x in range(W):
            dx, dy = x - c0, (y - c0 - 1) * 1.15; d = math.hypot(dx, dy)
            if 2.6 < d < 4.6 and y > 1: px[x, y] = shade(dx / 4, dy / 4, gold) if d > 3.4 else shade(-dx / 4, -dy / 4, gold)
    gem = ["..D..", ".DRR.", "DRwRr", ".rRr.", "..r.."]
    for y, r in enumerate(gem):
        for x, ch in enumerate(r):
            if ch != '.': px[3 + x, y] = C(LK[ch])
    return selout(pad(im))

def chainring(frame=0):
    """coin: a gold chainring, 8 teeth, turning (frames squash horizontally)"""
    S = 11; sq = [1, .72, .38, .72][frame]; im = Image.new('RGBA', (S, S)); px = im.load(); c = 5
    gold = [C(22), C(23), C(24), C(25)]
    for y in range(S):
        for x in range(S):
            dx = (x - c) / max(sq, .2); dy = y - c; d = math.hypot(dx, dy); a = math.atan2(dy, dx)
            tooth = (math.cos(a * 8) > .35)
            if (2.2 < d < 4.4) or (4.4 <= d < 5.4 and tooth):
                px[x, y] = shade(dx / 5, dy / 5, gold)
                if frame == 2 and abs(x - c) <= 1: px[x, y] = gold[1 if x >= c else 2]
            elif d <= 2.2 and frame != 2: pass
    return selout(pad(im))

# --- enemy bullets: hot pink-red, a ramp no player element uses, dark ring so they read on any floor
EN = ['#3a0a1e', '#a8163e', '#ff3d6a', '#ffb3c4', '#fff2f5']
    S = int(r * 2 + 3); c = (S - 1) / 2; im = Image.new('RGBA', (S, S)); px = im.load()
    core = r * (.42 if frame == 0 else .3)
    for y in range(S):
        for x in range(S):
            dx, dy = x - c, y - c; d = math.hypot(dx, dy)
            if d > r + .5: continue
            if d > r - .6: px[x, y] = R[0]
            elif d > r - 1.6: px[x, y] = R[1]
            elif math.hypot(dx + .8, dy + .8) < core: px[x, y] = R[4]
            else: px[x, y] = R[2] if math.hypot(dx + .5, dy + .5) > core + 1.1 else R[3]
    return im


if __name__ == '__main__':
    items = [art_l(BIDON), chainring(0), chainring(1), chainring(2), art_l(KEY), helmet(), art_l(JERSEY), art_l(SHOE), ring(),
             bullet(2.5, 0), bullet(4, 0), pill(0), hollow(0), crescent(0), crescent(1), spit(0), puddle(0), puddle(1), puddle(2), boss_orb(0)]
    S = 6; x = 4; out = Image.new('RGBA', ((sum(i.width for i in items) + 4 * len(items)) * S + 8, 24 * S), C(3))
    for i in items:
        out.alpha_composite(i.resize((i.width * S, i.height * S), Image.NEAREST), (x * S, 4 * S)); x += i.width + 4
    out.save('/tmp/claude-0/px/r15/loot.png'); print(out.size)
