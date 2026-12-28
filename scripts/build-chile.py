"""Build spatial bundles from the DOH national GeoJSON archive and pilot survey."""
import csv
import json
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

source = Path(sys.argv[1])
target = Path(__file__).resolve().parents[1] / "public" / "chile"
target.mkdir(exist_ok=True)
columns = "oid id cat state group study town name system section width height z0 z1 length n material paths".split()
states = {"existente": "e", "proyectado": "p", "sin-informacion": "u"}
studies = {}
bundles = defaultdict(list)


def save(name, obj):
    data = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    (target / (name + ".json")).write_text(data + "\n", encoding="utf-8")


def group_features(features, cat, state):
    # Exact endpoint graph within the same catalogue and construction status.
    # Never split components at a cell boundary or snap nearby parallel pipes.
    parents = {}

    def find(key):
        while parents[key] != key:
            parents[key] = parents[parents[key]]
            key = parents[key]
        return key

    records = []
    for feature in features:
        a, geom = feature["properties"], feature["geometry"]
        assert a["CATASTRO"] == cat
        coords = geom["coordinates"]
        paths = [coords] if geom["type"] == "LineString" else coords
        paths = [[[round(x, 7), round(y, 7)] for x, y in line] for line in paths]
        keys = [tuple(point) for line in paths for point in (line[0], line[-1])]
        for k in keys:
            parents.setdefault(k, k)
            parents[find(k)] = find(keys[0])
        study = studies.setdefault(a.get("FUENTE"), len(studies))
        fields = "COMUNA NOMBRE ID_SIS_COL FORMA_SEC DIAM_O_ANC ALTURA COTA_RAD_I COTA_RAD_T LONG RUGOSIDAD MAT_CONSTR"
        values = [None if a.get(key) in (-99, -999, -9999) else a.get(key) for key in fields.split()]
        records.append([a["OBJECTID"], a.get("ID_IDE") or a.get("ID"), cat,
                        state, None, study, *values, paths])
    groups = {}
    for row in records:
        x, y = root = find(tuple(row[-1][0][0]))
        row[4] = groups.setdefault(root, cat + "-" + state + str(row[0]))
        assert len(row) == len(columns)
        bundles[(int(x * 8), int(y * 8))].append(row)


with zipfile.ZipFile(source / "Colectores-DOH-Chile.zip") as archive:
    for path in sorted(archive.namelist()):
        if path.startswith("01-nacional/") and path.endswith(".geojson"):
            catalogue, suffix = Path(path).stem.split("-", 1)
            group_features(json.loads(archive.read(path))["features"], catalogue, states[suffix])

survey = []
with (source / "Pedro-Lagos" / "nodos.csv").open(encoding="utf-8-sig") as f:
    for node in csv.DictReader(f, delimiter=";"):
        if node["ID_camara"]:
            survey.append([float(node["Longitud_deg"]), float(node["Latitud_deg"]),
                           node["ID_camara"], float(node["Cota_terreno_m"])])

index = []
for (i, j), rows in sorted(bundles.items()):
    xs, ys = zip(*(pt for row in rows for line in row[-1] for pt in line))
    key = f"sector{-i}-{ -j}"
    save(key, rows)
    index.append(dict(file=key, bounds=[min(xs), min(ys), max(xs), max(ys)], count=len(rows)))
save("index", dict(columns=columns, studies=list(studies), survey=survey, sectors=index))
print(len(index), "sectors,", sum(b["count"] for b in index), "records,", len(survey), "survey points")
