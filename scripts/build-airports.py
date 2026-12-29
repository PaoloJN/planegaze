"""Build public/data/airports.json from OurAirports' airports.csv (public domain).

Usage: python3 -I scripts/build-airports.py airports.csv [runways.csv [airport-frequencies.csv]]
Source: https://davidmegginson.github.io/ourairports-data/{airports,runways,airport-frequencies}.csv

Keeps large, medium and small airports that have an IATA code, as compact rows:
[iata, icao, name, city, countryIso2, lat, lon, elevationFt, size] with size "L", "M" or "S".
"""
import csv
import json
import pathlib
import sys

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(__file__).resolve().parent.parent / "public" / "data" / "airports.json"

rows = []
ident_to_iata = {}
wiki = {}
with src.open(newline="", encoding="utf-8") as f:
    for a in csv.DictReader(f):
        size = {"large_airport": "L", "medium_airport": "M", "small_airport": "S"}.get(a["type"])
        iata = a["iata_code"].strip()
        if not size or len(iata) != 3 or not iata.isalpha():
            continue
        try:
            lat, lon = round(float(a["latitude_deg"]), 4), round(float(a["longitude_deg"]), 4)
        except ValueError:
            continue
        elev = a["elevation_ft"].strip()
        ident_to_iata[a["ident"].strip()] = iata.upper()
        link = a["wikipedia_link"].strip()
        if "en.wikipedia.org/wiki/" in link:
            wiki[iata.upper()] = link.split("/wiki/", 1)[1].split("#")[0]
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

# Radio frequencies and the English Wikipedia article (for a photo), keyed by IATA code:
# {"w": articleTitle, "f": [[type, description, MHz], ...]}
if len(sys.argv) > 3:
    extra = {code: {"w": title} for code, title in wiki.items()}
    with pathlib.Path(sys.argv[3]).open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            iata = ident_to_iata.get(r["airport_ident"].strip())
            try:
                mhz = round(float(r["frequency_mhz"]), 3)
            except ValueError:
                continue
            if not iata or not 108 <= mhz <= 137:
                continue
            kind = r["type"].strip().upper()
            desc = r["description"].strip()
            extra.setdefault(iata, {}).setdefault("f", []).append(
                [kind, "" if desc.upper() == kind else desc, mhz])
    out_extra = out.parent / "airport-extra.json"
    out_extra.write_text(json.dumps(extra, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(sum(1 for v in extra.values() if "f" in v), "airports with frequencies,", len(wiki), "with an article ->",
          out_extra, out_extra.stat().st_size, "bytes")
