import json
import math
import os
import urllib.request
import xml.etree.ElementTree as ET
import cv2
import numpy as np

# Expanded real-world bounding box capturing Salcedo, Panzaleo, Camino Real,
# Laguna de Yambo crater, Río Cutuchi gorge, and surrounding Andean mountain slopes!
LAT_MIN, LAT_MAX = -1.108, -1.050
LON_MIN, LON_MAX = -78.622, -78.568
CENTER_LAT = (LAT_MIN + LAT_MAX) / 2.0
CENTER_LON = (LON_MIN + LON_MAX) / 2.0

# High-resolution 3D DEM grid (~38m spacing)
COLS = 156
ROWS = 172
DEM_ZOOM = 13
TILE_ZOOM = 14

METERS_PER_DEG_LAT = 110574.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

OUT_DIR = r"g:\My Drive\Camino Real\simulador\public\data"
os.makedirs(OUT_DIR, exist_ok=True)


def latlon_to_xz(lat, lon):
    x = (lon - CENTER_LON) * METERS_PER_DEG_LON
    z = -(lat - CENTER_LAT) * METERS_PER_DEG_LAT
    return round(x, 2), round(z, 2)


def latlon_to_tile_xy(lat, lon, z):
    lat_rad = math.radians(lat)
    n = 2.0 ** z
    xtile = (lon + 180.0) / 360.0 * n
    ytile = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return xtile, ytile


