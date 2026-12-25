"""Held weapons and projectiles for all 10 weapon styles, per element. Master palette + element ramps."""
import math
from pal import *

# element ramps: dark, mid, bright, core (core is shared warm white for most)
ELEM = {
    'normal': ['#4b4252', '#8f8489', '#cfc4b8', '#f1e8d6'],
    'arcane': ['#4a1f7a', '#8a3ee0', '#c77dff', '#f0dcff'],
    'fire':   ['#7a2408', '#d24a16', '#ff8a2a', '#ffe08a'],
    'frost':  ['#163e5c', '#2a8cc0', '#7fe7ff', '#e6fcff'],
    'venom':  ['#1c5218', '#3a9c2c', '#7dff5a', '#e2ffcc'],
    'storm':  ['#5e4e0c', '#c0a41c', '#fff36a', '#fffbe2'],
}
def ecol(e, i): return hx(ELEM[e][i])

def draw(rows, key, e):
    """ASCII -> image. key maps to palette index (int) or element slot 'e0'..'e3'."""
    return grid(rows, {ch: ecol(e, int(v[1])) if isinstance(v, str) else C(v) for ch, v in key.items()})

K = {'w': 13, 'W': 15, 'L': 17, 'k': 4, 's': 6, 'S': 8, 'H': 10, 'h': 11, 'g': 22, 'G': 24, 'Y': 25, 'r': 19, 'R': 21, 'x': 9, 'b': 14, 'B': 16,
     'a': 'e0', 'c': 'e1', 'd': 'e2', 'e': 'e3'}

# ------------------------------------------------------------------ held weapons (point right; grip = where the hand closes)
WEAPONS = {
 'bolt': dict(name='Wand', grip=(4, 3), rows=[
    '.............ccd..',
    '............cdeed.',
    '..........gGcdeedc',
    'BLLLLLLLLLgGgcdddc',
    'bbBBBBBBBBggg.ccc.',
    '.bbbbbbbbbb.......']),
 'pellet': dict(name='Scattergun', grip=(3, 4), rows=[
    '................HHh.',
    '....gGSSSSSSSSSHSSHh',
    'BLLLgGHHHHHHHHHHSkkS',
    'BBBBgYdcSSSSSSSSSkkS',
    'bBBBggcasssssssssSSs',
    '.bBBB...........sss.',
    '..bBB...............',
    '...bb...............']),
 'arrow': dict(name='Crossbow', grip=(4, 4), rows=[
    '...........LB.........',
    '............LB........',
    '.............BB.......',
    '....gG.......xBB......',
    'BLLLgGLLLLLLLxLLSSSHcd',
    'bBBBggBBBBBBBxBBsssScc',
    '..bb.........xBB......',
    '..bb.........BB.......',
    '...b........LB........',
    '...........LB.........']),
 'flame': dict(name='Blaster', grip=(3, 4), rows=[
    '.......kssssk.......',
    '......sSHHHSSs......',
    'BLLg..saccccasSSSSHh',
    'BBBgG.sacdddcasHHHSk',
    'bBBgg.saccccasSSSSk.',
    '.bBB...sSSSSs....kk.',
    '..bB....ssss........',
    '..bb................']),
 'spark': dict(name='Boltcaster', grip=(3, 3), rows=[
    '..........g.g.g.g...d.',
    '.........GYGYGYGYG..ed',
    'BLLLgGSSSgcgcgcgcgSSHe',
    'bBBBgggsssgggggggggsSd',
    '.bBB...............ss.',
    '..bb..................']),
 'orb': dict(name='Orb', grip=(5, 9), rows=[
    '...accca...',
    '..acdddca..',
    '.acdeeddca.',
    '.cdeedddcc.',
    '.cddddddcc.',
    '.acdddccca.',
    '..accccca..',
    '...gGGYg...',
    '....gGg....',
    '....LB.....',
    '....BB.....',
    '....bb.....']),
 'star': dict(name='Shuriken', grip=(3, 6), rows=[
    '......h......',
    '......Hs.....',
    '.....HSs.....',
    '.....HSs.....',
    '....HSSSs....',
    '..hHSSdSSss..',
    'hHHSSd.dSSsss',
    '..sSSSdSSss..',
    '....sSSSs....',
    '.....sSs.....',
    '.....sSs.....',
    '......ss.....',
    '......s......']),
 'knife': dict(name='Dagger', grip=(2, 2), rows=[
    '...g...........',
    'rRRgHHHHHHHHHh.',
    'rrrcSSSSSSSSSHh',
    'rrrgsssssssss..',
    '...g...........']),
 'axe': dict(name='Axe', grip=(5, 12), rows=[
    '..............H..........',
    '.............HSH.........',
    '............HSSsB........',
    '...........HSSkkH........',
    '............HSkSSHHH.dh..',
    '...........LgHSSSSSSHdH..',
    '..........LBB.HSSSSSdH...',
    '.........LBB...HSSSSdH...',
    '........LBB....HSSSdHH...',
    '.......LBB.....HSddHH....',
    '......LBB.....dddHHH.....',
    '.....RBB......hHH........',
    '....Rrr..................',
    '...Rrr...................',
    '...gr....................',
    ]),
 'spear': dict(name='Spear', grip=(6, 2), rows=[
    '.................RR.....H..',
    'BLLLLLLLLLLLLLLLLgRgGHHHSHh',
    'bBBBBBBBBBBBBBBBBgrgGSSSsSc',
    '.................rr.....s..']),
}

