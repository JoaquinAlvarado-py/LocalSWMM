// simWorker.js — Runs the SWMM WASM engine off the main thread.
// Receives: { type: 'run', inpText, files? }   files: { name: string|ArrayBuffer }
//           { type: 'log', text } / { type: 'err', text }
//           { type: 'done', rpt, outBuffer } (outBuffer transferred)
//           { type: 'error', message }
//
'use strict';
importScripts('build-version.js');
const engineVersion = typeof BUILD_STAMP !== 'undefined' && BUILD_STAMP !== 'dev' ? BUILD_STAMP : 'ec79ccb5';
importScripts('swmm6wasm.js?v=' + engineVersion);

async function createEngine() {
    if (typeof SharedArrayBuffer === 'undefined') {
        throw Error('OpenSWMM requiere aislamiento de origen (COOP y COEP) y HTTPS o localhost.');
    }
    // OpenMP initialization can block if it requests more synchronous workers
    // than Emscripten prestarted. Limit only this dedicated solver worker.
    if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope &&
        navigator.hardwareConcurrency > 4) {
        Object.defineProperty(navigator,'hardwareConcurrency',{value:4,configurable:true});
    }
    const module = await createOpenSwmm2D({
        noInitialRun: true,
        locateFile: file => file + '?v=' + engineVersion,
        print: text => self.postMessage({ type: 'log', text }),
        printErr: text => self.postMessage({ type: 'err', text })
    });
    const commit = module.cwrap('localswmm_engine_commit', 'string', [])();
    if (commit !== 'ec79ccb5810ed2ae315f88b6574b4aa05309c209') {
        throw Error('La versión del motor no coincide con la aplicación. Recarga la página.');
    }
    return module;
}

let busy = false;

// Total simulated duration in days, parsed from [OPTIONS] (0 = unknown).
// Mirrors the engine's date handling: mm/dd/yyyy (or mm-dd-yyyy), both
// separators accepted.
function parseSimDurationDays(inpText) {
    const opt = {};
    let inOptions = false;
    for (let line of String(inpText).split(/\r?\n/)) {
        line = line.replace(/;.*$/, '').trim();
        if (!line) continue;
        if (line.startsWith('[') && line.endsWith(']')) {
            inOptions = line.toUpperCase() === '[OPTIONS]';
            continue;
        }
        if (inOptions) {
            const parts = line.split(/\s+/);
            opt[parts[0].toUpperCase()] = parts.slice(1).join(' ');
        }
    }
    const toMs = (d) => {
        if (!d) return null;
        const p = String(d).split(/[/-]/).map(Number);
        if (p.length !== 3 || p.some(isNaN)) return null;
        if (p[0] > 1000) return Date.UTC(p[0], p[1] - 1, p[2]);
        return Date.UTC(p[2], p[0] - 1, p[1]);
    };
    const toSec = (t, dflt) => {
        if (t === undefined || t === '') return dflt;
        if (String(t).includes(':')) {
            const p = String(t).split(':').map(Number);
            if (p.some(isNaN)) return dflt;
            return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0);
        }
        const v = Number(t);
        return isNaN(v) ? dflt : v;
    };
    const startMs = toMs(opt.START_DATE);
    if (startMs === null) return 0;
    const endMs = toMs(opt.END_DATE) ?? startMs;
    const dfltEndTime = (endMs === startMs) ? 86400 : 0;
    const durSec = ((endMs + toSec(opt.END_TIME, dfltEndTime) * 1000)
        - (startMs + toSec(opt.START_TIME, 0) * 1000)) / 1000;
    return durSec > 0 ? durSec / 86400 : 0;
}

// Unknown routing methods can silently fall back to the engine default.
// Check only option sections, since time series and node IDs can match keywords.
function validateSurface(text) {
    let section = '', vertices = 0, triangles = 0, maxIndex = -1;
    const quads = [];
    const routes = ['STEADY','KINWAVE','KINEMATIC_WAVE','DYNWAVE','DYNAMIC_WAVE','FV','FINITE_VOLUME'];
    for (const raw of text.split('\n')) {
        const line = raw.split(';',1)[0].trim();
        if (!line) continue;
        if (line.startsWith('[')) {
            section = line.toUpperCase();

            continue;
        }
        if (section === '[2D_VERTICES]') {
            const xyz = line.split(/\s+/,3).map(Number);
            if (xyz.length !== 3 || !xyz.every(Number.isFinite)) throw Error('Coordenadas inválidas en el vértice ' + vertices);
            vertices++;
        } else if (section === '[2D_TRIANGLES]') {
            const [a,b,c,n] = line.split(/\s+/,4).map(Number);
            if (![a,b,c].every(Number.isSafeInteger) || Math.min(a,b,c)<0 || a===b || a===c || b===c || !(n>0 && Number.isFinite(n)))
                throw Error('Índices o rugosidad inválidos en el triángulo ' + triangles);
            maxIndex = Math.max(maxIndex,a,b,c);
            triangles++;
        } else if (section === '[2D_QUADS]') {
            const [a,b,c,d,n] = line.split(/\s+/,5).map(Number);
            const v = [a,b,c,d];
            if (!v.every(Number.isSafeInteger) || Math.min(...v)<0 || new Set(v).size!==4 || !(n>0 && Number.isFinite(n)))
                throw Error('Cuadrilátero inválido · ' + quads.length);
            maxIndex = Math.max(maxIndex,...v);
            quads.push(...v);
        } else if (section === '[OPTIONS]') {
            const [key, value] = line.toUpperCase().split(/\s+/,2);
            if (key === 'FLOW_ROUTING' && !routes.includes(value))
                throw Error('FLOW_ROUTING incompatible con el modelo 2D · ' + value);
            if ((key === 'IGNORE_ROUTING' || key === 'SKIP_STEADY_STATE') && value === 'YES')
                throw Error('Para simular la superficie desactiva ' + key + '.');
        } else if (section === '[2D_OPTIONS]' && /^OUTPUT_FILE\b/i.test(line)) {
            throw Error('La exportación HDF5 no está incluida. Retira OUTPUT_FILE de [2D_OPTIONS] y usa CSV.');
        }
    }
    if ((!triangles && !quads.length) || vertices < 3 || maxIndex >= vertices) throw Error('Malla incompleta o índices de vértices fuera de rango.');
    return {count:triangles + quads.length/4, quads:new Uint32Array(quads)};
}

