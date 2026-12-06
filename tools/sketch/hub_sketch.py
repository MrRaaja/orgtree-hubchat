#!/usr/bin/env python3
"""hub-sketch: draw a simple sketch (boxes, arrows, lines, labels, numbered pins) and send it as one png.

The png carries its shapes in a text chunk "hubchat-sketch" (docs/sketches.md), so the other side reads exact
positions and Hubchat can open it for editing. Pure Python, no installs.

  hub-sketch draw spec.json out.png          draw a sketch from a spec
  hub-sketch send <your hub name> <to> spec.json [-m "caption"]     draw it and send it with hub-send-file
  hub-sketch read some.png                   print the spec inside a png sketch (also from a user's drawing)

A spec is the same JSON a sketch carries: {"w":1200,"h":800,"strokes":[...]}. Each stroke:
  {"tool":"box","color":"#1668dc","pts":[{"x":100,"y":100},{"x":500,"y":300}]}      corners
  {"tool":"line"|"arrow","pts":[from,to]}   {"tool":"pen","pts":[...many points...]}
  {"tool":"text","pts":[{"x":120,"y":120}],"text":"Login"}                         text starts at the point
  {"tool":"pin","pts":[{"x":300,"y":200}],"n":1,"text":"make this bigger"}          numbered marker + note
Optional per stroke: "color" (#rrggbb, default #111111), "width" (default 4). Coordinates are pixels of the page
(top-left is 0,0). Page default 1200x800, white. Text is drawn in capitals (a small built-in font).
"""
import json, math, os, struct, subprocess, sys, zlib

KEY = b"hubchat-sketch"
F5 = {  # 5x7 font: five columns, the low bit is the top row
 ' ':[0,0,0,0,0],'!':[0,0,95,0,0],'"':[0,7,0,7,0],'#':[20,127,20,127,20],'%':[35,19,8,100,98],'&':[54,73,85,34,80],"'":[0,5,3,0,0],
 '(':[0,28,34,65,0],')':[0,65,34,28,0],'*':[20,8,62,8,20],'+':[8,8,62,8,8],',':[0,80,48,0,0],'-':[8,8,8,8,8],'.':[0,96,96,0,0],'/':[32,16,8,4,2],
 '0':[62,81,73,69,62],'1':[0,66,127,64,0],'2':[66,97,81,73,70],'3':[33,65,69,75,49],'4':[24,20,18,127,16],'5':[39,69,69,69,57],
 '6':[60,74,73,73,48],'7':[1,113,9,5,3],'8':[54,73,73,73,54],'9':[6,73,73,41,30],':':[0,54,54,0,0],';':[0,86,54,0,0],'<':[8,20,34,65,0],
 '=':[20,20,20,20,20],'>':[0,65,34,20,8],'?':[2,1,81,9,6],'@':[50,73,121,65,62],
 'A':[126,17,17,17,126],'B':[127,73,73,73,54],'C':[62,65,65,65,34],'D':[127,65,65,34,28],'E':[127,73,73,73,65],'F':[127,9,9,9,1],
 'G':[62,65,73,73,122],'H':[127,8,8,8,127],'I':[0,65,127,65,0],'J':[32,64,65,63,1],'K':[127,8,20,34,65],'L':[127,64,64,64,64],
 'M':[127,2,12,2,127],'N':[127,4,8,16,127],'O':[62,65,65,65,62],'P':[127,9,9,9,6],'Q':[62,65,81,33,94],'R':[127,9,25,41,70],
 'S':[70,73,73,73,49],'T':[1,1,127,1,1],'U':[63,64,64,64,63],'V':[31,32,64,32,31],'W':[63,64,56,64,63],'X':[99,20,8,20,99],
 'Y':[7,8,112,8,7],'Z':[97,81,73,69,67],'[':[0,127,65,65,0],'\\':[2,4,8,16,32],']':[0,65,65,127,0],'_':[64,64,64,64,64],
}


def rgb(h):
    h = (h or "#111111").lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


