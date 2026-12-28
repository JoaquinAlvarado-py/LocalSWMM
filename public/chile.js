// DOH catalogue. Browsing is isolated from Net until an explicit form submission.
(() => {
    'use strict';
    const { map, Net, Tools, App, ChileCore: C } = window;
    const $ = name => document.getElementById('cl-' + name);
    const panel = $('panel');
    const fmt = (n, decimals = 2) => n.toLocaleString('es-CL',{maximumFractionDigits:decimals});
    const states = () => [...$('lines').querySelectorAll(':checked')].map(input => input.value);
    const collection = features => ({type:'FeatureCollection', features});
    const shape = (type,coordinates,properties={}) => ({type:'Feature',properties,geometry:{type,coordinates}});
    const message = (text, error=false) => {
        $('message').textContent = text;
        $('message').classList.toggle('cl-error',error);
    };
    const scroll = el => { panel.scrollTop = el.offsetTop - panel.querySelector('header').offsetHeight; };
    const before = id => map.getLayer(id) ? id : undefined;
    const active = () => Tools.active === 'chile';
    const cache = new Map();
    let index, enabled = false, revision = 0, selection = 0, timer, controller;
    let ring = [], choices = [], graph, draft = [];
    let candidates = null, basinRequest = 0;
    const multiple = () => $('mode').value === 'basins';
    let reference, current;

    async function fetchJSON(file) {
        const response = await fetch('chile/' + file + '.json');
        if (!response.ok) throw Error('No se pudo cargar el catastro (' + response.status + ').');
        return response.json();
    }
    const catalogues = new Map();
    async function sectors(box,basins=false) {
        const prefix = basins ? 'basins/' : '';
        if (!catalogues.has(prefix)) {
            catalogues.set(prefix,fetchJSON(prefix+'index').catch(err => {
                catalogues.delete(prefix);
                throw err;
            }));
        }
        const catalog = await catalogues.get(prefix);
        if (!basins) index = catalog;
        const requests = catalog.sectors.filter(s => C.overlaps(s.bounds,box)).map(sector => {
            const file = prefix + sector.file;
            if (!cache.has(file)) {
                const decode = basins ? C.decodeBasins : C.decode;
                const request = fetchJSON(file).then(rows => decode(catalog,rows)).catch(e => {
                    cache.delete(file);
                    throw e;
                });
                cache.set(file,request);
            }
            const pending = cache.get(file);
            cache.delete(file);
            cache.set(file,pending);
            if (cache.size > 10) cache.delete(cache.keys().next().value);
            return pending;
        });
        return (await Promise.all(requests)).flat();
    }
    function vector(id, features, layers) {
        if (map._isDummy || !map.getStyle()?.layers) return;
        const source = map.getSource(id);
        if (source) return source.setData(collection(features));
        map.addSource(id, {type:'geojson',data:collection(features), attribution:'DOH · MOP Chile'});
        for (const spec of layers) {
            const belowFocus = id !== 'cl-focus' && before('cl-area-fill');
            const belowPipes = id === 'cl-basins' && before('cl-pipe-e');
            map.addLayer({...spec,source:id},belowPipes || belowFocus || before('swmm-subcatchments-fill'));
        }
    }
    async function drawBasins(box,ticket) {
        if (!$('show-basins').checked || map.getZoom() < 14) {
            map.getSource('cl-basins')?.setData(collection([]));
            $('basin-info').textContent = $('show-basins').checked ? 'Acércate a zoom 14 para ver las subáreas.' : '';
            return;
        }
        try {
            const rows = await sectors(box,true);
            if (ticket !== revision) return;
            const visible = rows.filter(r=>C.overlaps(r.bounds,box));
            vector('cl-basins',visible.map(r=>shape('MultiLineString',r.rings,{oid:r.oid})),[
                {id:'cl-basin-lines',type:'line',minzoom:14,paint:{
                    'line-color':'#c428a0','line-width':1.5,'line-dasharray':[3,1,1,1],'line-opacity':0.8}}
            ]);
            $('basin-info').textContent = fmt(visible.length)+' subáreas SIALL en vista';
        } catch (err) {
            if (ticket === revision) $('basin-info').textContent = err.message;
        }
    }
    function drawLines(rows) {
        const layers = Object.entries({e:'#057cba',p:'#cf5a0b',u:'#8357b2'}).map(([state,color]) => ({
            id:'cl-pipe-' + state, type:'line', minzoom:11, filter:['==',['get','state'],state],
            paint:{'line-color':color,'line-width':['case',['==',['get','cat'],'SIALL_SC'],1.3,3],
                'line-opacity':0.86,...(state === 'p' ? {'line-dasharray':[3,1.6]} : {})}
        }));
        vector('cl-pipes',rows.map(C.feature),layers);
    }
    function preview(cursor) {
        if (!enabled || map._isDummy) return;
        const features = [];
        const drainage = [];
        const points = active() ? [...draft] : ring;
        if (active() && cursor && points.length) points.push(cursor);
        if (points.length > 2) features.push(shape('Polygon',[[...points,points[0]]]));
        else if (points.length === 2) features.push(shape('LineString',points,{outline:true}));
        if (active()) for (const pt of draft) features.push(shape('Point',pt));
        if (graph && !active()) {
            features.push(...graph.rows.map(C.feature));
            for (const n of graph.exits) features.push(shape('Point',n.p,{exit:true}));
            if ($('mode').value === 'rain') {
                const node = graph.nodes.find(n => n.id === $('outlet').value);
                if (node) features.push(shape('Point',node.p,{inlet:true}));
            }
            if (multiple() && candidates) {
                const focus = candidates.list[$('basin').selectedIndex];
                for (const b of candidates.list) {
                    drainage.push(shape('Polygon',[[...b.ring,b.ring[0]]],{oid:b.oid,included:!!b.outlet,focus:focus===b}));
                }
                const node = graph.nodes.find(n=>n.id===focus?.outlet);
                if (node) {
                    features.push(shape('Point',node.p,{inlet:true}));
                    drainage.push(shape('LineString',[focus.center,node.p],{connector:true}));
                }
            }
        }
        if (drainage.length || map.getSource('cl-runoff')) {
            vector('cl-runoff',drainage,[
                {id:'cl-runoff-fill',type:'fill',filter:['==','$type','Polygon'],paint:{
                    'fill-color':['case',['get','focus'],'#ff8a00',['get','included'],'#1474db','#94a3b8'],
                    'fill-opacity':['case',['get','focus'],0.52,['get','included'],0.32,0.08]}},
                {id:'cl-runoff-edges',type:'line',filter:['==','$type','Polygon'],paint:{
                    'line-color':['case',['get','focus'],'#d85a00',['get','included'],'#036dd1','#64748b'],
                    'line-width':['case',['get','focus'],3,['get','included'],1.6,0.65]}},
                {id:'cl-runoff-drain',type:'line',filter:['has','connector'],paint:{
                    'line-color':'#074577','line-width':2,'line-dasharray':[2,1]}}
            ]);
        }
        vector('cl-focus',features,[
            {id:'cl-area-fill',type:'fill',filter:['==','$type','Polygon'],paint:{'fill-color':'#007f76','fill-opacity':0.12}},
            {id:'cl-area-line',type:'line',filter:['!has','state'],paint:{'line-color':'#00756d','line-width':2,'line-dasharray':[3,2]}},
            {id:'cl-selected-outer',type:'line',filter:['has','state'],paint:{'line-color':'#fff','line-width':7}},
            {id:'cl-selected',type:'line',filter:['has','state'],paint:{'line-color':'#b02371','line-width':4}},
            {id:'cl-node',type:'circle',filter:['==','$type','Point'],paint:{
                'circle-color':['case',['has','exit'],'#b02371',['has','inlet'],'#036dd1','#00756d'],
                'circle-stroke-color':'#fff','circle-stroke-width':2,'circle-radius':['case',['has','exit'],7,5]}}
        ]);
    }

    // Match the requested extent to the rounded image size. ArcGIS otherwise
    // adjusts the extent to fit, displacing point symbols at the image edges.
    function exportFrame([west,south,east,north]) {
        const R = 6378137, k = Math.PI/180;
        const y = lat => R*Math.asinh(Math.tan(lat*k));
        const lat = m => Math.atan(Math.sinh(m/R))/k;
        const dx = (east-west)*k*R, dy = y(north)-y(south);
        const scale = Math.max(dx,dy)/1536;
        const w = Math.ceil(dx/scale), h = Math.ceil(dy/scale);
        const x0 = west*k*R, y0 = y(south), x1 = x0+w*scale, y1 = y0+h*scale;
        const right = x1/(k*R), top = lat(y1);
        // Keep point symbols within the server's 1:9028 visibility range when
        // a rotated or tilted view increases the envelope at street zoom.
        const dpi = map.getZoom() >= 15 ? Math.max(1,Math.min(96,Math.floor(8850*0.0254/scale))) : 96;
        return {bbox:[x0,y0,x1,y1].join(','),size:w+','+h,dpi,
            coordinates:[[west,top],[right,top],[right,south],[west,south]]};
    }
    const frames = new Map();
    function removeRemote(cat) {
        const id = 'cl-' + cat;
        frames.delete(cat);
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
    }
    async function remote(box, signal) {
        const checked = [...$('remote').querySelectorAll(':checked')];
        const zoom = map.getZoom();
        const usable = checked.filter(el => zoom >= Number(el.dataset.min || 15) && zoom < Number(el.dataset.max || 25));
        const notice = checked.length !== usable.length ? 'Escala de referencia · Planes hasta zoom 10, áreas 12–13, inundación desde 14 y obras desde 15.' : '';
        $('remote-info').textContent = notice || (usable.length ? 'Consultando al MOP…' : '');
        const failures = [];
        await Promise.all(['SIALL','SIALL_SC'].map(async cat => {
            const ids = usable.map(el => cat === 'SIALL' ? el.dataset.layer : el.dataset.sc).filter(Boolean);
            const id = 'cl-'+cat;
            if (!ids.length) return removeRemote(cat);
            const {bbox,size,coordinates,dpi} = exportFrame(box);
            const params = new URLSearchParams({bbox,bboxSR:'3857',imageSR:'3857',size,dpi,
                layers:'show:'+ids.join(','),format:'png32',transparent:'true',f:'image'});
            const url = 'https://rest-sit.mop.gob.cl/arcgis/rest/services/DOH/'+cat+'/MapServer/export?'+params;
            const previous = frames.get(cat);
            if (previous?.url === url && map.getSource(id)) return;
            // Do not retain a combined image containing an explicitly hidden layer.
            if (previous?.ids.some(key => !ids.includes(key))) removeRemote(cat);
            try {
                const request = AbortSignal.any([signal,AbortSignal.timeout(20000)]);
                const response = await fetch(url,{signal:request,credentials:'omit',referrerPolicy:'no-referrer'});
                if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw Error('MOP');
                const image = await createImageBitmap(await response.blob());
                if (signal.aborted) { image.close(); return; }
                // The existing texture stays on screen until the replacement
                // has fully downloaded and decoded. Reuse its source and layer.
                const source = map.getSource(id);
                const canvas = source ? source.getCanvas() : document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                canvas.getContext('2d').drawImage(image,0,0);
                image.close();
                if (source) {
                    source.setCoordinates(coordinates);
                    source.play();
                    map.once('render',() => { if (map.getSource(id) === source) source.pause(); });
                } else {
                    map.addSource(id,{type:'canvas',canvas,animate:false,coordinates,attribution:'DOH · MOP Chile'});
                    map.addLayer({id,source:id,type:'raster',paint:{'raster-opacity':0.82,'raster-fade-duration':0}},
                        before('cl-basin-lines') || before('cl-pipe-e') || before('swmm-subcatchments-fill'));
                }
                frames.set(cat,{url,ids});
            } catch (err) {
                if (!signal.aborted) failures.push(cat);
            }
        }));
        if (!signal.aborted) $('remote-info').textContent = [notice,failures.length ?
            'Sin respuesta de '+failures.join(' y ')+'. Se conserva la última vista disponible. Mueve el mapa para reintentar.' : ''].join(' ').trim();
    }
    function viewport() {
        const b = map.getBounds();
        return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];
    }
    function schedule() {
        if (!enabled || map._isDummy) return;
        controller?.abort();
        clearTimeout(timer);
        const ticket = ++revision;
        timer = setTimeout(async () => {
            if (!map.getStyle()?.layers) return;
            const box = viewport(), visible = states(), zoom = map.getZoom();
            controller = new AbortController();
            remote(box, controller.signal);
            drawBasins(box,ticket);
            let rows = [];
            try {
                if (zoom >= 11 && visible.length) {
                    $('count').textContent = 'Cargando colectores…';
                    rows = (await sectors(box)).filter(r => visible.includes(r.state) && C.overlaps(box,r.bounds));
                }
                if (ticket !== revision) return;
                drawLines(rows);
                preview();
                $('count').textContent = !visible.length ? 'Colectores ocultos' : zoom < 11 ?
                    'Acércate a zoom 11 para ver los colectores.' :
                    fmt(rows.length) + ' tramos en vista · Zoom ' + fmt(zoom,1);
            } catch (err) {
                if (ticket === revision) $('count').textContent = 'Error de carga. ' + err.message;
            }
        },180);
    }
    map.on('moveend',schedule);
    map.on('style.load',schedule);
    function show(open) {
        if (!open && active()) Tools.setTool('select');
        panel.hidden = !open;
        $('toggle').setAttribute('aria-expanded',String(open));
        $('toggle').classList.toggle('active',open);
        if (!open) return;
        document.getElementById('btn-close-map-settings').click();
        if (!enabled) {
            enabled = true;
            if (map._isDummy) $('count').textContent = 'Mapa no disponible. El piloto se puede cargar sin dibujar.';
            schedule();
        }
    }
    $('toggle').onclick = () => show(panel.hidden);
    $('close').onclick = () => show(false);
    $('settings').onclick = () => show(true);
    document.getElementById('btn-toggle-map-settings').addEventListener('click',() => show(false));
    $('remote').onchange = schedule;
    $('show-basins').onchange = schedule;
    $('lines').onchange = () => {
        if (ring.length) reset();
        else message('');
        schedule();
    };
    function fit(box) {
        if (map._isDummy) return;
        const width = document.getElementById('map').clientWidth;
        map.fitBounds(box,{duration:400, padding:{top:60,bottom:40,left:35,
            right:width > 580 && !panel.hidden ? panel.offsetWidth + 65 : 35},maxZoom:18});
    }
    $('serena').onclick = () => {
        reset();
        $('lines').querySelector('[value=p]').checked = true;
        map.flyTo({center:[-71.254,-29.908],zoom:14.7,duration:650});
        message('Verifica el estado de cada tramo. El plan maestro incluye obras proyectadas.');
        schedule();
    };
    $('fit').onclick = () => fit(C.bounds(graph.rows.flatMap(r => r.paths.flat())));
    $('download').onclick = () => {
        const data = collection(graph.rows.map(C.feature));
        data.source = 'Dirección de Obras Hidráulicas, MOP Chile. SIALL / SIALL_SC. Referencial.';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/geo+json'}));
        a.download = graph.rows[0].group + '.geojson';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href),1000);
    };

    function reset() {
        selection++;
        basinRequest++;
        candidates = null;
        ring = [];
        graph = null;
        choices = [];
        $('review').hidden = $('clear').hidden = true;
        message('');
        preview();
    }
    $('clear').onclick = reset;
    function guide() {
        $('guide').textContent = 'Marca vértices en el mapa · ' + draft.length +
            ' puntos. Enter o doble clic para cerrar. Esc para cancelar.';
        $('finish').disabled = draft.length < 3;
        $('undo').disabled = !draft.length;
        preview();
    }
    function cancel() {
        draft = [];
        panel.classList.remove('drawing');
        $('draw').textContent = 'Dibujar polígono';
        $('drawing').hidden = true;
        message('');
        // Tools.setTool changes the active tool after calling this hook.
        queueMicrotask(() => preview());
    }
    function finish() {
        const polygon = draft.slice();
        if (polygon.length > 2 && String(polygon[0]) === String(polygon.at(-1))) polygon.pop();
        if (!C.validRing(polygon)) {
            message('Marca al menos tres puntos. Evita los cruces y los vértices repetidos.',true);
            return;
        }
        Tools.setTool('select');
        analyze(polygon);
    }
    window.ChileZone = {cancel, key(k) {
        if (k === 'Enter') finish();
        else if (k === 'Escape') Tools.setTool('select');
        else { draft.pop(); guide(); }
    }};
    $('draw').onclick = () => {
        if (active()) return Tools.setTool('select');
        if (map._isDummy || map.getZoom() < 11 || !states().length) {
            return message('Activa los colectores y acércate al sector a zoom 11 o superior.',true);
        }
        Tools.cancelDrawing();
        Tools.setTool('chile');
        $('draw').textContent = 'Cancelar dibujo';
        $('drawing').hidden = false;
        panel.classList.add('drawing');
        message('');
        guide();
    };
    $('undo').onclick = () => window.ChileZone.key('Backspace');
    $('finish').onclick = finish;
    map.on('click',e => {
        if (!panel.hidden && !active() && Tools.active === 'select' && multiple() && candidates?.list.length && map.getLayer('cl-runoff-fill')) {
            const feature = map.queryRenderedFeatures(e.point,{layers:['cl-runoff-fill']})[0];
            if (feature) {
                $('basin').value = String(feature.properties.oid);
                showBasin();
                scroll($('basin-editor'));
            }
        }
        if (!active()) return;
        const p = [e.lngLat.lng,e.lngLat.lat];
        if (draft.length >= 3 && map.project(draft[0]).dist(e.point) < 6) return finish();
        if (!draft.length || map.project(draft.at(-1)).dist(e.point) > 2) draft.push(p);
        guide();
    });
    map.on('mousemove',e => {
        if (active() && draft.length) preview([e.lngLat.lng,e.lngLat.lat]);
    });
    map.on('dblclick',e => {
        if (active()) { e.preventDefault(); finish(); }
    });
    $('pilot').onclick = () => {
        const polygon = [[-72.9561,-40.3461],[-72.9493,-40.3461],[-72.9493,-40.3397],[-72.9561,-40.3397]];
        $('lines').querySelector('[value=e]').checked = true;
        fit(C.bounds(polygon));
        schedule();
        analyze(polygon,true);
    };
    async function analyze(polygon,pilot=false) {
        reset();
        const ticket = selection;
        ring = polygon;
        $('clear').hidden = false;
        preview();
        message('Buscando redes completas que cruzan la zona…');
        try {
            const rows = await sectors(C.bounds(ring));
            if (selection !== ticket) return;
            choices = C.select(rows,ring,pilot ? ['e'] : states());
            if (pilot) choices = choices.filter(c => c.rows.some(r => r.system === 'AL14SA000183'));
            if (!choices.length) return message('Sin trazados de las capas activas en la zona. Prueba con otro polígono.',true);
            let available = 0;
            $('group').replaceChildren();
            choices.forEach(({hit,rows},i) => {
                const r = hit[0];
                const eligible = !C.inspect(rows,index.survey,ring).issues.size;
                if (eligible) available++;
                const label = [eligible ? 'Preliminar' : 'Revisar',r.name || r.system || r.id,
                    C.statuses[r.state], rows.length + ' tramos',r.cat,'#'+r.oid].join(' · ');
                $('group').add(new Option(label,String(i)));
            });
            $('layers').open = false;
            $('review').hidden = false;
            $('boundary').value = pilot ? 'fixed' : 'free';
            $('mode').value = 'flow';
            $('mode').querySelector('[value=rain]').disabled = pilot;
            if (pilot) {
                $('cover').value = 1;
                $('peak').value = 15;
                $('depth').value = 0.4;
            }
            message(pilot ? 'Río Bueno · Pedro Lagos. Elige “Lluvia · Subcuencas SIALL” para usar los polígonos del catastro.' :
                (choices.length === 1 ? 'Una red conectada.' : choices.length + ' redes. Con datos para modelo preliminar, ' + available + '.') +
                ' Se incluyen los tramos fuera de la zona.');
            review();
            scroll($('zone'));
        } catch (err) { if (selection === ticket) message(err.message,true); }
    }
    function stat(label,value) {
        const row = document.createElement('div'), number = document.createElement('b');
        number.textContent = value;
        row.append(label,number);
        $('stats').append(row);
    }
    function review() {
        candidates = null;
        basinRequest++;
        const {hit,rows} = choices[Number($('group').value)];
        graph = C.inspect(rows,index.survey,ring);
        const r = hit[0], systems = [...new Set(rows.map(row => row.system).filter(Boolean))];
        $('study').textContent = [r.town, systems.slice(0,3).join(', '), systems.length>3 ? 'y otros' : '',r.study].filter(Boolean).join(' · ');
        $('stats').replaceChildren();
        stat('Dentro o cruzando / fuera',hit.length + ' / ' + (rows.length-hit.length));
        if (rows.every(row => row.length > 0)) stat('Longitud total',fmt(rows.reduce((n,row)=>n+row.length,0),0)+' m');
        if (graph.links.length) {
            stat('Cabeceras / externas',graph.heads.length + ' / ' + graph.external.length);
            stat('Extremos aguas abajo',graph.exits.length);
            stat('Terrenos asociados / por estimar',(graph.nodes.length-graph.coverCount)+' / '+graph.coverCount);
            stat('Sin rugosidad',graph.roughCount);
        }
        $('issues').hidden = !graph.issues.size;
        $('issues').textContent = graph.issues.size ? 'Revisión necesaria. ' + [...graph.issues].map(([text,n]) => text+' ('+n+')').join(' · ') +
            '. Exporta el trazado para completar o corregir la red.' : '';
        $('form').hidden = !!graph.issues.size;
        $('form-error').textContent = '';
        $('ack').checked = false;
        $('cover').disabled = !graph.coverCount;
        $('rough').disabled = !graph.roughCount;
        $('warnings').textContent = [
            r.state === 'p' ? 'Obras proyectadas. No representan la red construida.' : '',
            graph.adverse ? graph.adverse + ' tramos con pendiente nula o adversa.' : '',
            'Sentido según el trazado. Salida inferida en magenta. Verifica las conexiones y los aportes externos.',
            graph.coverCount ? 'Terreno faltante estimado sobre la clave más alta.' : ''
        ].join(' ').trim();
        $('parameters').open = true;
        $('outlet').replaceChildren();
        const preferred = graph.heads.find(n => !graph.external.includes(n)) || graph.heads[0];
        for (const n of graph.nodes) {
            $('outlet').add(new Option(n.id + (n.from.length ? '' : ' · Cabecera') + ' · ' + n.p.map(v=>v.toFixed(5)).join(', '),n.id,false,n===preferred));
        }
        const area = window.NetworkGeom.ringAreaM2(ring);
        $('area').textContent = 'Área del polígono · ' + fmt(area/1e4,4) + ' ha. Nodo receptor en azul. Verifica la delimitación hidráulica.';
        $('width').value = Math.sqrt(area).toFixed(1);
        $('p60').value = $('period').value = '';
        syncForm();
        if (multiple() && !graph.issues.size) loadBasins();
        preview();
    }
    async function loadBasins() {
        const ticket = ++basinRequest;
        $('basin-list').hidden = true;
        $('basin-status').textContent = 'Buscando subáreas que cruzan la zona…';
        $('basin').replaceChildren();
        try {
            const rows = await sectors(C.bounds(ring),true);
            if (ticket !== basinRequest) return;
            candidates = C.basinCandidates(rows,ring,graph);
            if (!candidates.list.length) {
                $('basin-status').textContent = candidates.skipped ?
                    'Solo hay polígonos complejos o inválidos en esta zona. Se requiere revisión manual.' :
                    'No se encontraron subáreas en esta zona. Puedes delimitar una subcuenca manualmente.';
                return;
            }
            $('basin-list').hidden = false;
            for (const b of candidates.list) $('basin').add(new Option('',String(b.oid)));
            updateBasins();
        } catch (err) {
            if (ticket === basinRequest) $('basin-status').textContent = err.message + ' Vuelve a elegir este modo para reintentar.';
        }
    }
    function plannedBasins() {
        return C.subcatchments(candidates?.list || [],{
            slope:num('fallback-slope'),imperv:num('fallback-imperv'),
            useSlope:$('use-slope').checked,useImperv:$('use-imperv').checked
        });
    }
    function updateBasins() {
        const {list,skipped} = candidates;
        const values = plannedBasins();
        const total = values.reduce((a,b)=>a+b.area,0);
        const estimates = values.filter(s=>!s.source.slopeFromSource || !s.source.impervFromSource).length;
        $('basin-status').textContent = values.length+' de '+list.length+' incluidas · '+fmt(total,3)+' ha. '+
            estimates+' con pendiente o impermeabilidad de respaldo. '+
            (skipped ? skipped+' geometrías complejas o inválidas omitidas. ' : '')+
            (!values.length ? 'Elige un nodo receptor para incluir una subárea.' : '');
        list.forEach((b,i)=>{
            $('basin').options[i].textContent = (b.outlet ? '✓ '+b.outlet : '—')+' · '+(b.id||'SA'+b.oid)+' · '+fmt(b.area,3)+' ha';
        });
        showBasin();
    }
    function focusedBasin() { return candidates?.list[$('basin').selectedIndex]; }
    function showBasin() {
        const b = focusedBasin();
        if (!b) return;
        const near = new Map(b.near.map(n=>[n.id,n.distance]));
        const select = $('basin-outlet');
        select.replaceChildren(new Option('Excluir del modelo',''));
        for (const n of graph.nodes) {
            const suffix = near.has(n.id) ? ' · '+fmt(near.get(n.id),1)+' m' : '';
            select.add(new Option(n.id + suffix + (n.id===b.proposal ? ' · Sugerido' : ''),n.id));
        }
        select.value = b.outlet;
        $('prev').disabled = $('basin').selectedIndex === 0;
        $('next').disabled = $('basin').selectedIndex === candidates.list.length-1;
        const slope = b.slope && $('use-slope').checked ? fmt(b.slope,3)+' %' : 'de respaldo';
        const imperv = b.imperv !== null && b.imperv >= 0 && b.imperv <= 100 && $('use-imperv').checked ?
            fmt(b.imperv,3)+' %' : 'de respaldo';
        $('basin-detail').textContent = [
            'SA'+b.oid,b.parent,b.reason || 'Nodo sugerido '+b.proposal,
            b.near.length>1 ? 'Cercanos '+b.near.map(n=>n.id).join(', ') : '',
            b.fromSurvey ? 'Área SIALL' : 'Área geométrica', 'Ancho '+fmt(b.width)+' m',
            'Pendiente '+slope, 'Impermeabilidad '+imperv
        ].filter(Boolean).join(' · ');
        preview();
    }
    $('basin').onchange = showBasin;
    $('locate').onclick = () => {
        const b = focusedBasin();
        const outlet = graph.nodes.find(n=>n.id===b.outlet);
        fit(outlet ? C.bounds([...b.ring,outlet.p]) : b.bounds);
    };
    $('prev').onclick = () => { $('basin').selectedIndex--; showBasin(); };
    $('next').onclick = () => { $('basin').selectedIndex++; showBasin(); };
    function changeBasins(fn) {
        if (!candidates?.list.length) return;
        $('ack').checked = false;
        $('form-error').textContent = '';
        fn?.();
        updateBasins();
    }
    $('basin-outlet').onchange = () => changeBasins(()=>{ focusedBasin().outlet = $('basin-outlet').value; });
    $('suggest').onclick = () => changeBasins(()=>candidates.list.forEach(b=>{ b.outlet = b.proposal; }));
    $('exclude').onclick = () => changeBasins(()=>candidates.list.forEach(b=>{ b.outlet = ''; }));
    for (const field of ['use-slope','use-imperv']) $(field).onchange = () => changeBasins();
    function syncForm() {
        const rain = $('mode').value !== 'flow';
        $('depth').disabled = $('boundary').value !== 'fixed';
        $('flow').disabled = $('flow').hidden = rain;
        $('rain').disabled = $('rain').hidden = !rain;
        $('single').disabled = $('single').hidden = multiple();
        $('basin-editor').disabled = $('basin-editor').hidden = !multiple();
    }
    $('group').onchange = review;
    $('form').oninput = e => {
        if (e.target !== $('ack') && e.target !== $('basin')) $('ack').checked = false;
        $('form-error').textContent = '';
        syncForm();
        if (e.target === $('mode') && multiple() && !candidates) loadBasins();
        if (['cl-outlet','cl-mode'].includes(e.target.id)) preview();
    };
    const num = id => $(id).valueAsNumber;
    $('form').onsubmit = async e => {
        e.preventDefault();
        if (!graph || graph.issues.size || !$('ack').checked) return;
        try {
            if (App.isLocked || document.getElementById('btn-run').disabled) throw Error('Desbloquea el proyecto o espera a que termine la simulación.');
            if (multiple() && !candidates) throw Error('Espera a que termine la consulta de subáreas.');
            const rain = $('mode').value !== 'flow' ? {
                p60:num('p60'),period:num('period'),order:$('order').value,
                ...(multiple() ? {basins:plannedBasins()} : {
                    ring,area:+(window.NetworkGeom.ringAreaM2(ring)/1e4).toFixed(6),
                    width:num('width'),slope:num('slope'),imperv:num('imperv'),outlet:$('outlet').value
                })
            } : null;
            const params = {cover:num('cover'), roughness:num('rough'), depth:$('depth').disabled ? null : num('depth'),
                peak:rain ? null : num('peak'),rain};
            const model = window.inpParser.parse(C.input(graph,params));
            if (rain?.basins) {
                if (model.subcatchments.length !== rain.basins.length) throw Error('No se pudieron importar todas las subáreas.');
                // Geometry is already stored on each SWMM subcatchment.
                rain.basins = rain.basins.map(({ring,...meta})=>meta);
            }
            if (model.links.length !== graph.rows.length || !model.nodes.some(n => n.type === 'OUTFALL')) throw Error('No se pudo reconstruir la red.');
            model.chile = {group:graph.rows[0].group, system:graph.rows[0].system, study:graph.rows[0].study,
                state:graph.rows[0].state,params,zone:ring,
                ground:graph.nodes.map(n => [n.id,n.survey?.id || null]),
                assumedRoughness:graph.rows.filter(r=>!(r.n>0)).map(r=>r.id),
                outside:graph.external.map(n => n.id)};
            const existing = Net.nodes.length || Net.links.length || Net.subcatchments.length || Net.canUndo ||
                Object.keys(Net.timeseries).length || Object.keys(Net.rawSections).length ||
                Net.title !== 'Untitled SWMM Project' || Net.curves.length || Net.lidControls.length;
            if (existing && !window.confirm('Se reemplazará el modelo abierto y se borrarán sus resultados. Guarda una copia si la necesitas. Puedes recuperar el modelo con Deshacer. ¿Continuar?')) return;
            model.importedLayers = Net.importedLayers;
            Tools.setTool('select');
            Tools.clearSelection();
            window.clearResults();
            Net.loadState(model,false,false);
            Net.commit();
            Net.emit('bulk');
            const box = C.bounds(Net.bounds());
            reset();
            for (const el of $('lines').querySelectorAll('input')) el.checked = false;
            schedule();
            fit(box);
            message('Modelo preliminar cargado. Se ocultaron los colectores de referencia. Puedes reactivarlos en Capas.');
            scroll($('results'));
            if (e.submitter?.value === 'run') await window.runSimulation();
        } catch (err) {
            if ($('review').hidden) message(err.message,true);
            else $('form-error').textContent = err.message;
        }
    };

    function compare() {
        $('results').hidden = !Net.chile;
        $('values').replaceChildren();
        $('save-base').hidden = !current;
        if (!Net.chile) return;
        if (reference?.group !== Net.chile.group) reference = null;
        const p = Net.chile.params;
        const hint = 'Red ' + Net.chile.group + ' · ' + scenario(p);
        $('result-info').textContent = hint + (current ? '. ' + (reference ? 'Base · ' + reference.scenario + '. Δ = actual menos base.' :
            'Fija la referencia, modifica el modelo y vuelve a ejecutar.') : '. Ejecuta el modelo en L/s para actualizar los indicadores.');
        if (!current) return;
        const table = document.createElement('table');
        const head = table.createTHead().insertRow();
        for (const title of reference ? ['Indicador','Base','Actual','Δ'] : ['Indicador','Actual']) {
            const th = document.createElement('th');
            th.textContent = title;
            head.append(th);
        }
        const body = table.createTBody();
        for (const [key,label] of [['peak','Punta S1 (L/s)'],['flood','Aniego (m³)'],['error','Error de flujo (%)'],['failed','Sin converger (%)']]) {
            const row = body.insertRow();
            row.insertCell().textContent = label;
            if (reference) row.insertCell().textContent = fmt(reference[key],3);
            row.insertCell().textContent = fmt(current[key],3);
            if (reference) row.insertCell().textContent = fmt(current[key]-reference[key],3);
        }
        $('values').append(table);
    }
    function scenario(p) {
        if (!p?.rain) return 'Pulso inicial ' + p?.peak + ' L/s por cabecera';
        const subs = p.rain.basins;
        const label = Array.isArray(subs) ? subs.length+' subcuencas SIALL · '+
            fmt(subs.reduce((sum,s)=>sum+s.area,0),3)+' ha · ' : '';
        return label+'P60 inicial '+fmt(p.rain.p60)+' mm';
    }
    $('save-base').onclick = () => {
        if (current) reference = {...current,group:Net.chile.group,scenario:scenario(Net.chile.params)};
        compare();
    };
    window.addEventListener('swmm:runstart',() => {
        if (Net.chile) { current = null; compare(); }
    });
    window.addEventListener('swmm:results',({detail}) => {
        if (!Net.chile || detail.inpText !== window.inpExporter.generateInp(Net)) return;
        current = C.metrics(detail.rpt);
        compare();
        if (!current) $('result-info').textContent = 'Revisa el informe. No se pudieron leer los indicadores para S1 en L/s.';
    });
    let previous = Net.chile;
    Net.onChange((net,event) => {
        if (!net.chile && !previous) return;
        if (event.type === 'bulk') {
            App.importedLayers = net.importedLayers;
            document.getElementById('units-select').value = net.units;
            if (previous !== net.chile && App.lastRunReport) window.clearResults();
        }
        previous = net.chile;
        current = null;
        compare();
    });
    compare();
})();
