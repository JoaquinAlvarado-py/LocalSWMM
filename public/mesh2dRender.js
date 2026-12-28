// Map layers for the active editor project. Original XY/Z stay in engine units.
(() => {
    'use strict';
    const map=window.map, el=id=>document.getElementById('mesh-'+id);
    const field=el('field');
    const toolbar=document.getElementById('btn-mesh2d-toolbar');
    document.getElementById('map-container').append(el('legend'));
    function open(tab) {
        Mesh2DDialog.open();
        document.querySelector('#mesh2d-modal [data-mtab="'+tab+'"]').click();
    }
    toolbar.onclick=()=>open(Net.mesh2DIndexed?'hydraulics':'sources');
    el('info').onclick=()=>open('connections');
    document.getElementById('btn-options-2d').onclick=()=>{
        document.getElementById('options-modal').classList.add('hidden');
        open('hydraulics');
    };
    let current, coords, run, local=false, pending=false;
    function project(mesh) {
        local=false;
        if (mesh.epsg && window.proj4) {
            try { return mesh.vertices.map(v=>window.proj4(mesh.epsg,'EPSG:4326',[v.x,v.y])); }
            catch { /* Unknown CRS after loading a saved project. Mark it as local. */ }
        }
        let origin=mesh.origin, dx=0, dy=0;
        if (!origin) {
            local=true;
            const center=Net.realNodes[0]?.lngLat ? {lng:Net.realNodes[0].lngLat[0],lat:Net.realNodes[0].lngLat[1]} : map.getCenter();
            origin={lng:center.lng,lat:center.lat};
            for (const v of mesh.vertices) {dx+=v.x;dy+=v.y;}
            dx/=mesh.vertices.length; dy/=mesh.vertices.length;
        }
        const tf=Mesh2DProj.makeTransform(origin);
        return mesh.vertices.map(v=>tf.toLngLat([v.x-dx,v.y-dy]));
    }
    const layers=['swmm-surface','swmm-surface-lines','swmm-surface-coupling'];
    function draw() {
        pending=false;
        const m=Net.mesh2DIndexed;
        if (m!==current) {
            current=m;
            run=null;
            coords=m?project(m):null;
            field.value='mesh';
        }
        el('legend').hidden=!m;
        toolbar.textContent=m?'Malla 2D · '+m.triangles.length:'Malla 2D';
        el('results').hidden=!run;
        el('run-toggle').hidden=!Net.nodeCount;
        el('run').checked=m?.enabled!==false;
        el('inspect').textContent='';
        for(const opt of field.options) opt.disabled=['depth','speed','peak'].includes(opt.value)&&!run;
        if (!m || field.value==='off') {
            for(const id of layers) if (map.getLayer(id)) map.setLayoutProperty(id,'visibility','none');
            el('scale').textContent='';
            if (!m) for(const id of ['surface-domain','surface-joins']) map.getSource(id)?.setData({type:'FeatureCollection',features:[]});
            return;
        }
        const rows=[...m.vertexNodeMap,...m.triangleNodeMap];
        const count=rows.filter(r=>!r.replaced).length;
        const fieldName=field.value;
        el('info').textContent=count+' acoples'+(count<rows.length?' · '+(rows.length-count)+' superpuestos':'');
        const values=run?.data.surface[fieldName];
        let lo=Infinity,hi=-Infinity;
        const features=m.triangles.map((t,i)=>{
            const [a,b,c]=t.v;
            const value=fieldName==='z'?t.v.reduce((sum,j)=>sum+m.vertices[j].z,0)/t.v.length:values?.[i] ?? 0;
            lo=Math.min(lo,value); hi=Math.max(hi,value);
            return {type:'Feature',properties:{i,value},geometry:{type:'Polygon',coordinates:[[...t.v.map(j=>coords[j]),coords[a]]]}};
        });
        const unit=fieldName==='speed'?' m/s':' m';
        const range=fieldName==='mesh'?'':lo.toFixed(4)+' – '+hi.toFixed(4)+unit;
        const zero=run && count && !['surcharge','capture','outfallIn','outfallOut'].some(k=>run.data.surface.balance[k]>0);
        el('scale').textContent=[range,local?'Posición ilustrativa · sin origen':'',zero?'Sin intercambio · revisa RPT':''].filter(Boolean).join(' · ');
        if (map._isDummy || !map.getStyle()?.layers) return;
        const joins=[];
        for (const row of m.vertexNodeMap) joins.push(coords[row.index]);
        for (const row of m.triangleNodeMap) {
            const ids=m.triangles[row.index].v;
            joins.push([0,1].map(k=>ids.reduce((s,i)=>s+coords[i][k],0)/ids.length));
        }
        const set=(id,features)=>{
            const data={type:'FeatureCollection',features};
            if (map.getSource(id)) map.getSource(id).setData(data);
            else map.addSource(id,{type:'geojson',data,tolerance:0});
        };
        set('surface-domain',features);
        set('surface-joins',joins.map(coordinates=>({type:'Feature',geometry:{type:'Point',coordinates},properties:{}})));
        const before=map.getLayer('swmm-links-layer')?'swmm-links-layer':undefined;
        function layer(id,type,source,paint) {
            if (!map.getLayer(id)) map.addLayer({id,type,source,paint},before);
            else {
                map.setLayoutProperty(id,'visibility','visible');
                for(const [k,v] of Object.entries(paint)) map.setPaintProperty(id,k,v);
            }
        }
        const tint=fieldName==='mesh'?'#78d3cd':hi===lo?(hi?'#126091':'#dbf4f3'):
            ['interpolate',['linear'],['get','value'],lo,'#dbf4f3',hi,'#065783'];
        layer(layers[0],'fill','surface-domain',{'fill-color':tint,'fill-opacity':fieldName==='mesh'?0.16:0.82});
        layer(layers[1],'line','surface-domain',{'line-color':'#175673','line-width':0.65,'line-opacity':fieldName==='mesh'?0.66:0.18});
        layer(layers[2],'circle','surface-joins',{'circle-radius':7,'circle-color':'#ffffff','circle-opacity':0.1,'circle-stroke-color':'#e98223','circle-stroke-width':2});
    }
    function schedule() {
        if (!pending) {pending=true; requestAnimationFrame(draw);}
    }
    function clearResults() {
        if (!run) return;
        run=null;
        field.value='mesh';
        schedule();
    }
    Net.onChange((net,evt)=>{
        clearResults();
        if (net.mesh2DIndexed!==current || (current && evt.type==='bulk') || evt.type==='delete') schedule();
    });
    map.on('style.load',schedule);
    window.addEventListener('swmm:runstart',clearResults);
    field.onchange=draw;
    el('run').onchange=()=>{
        if (current && Net.nodeCount) Net.setIndexedMesh({...current,enabled:el('run').checked});
    };
    map.on('mousemove',e=>{
        if (!current || field.value==='off' || !map.getLayer(layers[0])) return;
        const feature=map.queryRenderedFeatures(e.point,{layers:[layers[0]]})[0];
        const cell=feature && current.triangles[feature.properties.i];
        el('inspect').textContent=cell ? (cell.v.length===4?'Q ':'T ')+feature.properties.i+' · V '+cell.v.join(', ') +
            (field.value==='mesh'?' · n '+cell.n:' · '+Number(feature.properties.value).toFixed(4)) : '';
    });
    el('results').onclick=()=>{
        if(run) Surface.showResult(run.data,run.text,(Net.title||'LocalSWMM')+'.inp',run.duration);
    };
    window.MeshView={
        bounds:()=>coords||[],
        clearResults,
        results(data,text,started) {
            if (current!==Net.mesh2DIndexed) draw();
            if (!current || data.surface.depth.length!==current.triangles.length) return;
            run={data,text,duration:Date.now()-started};
            field.value='peak';
            draw();
        }
    };
    schedule();
})();
