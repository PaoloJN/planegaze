"""Build public/data/airports.json from OurAirports' airports.csv (public domain).

Usage: python3 -I scripts/build-airports.py path/to/airports.csv [path/to/runways.csv]
Source: https://davidmegginson.github.io/ourairports-data/{airports,runways}.csv

Keeps large and medium airports that have an IATA code, as compact rows:
[iata, icao, name, city, countryIso2, lat, lon, elevationFt, size] with size "L" or "M".
"""
import csv
import json
import pathlib
import sys

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(__file__).resolve().parent.parent / "public" / "data" / "airports.json"

rows = []
ident_to_iata = {}
with src.open(newline="", encoding="utf-8") as f:
    for a in csv.DictReader(f):
        size = {"large_airport": "L", "medium_airport": "M"}.get(a["type"])
        iata = a["iata_code"].strip()
        if not size or len(iata) != 3 or not iata.isalpha():
            continue
        try:
            lat, lon = round(float(a["latitude_deg"]), 4), round(float(a["longitude_deg"]), 4)
        except ValueError:
            continue
        elev = a["elevation_ft"].strip()
        ident_to_iata[a["ident"].strip()] = iata.upper()
        rows.append([
            iata.upper(),
            (a["icao_code"] or a["gps_code"] or a["ident"]).strip().upper(),
            a["name"].strip(),
            a["municipality"].strip(),
            a["iso_country"].strip().upper(),
            lat,
            lon,
            int(float(elev)) if elev else 0,
            size,
        ])

rows.sort(key=lambda r: (r[8], r[0]))
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(rows), "airports,", sum(1 for r in rows if r[8] == "L"), "large ->", out, out.stat().st_size, "bytes")

# Runways for the airports kept above, keyed by IATA code:
# [lowEndName, highEndName, lengthFt, lowLat, lowLon, highLat, highLon, lowEndHeadingTrue]
if len(sys.argv) > 2:
    runways = {}
    with pathlib.Path(sys.argv[2]).open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            iata = ident_to_iata.get(r["airport_ident"].strip())
            if not iata or r["closed"].strip() == "1":
                continue
            try:
                ends = [round(float(r[k]), 5) for k in (
                    "le_latitude_deg", "le_longitude_deg", "he_latitude_deg", "he_longitude_deg")]
                length = int(float(r["length_ft"] or 0))
            except ValueError:
                continue
            heading = r["le_heading_degT"].strip()
            runways.setdefault(iata, []).append([
                r["le_ident"].strip(), r["he_ident"].strip(), length, *ends,
                round(float(heading), 1) if heading else None,
            ])
    out_rw = out.parent / "runways.json"
    out_rw.write_text(json.dumps(runways, separators=(",", ":")), encoding="utf-8")
    print(sum(len(v) for v in runways.values()), "runways at", len(runways), "airports ->", out_rw, out_rw.stat().st_size, "bytes")
