"""Build the aircraft registry, airline list and type list from the Mictronics database.

Usage: python3 -I scripts/build-aircraft-db.py path/to/unzipped/indexedDB
Source: https://github.com/Mictronics/aircraft-database (indexedDB.zip, updated weekly),
        made available under the Open Data Commons Attribution License.

Writes, into public/data:
  aircraft-db.csv.gz  one line per aircraft, sorted by address: hex;registration;type;year;military
                      (read on the server only, by src/lib/aircraft-db.ts)
  operators.json      {icaoAirlineCode: [name, country, radioCallsign]}
  types.json          {icaoTypeCode: [description, layoutCode, wakeCategory]}
                      layoutCode is e.g. "L2J": landplane, two engines, jet.
"""
import gzip
import json
import pathlib
import sys

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(__file__).resolve().parent.parent / "public" / "data"

clean = lambda s: str(s or "").replace(";", " ").replace("\n", " ").strip()

aircraft = json.loads((src / "aircrafts.json").read_text(encoding="utf-8"))
lines = []
for address, row in aircraft.items():
    address = address.strip().lower()
    if len(address) != 6:
        continue
    reg, kind, flags, _, _, year = (list(row) + [""] * 6)[:6]
    reg, kind, year = clean(reg), clean(kind).upper(), clean(year)
    military = "1" if str(flags)[:1] == "1" else ""
    if not (reg or kind or military):
        continue
    lines.append(f"{address};{reg};{kind};{year if year.isdigit() else ''};{military}")
lines.sort()
target = out / "aircraft-db.csv.gz"
# mtime=0 keeps the file byte-identical when the data has not changed.
with gzip.GzipFile(target, "wb", compresslevel=9, mtime=0) as f:
    f.write(("\n".join(lines) + "\n").encode("ascii", "replace"))
print(len(lines), "aircraft ->", target, target.stat().st_size, "bytes")

operators = json.loads((src / "operators.json").read_text(encoding="utf-8"))
kept = {
    code.upper(): [clean(row[0]), clean(row[1]), clean(row[2]).title() if len(row) > 2 else ""]
    for code, row in operators.items()
    if len(code) == 3 and row and clean(row[0])
}
target = out / "operators.json"
target.write_text(json.dumps(kept, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
print(len(kept), "operators ->", target, target.stat().st_size, "bytes")


def tidy(description: str) -> str:
    """The source shouts manufacturer names: "BOEING 737-800" reads better as "Boeing 737-800"."""
    words = description.split(" ")
    for i, word in enumerate(words):
        if len(word) > 4 and word.isalpha() and word.isupper():
            words[i] = word.title()
        else:
            break
    return " ".join(words)


types = json.loads((src / "types.json").read_text(encoding="utf-8"))
kept = {
    code.upper(): [tidy(clean(row[0])), clean(row[1]), clean(row[2])]
    for code, row in types.items()
    if row and clean(row[0])
}
target = out / "types.json"
target.write_text(json.dumps(kept, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
print(len(kept), "types ->", target, target.stat().st_size, "bytes")
