import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit2 import *

def chainring(cv, cx, cy, r, ramp=GOLD, teeth=16, hole=.55):
    for y in range(int(cy - r - 2), int(cy + r + 3)):
        for x in range(int(cx - r - 2), int(cx + r + 3)):
            d = math.hypot(x + .5 - cx, y + .5 - cy); a = math.atan2(y + .5 - cy, x + .5 - cx)
            tooth = (a * teeth / (2 * math.pi)) % 1 < .5
            if d <= r + (1.4 if tooth else 0) and d >= r * hole:
                l = -(x + .5 - cx) / r * .6 - (y + .5 - cy) / r * .7
                cv.set(x, y, ramp[3 if d > r - 1 and l > .35 else 2 if l > .1 else 1 if l > -.4 else 0])
    for k in range(5):   # spider arms
        a = k * 2 * math.pi / 5 - .3
        cv.line(cx + math.cos(a) * 2, cy + math.sin(a) * 2, cx + math.cos(a) * r * hole, cy + math.sin(a) * r * hole, ramp[1])
    cv.set(cx, cy, ramp[3])

# ------------------------------------------------------------------ The Boneshaker (Bone Lord)
def spoked_wheel(cv, cx, cy, r):
    for y in range(int(cy - r - 1), int(cy + r + 2)):
        for x in range(int(cx - r - 1), int(cx + r + 2)):
            d = math.hypot(x + .5 - cx, y + .5 - cy)
            if r - 2.2 <= d <= r: cv.set(x, y, WOOD[2] if x + y < cx + cy - r * .4 else WOOD[1] if x + y < cx + cy + r * .5 else WOOD[0])
            elif r - 3.2 <= d < r - 2.2: cv.set(x, y, STEEL[1])
    for k in range(12):
        a = k * math.pi / 6; cv.line(cx + math.cos(a) * 2, cy + math.sin(a) * 2, cx + math.cos(a) * (r - 3), cy + math.sin(a) * (r - 3), WOOD[1])
    cv.ell(cx, cy, 2.5, 2.5, STEEL)

BOSSES = [('King Gel', _B2.king_gel), ('The Boneshaker', _B2.boneshaker), ('The Gear Masher', _B2.gear_masher), ('The Lycra Lich', _B2.lycra_lich), ('King of the Mountains', _B2.king_of_mountains),
                       ('The Headwind Wyrm', _B2.headwind_wyrm), ('The Grim Sweeper', _B2.grim_sweeper)]
if __name__ == '__main__':
    from PIL import Image
    o = Image.new('RGBA', (4 * 100 + 4, 7 * 100 + 4), C(3))
    for r, (n, fn) in enumerate(BOSSES):
        for c, im in enumerate([fn(0), fn(1), fn(0, True), flash(fn(0))]): o.alpha_composite(im, (4 + c * 100, 4 + r * 100))
    o.resize((o.width * 2, o.height * 2), Image.NEAREST).save('/tmp/claude-0/px/r20/bosses.png')
