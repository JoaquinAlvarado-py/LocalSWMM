import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import assert from 'node:assert/strict';
import { installWorkerShim } from '../benchmark/lib/worker-shim.mjs';

installWorkerShim();
globalThis.self = globalThis.window = globalThis;
const read = (path, encoding = 'utf8') => readFileSync(new URL(path, import.meta.url), encoding);
const dir = process.env.SWMM_BUILD ? '../build/wasm/' : '../public/';
globalThis.importScripts = url => {
    const file = url.split('?')[0];
    if (file === 'swmm6wasm.js') {
        const factory = new Function(read(dir + file) + '\nreturn createOpenSwmm2D;')();
        globalThis.createOpenSwmm2D = opts => factory({...opts, instantiateWasm(imports, ready) {
            const mod = new WebAssembly.Module(read(dir + 'swmm6wasm.wasm', null));
            const instance = new WebAssembly.Instance(mod, imports);
            ready(instance, mod);
            return instance.exports;
        }});
    } else runInThisContext(read('../public/' + file), {filename: file});
};
importScripts('simWorker.js');

async function simulate(inpText, files) {
    let result;
    globalThis.postMessage = (msg, transfer) => {
        if (['error','done'].includes(msg.type)) result = structuredClone(msg, {transfer});
        if (msg.type === 'err') console.warn(msg.text);
    };
    await self.onmessage({data:{type:'run', inpText, files, surface:true}});
    if (result.type === 'error') throw Error(result.message);
    assert(result.rpt.length);
    const {depth, peak, balance, errorPct} = result.surface;
    console.log(depth.length, 'cells', balance.final, errorPct, '%, max', Math.max(...peak), 'min', Math.min(...depth), 'v', Math.max(...result.surface.speed));
    return result.surface;
}