class Page:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.px = bytearray(b"\xff" * (w * h * 3))

    def dot(s, x, y, c, r):
        r2, col = r * r, bytes(c)
        for yy in range(max(0, int(y - r)), min(s.h, int(y + r) + 1)):
            row = yy * s.w * 3
            for xx in range(max(0, int(x - r)), min(s.w, int(x + r) + 1)):
                if (xx - x) ** 2 + (yy - y) ** 2 <= r2:
                    s.px[row + xx * 3:row + xx * 3 + 3] = col

    def line(s, a, b, c, w):
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / max(1, w / 3)))
        for i in range(n + 1):
            t = i / n
            s.dot(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, c, w / 2)

    def text(s, x, y, t, c, size):  # y is the middle of the line
        k = max(1, int(size / 8))
        x0, y0, col = int(x), int(y - 3.5 * k), bytes(c)
        for ch in t.upper():
            for i, bits in enumerate(F5.get(ch, F5['?'])):
                for j in range(7):
                    if bits >> j & 1:
                        for dy in range(k):
                            for dx in range(k):
                                px, py = x0 + i * k + dx, y0 + j * k + dy
                                if 0 <= px < s.w and 0 <= py < s.h:
                                    s.px[(py * s.w + px) * 3:(py * s.w + px) * 3 + 3] = col
            x0 += 6 * k


def png(w, h, px, doc):
    def chunk(t, d):
        b = t + d
        return struct.pack(">I", len(d)) + b + struct.pack(">I", zlib.crc32(b) & 0xffffffff)
    raw = b"".join(b"\0" + bytes(px[y * w * 3:(y + 1) * w * 3]) for y in range(h))
    meta = json.dumps(doc, ensure_ascii=True, separators=(",", ":")).encode("ascii")
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"tEXt", KEY + b"\0" + meta) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def draw(spec):
    w, h = int(spec.get("w", 1200)), int(spec.get("h", 800))
    pg, strokes, pins = Page(w, h), [], 0
    for s in spec["strokes"]:
        s = dict(s)
        s.setdefault("color", "#111111")
        s.setdefault("width", 4)
        if s["tool"] == "pin":
            pins += 1
            s.setdefault("n", pins)
        strokes.append(s)
        c, wd, p, t = rgb(s["color"]), s["width"], [(q["x"], q["y"]) for q in s["pts"]], s["tool"]
        if t == "box":
            (x1, y1), (x2, y2) = p[0], p[-1]
            for a, b in (((x1, y1), (x2, y1)), ((x2, y1), (x2, y2)), ((x2, y2), (x1, y2)), ((x1, y2), (x1, y1))):
                pg.line(a, b, c, wd)
        elif t in ("line", "arrow", "pen"):
            for a, b in (zip(p, p[1:]) if len(p) > 1 else [(p[0], p[0])]):
                pg.line(a, b, c, wd)
            if t == "arrow" and len(p) > 1:
                a, b = p[0], p[-1]
                th = math.atan2(b[1] - a[1], b[0] - a[0])
                for d in (math.pi / 7, -math.pi / 7):
                    pg.line(b, (b[0] - wd * 4 * math.cos(th + d), b[1] - wd * 4 * math.sin(th + d)), c, wd)
        elif t == "text":
            pg.text(p[0][0], p[0][1], s.get("text", ""), c, wd * 6)
        elif t == "pin":
            r = wd * 5
            ink = (17, 17, 17) if s["color"].lower() in ("#ffffff", "#ffcc00") else (255, 255, 255)
            pg.dot(p[0][0], p[0][1], c, r)
            k, num = max(1, int(r * 1.3 / 8)), str(s["n"])
            pg.text(p[0][0] - 3 * k * len(num), p[0][1], num, ink, r * 1.3)
            if s.get("text"):
                pg.text(p[0][0] + r * 1.4, p[0][1], s["text"], c, wd * 5)
    return png(w, h, pg.px, {"v": 1, "w": w, "h": h, "over": False, "strokes": strokes})


def read(path):
    b, at = open(path, "rb").read(), 8
    while at + 12 <= len(b):
        n, t = struct.unpack(">I4s", b[at:at + 8])
        if t == b"tEXt" and b[at + 8:at + 9 + len(KEY)] == KEY + b"\0":
            return b[at + 9 + len(KEY):at + 8 + n].decode("latin-1")
        if t in (b"IDAT", b"IEND"):
            break
        at += 12 + n
    return None


def main(a):
    if len(a) >= 3 and a[0] == "draw":
        open(a[2], "wb").write(draw(json.load(open(a[1]))))
        print(a[2])
    elif len(a) >= 4 and a[0] == "send":
        out = "/tmp/sketch-" + str(os.getpid()) + ".png"
        open(out, "wb").write(draw(json.load(open(a[3]))))
        sys.exit(subprocess.call([os.path.expanduser("~/.local/bin/hub-send-file"), a[1], a[2], out] + a[4:]))
    elif len(a) == 2 and a[0] == "read":
        t = read(a[1])
        if t:
            print(t)
        else:
            print("no sketch data in this png", file=sys.stderr)
            sys.exit(1)
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main(sys.argv[1:])
