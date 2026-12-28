"""Build WGS84 bundles from the DOH SIALL subarea layer. Usage: python scripts/build-basins.py CACHE_DIR"""
import json
import sys
from pathlib import Path
from time import sleep
from urllib.parse import urlencode
from urllib.request import urlopen

api = 'https://rest-sit.mop.gob.cl/arcgis/rest/services/DOH/SIALL/MapServer/12'
fields = 'OBJECTID,ID_IDE,CO_AREA_TRI,SUPER_KM2,PENDIENTE,N_IMPERME,FUENTE'
cache = Path(sys.argv[1])
cache.mkdir(parents=True, exist_ok=True)
target = Path(__file__).resolve().parents[1] / 'public' / 'chile' / 'basins'
target.mkdir(parents=True, exist_ok=True)


def save(path, data):
    path.write_text(json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def query(name, **params):
    file = cache / (name + '.json')
    if file.exists():
        return json.loads(file.read_text(encoding='utf-8'))
    for attempt in range(3):
        try:
            with urlopen(api + '/query?' + urlencode(dict(f='json', **params)), timeout=20) as response:
                result = json.load(response)
            if 'error' in result or result.get('exceededTransferLimit'):
                raise ValueError(str(result)[:300])
            save(file, result)
            return result
        except (OSError, ValueError):
            if attempt == 2:
                raise
            sleep(2 ** attempt)


def encode(ring):
    # Delta-coded integer WGS84 coordinates. Keep shared boundaries identical.
    x = y = 0
    deltas = []
    for p in ring:
        a, b = round(p[0]*1e7), round(p[1]*1e7)
        if a != x or b != y:
            deltas.extend([a-x, b-y])
        x, y = a, b
    return deltas


def features(batch):
    name = 'rows-' + str(batch[0])
    # Large rural boundaries can cause read timeouts on the map service.
    # Keep full precision to 7 decimals and cache smaller requests separately.
    if (cache / (name+'.json')).exists():
        result = query(name)
        assert result['spatialReference']['wkid'] == 4326
        assert sorted(r['attributes']['OBJECTID'] for r in result['features']) == batch
        return result['features']
    rows = []
    for offset in range(0,len(batch),100):
        part = batch[offset:offset+100]
        result = query('part-'+str(part[0]),where=f'OBJECTID BETWEEN {part[0]} AND {part[-1]}',
                       outFields=fields, outSR=4326, geometryPrecision=7, returnGeometry='true')
        assert result['spatialReference']['wkid'] == 4326
        assert sorted(r['attributes']['OBJECTID'] for r in result['features']) == part
        rows.extend(result['features'])
    return rows


def split(records):
    # Subdivide dense urban sectors along their longest axis without cutting
    # polygons. Each file covers at most ~80k vertices, except single features.
    if len(records) <= 1 or sum(r[2] for r in records) <= 80000:
        yield records
        return
    x, y = zip(*(r[0] for r in records))
    axis = int(max(y)-min(y) > max(x)-min(x))
    records.sort(key=lambda r: (r[0][axis],r[3][0]))
    middle = len(records)//2
    yield from split(records[:middle])
    yield from split(records[middle:])


def build():
    ids = sorted(query('ids', where='1=1', returnIdsOnly='true')['objectIds'])
    bundles, sources = {}, {}
    seen = set()
    for start in range(0, len(ids), 400):
        batch = ids[start:start+400]
        for feature in features(batch):
            a = feature['attributes']
            rings = feature['geometry']['rings']
            oid = a['OBJECTID']
            assert oid not in seen
            seen.add(oid)
            xs, ys = zip(*(p[:2] for ring in rings for p in ring))
            box = [min(xs),min(ys),max(xs),max(ys)]
            name = 'b%d-%d' % (int(-8*xs[0]), int(-8*ys[0]))
            src = sources.setdefault(a['FUENTE'],len(sources))
            data = [a[k] if a[k] != -99 else None for k in fields.split(',')[:-1]]
            record = [*data,src,[encode(r) for r in rings]]
            bundles.setdefault(name,[]).append(((xs[0],ys[0]),box,len(xs),record))
        if start % 2000 == 0:
            print(len(seen), '/', len(ids), flush=True)
    assert seen == set(ids)
    sectors = []
    for name, records in sorted(bundles.items()):
        for i, group in enumerate(split(records)):
            key = name if not i else f'{name}-{i}'
            w,s,e,n = zip(*(r[1] for r in group))
            box = [min(w)-1e-7,min(s)-1e-7,max(e)+1e-7,max(n)+1e-7]
            save(target / (key + '.json'), [r[3] for r in group])
            sectors.append(dict(file=key, bounds=box, count=len(group)))
    save(target / 'index.json', dict(source=api, studies=list(sources), sectors=sectors))
    print(len(sectors), 'sectors,', len(seen), 'subareas')


if __name__ == '__main__':
    build()
