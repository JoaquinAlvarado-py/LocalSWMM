// node scripts/test-chile.mjs — local catalogue + actual browser import/export + WASM.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { installWorkerShim } from '../benchmark/lib/worker-shim.mjs';
const dir = fileURLToPath(new URL('../public/',import.meta.url));
const read = f => readFileSync(dir + f,'utf8');
const json = f => JSON.parse(read('chile/' + f + '.json'));
globalThis.self = globalThis.window = globalThis;
installWorkerShim();
for (const file of ['network','inpParser','inpExporter','chile-core']) new Function(read(file+'.js'))();
const C = ChileCore;
const index = json('index');
const groups = new Set(), records = new Set();
const eligible = [];
let pilot;
for (const sector of index.sectors) {
    const rows = C.decode(index,json(sector.file));
    assert.equal(rows.length,sector.count);
    for (const row of rows) {
        assert(C.overlaps(row.bounds,sector.bounds));
        records.add(row.cat + row.oid);
    }
    const components = new Map();
    for (const r of rows) {
        if (!components.has(r.group)) components.set(r.group,[]);
        components.get(r.group).push(r);
    }
    for (const [id, component] of components) {
        assert(!groups.has(id), 'component split across files');
        groups.add(id);
        const graph = C.inspect(component,index.survey,[]);
        if (!graph.issues.size) eligible.push(graph);
    }
    if (rows.some(r => r.system === 'AL14SA000183' && r.state === 'e')) pilot = rows;
}
assert.equal(records.size,42212);
assert.equal(groups.size,4215);
assert.equal(eligible.length,1050);
const first = pilot.find(r => r.id === 'AL14CO000692');
const [x,y] = first.paths[0][0];
const ring = [[x-.0001,y-.0001],[x+.0001,y-.0001],[x+.0001,y+.0001],[x-.0001,y+.0001]];
assert(!C.validRing([ring[0],ring[2],ring[1],ring[3]]));
const choice = C.select(pilot,ring,['e']).find(c => c.hit.includes(first));
assert(choice.hit.length < choice.rows.length);
assert.equal(C.select([first],ring,['p']).length,0);
const graph = C.inspect(choice.rows,index.survey,ring);
assert.deepEqual([...graph.issues],[]);
assert.equal(graph.links.length,49);
assert.equal(graph.coverCount,9);
assert.equal(graph.heads.length,5);
assert(graph.external.length > 0);
const base = {depth:0.4, cover:1, peak:15, roughness:0.013};
const limits = [[-72.9561,-40.3461],[-72.9493,-40.3461],[-72.9493,-40.3397],[-72.9561,-40.3397]];
const basinIndex = json('basins/index');
const basinIds = new Set();
const overlapping = [];
for (const sector of basinIndex.sectors) {
    const data = C.decodeBasins(basinIndex,json('basins/'+sector.file));
    assert.equal(data.length,sector.count);
    for (const row of data) {
        assert(!basinIds.has(row.oid));
        basinIds.add(row.oid);
        assert(C.overlaps(row.bounds,sector.bounds));
        if (C.overlaps(row.bounds,C.bounds(limits))) overlapping.push(row);
    }
}
assert.equal(basinIds.size,21647);
const {list} = C.basinCandidates(overlapping,limits,graph);
const settings = {useSlope:true,useImperv:true,slope:1,imperv:55};
const basins = C.subcatchments(list,settings);
assert.equal(list.length,148);
assert(basins.length > 1 && basins.length < list.length);
assert(list.every(b=>!b.outlet || b.near.length===1 && b.near[0].distance<=5));
assert(list.some(b=>b.near.length>1 && !b.outlet));
const b = basins.find(s=>s.source.id==='ALZC0007870');
assert.equal(b.outlet,'J01');
assert.equal(b.area,0.10476);
assert.equal(b.imperv,56.731);
assert(Math.abs(b.slope - 100*Math.tan(3.6623*Math.PI/180)) < 0.00001);
const sample = list.find(row=>row.oid===b.source.oid);
const manual = C.subcatchments([{...sample,outlet:'J02',slope:null,imperv:null}],settings)[0];
assert.deepEqual([manual.outlet,manual.slope,manual.imperv],['J02',1,55]);
assert.equal(C.subcatchments([{...sample,imperv:0}],settings)[0].imperv,0);
assert.equal(C.basinCandidates([sample,sample],limits,graph).list.length,1);
assert.equal(C.basinCandidates([{...sample,study:'Otro estudio'}],limits,graph).list[0].proposal,'');
assert.equal(C.basinCandidates([{...sample,rings:[...sample.rings,...sample.rings]}],limits,graph).skipped,1);
assert.equal(C.basinCandidates([sample],ring.map(([x,y])=>[x+1,y]),graph).list.length,0);
const storm = {p60:10.5,period:10,order:'center'};
for (const invalid of [[],[b,b],[{...b,outlet:'S1'}],[{...b,imperv:null}]]) {
    assert.throws(()=>C.input(graph,{...base,rain:{...storm,basins:invalid}}));
}
console.log('SIALL',basinIds.size,'polygons,',list.length,'in zone,',basins.length,'suggested,',
    basins.reduce((total,b)=>total+b.area,0).toFixed(4),'ha');
