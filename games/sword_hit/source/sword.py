"""Write the standalone Bones model recipe. Dimensions here are millimetres.
Only Bones makes the model, shades it and exports the GLB.
"""
from math import cos, sin, tau
from pathlib import Path

lines = ["""# The long grip leaves space for both hands. Origin in the higher fist.
model arming_sword
style soft=0 seed=7
material honed = silver color=#d9dde1 rough=0.405 metal=0.33 wear=0.04 uneven=0
material hollow = steel color=#959ca5 rough=0.50 metal=0.33 wear=0 uneven=0 scale_tex=0.064
material fittings = paint color=#f3bd55 rough=0.44 metal=0.39 wear=0.21 uneven=0.03 scale_tex=0.014
material hide = leather color=#523828 rough=0.676 metal=0 wear=0.04 uneven=0.04 scale_tex=0.021
"""]

def number(x):
    return f"{x/1000:.8f}".rstrip("0").rstrip(".") if abs(x) > 0.00001 else "0"

def tuples(rows, fmt):
    return "[" + ",".join("(" + ",".join(map(fmt,row)) + ")" for row in rows) + "]"

def sweep(name, rings, look):
    """Closed, outward wound rings. Collapsed stations end the hollow cleanly."""
    points, index, faces = [], {}, []
    def vertex(p):
        if p not in index:
            index[p] = len(points)
            points.append(p)
        return index[p]
    def face(ids):
        f = list(dict.fromkeys(ids))
        if len(f) > 2:
            faces.append(f)
    rows = [[vertex(p) for p in row] for row in rings]
    face(reversed(rows[0]))
    for a,b in zip(rows,rows[1:]):
        for j in range(len(a)):
            face([a[j-1],a[j],b[j],b[j-1]])
    face(rows[-1])
    lines.append(f"{name}: mesh points={tuples(points,number)} faces={tuples(faces,str)} {look}")

# The centre of the main forging is sunk below the bottom of the channel.
# Its two lips meet the raised edges of the channel exactly on both faces.
def section(y, half):
    front = [(-x,z) for x,z in half[:0:-1]] + half
    return [(x,y,z) for x,z in front] + [(x,y,-z) for x,z in reversed(front)]

def blade():
    body, channel = [], []
    # height, half width, half thickness, bevel shoulder, half fuller width, depth
    for y,w,t,b,h,d in [
        (58,26,4.50,2.60,8,1.5), (66,25.97,4.494,2.595,7.99,1.498),
        (79,25.82,4.47,2.585,7.94,1.491), (115,25.42,4.40,2.55,7.80,1.47),
        (329.9,23,4,2.35,7,1.35), (599.9,20,3.5,2.1,6,1.2),
        (630,19.65,3.44,2.08,3,0.59), (660,19.31,3.385,2.05,0,0)]:
        body.append(section(y, [(0,t-2.57*d),(h,t),(w-6,b),(w,0.39)]))
        channel.append(section(y, [(h*i/5,t-d*(1-(i/5)**2)) for i in range(6)]))
    # The fuller disappears into the ridge. Continue it through the point.
    for y,w,t,x,b,e in [
        (780,17.92,3.15,11.92,1.96,0.39), (859.9,17,3,11,1.9,0.39),
        (875,16.72,2.92,10.74,1.86,0.38), (890,16,2.8,10.1,1.81,0.37),
        (900,14.9,2.72,9.36,1.74,0.36), (910,13.42,2.62,8.36,1.66,0.34),
        (919.9,11.5,2.5,7.1,1.55,0.32), (930,9.17,2.3,5.55,1.41,0.29),
        (940,6.5,2,3.85,1.24,0.25), (945,5.03,1.79,2.96,1.1,0.22),
        (950,3.5,1.5,2.05,0.94,0.18), (953,2.58,1.27,1.51,0.79,0.16),
        (955,1.96,1.08,1.13,0.66,0.14), (957,1.32,0.86,0.77,0.51,0.12),
        (958,1,0.72,0.58,0.43,0.11), (959,0.68,0.57,0.4,0.33,0.1),
        (960,0.36,0.4,0.21,0.25,0.09)]:
        body.append(section(y, [(0,t),(0,t),(x,b),(w,e)]))
    sweep("blade",body,"mat=honed grain=y smooth=5.5")
    sweep("fuller",channel,"mat=hollow grain=y smooth=22")