try {
    const sample = process.argv[2]==='--sample';
    if (sample || process.argv[2]==='--original') {
        const {join}=await import('node:path');
        const dir=process.argv[3];
        const names=['BellingeSWMM_v021_nopervious.inp','BellingeSWMM_v021_nopervious.2dm','rg_bellinge_2012-06-28_30.dat'];
        for (const lib of ['projectFiles','network','mesh2dInp','mesh2dExport','inpParser','inpExporter'])
            new Function(read('../public/'+lib+'.js'))();
        const asset=name=>read("../public/sample_models/"+name);
        const loaded=await ProjectFiles.prepare(sample ? [
            new File([asset("BellingeSWMM_v021_web.inp"),"\n",asset("BellingeSWMM_v021_web_2d.txt")],"web.inp"),
            new File([asset(names[1])],names[1])
        ] : names.map(name=>new File([readFileSync(join(dir,name))],name)));
        const m=inpParser.parse(loaded.text);
        m.inputBundle=loaded.bundle;
        Net.loadState(m,true,false);
        Net.inputBundle.baseline=inpExporter.generateInp(Net,false);
        if (!process.argv.includes('--full')) {
            if (sample) Object.assign(Net.options,{endDate:Net.options.startDate,startTime:'06:15:00',endTime:'06:26:00',reportStep:'00:01:00'});
            else Object.assign(Net.options,{startTime:'04:33:00',endTime:'04:36:00',reportStep:'00:01:00'});
        }
        const result=await simulate(inpExporter.generateInp(Net),Net.inputBundle.files);
        console.log(result.balance);
        assert.equal(result.depth.length,27628);
        assert.equal(result.quads.length,80);
        assert.equal(result.triangles.length,27608*3);
        if (sample) {
            assert.equal(Net.mesh2DIndexed.vertexNodeMap.length + Net.mesh2DIndexed.triangleNodeMap.length,1020);
            assert.equal(result.balance.rain,0);
            assert(result.balance.surcharge + result.balance.outfallIn > 0);
        } else assert(result.balance.rain>0 && result.balance.surcharge>0 && result.balance.capture>0);
        assert(Math.abs(result.errorPct)<0.01);
        process.exit(0);
    }
    if (process.argv.includes('--bellinge')) {
        // Keep the supplied timeseries, shorten the simulation to its first rain.
        const model = read('verify-out/bellinge-2d.inp')
            .replace(/^START_TIME +.*$/m, 'START_TIME 04:33:00')
            .replace(/^REPORT_START_TIME +.*$/m, 'REPORT_START_TIME 04:33:00')
            .replace(/^END_DATE +.*$/m, 'END_DATE 06/29/2012')
            .replace(/^END_TIME +.*$/m, 'END_TIME 04:43:00')
            .replace(/^REPORT_STEP +.*$/m, 'REPORT_STEP 00:01:00');
        console.time('Bellinge');
        const surface = await simulate(model);
        console.timeEnd('Bellinge');
        console.log(surface.balance);
        assert(surface.depth.length === 34709 && surface.balance.rain > 0 && surface.balance.capture > 0 && Math.abs(surface.errorPct) < 0.01);
        process.exit(0);
    }
    const rain = read('verify-out/marcher-8cells.inp').replaceAll('\r\n','\n');
    const standalone = rain.replace(/\[SUBCATCHMENTS\][\s\S]*?\[2D_OPTIONS\]/,'[2D_OPTIONS]');
    for (const inp of [rain, standalone, read('../public/surface-demo.inp'), read('verify-out/marcher-5k.inp')]) {
        const {depth, peak, speed, errorPct, balance} = await simulate(inp);
        if (depth.length === 8) assert(Math.abs(balance.final - 144) < 1e-6);
        if (depth.length === 768) assert(Math.abs(balance.final - 1152) < 1e-5);
        assert(balance.rain > 0 && Math.abs(errorPct) < 0.01);
        assert(Math.max(...speed) > 0 && Math.max(...depth) > Math.min(...depth), "Rain must redistribute on a slope");
        assert(peak.every((h,i) => h + 1e-8 >= depth[i]));
    }
    for (const equation of ['LOCAL_INERTIAL','DIFFUSIVE_WAVE']) {
        const model = standalone.replace('00:30:00','00:05:00').replace('00:15:00','00:05:00').replace('[2D_OPTIONS]', '[2D_OPTIONS]\nMOMENTUM_EQUATION ' + equation);
        const result = await simulate(model);
        assert(Math.abs(result.balance.final - 24) < 1e-6 && Math.max(...result.speed) > 0, equation);
    }
    const tail = await simulate(standalone.replace('00:30:00','00:29:43').replace('00:01:00\n\n[RAINGAGES]', '00:00:01\n\n[RAINGAGES]').replace(/COUPLING_SYNC +1.0/,'COUPLING_SYNC 30'));
    assert(Math.abs(tail.balance.rain - 142.64) < 1e-5);
    const coupled = read('../public/surface-coupled.inp');
    const spill = await simulate(coupled);
    console.log('DYNWAVE',spill.balance);

    assert(spill.balance.surcharge > 0 && Math.abs(spill.errorPct) < 0.01);
    const fvSpill = await simulate(coupled.replace('DYNWAVE','FV'));
    assert(fvSpill.balance.surcharge > 0 && Math.abs(fvSpill.errorPct) < 0.01);
    // The second, initially empty network must not mask S1's supply.
    // alpha.4 appends connections to a triangle, including CD placeholders.
    const twoLinks = coupled.replace('[STORAGE]', '[STORAGE]\nS2 -1.6 2.0 0 FUNCTIONAL 0 1 100.0 0 0')
        .replace('[OUTFALLS]', '[OUTFALLS]\nO2 -1.7 FREE NO')
        .replace('[CONDUITS]', '[CONDUITS]\nC2 S2 O2 100.0 0.01 0 0 0')
        .replace('[XSECTIONS]', '[XSECTIONS]\nC2 CIRCULAR 0.25 0 0 0 1') + '\n0 S2 * 0.1\n';
    const multiple = await simulate(twoLinks);
    console.log('Two links',multiple.balance);
    assert(multiple.balance.surcharge > 0 && multiple.balance.capture > 0 && Math.abs(multiple.errorPct) < 0.01);
    // FV under rain, with no external 1D inflow. Test capture from the surface.
    const rainfall = standalone.slice(standalone.indexOf('[RAINGAGES]'), standalone.indexOf('[2D_OPTIONS]'));
    const drain = await simulate(coupled.replace('DYNWAVE','FV')
        .replace(/\[TIMESERIES\][\s\S]*?\[STORAGE\]/, rainfall + '[STORAGE]')
        .replace(/\[INFLOWS\][\s\S]*?\[2D_OPTIONS\]/, '[2D_OPTIONS]')
        .replace(/RAINFALL_MODE +NONE/,'RAINFALL_MODE SYSTEM'));
    console.log('FV', drain.balance);
    assert(drain.balance.capture > 0 && Math.abs(drain.errorPct) < 0.01);
    await assert.rejects(simulate(rain.replace('DYNWAVE','INVALID_ROUTE')), /FLOW_ROUTING/);
    await assert.rejects(simulate(rain.replace(/^0 +1 +4 /m,'0 1 99 ')), /fuera de rango/);
    await assert.rejects(simulate(rain.replace('REPORT_2D','OUTPUT_FILE test.h5\nREPORT_2D')), /HDF5/);
} catch (err) {
    console.error(err);
    process.exitCode = 1;
} finally {
    process.exit(process.exitCode || 0);
}
