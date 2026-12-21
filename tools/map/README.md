# The base map

The game serves its own copy of the map from a Cloudflare R2 bucket, `night-shift-map`, at
`https://map.nightshift.isstiaung.me/<version>/`. `public/map-style.json` points at it.

| File | What | Size |
| --- | --- | --- |
| `planet.pmtiles` | Land, water, borders and labels: OpenFreeMap's vector tiles, zooms 0 to 6 | 117 MB |
| `relief.pmtiles` | Natural Earth shaded relief, re-saved as WebP | 20 MB |
| `fonts/`, `sprites/` | Noto Sans Regular as map glyphs, and the icons | 34 MB |

A player downloads only the parts on screen: a PMTiles file is read a piece at a time.

## Making a new copy

```
uv run --with pmtiles --with pillow tools/map/build.py   # downloads about 11,000 tiles, then packs them
tools/map/publish.sh 20270601                            # any new version; needs `npx wrangler login`
```

Then put the new version in the four addresses in `public/map-style.json`, run `node tools/check/play.mjs`
(it checks India's borders), and release. Files are cached for good, so never reuse a version. Leave the old
version in the bucket until nobody has the old page open. `cache/` and `out/` are not committed.

The bucket's CORS rules allow the live site and local development, with the `range` header.

## Credits and licences

Tiles from [OpenFreeMap](https://openfreemap.org), (c) [OpenMapTiles](https://openmaptiles.org), data (c)
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, under the ODbL. The map must keep
showing that credit. Relief: Natural Earth, public domain. Noto Sans: SIL Open Font License, served beside
the glyphs as `fonts/OFL.txt`.
