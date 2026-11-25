import {test,expect} from 'vitest';
import {exportSnapshot,embedSnapshot} from '../src/workspace/workflow/surface/ui/export.js';
import type {GraphProjection} from '../src/workspace/workflow/core/graph-query.js';
test('detached export removes internal resource IDs, media locators and source digests',()=>{
 const graph:GraphProjection={project:{name:'Scene'},nodes:[{id:'ref:private-unit',label:'Image',kind:'resource',stats:{files:0,loc:0},resource:{unitId:'private-unit',owner:'library',kind:'image',revision:1,preview:{assetId:'private-asset',kind:'image'}}}],files:[{p:'scene.ts',n:'ref:private-unit',name:'Scene',loc:1,digest:'private-digest',note:'private-note'}],links:[{a:'n:ref:private-unit',b:'f:scene.ts',k:'references',w:1,metaLinkId:'private-link'}]};
 const data=exportSnapshot({graph,diagnostics:[{file:'scene.ts',line:1,message:'private-diagnostic'}]},{flows:false,notes:false,recent:false,health:false});
 expect(JSON.stringify(data)).not.toContain('private-');
 expect(data.graph.links[0].a).toBe('n:item-1');
});
test('exported graph labels cannot close the JSON script element',()=>{
 const data={graph:{project:{name:'</script><script>alert(1)</script>'},nodes:[],files:[],links:[]}};
 const html=embedSnapshot('<script id="workflow-export-data" type="application/json">__DOTG_EXPORT_SNAPSHOT__</script>',data);
 expect(html.match(/<\/script>/g)).toHaveLength(1);
 expect(html).toContain('\\u003c/script>');
});

test('export replaces only the inert data slot even when the renderer contains the marker',()=>{
 const data={graph:{project:{name:'Scene'},nodes:[],files:[],links:[]}};
 const template='<script id="workflow-export-data" type="application/json">__DOTG_EXPORT_SNAPSHOT__</script><script>const marker="__DOTG_EXPORT_SNAPSHOT__";</script>';
 const result=embedSnapshot(template,data);
 expect(result).toContain('const marker="__DOTG_EXPORT_SNAPSHOT__"');
 expect(result).toContain('"name":"Scene"');
});
