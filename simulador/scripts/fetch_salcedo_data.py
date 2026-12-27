import json
import math
import urllib.request
import urllib.parse
import os
import cv2
import numpy as np

# Real-world bounding box: Salcedo - Panzaleo - Camino Real - Laguna de Yambo (Ecuador)
LAT_MIN, LAT_MAX = -1.104, -1.056
LON_MIN, LON_MAX = -78.612, -78.578
CENTER_LAT = (LAT_MIN + LAT_MAX) / 2.0
CENTER_LON = (LON_MIN + LON_MAX) / 2.0

# High-resolution DEM grid from AWS Mapzen Terrarium (~30m real Copernicus/SRTM DEM)
COLS = 80
ROWS = 104
ZOOM = 13

METERS_PER_DEG_LAT = 110574.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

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

def fetch_terrarium_elevation_grid():
    print("Fetching real 30m DEM from AWS Mapzen Terrarium tiles...")
    tx0, ty0 = latlon_to_tile_xy(LAT_MAX, LON_MIN, ZOOM)
    tx1, ty1 = latlon_to_tile_xy(LAT_MIN, LON_MAX, ZOOM)
    ix0, ix1 = int(math.floor(tx0)), int(math.floor(tx1))
    iy0, iy1 = int(math.floor(ty0)), int(math.floor(ty1))

    tiles = {}
    for ty in range(iy0, iy1 + 1):
        for tx in range(ix0, ix1 + 1):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{tx}/{ty}.png"
            print(f"  Downloading tile {ZOOM}/{tx}/{ty}...")
            req = urllib.request.Request(url, headers={"User-Agent": "CaminoRealSim/1.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                buf = np.frombuffer(resp.read(), dtype=np.uint8)
            img = cv2.imdecode(buf, cv2.IMREAD_COLOR) # BGR
            if img is None:
                raise RuntimeError(f"Failed to decode tile {url}")
            # Terrarium encoding: (R * 256 + G + B / 256) - 32768
            b = img[:, :, 0].astype(np.float64)
            g = img[:, :, 1].astype(np.float64)
            r = img[:, :, 2].astype(np.float64)
            elev = (r * 256.0 + g + b / 256.0) - 32768.0
            tiles[(tx, ty)] = elev

    grid = []
    for r_idx in range(ROWS):
        lat = LAT_MAX - (r_idx / (ROWS - 1)) * (LAT_MAX - LAT_MIN)
        row_vals = []
        for c_idx in range(COLS):
            lon = LON_MIN + (c_idx / (COLS - 1)) * (LON_MAX - LON_MIN)
            fx, fy = latlon_to_tile_xy(lat, lon, ZOOM)
            tx, ty = int(math.floor(fx)), int(math.floor(fy))
            px = min(255, max(0, int((fx - tx) * 256)))
            py = min(255, max(0, int((fy - ty) * 256)))
            val = float(tiles[(tx, ty)][py, px])
            row_vals.append(round(val, 2))
        grid.append(row_vals)
    return grid

def fetch_osm_roads_and_water():
    import xml.etree.ElementTree as ET
    print("Fetching real OSM roads & Laguna de Yambo from OpenStreetMap API v0.6...")
    url = f"https://api.openstreetmap.org/api/0.6/map?bbox={LON_MIN},{LAT_MIN},{LON_MAX},{LAT_MAX}"
    req = urllib.request.Request(url, headers={"User-Agent": "CaminoRealSim/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        xml_bytes = resp.read()
    print(f"  Downloaded {len(xml_bytes)/1024:.1f} KB OSM XML")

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
    grid = fetch_terrarium_elevation_grid()
    flat = [v for row in grid for v in row]
    min_e, max_e = min(flat), max(flat)
    mean_e = round(sum(flat) / len(flat), 1)
    print(f"Real DEM elevation range: {min_e}m .. {max_e}m (mean {mean_e}m)")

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
            "name": "Salcedo - Panzaleo - Camino Real - Yambo",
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

    out_path = os.path.join("g:\\My Drive\\Camino Real\\simulador\\public\\data", "salcedo_map.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"Saved {out_path} ({size_kb:.1f} KB)")

if __name__ == "__main__":
    main()
