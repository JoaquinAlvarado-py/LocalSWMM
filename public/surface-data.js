// Called inside simWorker before engine_end, while the surface router is live.
function readSurface(M, engine, {count, quads}) {
    const allocated = [];
    function alloc(bytes) {
        const p = M._malloc(bytes);
        if (!p) throw Error('Memoria insuficiente para extraer la malla.');
        allocated.push(p);
        return p;
    }
    function call(name, ...args) {
        const status = M['_swmm_2d_' + name](engine, ...args);
        if (status) throw Error('OpenSWMM 2D · ' + name + ' (' + status + ')');
    }
    try {
        const scratch = alloc(80);
        call('vertex_count', scratch);
        const nv = M.HEAP32[scratch / 4];
        call('triangle_count', scratch);
        const n = M.HEAP32[scratch / 4];
        if (n < 1 || nv < 3) throw Error('El motor no activó una malla 2D.');
        // One reusable WASM buffer. Copies stay valid after memory growth and
        // are transferable even when the Emscripten heap is shared.
        const p = alloc(Math.max(n, 3 * nv) * 8);
        function copy(offset, length) {
            const values = new Float64Array(M.HEAPF64.subarray(offset / 8, offset / 8 + length));
            if (!values.every(Number.isFinite)) throw Error('Resultado 2D no finito.');
            return values;
        }
        call('vertex_get_xyz_bulk', p, p + nv * 8, p + nv * 16);
        const x = copy(p, nv), y = copy(p + nv * 8, nv);
        if (n !== count) throw Error('El número de celdas no coincide con la malla importada.');
        // The engine indexes triangles first, then native quadrilaterals. Its
        // triangle getter rejects quads, whose four indices come from the input.
        const nt = n - quads.length/4;
        const triangles = new Uint32Array(3 * nt);
        const vertices = M.HEAP32.subarray(scratch / 4, scratch / 4 + 3);
        for (let i = 0; i < nt; i++) {
            call('triangle_get_vertices', i, scratch, scratch + 4, scratch + 8);
            triangles.set(vertices, 3 * i);
        }
        call('get_depths_bulk', p);
        const depth = copy(p, n);
        call('get_stat_max_depths', p);
        const peak = copy(p, n);
        call('get_stat_max_velocities', p);
        const speed = copy(p, n);
        call('get_mass_balance', ...Array.from({length: 10}, (_, i) => scratch + i * 8));
        const [initial, final, rain, surcharge, capture, outfallIn, outfallOut,
               boundaryIn, boundaryOut, evaporation] = copy(scratch, 10);
        call('get_continuity_error', scratch);
        const errorPct = copy(scratch, 1)[0] * 100;
        return {x, y, triangles, quads, depth, peak, speed, errorPct,
            balance: {initial, final, rain, surcharge, capture, outfallIn, outfallOut, boundaryIn, boundaryOut, evaporation}};
    } finally {
        for (const p of allocated) M._free(p);
    }
}