for (const bad of [{z0:null},{width:0},{cat:'SIALL_SC'},{section:'IRREGULAR'},
    {paths:[[first.paths[0][0],first.paths[0][0]]]}]) {
    assert.throws(() => C.input(C.inspect([{...first,...bad}],[],ring),base));
}
for (const order of ['center','start','end']) {
    const values = C.storm(10.5,order);
    assert.equal(values.length,12);
    assert(Math.abs(values.reduce((a,b) => a+b)-10.5)<1e-6);
}
const engineDir = process.env.SWMM_BUILD ? fileURLToPath(new URL("../build/wasm/",import.meta.url)) : dir;
const mod = new WebAssembly.Module(readFileSync(engineDir+'swmm6wasm.wasm'));
const factory = new Function(readFileSync(engineDir+'swmm6wasm.js','utf8')+'\nreturn typeof createModule==="function"?createModule:createOpenSwmm2D;')();
function engine() {
    return factory({
        noInitialRun:true, print(){}, printErr:console.warn, locateFile:f=>engineDir+f,
        instantiateWasm(imports,ready) {
            const i = new WebAssembly.Instance(mod,imports);
            ready(i,mod);
            return i.exports;
        }
    });
}
async function preflight() {
    const M = await engine();
    const create = M.cwrap('swmm_engine_create','number',[]);
    const open = M.cwrap('swmm_engine_open','number',['number','string','string','string','number']);
    const init = M.cwrap('swmm_engine_initialize','number',['number']);
    const close = M.cwrap('swmm_engine_close','number',['number']);
    const destroy = M.cwrap('swmm_engine_destroy',null,['number']);
    for (const g of eligible) {
        const model = inpParser.parse(C.input(g,{...base,depth:null}));
        assert.equal(model.links.length,g.links.length);
        const inp = inpExporter.generateInp(model);
        assert(!/NaN|undefined/.test(inp));
        M.FS.writeFile('/check.inp',inp);
        const e = create();
        const error = open(e,'/check.inp','/check.rpt','/check.out',0) || init(e);
        close(e);
        destroy(e);
        if (error) throw Error(g.rows[0].group+' '+M.FS.readFile('/check.rpt',{encoding:'utf8'}).slice(0,900));
    }
    console.log('SWMM open/initialize OK',eligible.length,'components');
}
async function simulate(params) {
    const input = C.input(graph,params);
    const model = inpParser.parse(input);
    Net.loadState(model,false,false);
    Net.commit();
    const inp = inpExporter.generateInp(Net);
    if (params.rain?.basins) {
        const imported = inpParser.parse(inp);
        assert.equal(imported.subcatchments.length,basins.length);
        for (const input of basins) {
            const actual = imported.subcatchments.find(s=>s.id===input.id);
            // The existing INP exporter writes WGS84 polygon vertices to six decimals.
            assert.deepEqual(actual.ring,input.ring.map(p=>p.map(x=>+x.toFixed(6))));
            for (const k of ['outlet','area','slope','imperv','width']) assert.equal(actual.props[k],input[k]);
            assert.equal(actual.props.raingage,'PLUV');
        }
        assert(!inp.includes('[INFLOWS]'));
    }
    const M = await engine();
    const call = (label,...args) => M.cwrap('swmm_engine_'+label,'number',args.map(n => typeof n))(...args);
    const e = call('create'), addr = M._malloc(8);
    const report = () => M.FS.readFile('/red.rpt',{encoding:'utf8'});
    M.FS.writeFile('/red.inp',inp);
    for (const [label,...args] of [['open','/red.inp','/red.rpt','/red.out',0],['initialize'],['start',1],
        ['stride',1000000,addr],['end'],['report'],['close']]) {
        const code = call(label,e,...args);
        if (code) throw Error(label+' '+code+' '+report().slice(0,1200));
    }
    const result = C.metrics(report());
    assert(result,report().split('Flow Routing Continuity')[1]?.slice(0,900));
    console.log(params.rain?.basins ? 'Bell SIALL' : params.rain ? 'Bell' : 'Pedro Lagos',result);
    assert.equal(result.failed,0);
    if (params.rain) {
        assert.match(report(),/Total Precipitation[^\n]*\s10\.500?\s/);
        assert(result.peak>0);
    } else {
        assert.equal(result.peak,57.81);
        assert.equal(result.flood,0);
        assert.equal(result.error,-0.237); // Flow Routing Continuity, HydroCouple ec79ccb5
    }
}
try {
    await preflight();
    await simulate(base);
    await simulate({...base, rain:{ring, area:0.5, width:60, slope:1, imperv:55, p60:10.5, period:10, outlet:'J01', order:'center'}});
    Net.undo();
    assert.equal(Net.subcatchments.length,0);
    assert.equal(Net.links.length,49);
    await simulate({...base,rain:{...storm,basins}});
    Net.undo();
    assert.equal(Net.subcatchments.length,0);
    console.log('OK',records.size,'records,',groups.size,'components');
    process.exit(0);
} catch (e) {
    console.error(e.message.slice(0,1400),e.stack.slice(-240));
    process.exit(1);
}
