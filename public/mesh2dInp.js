// Inline OpenSWMM surface data. Shared by the editor and parseWorker.
(function (root) {
    'use strict';
    const keys = {
        MAX_TIMESTEP:'maxTimestep', DRY_DEPTH:'dryDepth', COUPLING_CD:'couplingCd',
        COUPLING_SYNC:'couplingSync', THETA:'theta', CFL_NUMBER:'cflNumber',
        H_MOVE:'hMove', FROUDE_MAX:'froudeMax', LTS_TIERS:'ltsTiers',
        LIMITER_EPSILON:'limiterEpsilon', FLUX_DH_EPS:'fluxDhEps', CELL_CLOSURE:'cellClosure',
        FACE_RECONSTRUCTION:'faceReconstruction', VFR_MIN_WET_FRAC:'vfrMinWetFrac',
        COUPLING_AREA:'couplingArea', RAINFALL_MODE:'rainfallMode', REPORT_2D:'report2d',
        MOMENTUM_EQUATION:'momentumEquation', ADVECTION:'advection'
    };
    function fromSettings(settings) {
        return Object.fromEntries(Object.entries(keys).filter(([,k]) => settings[k] != null)
            .map(([name,k]) => [name, String(settings[k])]));
    }
    function settings(options) {
        return Object.fromEntries(Object.entries(options).filter(([k]) => keys[k]).map(([k,v]) => [keys[k],v]));
    }
    function maps(mesh, nodes) {
        const nodeIds = new Map(nodes.filter(n=>n.type !== 'RAINGAGE').map(n=>[n.id.toUpperCase(), n.id]));
        for (const [rows, items, name] of [[mesh.vertexNodeMap,mesh.vertices,'vértice'],[mesh.triangleNodeMap,mesh.triangles,'triángulo']]) {
            const used = new Map();
            const tags = new Map();
            items.forEach((v,i)=> { if (v.tag && v.tag!=='-' && !tags.has(v.tag)) tags.set(v.tag,i); });
            for (const row of rows) {
                const idx = Number(row.ref);
                const i = Number.isInteger(idx) && idx>=0 && idx<items.length ? idx : tags.get(row.ref);
                if (i === undefined) throw Error('Acople fuera de rango en ' + name + ' ' + row.ref);
                delete row.replaced;
                // HydroCouple alpha.4 appends all triangle links, but replaces vertex links.
                if (rows===mesh.vertexNodeMap && used.has(i)) used.get(i).replaced=true;
                used.set(i,row);
                const id = nodeIds.get(row.nodeId?.toUpperCase());
                if (!id) throw Error('El acople hace referencia a un nodo inexistente · ' + row.nodeId);
                if (row.cd != null && !(Number.isFinite(+row.cd) && +row.cd>0)) throw Error('Cd inválido · ' + id);
                if (row.area != null && (!(Number.isFinite(+row.area) && +row.area>=0))) throw Error('Área o Cd inválidos · ' + id);
                row.index = i;
                row.nodeId = id;
            }
        }
    }
    function validate(mesh,nodes) {
        if (!mesh.vertices.length || !mesh.triangles.length) throw Error('Malla 2D incompleta.');
        for (const v of mesh.vertices) if (![v.x,v.y,v.z].every(Number.isFinite)) throw Error('La malla contiene coordenadas o cotas inválidas.');
        mesh.triangles.forEach((cell,i)=>{
            const [a,b,c] = cell.v.map(j=>mesh.vertices[j]);
            if (![3,4].includes(cell.v.length) || new Set(cell.v).size!==cell.v.length || !cell.v.every(i=>Number.isInteger(i) && mesh.vertices[i]) || !a || !b || !c || !(cell.n > 0 && Number.isFinite(cell.n)) ||
                (b.x-a.x)*(c.y-a.y)===(c.x-a.x)*(b.y-a.y))
                throw Error('Triángulo inválido · ' + i);
        });
        maps(mesh,nodes);
    }
    function parse(S, text, nodes) {
        if (S['2D_MESH_FILE']) throw Error('Este INP referencia una malla externa. Incorpora el contenido de la malla al INP antes de abrirlo.');
        if (!S['2D_VERTICES'] && !S['2D_TRIANGLES'] && !S['2D_QUADS']) return null;
        const org = text.match(/^\s*;;\s*2D_ORIGIN\s+(\S+)\s+(\S+)/im);
        const origin = org ? {lng:+org[1],lat:+org[2]} : null;
        const options = Object.fromEntries((S['2D_OPTIONS'] || []).map(([key,...v])=>[key.toUpperCase(), v.join(' ')]));
        const vertices = (S['2D_VERTICES']||[]).map(([x,y,z,tag])=>({x:+x,y:+y,z:+z,tag}));
        const triangles = (S['2D_TRIANGLES']||[]).map(([a,b,c,n,...extra])=>({
            v:[+a,+b,+c], n:+n, extra, tag:extra[Number.isFinite(+extra[0]) ? 1 : 0]
        }));
        for (const [a,b,c,d,n,...extra] of S['2D_QUADS'] || []) {
            triangles.push({v:[+a,+b,+c,+d],n:+n,extra,tag:extra[Number.isFinite(+extra[0])?1:0]});
        }
        const connections = name => (S[name]||[]).map(([ref,nodeId,cd,area])=>({ref,nodeId,
            cd:cd==='*'?undefined:cd, area:area==='*'?undefined:area}));
        const vertexNodeMap = connections('2D_VERTEX_NODE_MAP');
        const triangleNodeMap = connections('2D_TRIANGLE_NODE_MAP');
        const extra = {};
        for (const [key, rows] of Object.entries(S)) {
            if (key.startsWith('2D_') && !['2D_OPTIONS','2D_VERTICES','2D_TRIANGLES','2D_QUADS','2D_VERTEX_NODE_MAP','2D_TRIANGLE_NODE_MAP'].includes(key))
                extra[key] = rows.map(r=>r.join(' '));
        }
        const mesh = {origin,options,vertices,triangles,vertexNodeMap,triangleNodeMap,extra,
            si:/^\s*;;\s*UNITS:\s*SI\s*\(m\)/im.test(text)};
        const crs=text.match(/^\s*;;\s*SOURCE_CRS:\s*(EPSG:\d+)/im);
        if(crs) mesh.epsg=crs[1].toUpperCase();
        validate(mesh,nodes);
        return mesh;
    }
    function restore(mesh,nodes) {
        if (!mesh) return null;
        // Projects saved before the removal used camelCase and explicit index fields.
        if (!mesh.triangleNodeMap || mesh.vertexNodeMap?.some(r=>r.vertexIndex!=null && r.ref==null)) {
            const opts=mesh.options || {};
            mesh.options={...Object.fromEntries(Object.entries(opts).filter(([k])=>k===k.toUpperCase())),...fromSettings(opts)};
            mesh.si=true;
            mesh.vertexNodeMap=(mesh.vertexNodeMap||[]).map(r=>({...r,ref:String(r.ref??r.vertexIndex)}));
            mesh.triangleNodeMap=(mesh.triangleNodeMap||[]).map(r=>({...r,ref:String(r.ref??r.triangleIndex)}));
        }
        validate(mesh,nodes);
        return mesh;
    }
    root.Mesh2DInp = {parse,restore,validate,maps,keys,fromSettings,settings};
})(globalThis);
