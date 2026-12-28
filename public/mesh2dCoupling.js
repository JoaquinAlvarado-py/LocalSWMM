// Coupling rows are edited on a draft until the user applies changes.
(() => {
    const el = id => document.getElementById('mesh-' + id);
    let draft, original, log;
    function list() {
        const table = el('table');
        table.replaceChildren();
        const m = draft;
        el('summary').textContent = !m ? 'Sin malla. Genera una desde el proyecto o importa un INP con secciones 2D.' :
            m.vertices.length + ' vértices · ' + m.triangles.length + ' celdas · ' +
            (m.vertexNodeMap.length + m.triangleNodeMap.length) + ' conexiones';
        if (!m) return;
        const repeated=[...m.vertexNodeMap,...m.triangleNodeMap].filter(r=>r.replaced).length;
        if (repeated) el('summary').textContent+=' · '+repeated+' filas superpuestas. El motor usa el último nodo por vértice.';
        for (const [kind,rows] of [['Vértice',m.vertexNodeMap],['Celda',m.triangleNodeMap]]) {
            for (const row of rows) {
                const item = document.createElement('div');
                const edit = document.createElement('button'), remove = document.createElement('button');
                item.className='mesh-row';
                const text=document.createElement('span');
                text.textContent=(row.replaced?'⚠ Sustituido · ':'') + kind + ' ' + row.index + ' ↔ ' + row.nodeId + ' · Cd ' + (row.cd ?? 'global') +
                    ' · Área ' + (row.area == null ? 'global' : row.area + ' m²');
                edit.textContent='Editar';
                edit.onclick=()=>{
                    el('kind').value=kind==='Vértice'?'vertex':'triangle';
                    el('node').value=row.nodeId;
                    el('index').value=row.index;
                    el('cd').value=row.cd ?? '';
                    el('area').value=row.area ?? '';
                    el('add').textContent='Actualizar';
                    el('add').editing=row;
                };
                remove.textContent='Quitar';
                remove.onclick=()=>{rows.splice(rows.indexOf(row),1); Mesh2DInp.maps(draft,Net.nodes); refresh();};
                item.append(text,edit,remove);
                table.append(item);
            }
        }
    }
    function refresh() {
        el('add').editing=null;
        el('add').textContent='Añadir';
        list();
    }
    function change(fn) {
        if (!draft) return;
        const m = {...draft,vertexNodeMap:draft.vertexNodeMap.slice(),triangleNodeMap:draft.triangleNodeMap.slice()};
        try {
            fn(m);
            Mesh2DInp.maps(m,Net.nodes);
            draft=m;
            refresh();
        } catch (e) { log(e.message); }
    }
    function init(report) {
        log=report;
        original=Net.mesh2DIndexed;
        for (const [id,key] of [['boundary','2D_BOUNDARY_CONDITIONS'],['conveyance','2D_EDGE_CONVEYANCE']]) {
            el(id).value=original?.extra?.[key]?.join('\n') || '';
            el(id).disabled=!original;
        }
        draft=original && {...original,vertexNodeMap:structuredClone(original.vertexNodeMap),
            triangleNodeMap:structuredClone(original.triangleNodeMap)};
        el('node').replaceChildren(...Net.realNodes.map(n=>new Option(n.id,n.id)));
        for(const id of ['index','cd','area']) el(id).value='';
        for(const id of ['add','nearest','unlink']) el(id).disabled=!draft;
        document.getElementById('m2d-btn-apply').disabled=!draft;
        refresh();
    }
    el('add').onclick=()=>change(m=>{
        const old=el('add').editing;
        if (old) for (const key of ['vertexNodeMap','triangleNodeMap']) m[key]=m[key].filter(r=>r!==old);
        const rows=m[el('kind').value+'NodeMap'];
        const ref=el('index').value, nodeId=el('node').value;
        if (!nodeId || !ref || +ref<0 || !Number.isInteger(+ref) || +ref >= (rows===m.vertexNodeMap?m.vertices:m.triangles).length)
            throw Error('Elige nodo e índice válido.');
        if (rows===m.triangleNodeMap && rows.some(r=>r.index===+ref && r.nodeId===nodeId))
            throw Error('Ese nodo ya está vinculado al triángulo.');
        if (rows===m.vertexNodeMap && rows.some(r=>r.index===+ref)) throw Error('Índice ocupado. Edita o quita el vínculo anterior.');
        rows.push({ref,nodeId,cd:el('cd').value || undefined,area:el('area').value || undefined});
    });
    el('unlink').onclick=()=>change(m=>{m.vertexNodeMap=[];m.triangleNodeMap=[];});
    el('nearest').onclick=()=>change(m=>{
        const radius=Number(el('radius').value);
        if (!(radius>0)) throw Error('Indica una distancia mayor que cero.');
        if (!m.origin || m.displayOnly) throw Error('Se necesita una malla con origen geográfico conocido.');
        const tf=Mesh2DProj.makeTransform(m.origin);
        const taken=new Set(m.vertexNodeMap.map(row=>row.index));
        const linked=new Set([...m.vertexNodeMap,...m.triangleNodeMap].map(row=>row.nodeId));
        let count=0;
        for (const node of Net.realNodes) {
            if (linked.has(node.id) || node.type==='OUTFALL') continue;
            const [x,y]=tf.toLocal(node.lngLat);
            let best=radius**2, index=-1;
            m.vertices.forEach((v,i)=>{
                const d=(v.x-x)**2+(v.y-y)**2;
                if(d<=best && !taken.has(i)){best=d;index=i;}
            });
            if(index<0) continue;
            taken.add(index);
            m.vertexNodeMap.push({ref:String(index),nodeId:node.id});
            count++;
        }
        log(count + ' conexiones propuestas. Revisa cotas, capacidad y tipo de nodo antes de aplicar.');
    });
    function apply(options) {
        if (!draft || original!==Net.mesh2DIndexed) throw Error('Vuelve a abrir la malla del proyecto.');
        const extra={...draft.extra};
        const types=['WALL','NORMAL_FLOW','SPECIFIED_STAGE','SPECIFIED_FLOW','TS_STAGE','TS_FLOW','RATING_CURVE'];
        const index=(value,n)=>/^\d+$/.test(value) && +value<n;
        for (const [id,key] of [['boundary','2D_BOUNDARY_CONDITIONS'],['conveyance','2D_EDGE_CONVEYANCE']]) {
            const lines=el(id).value.split('\n').map(s=>s.split(';')[0].trim()).filter(Boolean);
            if (el(id).value===(extra[key] || []).join('\n')) continue;
            for (const line of lines) {
                const [i,j,type,param]=line.split(/\s+/);
                if (id==='boundary') {
                    const name=type?.toUpperCase();
                    if (!index(i,draft.triangles.length) || !index(j,draft.triangles[+i].v.length) || !types.includes(name) ||
                        (name!=='WALL' && (!param || param==='*')) ||
                        (types.slice(1,4).includes(name) && !Number.isFinite(+param)))
                        throw Error('Condición de borde inválida · '+line);
                } else if (!index(i,draft.vertices.length) || !index(j,draft.vertices.length) ||
                    +i===+j || !(+type>=0 && +type<=1)) throw Error('Factor de paso inválido · '+line);
            }
            if (lines.length) extra[key]=lines;
            else delete extra[key];
        }
        const updated={...draft,options:{...draft.options,...options},extra};
        Mesh2DInp.validate(updated,Net.nodes);
        Net.setIndexedMesh(updated);
        init(log);
    }
    window.Mesh2DCoupling={init,apply};
})();
