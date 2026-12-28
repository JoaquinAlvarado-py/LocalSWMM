// Pure geometry, graph checks and SWMM input for Infraestructura Chile.
(() => {
    'use strict';
    const statuses = { e: 'Existente', p: 'Proyectado', u: 'Sin información' };
    const key = p => p.join(',');
    const decode = (index, rows) => rows.map(values => {
        const r = Object.fromEntries(index.columns.map((k, i) => [k, values[i]]));
        r.study = index.studies[r.study];
        r.bounds = bounds(r.paths.flat());
        return r;
    });

    function bounds(points) {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const [x, y] of points) {
            b[0] = Math.min(b[0], x);
            b[1] = Math.min(b[1], y);
            b[2] = Math.max(b[2], x);
            b[3] = Math.max(b[3], y);
        }
        return b;
    }
    const overlaps = (a, b) => a[0] <= b[2] && a[1] <= b[3] && a[2] >= b[0] && a[3] >= b[1];
    const cross = (a, b, p) => (b[0]-a[0])*(p[1]-a[1]) - (p[0]-a[0])*(b[1]-a[1]);
    function intersects(a, b, c, d) {
        return overlaps(bounds([a,b]), bounds([c,d])) &&
            cross(a,b,c)*cross(a,b,d) <= 0 && cross(c,d,a)*cross(c,d,b) <= 0;
    }
    function inside(p, ring) {
        let found = false;
        for (let i = 0, j = ring.length-1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if (intersects(p,p,a,b)) return true;
            if ((a[1] > p[1]) !== (b[1] > p[1]) &&
                p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) found = !found;
        }
        return found;
    }
    function validRing(ring) {
        const n = ring.length;
        if (n < 3 || new Set(ring.map(key)).size !== n) return false;
        let area = 0;
        for (let i = 0; i < n; i++) {
            const a = ring[i], b = ring[(i+1)%n];
            area += cross(ring[0], a, b);
            for (let j = i+2; j < n; j++) {
                if (i === 0 && j === n-1) continue;
                if (intersects(a,b,ring[j],ring[(j+1)%n])) return false;
            }
        }
        return Math.abs(area) > 1e-11;
    }
    function touches(r, ring) {
        return r.paths.some(line => inside(line[0], ring) ||
            line.some((p,i) => i && ring.some((q,j) => intersects(line[i-1],p,q,ring[(j+1)%ring.length]))));
    }
    function select(rows, ring, states) {
        if (!validRing(ring)) throw Error('Dibuja un polígono sin cruces ni vértices repetidos.');
        const box = bounds(ring), groups = new Map();
        for (const r of rows) {
            if (!states.includes(r.state) || !overlaps(box, r.bounds) || !touches(r, ring)) continue;
            if (!groups.has(r.group)) groups.set(r.group, { hit: [], rows: [] });
            groups.get(r.group).hit.push(r);
        }
        for (const r of rows) groups.get(r.group)?.rows.push(r);
        return [...groups.values()].sort((a,b) => b.hit.length-a.hit.length || b.rows.length-a.rows.length);
    }
    function feature(r) {
        const { paths, bounds, ...p } = r;
        return { type:'Feature', properties:{ ...p, estado:statuses[r.state] },
            geometry:{ type:'MultiLineString', coordinates:paths } };
    }

    function inspect(rows, survey, ring) {
        const points = new Map(), links = [], ids = new Set(), issues = new Map();
        const issue = message => issues.set(message, (issues.get(message) || 0) + 1);
        const ground = new Map(survey.map(([x,y,id,z]) => [key([x,y]), { id,z }]));
        function point(p, z, height) {
            const k = key(p);
            if (!points.has(k)) points.set(k, { p, z:Infinity, top:-Infinity, from:[], to:[] });
            const node = points.get(k);
            node.z = Math.min(node.z,z);
            node.top = Math.max(node.top,z+height);
            return node;
        }
        for (const r of rows) {
            if (r.cat !== 'SIALL') {
                issue('Solo referencia SIALL_SC, sin ficha hidráulica');
                continue;
            }
            const circular = r.section === 'CIRCULAR';
            const box = ['RECTANGULAR','CAJON'].includes(r.section);
            if (!circular && !box) issue('Sección sin equivalencia verificada');
            if (!(r.width > 0) || (box && !(r.height > 0))) issue('Dimensiones incompletas');
            if (!(r.length > 0)) issue('Sin longitud');
            if (![r.z0,r.z1].every(Number.isFinite)) issue('Faltan cotas de radier');
            if (r.paths.length !== 1 || r.paths[0].length < 2) issue('Geometría múltiple o incompleta');
            if (!/^[a-zA-Z0-9_-]{1,31}$/.test(r.id || '') || ids.has(r.id)) issue('Identificador inválido o repetido');
            ids.add(r.id);
            const height = (circular ? r.width : r.height)/1000;
            const path = r.paths[0];
            const a = point(path[0], r.z0, height);
            const b = point(path[path.length-1], r.z1, height);
            a.to.push(b);
            b.from.push(a);
            links.push({r, a, b, height, circular});
        }
        const all = [...points.values()];
        const exits = all.filter(n => !n.to.length);
        const nodes = all.filter(n => n.to.length).sort((a,b) => b.p[1]-a.p[1] || a.p[0]-b.p[0]);
        const heads = nodes.filter(n => !n.from.length);
        if (links.length) {
            if (exits.length !== 1) issue('Se necesita un único extremo aguas abajo');
            else if (exits[0].from.length !== 1) issue('Confluencia en la salida, falta prolongar la red');
            // Topological sort prevents loops, including loops with a downstream exit.
            const pending = new Map(all.map(n => [n, n.from.length]));
            const queue = [...heads];
            for (const node of queue) {
                for (const next of node.to) {
                    pending.set(next,pending.get(next)-1);
                    if (!pending.get(next)) queue.push(next);
                }
            }
            if (queue.length !== all.length) issue('Ciclo en el sentido de los tramos');
        }
        nodes.forEach((n,i) => {
            n.id = 'J' + String(i+1).padStart(2,'0');
            const match = ground.get(key(n.p));
            if (match && match.z > n.top && rows[0].state === 'e') n.survey = match;
        });
        if (exits.length === 1) exits[0].id = 'S1';
        return { rows, nodes, heads, links, exits, issues,
            external:heads.filter(n => !inside(n.p,ring)),
            coverCount:nodes.filter(n => !n.survey).length,
            roughCount:links.filter(({r}) => !(r.n > 0)).length,
            adverse:links.filter(({r}) => Number.isFinite(r.z0) && Number.isFinite(r.z1) && r.z1 >= r.z0).length };
    }

    // Bell depth ratios for 5–55 min, normalized to exactly P60 at 60 min.
    function storm(p60, order) {
        if (!(p60 > 0 && Number.isFinite(p60))) throw Error('Indica la precipitación P60 en mm.');
        const blocks = [];
        let last = 0;
        for (let t = 5; t <= 60; t += 5) {
            const cumulative = Math.round(p60 * (t === 60 ? 1 : 0.54 * t ** 0.25 - 0.50) * 1e6);
            blocks.push((cumulative-last)/1e6);
            last = cumulative;
        }
        blocks.sort((a,b) => b-a);
        if (order === 'end') return blocks.reverse();
        if (order === 'start') return blocks;
        const centered = [];
        blocks.forEach((b,i) => i%2 ? centered.push(b) : centered.unshift(b));
        return centered;
    }

    function decodeBasins(index, rows) {
        return rows.map(([oid,id,parent,km2,degrees,imperv,source,paths]) => {
            const rings = paths.map(path => {
                const points = [];
                let x = 0, y = 0;
                for (let i = 0; i < path.length; i+=2) {
                    x += path[i];
                    y += path[i+1];
                    points.push([x/1e7,y/1e7]);
                }
                return points;
            });
            return {oid,id,parent,km2,degrees,imperv,study:index.studies[source],rings,bounds:bounds(rings.flat())};
        });
    }

    // Local tangent plane. Translating to the first point avoids cancellation
    // in the area of small polygons. SIALL reports areas in km², SWMM uses ha.
    function polygonInfo(ring) {
        const [x,y] = ring[0];
        let sum = 0, cx = 0, cy = 0;
        for (let i=0; i<ring.length; i++) {
            const a = ring[i], b = ring[(i+1)%ring.length];
            const d = cross(ring[0],a,b);
            sum += d;
            cx += (a[0]+b[0]-2*x)*d;
            cy += (a[1]+b[1]-2*y)*d;
        }
        return {center:[x + cx/(3*sum),y + cy/(3*sum)],
            ha: Math.abs(sum)*111320*110540*Math.cos(y*Math.PI/180)/20000};
    }

    // Test proximity to the entire polygon, not to its centroid or just its vertices.
    function distanceToBasin(point,ring) {
        if (inside(point,ring)) return 0;
        const mx = 111320*Math.cos(point[1]*Math.PI/180), my = 110540;
        let best = Infinity;
        for (let i=0; i<ring.length; i++) {
            const a = ring[i], b = ring[(i+1)%ring.length];
            const x = (a[0]-point[0])*mx, y = (a[1]-point[1])*my;
            const dx = (b[0]-a[0])*mx, dy = (b[1]-a[1])*my;
            const t = Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy || 1)));
            best = Math.min(best,Math.hypot(x+t*dx,y+t*dy));
        }
        return best;
    }
    function basinCandidates(rows,zone,graph) {
        const box = bounds(zone), list = [], seen = new Set();
        let skipped = 0;
        const studies = new Set(graph.rows.map(r=>r.study));
        for (const row of rows) {
            if (seen.has(row.oid) || !overlaps(row.bounds,box)) continue;
            seen.add(row.oid);
            if (!touches({paths:row.rings},zone) && !row.rings.some(path=>inside(zone[0],path))) continue;
            // A SWMM subcatchment has one exterior ring. Never fill a hole,
            // clip at the selection boundary or quietly drop disconnected parts.
            const ring = row.rings[0].slice();
            if (ring.length && key(ring[0]) === key(ring.at(-1))) ring.pop();
            if (row.rings.length !== 1 || !validRing(ring)) { skipped++; continue; }
            const {center,ha} = polygonInfo(ring);
            const fromSurvey = row.km2 > 0 && Math.abs(row.km2*100-ha) <= ha*0.1;
            const area = +(fromSurvey ? row.km2*100 : ha).toFixed(6);
            if (!(area > 0)) { skipped++; continue; }
            const near = [];
            const [w,s,e,n] = row.bounds;
            for (const node of graph.nodes) {
                const [x,y] = node.p;
                if (x < w-0.0001 || y < s-0.0001 || x > e+0.0001 || y > n+0.0001) continue;
                const distance = distanceToBasin(node.p,ring);
                if (distance <= 5) near.push({id:node.id,distance});
            }
            near.sort((a,b)=>a.distance-b.distance);
            const reason = !inside(center,zone) ? 'Centro fuera de la zona' :
                !row.study || !studies.has(row.study) ? 'Estudio distinto o sin identificar' :
                !near.length ? 'Sin nodo a 5 m' : near.length > 1 ? 'Varios nodos posibles' : '';
            const proposal = reason ? '' : near[0].id;
            list.push({...row,ring,center,near,area,fromSurvey,reason,proposal,outlet:proposal,
                width:+Math.sqrt(area*10000).toFixed(2),
                slope:row.degrees > 0 && row.degrees < 90 ? +(100*Math.tan(row.degrees*Math.PI/180)).toFixed(5) : null});
        }
        list.sort((a,b)=>Number(!!b.proposal)-Number(!!a.proposal) || b.near.length-a.near.length || a.oid-b.oid);
        return {list,skipped};
    }
    function subcatchments(list, settings) {
        return list.filter(b=>b.outlet).map(b=>{
            const slopeFromSource = settings.useSlope && b.slope > 0;
            const impervFromSource = settings.useImperv && Number.isFinite(b.imperv) && b.imperv >= 0 && b.imperv <= 100;
            return {id:'SA'+b.oid,ring:b.ring,area:b.area,width:b.width,outlet:b.outlet,
                slope:slopeFromSource ? b.slope : settings.slope,
                imperv:impervFromSource ? b.imperv : settings.imperv,
                source:{oid:b.oid,id:b.id,parent:b.parent,study:b.study,outlet:b.outlet,
                    suggested:b.proposal,fromSurvey:b.fromSurvey,slopeFromSource,impervFromSource}};
        });
    }

    function input(graph, params) {
        const { nodes, heads, exits, links, issues, coverCount, roughCount } = graph;
        if (issues.size || !links.length) throw Error('La red necesita revisión antes de generar el modelo.');
        const { cover, roughness, depth, rain, peak } = params;
        const positive = x => Number.isFinite(x) && x > 0;
        if ((coverCount && !positive(cover)) || (roughCount && !positive(roughness)) ||
            (depth !== null && !(Number.isFinite(depth) && depth >= 0))) throw Error('Revisa los supuestos hidráulicos.');
        const out = exits[0], first = links[0].r;
        const f = x => x.toFixed(5);
        const lines = ['[TITLE]', 'PRELIMINAR DOH ' + first.group + ' ' + statuses[first.state] +
            ' - Salida supuesta - Sin calibrar' + (rain ? ' - P60 ' + rain.p60 + ' mm T ' + rain.period + ' a' : ' - Aportes sinteticos'),
            '[OPTIONS]', 'FLOW_UNITS LPS','FLOW_ROUTING DYNWAVE','INFILTRATION HORTON',
            'START_DATE 01/01/2026','START_TIME 00:00:00','REPORT_START_DATE 01/01/2026','REPORT_START_TIME 00:00:00',
            'END_DATE 01/01/2026','END_TIME ' + (rain ? '03:00:00' : '01:00:00'),
            'REPORT_STEP 00:01:00','WET_STEP 00:01:00','DRY_STEP 00:01:00','ROUTING_STEP 0.25',
            'VARIABLE_STEP 0','MIN_SURFAREA 1.167','MAX_TRIALS 32','HEAD_TOLERANCE 0.0015',
            'INERTIAL_DAMPING PARTIAL','NORMAL_FLOW_LIMITED BOTH','ALLOW_PONDING NO','LINK_OFFSETS DEPTH','THREADS 1',
            '[JUNCTIONS]'];
        for (const n of nodes) {
            const ground = n.survey?.z ?? n.top + cover;
            lines.push([n.id,f(n.z),f(ground-n.z),0,0,0].join(' '));
        }
        lines.push('[OUTFALLS]', 'S1 ' + f(out.z) + (depth === null ? ' FREE NO' : ' FIXED ' + f(out.z+depth) + ' NO'),
            '[CONDUITS]');
        for (const {r,a,b} of links) {
            lines.push([r.id,a.id,b.id,r.length,r.n > 0 ? r.n : roughness,f(r.z0-a.z),f(r.z1-b.z),0,0].join(' '));
        }
        lines.push('[XSECTIONS]');
        for (const {r,height,circular} of links) {
            lines.push([r.id,circular ? 'CIRCULAR' : 'RECT_CLOSED',height,circular ? 0 : r.width/1000,0,0,1].join(' '));
        }
        if (rain) {
            const { p60, period, order } = rain;
            const subs = rain.basins ?? [{...rain,id:'ZONA'}];
            if (!subs.length) throw Error('Asigna al menos una subárea a un nodo receptor.');
            const ids = new Set(), outlets = new Set(nodes.map(n=>n.id));
            for (const {id,ring,area,width,imperv,slope,outlet} of subs) {
                if (!/^(ZONA|SA\d+)$/.test(id) || ids.has(id) || ![area,width,slope,period].every(positive) ||
                    !Number.isFinite(imperv) || imperv < 0 || imperv > 100 ||
                    !validRing(ring) || !outlets.has(outlet)) throw Error('Revisa la subcuenca '+id+' y el período de retorno.');
                ids.add(id);
            }
            lines.push('[RAINGAGES]','PLUV VOLUME 0:05 1.0 TIMESERIES LLUVIA','[SUBCATCHMENTS]');
            for (const s of subs) lines.push([s.id,'PLUV',s.outlet,s.area,s.imperv,s.width,s.slope,0].join(' '));
            lines.push('[SUBAREAS]');
            for (const s of subs) lines.push(s.id + ' 0.015 0.15 1.5 3 25 OUTLET 100');
            lines.push('[INFILTRATION]');
            for (const s of subs) lines.push(s.id + ' 50 5 4 7 0');
            lines.push('[POLYGONS]');
            for (const s of subs) for (const p of s.ring) lines.push(s.id + ' ' + p.join(' '));
            lines.push('[SYMBOLS]','PLUV ' + subs[0].ring[0].join(' '),'[TIMESERIES]');
            storm(p60,order).forEach((v,i) => lines.push('LLUVIA 00:' + String(i*5).padStart(2,'0') + ' ' + v.toFixed(6)));
            lines.push('LLUVIA 01:00 0');
        } else {
            if (!positive(peak)) throw Error('Indica el caudal punta por cabecera.');
            lines.push('[INFLOWS]', ...heads.map(n => n.id + ' FLOW PRUEBA FLOW 1.0 1.0 0'),
                '[TIMESERIES]','PRUEBA 00:00 0','PRUEBA 00:05 0','PRUEBA 00:20 ' + peak,'PRUEBA 00:35 0','PRUEBA 01:00 0');
        }
        lines.push('[REPORT]','INPUT NO','CONTROLS NO','SUBCATCHMENTS ' + (rain ? 'ALL' : 'NONE'),'NODES ALL','LINKS ALL',
            '[COORDINATES]', ...[...nodes,out].map(n => n.id + ' ' + n.p.join(' ')), '[VERTICES]');
        for (const {r} of links) for (const p of r.paths[0].slice(1,-1)) lines.push(r.id + ' ' + p.join(' '));
        return lines.join('\n') + '\n';
    }

    function metrics(rpt) {
        const flow = rpt.split('Flow Routing Continuity')[1];
        const out = rpt.split('Outfall Loading Summary')[1]?.split('Link Flow Summary')[0];
        if (!flow || !out || !/LPS\s+LPS/.test(out) || /ERROR \d+/.test(rpt)) return null;
        const peak = Number(out.match(/^\s*S1\s+[\d.]+\s+[\d.]+\s+([\d.]+)/m)?.[1]);
        const flood = Number(flow.match(/Flooding Loss\s+\.+\s+[\d.]+\s+([\d.]+)/)?.[1]) * 1000;
        const error = Number(flow.match(/Continuity Error \(%\)\s+\.+\s+([-\d.]+)/)?.[1]);
        const failed = Number(rpt.match(/% of Steps Not Converging\s*:\s*([\d.]+)/)?.[1]);
        return [peak,flood,error,failed].every(Number.isFinite) ? {peak,flood,error,failed} : null;
    }
    globalThis.ChileCore = { statuses, decode, bounds, overlaps, validRing, select, feature, inspect, storm, input, metrics,
        decodeBasins, basinCandidates, subcatchments };
})();
