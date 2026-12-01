// Packaging only: embed pinned dependencies and user GLBs for file:// and offline use.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const folder=path.dirname(fileURLToPath(import.meta.url));
const read=name=>fs.readFileSync(path.join(folder,name),'utf8');
const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const escapeScript=source=>source.replace(/<\/script/gi,'<\\/script');
const imports={three:moduleURL(read('vendor/three.module.js')),'geometry-utils':moduleURL(read('vendor/BufferGeometryUtils.js')), 'gltf-loader':moduleURL(read('vendor/GLTFLoader.js').replace('../utils/BufferGeometryUtils.js','geometry-utils'))};

for(const [name,file] of Object.entries({
  colony:'colony.mjs', 'exhibit-clock':'exhibit-clock.mjs', diorama:'diorama.js', lenses:'lenses.js', 'console-ui':'console.js',
  installation:'installation.js','installation-art':'installation-art.js',homography:'homography.mjs',
  commons:'commons.js','colony-audio':'colony-audio.js','lan-display':'lan-display.js',
  'play-session':'play-session.mjs','lan-control':'lan-control.js','field-boundary':'field-boundary.js'
})) imports[name]=moduleURL(read(file).replace("'./exhibit-clock.mjs'","'exhibit-clock'").replace("'./colony.mjs'","'colony'"));

const models={home:'ball_home',workshop:'repair_workshop',garden:'quiet_garden',monolith:'building_monolith_v08'};
const modelData=Object.fromEntries(Object.entries(models).map(([kind,asset])=>[
  kind,fs.readFileSync(path.join(folder,'../assets/models',asset+'.glb')).toString('base64')
]));
const html=read('colony.template.html')
  .replace('/* CONSOLE_STYLE */',()=>read('console.css'))
  .replace('COLONY_IMPORTS',()=>JSON.stringify({imports}))
  .replace('COLONY_MODELS',()=>JSON.stringify(modelData))
  .replace('COLONY_ENTRY',()=>escapeScript(read('colony-entry.js')))
  .replace('</body>',()=>'<script type="text/plain" id="third-party-licenses">'+escapeScript(read('vendor/THREE-LICENSE.txt'))+'</script></body>');
const output=path.join(folder,'../living-world.html');
fs.writeFileSync(output,html);
console.log('Packaged '+output+' ('+Buffer.byteLength(html)+' bytes)');

// Preserve the standalone reader for previously exported resident snapshots.
const analysisImports={cognition:moduleURL(read('cognition.mjs')),
  'analysis-rules':moduleURL(read('analysis-rules.mjs').replace("'./cognition.mjs'","'cognition'"))};
const analysis=read('analysis.template.html')
  .replace('ANALYSIS_IMPORTS',()=>JSON.stringify({imports:analysisImports}))
  .replace('ANALYSIS_CODE',()=>escapeScript(read('analysis-page.js')))
  .replace('ANALYSIS_SEED','null');
fs.writeFileSync(path.join(folder,'../life-analysis.html'),analysis);
