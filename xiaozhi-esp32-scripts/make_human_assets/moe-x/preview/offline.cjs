const fs=require('node:fs'), esbuild=require('esbuild'), path=require('node:path');
const map={};
for(const f of fs.readdirSync('public',{recursive:true})){
 if(!/\.(png|json)$/.test(f)) continue;
 const b=fs.readFileSync(path.join('public',f));
 map[f]=f.endsWith('.png')?'data:image/png;base64,'+b.toString('base64'):JSON.parse(b);
}
const read=f=>fs.readFileSync(f,'utf8');
const code=esbuild.buildSync({entryPoints:['src/main.ts'],bundle:true,minify:false,write:false,outdir:'dist',format:'iife',target:'es2021',charset:'utf8'});
const built=ext=>code.outputFiles.find(f=>f.path.endsWith(ext)).text;
const js=built('.js').replaceAll('img.src = url;', 'img.src = localData[url];');
if((js.match(/img\.src = localData/g)||[]).length!==2)throw new Error('image loader');
const css=built('.css');
const inline='(()=>{const localData='+JSON.stringify(map)+';async function fetch(key){if(!Object.hasOwn(localData,key))throw Error("缺少本地文件 "+key);return {ok:true,status:200,json:async()=>localData[key]}};\n'+js+'\n})();';
const html=read('index.html').replace('<title>PAOPAO 预览</title>',()=>'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; media-src blob: data:"><title>Moe-X 表情预览</title><style>'+css+'</style>').replace('<script type="module" src="/src/main.ts"></script>',()=>'<script>'+inline.replace(/<\/script/gi,'<\\/script')+'</script>');
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync(process.argv[2] || 'dist/Moe-X表情预览.html',html);
console.log('Embedded',Object.keys(map).length,'files;',Buffer.byteLength(html),'bytes')
