// Keep auxiliary files local. Resolve paths by basename, never by fetching a URL.
(function(root){
    'use strict';
    const basename = path => path.split(/[\\/]/).pop();
    const key = name => basename(name).toLowerCase();
    function sections(s) {
        return s.replace(/\r\n?/g,'\n').split(/(?=^\s*\[[^\]\n]+\])/m)
            .filter(t=>t.trim()).map(text=>({name:text.match(/^\s*\[([^\]]+)\]/)?.[1].toUpperCase(),text}));
    }
    // Preserve engine extensions, precision and projected coordinates in untouched sections.
    function restoreInput(bundle, generated) {
        if (!bundle?.baseline) return generated;
        const before = new Map(sections(bundle.baseline).map(r=>[r.name,r.text.trim()]));
        const current = new Map(sections(generated).map(r=>[r.name,r.text.trim()]));
        const changed = new Set([...before.keys(),...current.keys()].filter(k=>before.get(k)!==current.get(k)));
        const result=[];
        for(const {name,text} of sections(bundle.source)) {
            if (!changed.has(name)) result.push(text);
            else if (current.has(name)) {
                result.push(current.get(name));
                current.delete(name);
            }
        }
        for(const [name,text] of current) if(changed.has(name)) result.push(text);
        return result.join('\n');
    }
    async function prepare(selection) {
        const files = new Map();
        for (const file of selection) {
            const k=key(file.name);
            if(files.has(k)) throw Error('Nombre duplicado · '+file.name);
            files.set(k,file);
        }
        const byExt = ext=>[...files.values()].filter(f=>key(f.name).endsWith(ext));
        const [project,...more] = byExt('.inp'), meshes = byExt('.2dm');
        if (more.length || meshes.length>1) throw Error('Selecciona un solo INP y una sola malla por proyecto.');
        const requireFile = name=>{
            const f=files.get(key(name));
            if(!f) throw Error('Falta '+basename(name)+'. Selecciona juntos el INP, la malla y los archivos de lluvia.');
            return f;
        };
        const input = project ? await project.text() : '';
        const blocks = sections(input);
        const meshRef = blocks.find(b=>b.name==='2D_MESH_FILE');
        const path = meshRef?.text.match(/^[ \t]*FILE\s+(?:"([^"]+)"|([^\s;]+))/im);
        if(meshRef && !path) throw Error('Referencia de malla externa inválida.');
        const meshFile=path ? requireFile(path[1]||path[2]) : meshes[0];
        if(!meshFile && !project) throw Error('Selecciona un archivo .inp o .2dm.');
        if(meshFile && blocks.some(b=>/^2D_(VERTICES|TRIANGLES|QUADS)$/.test(b.name))) throw Error('El INP ya contiene una malla.');
        const mesh=meshFile ? await meshFile.text() : '';
        if(meshFile && !/^\s*\[2D_VERTICES\]/im.test(mesh)) throw Error('Se requiere un .2dm de OpenSWMM con [2D_VERTICES].');
        if(sections(mesh).some(b=>b.name && !b.name.startsWith('2D_'))) throw Error('El .2dm contiene secciones ajenas a la malla.');
        const aux={}, wanted=new Map();
        let omitOutput=false;
        const all = blocks.filter(b=>b!==meshRef).concat(sections(mesh));
        for (const b of all) {
            if(b.name==='2D_OPTIONS') b.text=b.text.replace(/^[ \t]*OUTPUT_FILE\b.*$/gim,()=>{omitOutput=true;return '';});
            if(!['RAINGAGES','TIMESERIES'].includes(b.name)) continue;
            b.text=b.text.replace(/^([^;\n]*?\sFILE[ \t]+)(?:"([^"]+)"|([^\s;]+))/gim,(_,start,q,p)=>{
                const f=requireFile(q||p);
                if(!/\.dat$/i.test(f.name)) throw Error('Se requiere un archivo de lluvia .dat');
                if(!wanted.has(f)) {
                    let name=f.name;
                    if(!/^[a-z0-9_.-]+$/i.test(name)) {
                        let i=wanted.size;
                        do { name='rain'+(i++)+'.dat'; } while(files.has(key(name)) || [...wanted.values()].includes(name));
                    }
                    wanted.set(f,name);
                }
                return start+'"'+wanted.get(f)+'"';
            });
        }
        for (const [file,name] of wanted) aux[name]=await file.text();
        const source=all.filter(b=>!b.name?.startsWith('2D_')).map(b=>b.text).join('\n');
        const crs=input.match(/^\s*CRS\s+(EPSG:\d+)/im)?.[1]?.toUpperCase();
        const meshCrs=mesh.match(/;;\s*SOURCE_CRS:\s*(EPSG:\d+)/i)?.[1]?.toUpperCase();
        if(crs && meshCrs && crs!==meshCrs) throw Error('CRS distintos para red y malla. Reproyecta antes de importar.');
        return {text:all.map(b=>b.text).join('\n'), meshOnly:!project, crs:crs||meshCrs,
            bundle:{source,files:aux},omitOutput};
    }
    root.ProjectFiles={prepare,restoreInput};
})(globalThis);