def download_image(url, timeout=20):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CaminoRealTopo3D/1.0 (+https://openstreetmap.org)",
            "Accept": "image/png,image/jpeg,*/*",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        buf = np.frombuffer(resp.read(), dtype=np.uint8)
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def fetch_terrarium_dem():
    print(f"Fetching high-res {ROWS}x{COLS} real DEM from AWS Mapzen Terrarium...")
    tx0, ty0 = latlon_to_tile_xy(LAT_MAX, LON_MIN, DEM_ZOOM)
    tx1, ty1 = latlon_to_tile_xy(LAT_MIN, LON_MAX, DEM_ZOOM)
    ix0, ix1 = int(math.floor(tx0)), int(math.floor(tx1))
    iy0, iy1 = int(math.floor(ty0)), int(math.floor(ty1))

    tiles = {}
    for ty in range(iy0, iy1 + 1):
        for tx in range(ix0, ix1 + 1):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{DEM_ZOOM}/{tx}/{ty}.png"
            print(f"  DEM tile {DEM_ZOOM}/{tx}/{ty}...")
            img = download_image(url)
            if img is None:
                raise RuntimeError(f"Failed DEM tile {url}")
            b = img[:, :, 0].astype(np.float64)
            g = img[:, :, 1].astype(np.float64)
            r = img[:, :, 2].astype(np.float64)
            tiles[(tx, ty)] = (r * 256.0 + g + b / 256.0) - 32768.0

    # Bilinear sample from tile pixels for smooth, accurate mountain slopes
    grid = []
    for r_idx in range(ROWS):
        lat = LAT_MAX - (r_idx / (ROWS - 1)) * (LAT_MAX - LAT_MIN)
        row_vals = []
        for c_idx in range(COLS):
            lon = LON_MIN + (c_idx / (COLS - 1)) * (LON_MAX - LON_MIN)
            fx, fy = latlon_to_tile_xy(lat, lon, DEM_ZOOM)
            tx, ty = int(math.floor(fx)), int(math.floor(fy))
            px_f = (fx - tx) * 255.0
            py_f = (fy - ty) * 255.0
            x0 = min(255, max(0, int(math.floor(px_f))))
            y0 = min(255, max(0, int(math.floor(py_f))))
            x1 = min(255, x0 + 1)
            y1 = min(255, y0 + 1)
            dx = px_f - x0
            dy = py_f - y0
            arr = tiles[(tx, ty)]
            v = (
                arr[y0, x0] * (1 - dx) * (1 - dy)
                + arr[y0, x1] * dx * (1 - dy)
                + arr[y1, x0] * (1 - dx) * dy
                + arr[y1, x1] * dx * dy
            )
            row_vals.append(round(float(v), 2))
        grid.append(row_vals)
    return grid


def stitch_map_tiles(name, url_template, out_filename, target_size=2048):
    print(f"Fetching & stitching {name} tiles at zoom {TILE_ZOOM}...")
    tx0, ty0 = latlon_to_tile_xy(LAT_MAX, LON_MIN, TILE_ZOOM)
    tx1, ty1 = latlon_to_tile_xy(LAT_MIN, LON_MAX, TILE_ZOOM)
    ix0, ix1 = int(math.floor(tx0)), int(math.floor(tx1))
    iy0, iy1 = int(math.floor(ty0)), int(math.floor(ty1))

    w_tiles = ix1 - ix0 + 1
    h_tiles = iy1 - iy0 + 1
    mosaic = np.zeros((h_tiles * 256, w_tiles * 256, 3), dtype=np.uint8)

    ok_count = 0
    for ty in range(iy0, iy1 + 1):
        for tx in range(ix0, ix1 + 1):
            url = url_template.format(z=TILE_ZOOM, x=tx, y=ty)
            try:
                tile = download_image(url, timeout=18)
                if tile is not None and tile.shape[:2] == (256, 256):
                    ox = (tx - ix0) * 256
                    oy = (ty - iy0) * 256
                    mosaic[oy:oy + 256, ox:ox + 256] = tile
                    ok_count += 1
            except Exception as e:
                print(f"  Tile warn {url}: {e}")

    print(f"  Stitched {ok_count}/{w_tiles * h_tiles} tiles for {name}")
    if ok_count == 0:
        return False

    # Crop exact geographic bounding box so UV (0..1, 0..1) aligns 1:1 with DEM mesh!
    crop_x0 = int(round((tx0 - ix0) * 256))
    crop_x1 = int(round((tx1 - ix0) * 256))
    crop_y0 = int(round((ty0 - iy0) * 256))
    crop_y1 = int(round((ty1 - iy0) * 256))

    cropped = mosaic[max(0, crop_y0):min(mosaic.shape[0], crop_y1), max(0, crop_x0):min(mosaic.shape[1], crop_x1)]
    resized = cv2.resize(cropped, (target_size, target_size), interpolation=cv2.INTER_AREA)
    out_path = os.path.join(OUT_DIR, out_filename)
    cv2.imwrite(out_path, resized, [cv2.IMWRITE_JPEG_QUALITY, 88])
    print(f"  Saved {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")
    return True


def fetch_osm_roads_and_water():
    print("Fetching real OSM roads & Laguna de Yambo from OpenStreetMap API v0.6...")
    url = f"https://api.openstreetmap.org/api/0.6/map?bbox={LON_MIN},{LAT_MIN},{LON_MAX},{LAT_MAX}"
    req = urllib.request.Request(url, headers={"User-Agent": "CaminoRealTopo3D/1.0"})
    with urllib.request.urlopen(req, timeout=35) as resp:
        xml_bytes = resp.read()
    print(f"  Downloaded {len(xml_bytes) / 1024:.1f} KB OSM XML")

    root = ET.fromstring(xml_bytes)
    nodes = {}
    for nd in root.findall("node"):
        nodes[nd.attrib["id"]] = (float(nd.attrib["lat"]), float(nd.attrib["lon"]))

    allowed_hw = {
        "trunk", "trunk_link", "primary", "primary_link",
        "secondary", "secondary_link", "tertiary", "tertiary_link",
        "unclassified", "residential", "track"
    }
    width_map = {
        "trunk": 11.5,
        "trunk_link": 7.5,
        "primary": 9.0,
        "primary_link": 7.0,
        "secondary": 8.0,
        "secondary_link": 6.5,
        "tertiary": 7.0,
        "tertiary_link": 6.0,
        "unclassified": 6.0,
        "residential": 5.5,
        "track": 4.2,
    }

    roads = []
    waters = []

    for way in root.findall("way"):
        tags = {t.attrib["k"]: t.attrib["v"] for t in way.findall("tag")}
        hw = tags.get("highway")
        is_water = tags.get("natural") == "water"
        if not (hw in allowed_hw or is_water):
            continue

        pts = []
        for nd in way.findall("nd"):
            ref = nd.attrib["ref"]
            if ref in nodes:
                lat, lon = nodes[ref]
                x, z = latlon_to_xz(lat, lon)
                pts.append([x, z])
        if len(pts) < 2:
            continue

        if hw in allowed_hw:
            name = tags.get("name", "")
            ref = tags.get("ref", "")
            surface = tags.get("surface", "")
            if not surface:
                if hw in ("trunk", "trunk_link", "primary", "secondary", "tertiary"):
                    surface = "asphalt"
                elif hw == "track":
                    surface = "gravel"
                else:
                    surface = "asphalt" if ("Camino Real" in name or "García" in name or "Mulalillo" in name) else "rural"
            roads.append({
                "id": int(way.attrib["id"]),
                "name": name or ref or hw,
                "ref": ref,
                "type": hw,
                "surface": surface,
                "width": width_map.get(hw, 5.5),
                "points": pts,
            })
        elif is_water:
            waters.append({
                "id": int(way.attrib["id"]),
                "name": tags.get("name", "Laguna de Yambo"),
                "points": pts,
            })

    return roads, waters


def main():
    grid = fetch_terrarium_dem()
    flat = [v for row in grid for v in row]
    min_e, max_e = min(flat), max(flat)
    mean_e = round(sum(flat) / len(flat), 1)
    print(f"High-Res DEM range: {min_e}m .. {max_e}m (relief: {max_e - min_e:.1f}m, mean {mean_e}m)")

    # 1) OpenTopoMap (real OSM Topographic map with contour lines, roads, towns & hillshade!)
    ok_topo = stitch_map_tiles(
        "OpenTopoMap",
        "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
        "salcedo_opentopo.jpg",
        target_size=2048,
    )
    if not ok_topo:
        # Fallback to OSM Standard if OpenTopoMap is unavailable
        stitch_map_tiles(
            "OpenStreetMap",
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
            "salcedo_opentopo.jpg",
            target_size=2048,
        )

    # 2) Esri World Imagery (Real Satellite Photography draped on 3D mountains!)
    stitch_map_tiles(
        "Satellite Imagery",
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        "salcedo_satellite.jpg",
        target_size=2048,
    )

    roads, waters = fetch_osm_roads_and_water()
    print(f"Parsed {len(roads)} roads and {len(waters)} water polygons")

    x_min, z_max = latlon_to_xz(LAT_MIN, LON_MIN)
    x_max, z_min = latlon_to_xz(LAT_MAX, LON_MAX)

    landmarks_geo = [
        ("Salcedo / Primax E35", -1.0575, -78.5912, "start"),
        ("Intercambiador Panzaleo", -1.0622, -78.5898, "landmark"),
        ("Peaje Panzaleo (E35)", -1.0690, -78.5872, "landmark"),
        ("Camino Real Norte", -1.0708, -78.5985, "start"),
        ("Calle Carlos García", -1.0735, -78.5915, "landmark"),
        ("Santa Lucía / Camino Real", -1.0845, -78.5982, "landmark"),
        ("Mirador Laguna de Yambo", -1.0968, -78.5892, "finish"),
        ("Laguna de Yambo", -1.0990, -78.5865, "water"),
    ]
    landmarks = []
    for name, lat, lon, kind in landmarks_geo:
        x, z = latlon_to_xz(lat, lon)
        landmarks.append({"name": name, "x": x, "z": z, "kind": kind})

    payload = {
        "meta": {
            "name": "Salcedo - Panzaleo - Camino Real - Yambo (Topo 3D)",
            "region": "Cotopaxi, Ecuador",
            "centerLat": CENTER_LAT,
            "centerLon": CENTER_LON,
            "xMin": x_min,
            "xMax": x_max,
            "zMin": z_min,
            "zMax": z_max,
            "widthMeters": round(x_max - x_min, 1),
            "depthMeters": round(z_max - z_min, 1),
            "cols": COLS,
            "rows": ROWS,
            "minElevation": min_e,
            "maxElevation": max_e,
            "meanElevation": mean_e,
            "baseElevation": min_e,
        },
        "elevations": grid,
        "roads": roads,
        "waters": waters,
        "landmarks": landmarks,
    }

    out_path = os.path.join(OUT_DIR, "salcedo_map.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Saved {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
