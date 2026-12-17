"""產生主畫面圖示 PNG（綠底白葉子），只用 Python 內建模組，不用安裝套件。

用法：python tools/make_icons.py
"""
import math
import struct
import sys
import zlib
from pathlib import Path

GREEN = (47, 107, 58)
WHITE = (255, 255, 255)


def in_leaf(x, y):
    """座標以 512 為基準。葉子＝兩個圓的交集，中間一條葉脈。"""
    # 兩個圓心左右對稱，交集形成上下尖的葉片
    r = 210
    c1 = (256 - 120, 256)
    c2 = (256 + 120, 256)
    inside = (x - c1[0]) ** 2 + (y - c1[1]) ** 2 <= r * r and (x - c2[0]) ** 2 + (y - c2[1]) ** 2 <= r * r
    vein = abs(x - 256) <= 9 and 150 <= y <= 440
    stem = abs(x - 256) <= 9 and 360 <= y <= 440
    return (inside and not vein) or (stem and not inside)


def render(size):
    rows = []
    s = 512 / size
    for py in range(size):
        row = bytearray([0])  # 每列開頭的濾波類型
        for px in range(size):
            # 每個像素取 4 個子樣本做簡單反鋸齒
            hits = 0
            for sx, sy in ((0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)):
                if in_leaf((px + sx) * s, (py + sy) * s):
                    hits += 1
            t = hits / 4
            row += bytes(round(GREEN[i] * (1 - t) + WHITE[i] * t) for i in range(3))
        rows.append(bytes(row))
    return b"".join(rows)


def png(size):
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(render(size), 9)) + chunk(b"IEND", b""))


def main():
    out = Path(__file__).resolve().parent.parent / "docs"
    for size in (180, 512):
        path = out / f"icon-{size}.png"
        path.write_bytes(png(size))
        print(f"寫入 {path}（{path.stat().st_size} bytes）")


if __name__ == "__main__":
    sys.exit(main())