# ------------------------------------------------------------------ projectiles (point right). each returns a list of frames
def proj(style, e):
    F = []
    if style == 'bolt':      # a bright dart with a short comet tail
        for f in range(2):
            F.append(draw(['....cdd.', '..ccdeed', 'acdeeeed', '..ccdeed', '....cdd.'] if f == 0 else
                          ['.....cd.', '.accddee', 'cddeeeed', '.accddee', '.....cd.'], K, e))
    elif style == 'pellet':
        for f in range(2):
            F.append(draw(['.cd.', 'cdee', 'cdee', '.cd.'] if f == 0 else ['.dd.', 'deed', 'ceed', '.cc.'], K, e))
    elif style == 'arrow':
        F.append(draw(['x.............', 'xx.......ccd..', 'BLLLLLLLLSSHde', 'xx.......ccd..', 'x.............'], {**K, 'x': 'e1'}, e))
    elif style == 'flame':   # spray puffs: big bright -> small dark (frames by age)
        for rows in (['.dee.', 'deeed', 'deeed', '.ddd.'], ['.cdd.', 'cddec', 'cdddc', '.ccc.'], ['..c..', '.ccc.', 'acca.', '.a.a.'], ['.....', '..a..', '.a.a.', '.....']):
            F.append(draw(rows, K, e))
    elif style == 'spark':   # a tiny head; the arc itself is drawn live
        F.append(draw(['.d.', 'dee', '.d.'], K, e))
    elif style == 'orb':
        for f in range(4):
            im = Image.new('RGBA', (11, 11)); px = im.load()
            for y in range(11):
                for x in range(11):
                    d = math.hypot(x - 5, y - 5)
                    if d > 5.2: continue
                    a = (math.atan2(y - 5, x - 5) + f * math.pi / 2) % (2 * math.pi)
                    swirl = (a + d * .9) % (math.pi / 1.5) < .5
                    i = 0 if d > 4.4 else 1 if d > 3.3 else 2
                    if swirl and d > 1.6: i = min(3, i + 1)
                    if d < 1.8: i = 3
                    px[x, y] = ecol(e, i)
            F.append(im)
    return [selout(pad(f)) for f in F] if style == 'arrow' else F

THROWN = ('star', 'knife', 'axe', 'spear')
