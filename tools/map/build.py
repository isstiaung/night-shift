"""
Packs the game's own copy of the base map: two PMTiles files, served from an R2 bucket.

  uv run --with pmtiles --with pillow tools/map/build.py        # writes tools/map/out/{planet,relief}.pmtiles

Source: OpenFreeMap (tiles in the OpenMapTiles schema, data (c) OpenStreetMap contributors) and its
Natural Earth shaded relief. Only zooms 0 to 6 are taken: past that MapLibre enlarges the last level,
and nothing in the game needs a street. Downloads are kept in tools/map/cache/, so a run that stops can
be started again. See tools/map/README.md for putting the files online.
"""
import gzip, io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

HERE = Path(__file__).resolve().parent
CACHE, OUT = HERE / "cache", HERE / "out"
UA = {"User-Agent": "map-tile-packer", "Accept-Encoding": "gzip"}
MAXZOOM = 6


def get(url: str) -> bytes:
    for n in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read()
                return body
        except urllib.error.HTTPError as e:
            if e.code in (204, 404): return b""
            err = e
        except OSError as e:
            err = e
        time.sleep(1.5 * (n + 1))
    raise SystemExit(f"gave up on {url}: {err}")


def webp(png: bytes) -> bytes:
    """The relief is a dim backdrop: WebP is a fraction of the size and looks the same there."""
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert("RGB").save(out, "WEBP", quality=82, method=4)
    return out.getvalue()


def pack(name: str, template: str, kind: TileType, meta: dict) -> None:
    ids = [(z, x, y) for z in range(MAXZOOM + 1) for x in range(2**z) for y in range(2**z)]
    done = 0

    def one(t):
        nonlocal done
        z, x, y = t
        f = CACHE / name / f"{z}-{x}-{y}"
        if not f.exists():
            data = get(template.format(z=z, x=x, y=y))
            # Vector tiles are stored gzipped, which is how the header below says they are.
            if kind == TileType.MVT and data and data[:2] != b"\x1f\x8b": data = gzip.compress(data)
            tmp = f.with_suffix(".part"); tmp.write_bytes(data); tmp.rename(f)
        done += 1
        if done % 1000 == 0: print(f"  {name}: {done} of {len(ids)}", flush=True)

    (CACHE / name).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(12) as pool: list(pool.map(one, ids))
    OUT.mkdir(exist_ok=True)
    dest = OUT / f"{name}.pmtiles"
    with open(dest, "wb") as fh:
        w = Writer(fh)
        ids.sort(key=lambda t: zxy_to_tileid(*t))
        read = lambda t: (CACHE / name / "{}-{}-{}".format(*t)).read_bytes()
        with ThreadPoolExecutor(6) as pool: tiles = list(pool.map(lambda t: webp(d) if (d := read(t)) and kind == TileType.WEBP else read(t), ids))
        for (z, x, y), data in zip(ids, tiles):
            if data: w.write_tile(zxy_to_tileid(z, x, y), data)
        w.finalize({
            "tile_type": kind,
            "tile_compression": Compression.GZIP if kind == TileType.MVT else Compression.NONE,
            "min_zoom": 0, "max_zoom": MAXZOOM, "center_zoom": 1, "center_lon_e7": 0, "center_lat_e7": 0,
            "min_lon_e7": -1800000000, "min_lat_e7": -850511290, "max_lon_e7": 1800000000, "max_lat_e7": 850511290,
        }, meta)
    print(f"{dest.name}: {dest.stat().st_size / 1e6:.0f} MB", flush=True)


tj = json.loads(gzip.decompress(b) if (b := get("https://tiles.openfreemap.org/planet"))[:2] == b"\x1f\x8b" else b)
jobs = {
    "planet": (tj["tiles"][0], TileType.MVT, {"attribution": tj["attribution"], "vector_layers": tj["vector_layers"], "source": tj["tiles"][0]}),
    "relief": ("https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png", TileType.WEBP, {"attribution": "Natural Earth"}),
}
for name in [a for a in sys.argv[1:] if a in jobs] or jobs: pack(name, *jobs[name])