// When this script is re-executed as an Emscripten pthread worker
// (globalThis.name === 'em-pthread'), the glue's own message handler must not
// be clobbered: it is how the runtime distributes SharedArrayBuffer work.
if (globalThis.name !== 'em-pthread') {
    self.onmessage = async (e) => {
    const msg = e.data || {};
    if (msg.type !== 'run') return;
    if (busy) {
        self.postMessage({ type: 'error', message: 'A simulation is already running.' });
        return;
    }
    busy = true;

    try {
        // Real progress: the run advances in stride chunks and posts
        // { type: 'progress', fraction, elapsedDays } ~10x/second, so the UI
        // can show the engine's actual simulated time. The app still keeps a
        // wall-clock estimate as fallback for the pre-first-chunk gap.
        const stage = phase => self.postMessage({type:'progress',phase,fraction:0,elapsedDays:0});
        stage('validar');
        const expected = msg.surface ? validateSurface(msg.inpText) : 0;
        stage('motor');
        const Module = await createEngine();
        Module.FS.writeFile('/in.inp', msg.inpText);

        // auxiliary inputs, e.g. rain files referenced by FILE-based gauges
        if (msg.files) {
            for (const [name, data] of Object.entries(msg.files)) {
                if (!/^[a-z0-9_.-]+\.dat$/i.test(name)) throw Error('Nombre de lluvia inválido.');
                Module.FS.writeFile('/' + name,
                    data instanceof ArrayBuffer ? new Uint8Array(data) : data);
            }
        }

        let surface;
        const engine = Module._swmm_engine_create();
        if (!engine) throw Error('No se pudo crear OpenSWMM.');
        const elapsedPtr = Module._malloc(8);
        function check(stage, status) {
            if (!status) return;
            const at = Module.cwrap('swmm_get_error_at','string',['number','number']);
            const count = Module._swmm_get_error_count(engine);
            const detail = Array.from({length:Math.min(count,5)}, (_,i)=>at(engine,i)).filter(Boolean).join('\n')
                || Module.cwrap('swmm_get_last_error_msg', 'string', ['number'])(engine);
            throw Error('OpenSWMM · ' + stage + ' (' + status + ') ' + (detail || ''));
        }
        try {
            const open = Module.cwrap('swmm_engine_open', 'number', ['number','string','string','string','number']);
            stage('abrir');
            check('open', open(engine, '/in.inp', '/rpt.rpt', '/out.out', 0));
            stage('inicializar');
            check('initialize', Module._swmm_engine_initialize(engine));
            stage('iniciar');
            check('start', Module._swmm_engine_start(engine, 1));
            stage('calcular');
            const totalDays = parseSimDurationDays(msg.inpText);
            let last = -1, posted = -Infinity;
            while (true) {
                check('stride', Module._swmm_engine_stride(engine, msg.surface ? (last < 0 ? 1 : 20) : 250, elapsedPtr));
                const elapsedDays = Module.getValue(elapsedPtr, 'double');
                if (elapsedDays === 0) break;
                if (!Number.isFinite(elapsedDays) || elapsedDays <= last) throw Error('El tiempo de simulación dejó de avanzar.');
                last = elapsedDays;
                if (totalDays && Date.now() - posted >= 100) {
                    posted = Date.now();
                    self.postMessage({type:'progress', elapsedDays, totalDays, fraction: Math.min(1, elapsedDays / totalDays)});
                }
            }
            if (msg.surface) {
                check('sincronización final 2D', Module._localswmm_flush_surface(engine));
                importScripts('surface-data.js?v=' + engineVersion);
                surface = readSurface(Module, engine, expected);
                if (surface.depth.length !== expected.count) throw Error('El motor omitió celdas del INP.');
            }
            self.postMessage({type:'progress', elapsedDays:totalDays, totalDays, fraction:1, phase:'report'});
            check('end', Module._swmm_engine_end(engine));
            check('report', Module._swmm_engine_report(engine));
            check('close', Module._swmm_engine_close(engine));
        } finally {
            Module._free(elapsedPtr);
            Module._swmm_engine_destroy(engine);
        }

        let rpt = '';
        try {
            rpt = Module.FS.readFile('/rpt.rpt', { encoding: 'utf8' });
        } catch (err) {
            throw new Error('Simulation produced no report file.');
        }

        let outBuffer = null;
        try {
            const outBytes = Module.FS.readFile('/out.out'); // Uint8Array on WASM heap
            outBuffer = outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength);
        } catch (err) {
            self.postMessage({ type: 'err', text: 'Simulation produced no binary .out file.' });
        }

        busy = false;
        const buffers = surface ? Object.values(surface).filter(ArrayBuffer.isView).map(v => v.buffer) : [];
        if (outBuffer) buffers.push(outBuffer);
        self.postMessage({type:'done', rpt, outBuffer, surface}, buffers);
    } catch (err) {
        busy = false;
        self.postMessage({ type: 'error', message: err.message || String(err) });
    }
};
}
