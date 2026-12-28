// Standalone runner for inline OpenSWMM meshes. Never round-trip a 2D INP
// through the map editor, which only serializes 1D sections.
(() => {
    const dialog = document.getElementById('surface');
    const el = key => document.getElementById('sf-' + key);
    const hasMesh = text => /^\s*\[2D_(TRIANGLES|VERTICES|MESH_FILE)\]/im.test(text);
    const fmt = (n, digits = 3) => (Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n).toLocaleString('es-CL', {maximumFractionDigits: digits});
    let inp, name, worker, result, revision = 0, renderId = 0;
    function status(text, error = false) {
        el('status').textContent = text;
        el('status').classList.toggle('error', error);
    }
    function stop() {
        worker?.terminate();
        worker = null;
        el('run').textContent = 'Simular';
        el('progress').hidden = true;
        for (const key of ['load','demo','pair']) el(key).disabled = false;
    }
    function clear() {
        stop();
        ++renderId;
        result = null;
        el('results').hidden = true;
        el('view').replaceChildren();
    }
    function open(text, filename) {
        ++revision;
        clear();
        if (!dialog.open) dialog.showModal();
        inp = text;
        name = filename;
        el('name').textContent = name;
        el('run').disabled = true;
        if (!hasMesh(inp)) return status('Este INP no incluye malla. Para una red 1D usa Load / Import.', true);
        if (/^\s*\[2D_MESH_FILE\]/im.test(inp)) return status('Integra los vértices y triángulos en el INP. La malla externa requiere otro archivo.', true);
        if (!/^\s*\[2D_TRIANGLES\]/im.test(inp) || !/^\s*\[2D_VERTICES\]/im.test(inp))
            return status('Se requieren las secciones [2D_VERTICES] y [2D_TRIANGLES].', true);
        if (!crossOriginIsolated) return status('Se requiere HTTPS o localhost con cabeceras COOP y COEP.', true);
        el('run').disabled = false;
        status('Listo para simular en este equipo con WebAssembly.');
    }
    async function load(source, filename) {
        const id = ++revision;
        clear();
        el('name').textContent = '';
        el('run').disabled = true;
        status('Leyendo el modelo…');
        try {
            const file = source || await fetch(filename);
            if (file.ok === false) throw Error('No se pudo cargar el ejemplo.');
            const text = await file.text();
            if (revision === id) open(text, filename);
        } catch (err) { if (revision === id) status(err.message, true); }
    }
    window.Surface = {open, hasMesh};
    document.getElementById('btn-surface').onclick = () => dialog.showModal();
    el('close').onclick = () => dialog.close();
    dialog.onclose = () => {
        ++revision;
        clear();
        inp = name = '';
        el('name').textContent = '';
        el('run').disabled = true;
        status('Usa un INP autónomo con la malla y las series incorporadas.');
    };
    el('load').onclick = () => el('file').click();
    el('file').onchange = e => {
        const file = e.target.files[0];
        if (file) load(file, file.name);
        e.target.value = '';
    };
    el('demo').onclick = () => load(null, 'surface-demo.inp');
    el('pair').onclick = () => load(null, 'surface-coupled.inp');
    el('run').onclick = () => {
        if (worker) { stop(); status('Simulación cancelada.'); return; }
        clear();
        const started = performance.now();
        const fail = msg => { stop(); status(msg, true); };
        try {
            const stamp = typeof BUILD_STAMP !== 'undefined' && BUILD_STAMP !== 'dev' ? BUILD_STAMP : 'ec79ccb5';
            const active = worker = new Worker('simWorker.js?v=' + stamp);
            for (const key of ['load','demo','pair']) el(key).disabled = true;
            el('run').textContent = 'Cancelar';
            el('progress').hidden = false;
            el('progress').removeAttribute('value');
            status('Preparando OpenSWMM…');
            active.onerror = e => { if (worker === active) fail(e.message || 'Error al iniciar el motor.'); };
            active.onmessage = ({data}) => {
                if (worker !== active) return;
                if (data.type === 'error') return fail(data.message);
                if (data.type === 'progress') {
                    el('progress').value = data.fraction;
                    status(data.phase === 'report' ? 'Escribiendo informe…' : 'Simulando · ' + Math.floor(100 * data.fraction) + ' %');
                }
                if (data.type !== 'done') return;
                stop();
                showResult(data, started);
            };
            active.postMessage({type:'run', inpText:inp, surface:true});
        } catch (err) { fail(err.message); }
    };

    function showResult(data, started) {
    result = data;
    const {balance:b, errorPct, depth, x} = data.surface;
    status(fmt(depth.length) + ' triángulos · ' + fmt(x.length) + ' vértices · ' +
        fmt((performance.now() - started) / 1000, 2) + ' s con WebAssembly');
    if (/^\s*\[2D_(?:TRIANGLE|VERTEX)_NODE_MAP\]/im.test(inp) &&
        b.surcharge + b.capture + b.outfallIn + b.outfallOut === 0) {
        status(el('status').textContent + ' · Sin intercambio 1D/2D. Si esperabas flujo, revisa las cotas, las conexiones y las pérdidas por inundación del RPT.', true);
    }
    el('stats').replaceChildren();
    for (const [label, value] of [
        ['Lluvia',fmt(b.rain)+' m³'], ['Volumen final',fmt(b.final)+' m³'],
        ['1D → 2D',fmt(b.surcharge+b.outfallIn)+' m³'], ['2D → 1D',fmt(b.capture+b.outfallOut)+' m³'],
        ['Error de continuidad 2D',fmt(errorPct, 5)+' %']
    ]) {
        const item = document.createElement('div');
        const num = document.createElement('strong');
        num.textContent = value;
        item.append(label, num);
        el('stats').append(item);
    }
    el('out').hidden = !data.outBuffer?.byteLength;
    el('results').hidden = false;
    el('field').value = 'peak';
    render();
    }
    window.Surface.showResult = (data, text, title, duration) => {
        open(text, title);
        showResult(data, performance.now() - duration);
    };

    function save(ext, content) {
        const a = document.createElement('a');
        a.download = name.replace(/\.inp$/i, '') + '.' + ext;
        a.href = URL.createObjectURL(new Blob([content]));
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }
    el('inp').onclick = () => save('inp', inp);
    el('out').onclick = () => save('out', result.outBuffer);
    el('rpt').onclick = () => save('rpt', result.rpt);
    el('csv').onclick = () => {
        const {x, y, triangles:t, depth, peak, speed} = result.surface;
        const lines = ['triangle_index,x_centroid,y_centroid,depth_final_m,depth_max_m,speed_max_m_s'];
        for (let i=0; i<depth.length; ++i) {
            const a=t[3*i], b=t[3*i+1], c=t[3*i+2];
            lines.push([i,(x[a]+x[b]+x[c])/3,(y[a]+y[b]+y[c])/3,depth[i],peak[i],speed[i]].join(','));
        }
        save('csv', lines.join('\n'));
    };

    // Recenter projected coordinates in f64 before packing display data as f32.
    function geometry({x,y,triangles}, values, max) {
        let l=Infinity, r=-Infinity, b=Infinity, t=-Infinity;
        for (let i=0; i<x.length; ++i) {
            l=Math.min(l,x[i]); r=Math.max(r,x[i]); b=Math.min(b,y[i]); t=Math.max(t,y[i]);
        }
        const scale = 1.92 / Math.max((r-l)/2, t-b, 1e-12);
        const vertices = new Float32Array(3 * triangles.length);
        for (let j=0; j<triangles.length; ++j) {
            const i = triangles[j];
            vertices[3*j] = (x[i] - (l+r)/2) * scale/2;
            vertices[3*j+1] = (y[i] - (t+b)/2) * scale;
            vertices[3*j+2] = max ? values[Math.floor(j/3)] / max : 0;
        }
        return vertices;
    }
    function canvas2d(canvas, v) {
        const ctx = canvas.getContext('2d');
        ctx.setTransform(canvas.width/2,0,0,-canvas.height/2,canvas.width/2,canvas.height/2);
        ctx.lineWidth = 1.1 / canvas.height;
        for (let i=0; i<v.length; i+=9) {
            ctx.beginPath();
            ctx.moveTo(v[i],v[i+1]);
            ctx.lineTo(v[i+3],v[i+4]);
            ctx.lineTo(v[i+6],v[i+7]);
            ctx.closePath();
            const f = v[i+2];
            ctx.fillStyle = ctx.strokeStyle = 'rgb(' + [222-211*f,243-188*f,243-148*f].join(',') + ')';
            ctx.fill();
            ctx.stroke();
        }
    }
    let gpu;
    async function getGPU() {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter) throw Error('WebGPU no disponible');
        const device = await adapter.requestDevice();
        device.lost.then(() => {
            gpu = null;
            if (result) render(true);
        });
        const format = navigator.gpu.getPreferredCanvasFormat();
        const module = device.createShaderModule({code:`
            struct Vertex { @builtin(position) pos: vec4f, @location(0) level: f32 }
            @vertex fn vs(@location(0) p: vec3f) -> Vertex {
                return Vertex(vec4f(p.xy, 0., 1.), p.z);
            }
            @fragment fn fs(in: Vertex) -> @location(0) vec4f {
                let rgb = mix(vec3f(222,243,243), vec3f(11,55,95), in.level);
                return vec4f(rgb / 255., 1.);
            }`});
        const pipeline = await device.createRenderPipelineAsync({layout:'auto',
            vertex:{module,entryPoint:'vs',buffers:[{arrayStride:12,attributes:[{shaderLocation:0,offset:0,format:'float32x3'}]}]},
            fragment:{module,entryPoint:'fs',targets:[{format}]}});
        return {device,format,pipeline};
    }
    async function drawGPU(canvas, vertices) {
        const {device,format,pipeline} = await (gpu ||= getGPU());
        if (vertices.byteLength > device.limits.maxBufferSize) throw Error('Malla demasiado grande');
        const ctx = canvas.getContext('webgpu');
        ctx.configure({device,format,alphaMode:'premultiplied'});
        const buffer = device.createBuffer({size:vertices.byteLength,usage:GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST});
        try {
            device.queue.writeBuffer(buffer,0,vertices);
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginRenderPass({colorAttachments:[{view:ctx.getCurrentTexture().createView(),
                loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]});
            pass.setPipeline(pipeline);
            pass.setVertexBuffer(0,buffer);
            pass.draw(vertices.length/3);
            pass.end();
            device.queue.submit([encoder.finish()]);
        } finally { buffer.destroy(); }
    }
    async function render(forceCPU = false) {
        const id = ++renderId;
        const field = el('field').value;
        const values = result.surface[field];
        const max = values.reduce((a,b)=>Math.max(a,b),0);
        el('limit').textContent = fmt(max,5) + (field==='speed' ? ' m/s' : ' m');
        el('backend').textContent = 'Dibujando…';
        const v = geometry(result.surface, values, max);
        const canvas = () => {
            const c = document.createElement('canvas');
            c.width = 1600; c.height = 800;
            el('view').replaceChildren(c);
            return c;
        };
        if (!forceCPU && navigator.gpu) {
            try {
                await drawGPU(canvas(), v);
                if (id === renderId) el('backend').textContent = 'Visor WebGPU';
                return;
            } catch (e) { console.info('Visor 2D en Canvas',e); }
        }
        if (id !== renderId) return;
        canvas2d(canvas(), v);
        el('backend').textContent = 'Visor Canvas';
    }
    el('field').onchange = () => render();
})();
