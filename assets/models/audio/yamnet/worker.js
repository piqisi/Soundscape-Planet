/* Project-owned worker. Official runtime is unmodified. No remote network or uploads permitted. */
const ROOT=new URL('/Soundscape-Planet/assets/models/audio/yamnet/',self.location.origin), CACHE='qisheng-yamnet-1.0.1-v1';
const originalFetch=self.fetch.bind(self), originalImport=self.importScripts.bind(self);
const allowed=['yamnet.tflite','runtime/audio_bundle.js','runtime/audio_wasm_internal.js','runtime/audio_wasm_internal.wasm','runtime/audio_wasm_nosimd_internal.js','runtime/audio_wasm_nosimd_internal.wasm'];
function safe(url,method='GET'){const u=new URL(url,ROOT);if(method!=='GET'||!allowed.some(p=>u.href===new URL(p,ROOT).href))throw Error('已阻止非本地资源请求');return u.href;}
self.fetch=(input,init)=>originalFetch(safe(input instanceof Request?input.url:String(input),init?.method??(input instanceof Request?input.method:'GET')),init);
self.importScripts=(...urls)=>originalImport(...urls.map(u=>safe(u)));
self.XMLHttpRequest=class{constructor(){throw Error('Worker禁止XHR及指标上报');}};
self.WebSocket=class{constructor(){throw Error('Worker禁止外部连接');}};
let classifier,offlineReady=false,blocked=0;
let cache;
async function bytes(path,progress){const url=safe(path);let r=cache?await cache.match(url):undefined;if(!r){try{r=await fetch(url,{signal:AbortSignal.timeout(45000)});}catch{throw Error('模型或运行库未缓存且无法联网；请联网打开此实验页准备模型。');}if(!r.ok)throw Error('本地模型加载失败：'+r.status);const copy=r.clone();if(cache)try{await cache.put(url,copy);}catch{offlineReady=false;}}
 const total=Number(r.headers.get('content-length')||0),reader=r.body.getReader(),chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;progress?.(size,total);}const out=new Uint8Array(size);let offset=0;for(const x of chunks){out.set(x,offset);offset+=x.length;}return out;}
async function prepare(id){if(classifier)return;try{cache=await caches.open(CACHE);}catch{cache=undefined;}
 self.postMessage({id,status:'正在准备声音识别 · 3.94 MiB'});
 const model=await bytes('yamnet.tflite',(n)=>self.postMessage({id,status:`正在准备声音识别 · ${Math.min(100,Math.round(n/4126810*100))}%`}));
 const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',model))].map(n=>n.toString(16).padStart(2,'0')).join('');if(sha!=='4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf')throw Error('模型完整性校验失败');
 // Scripts come from our dedicated cache via object URLs; no persistent URLs or audio blobs.
 const sdk=await bytes('runtime/audio_bundle.js'),sdkURL=URL.createObjectURL(new Blob([sdk],{type:'text/javascript'}));try{originalImport(sdkURL);}finally{URL.revokeObjectURL(sdkURL);}
 const files=await Audio.FilesetResolver.forAudioTasks(new URL('runtime',ROOT).href);
 const loaderPath=files.wasmLoaderPath.replace(ROOT.href,''),wasmPath=files.wasmBinaryPath.replace(ROOT.href,'');
 const loader=await bytes(loaderPath),wasm=await bytes(wasmPath);
 const loaderURL=URL.createObjectURL(new Blob([loader],{type:'text/javascript'})),wasmURL=URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}));
 // SDK only receives these two ephemeral local URLs. Retain original allow-list elsewhere.
 self.importScripts=(...urls)=>originalImport(...urls.map(u=>u===loaderURL?u:safe(u)));
 self.fetch=(input,init)=>{const u=input instanceof Request?input.url:String(input);return u===wasmURL?originalFetch(input,init):originalFetch(safe(u,init?.method??(input instanceof Request?input.method:'GET')),init);};
 try{classifier=await Audio.AudioClassifier.createFromOptions({wasmLoaderPath:loaderURL,wasmBinaryPath:wasmURL},{baseOptions:{modelAssetBuffer:model,delegate:'CPU'},maxResults:-1});}finally{URL.revokeObjectURL(loaderURL);URL.revokeObjectURL(wasmURL);self.importScripts=(...urls)=>originalImport(...urls.map(u=>safe(u)));self.fetch=(input,init)=>originalFetch(safe(input instanceof Request?input.url:String(input),init?.method??(input instanceof Request?input.method:'GET')),init);}
 offlineReady=!!cache&&!!(await cache.match(safe('yamnet.tflite')))&&!!(await cache.match(safe(wasmPath)))&&!!(await cache.match(safe(loaderPath)))&&!!(await cache.match(safe('runtime/audio_bundle.js')));
}
self.onmessage=async({data:{id,samples}})=>{try{const began=performance.now();await prepare(id);const loaded=performance.now(),windows=[];if(!(samples instanceof Float32Array)||samples.length>960000||!samples.length)throw Error('只接收60秒以内有效音频');
 for(let offset=0;offset<samples.length;offset+=7680){const frame=new Float32Array(15600);frame.set(samples.subarray(offset,Math.min(offset+15600,samples.length)));const result=classifier.classify(frame,16000);windows.push({start:offset/16000,end:Math.min(offset+15600,samples.length)/16000,labels:result[0].classifications[0].categories.map(c=>({label:c.categoryName,score:c.score}))});self.postMessage({id,status:`分析窗口 ${windows.length} / ${Math.ceil(samples.length/7680)}`});await new Promise(r=>setTimeout(r,0));if(offset+15600>=samples.length)break;}
 self.postMessage({id,result:{windows,loadMs:loaded-began,inferenceMs:performance.now()-loaded,backend:'WASM CPU',offlineReady,blocked}});
 }catch(e){self.postMessage({id,error:e.message||String(e)});}};