def guard():
    # Wrist, arms and flared ends. Crowned sections give a continuous
    # forged chamfer along the curve, including the last return at the ends.
    half = [(0,53,10,12,1.8),(15,53.1,9.95,11.8,1.8),
            (27,53.6,9.55,10.75,1.8),(42,54.8,8.9,9.5,1.8),
            (59,57.05,8.2,8.4,1.75),(74,60,7.55,7.55,1.7),
            (87,62.95,7.04,7,1.6),(90,63.7,7,7,1.6),
            (94,64.65,8.62,7.94,1.7),(98,65.6,9.4,8.45,1.8),
            (102,66.62,9.5,8.5,1.8),(108.2,68.35,9.5,8.5,1.8),
            (110,68.9,7.7,6.7,0.78)]
    rings=[]
    for x,y,h,z,b in [(-x,*p) for x,*p in half[:0:-1]] + half:
        c = min(0.90,h*0.105)
        rings.append([(x,y+dy,dz) for dy,dz in [
            (h-b,z-c),(0,z),(-h+b,z-c),(-h,z-b-c),(-h,-z+b+c),
            (-h+b,-z+c),(0,-z),(h-b,-z+c),(h,-z+b+c),(h,z-b-c)]])
    sweep("cross",rings,"mat=fittings grain=x smooth=33")

def grip():
    # Nine slanting seams divide the hide into ten turns. Each slopes across
    # both flats and returns on the narrow side below the next turn.
    rings=[]
    def station(y,recess,slant=True):
        ring=[]
        for i in range(20):
            a = tau*i/20
            c,s = cos(a),-sin(a)
            yy = y+2.52*c*s*2 if slant else y
            t = (yy+55)/(98 if yy>-55 else -94)
            u,v = ((0.5,0.5) if yy>-55 else (2.5,2))
            ring.append(((16.5-t*u-recess)*c,yy,(14-t*v-recess)*s))
        rings.append(ring)
    station(-145,0,False)
    for j in range(1,10):
        y = -144+18.2*j
        station(y-1.35,0)
        station(y,1)
        if j in (4,6):
            rim = rings[-1]
            station(y+1.1,2)
            name,gain = ("lower_wrap",0.942) if j==4 else ("middle_wrap",1.16)
            sweep(name,rings,f"mat=hide grain=y uv=cylinder smooth=54 tint={gain}")
            rings=[]
            station(y-1.1,2)
            rings.append(rim)
        station(y+1.35,0)
    station(39,0,False)
    sweep("upper_wrap",rings,"mat=hide grain=y uv=cylinder smooth=54 tint=0.942")

lines.append("# Cutting planes, edge flats and the polished hollow")
blade()
lines.append("\n# One cross, from the centre to the swellings")
guard()
lines.append("\n# Leather between two oval brass bindings")
grip()
lines.append("""
shape binding r=16 depth=13.5
  band: lathe [(r-0.55,-2.5),(r,-1.95),(r,1.95),(r-0.55,2.5)] sides=24 scale=(0.001,0.001,0.001*depth/r) mat=fittings
  edit band: smooth=28
upper: binding r=16.45 depth=13.96 at=(0,0.0406,0)
lower: binding r=14.55 depth=12.45 at=(0,-0.1465,0)

# Turn the rim, cheeks and shallow bosses on one axis through the flats.
wheel: lathe [(10.6,-13),(12.55,-12.25),(14.15,-7.95),(22.15,-7),(24,-5.15),(24,5.15),(22.15,7),(14.15,7.95),(12.55,12.25),(10.6,13)] sides=32 scale=0.001 rot=(90,0,0) at=(0,-0.172,0) mat=fittings
edit wheel: smooth=29
peen: lathe [(3.15,-4),(3.95,-3.42),(4.5,0.8)] sides=12 scale=(0.001,0.001,0.000778) at=(0,-0.196,0) mat=fittings
edit peen: smooth=35""")
out = Path(__file__).resolve().parents[3] / "build"
out.mkdir(exist_ok=True)
(out / "sword.txt").write_text("\n".join(lines)+"\n", encoding="ascii")
