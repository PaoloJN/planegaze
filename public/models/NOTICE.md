# 3D aircraft models

The `.glb` files in this folder are **not** covered by the MIT licence of the rest of
this repository. They are modified versions of FlightGear community aircraft models and
are licensed under the **GNU General Public License** (version 2 or later, except where
noted), as their sources are.

| File | Aircraft | Source folder | Licence |
|---|---|---|---|
| `heavy.glb` | Boeing 747-400 | `b744` | GPL v2 or later |
| `wide.glb` | Boeing 787-8 | `b788` | GPL v2 or later |
| `narrow.glb` | Airbus A320 | `a320` | GPL v2 or later |
| `regional.glb` | Bombardier CRJ900 | `crj9` | GPL v2 or later |
| `bizjet.glb` | Cessna Citation II | `c550` | GPL v2 or later |
| `turboprop.glb` | ATR 72-500 | `atr72` | GPL v3 |
| `light.glb` | Cessna 182 | `c182` | GPL v2 or later |
| `heli.glb` | Eurocopter EC135 | `ec35` | GPL v2 or later |
| `glider.glb` | Schleicher ASK 21 | `ask21` | GPL v2 or later |

**Sources.** The glTF conversions in
[Ysurac/FlightAirMap-3dmodels](https://github.com/Ysurac/FlightAirMap-3dmodels) (folders
above, each with its licence text), which were made from the aircraft in
[FGMEMBERS](https://github.com/FGMEMBERS), the FlightGear community hangar. Credit for
the models belongs to their FlightGear authors.

**What was changed.** `scripts/build-models.mjs` merges each model into one mesh, removes
textures and materials, reduces it to about 5,000 triangles, turns it to face a common
direction and scales it to the real aircraft's size. That script, together with the
source files linked above, is the complete source for these files: run it to rebuild them.

The licence texts: <https://www.gnu.org/licenses/old-licenses/gpl-2.0.html> and
<https://www.gnu.org/licenses/gpl-3.0.html>.
