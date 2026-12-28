(function(root) {
    'use strict';
    function build2dmText(mesh) {
        const lines = [];
        if (mesh.si) lines.push(';; UNITS: SI (m)');
        if (mesh.origin) lines.push(';; 2D_ORIGIN ' + mesh.origin.lng + ' ' + mesh.origin.lat);
        lines.push('[2D_OPTIONS]');
        for (const [name,value] of Object.entries(mesh.options)) lines.push(name + ' ' + value);
        lines.push('', '[2D_VERTICES]');
        for (const v of mesh.vertices) lines.push([v.x,v.y,v.z,v.tag || '-'].join(' '));
        lines.push('', '[2D_TRIANGLES]');
        for (const t of mesh.triangles) lines.push([...t.v,t.n,...(t.extra || [t.tag || '-'])].join(' '));
        for (const [name,rows] of [['2D_VERTEX_NODE_MAP',mesh.vertexNodeMap],['2D_TRIANGLE_NODE_MAP',mesh.triangleNodeMap]]) {
            if (!rows.length) continue;
            lines.push('', '['+name+']');
            for (const r of rows) lines.push([r.ref,r.nodeId,r.cd ?? (r.area!=null?'*':undefined),r.area].filter(x=>x!=null).join(' '));
        }
        for (const [name, rows] of Object.entries(mesh.extra || {})) {
            lines.push('', '['+name+']');
            for (const line of rows) lines.push(line);
        }
        return lines.join('\n')+'\n';
    }
    function append(net, input) {
        const mesh=net.mesh2DIndexed;
        if (!mesh) return input;
        root.Mesh2DInp.validate(mesh,net.nodes);
        const block=build2dmText(mesh);
        // Unit and origin comments must precede [TITLE] for the engine prescan.
        const split=block.indexOf('[2D_OPTIONS]');
        return block.slice(0,split)+input.trimEnd()+'\n\n'+block.slice(split);
    }
    function download2dm(mesh) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([build2dmText(mesh)],{type:'text/plain'}));
        a.download = 'mesh.2dm';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    root.Mesh2DExport={append,build2dmText,download2dm};
})(globalThis);
