import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile,stat } from 'node:fs/promises';
import { downloadE4 } from '../public/app/e4/download.js';
import { loadE4,completeE4 } from '../public/app/e4/runtime.js';
import { E4,CHUNK_BYTES,PART_BYTES } from '../public/app/e4/model.js';
import { chunkRange,createModelHandler } from '../api/e4-model.js';
import '../public/app/offline-manifest.js';
const original=Buffer.from('original fine-tuned E4');
const sha=value=>createHash('sha256').update(value).digest('hex');
function fixture(initial=Buffer.alloc(0)) {
  const rows=new Map(),events=[],requests=[];
  const model={file:'E4.gguf',bytes:original.length,sha256:sha(original)};
  rows.set(model.file,{bytes:initial,modified:1});
  function handle(name,create){
    if(!rows.has(name)){if(!create)throw Error('Not found'); rows.set(name,{bytes:Buffer.alloc(0),modified:1});}
    const row=rows.get(name);
    return {getFile:async()=>new File([row.bytes],name,{lastModified:row.modified}),
      createSyncAccessHandle:async()=>({truncate:n=>{row.bytes=row.bytes.subarray(0,n);row.modified++;},
        write(value,{at=0}={}){const next=Buffer.alloc(Math.max(at+value.length,row.bytes.length));row.bytes.copy(next);Buffer.from(value).copy(next,at);row.bytes=next;row.modified++;return value.length;},flush(){},close(){}})};
  }
  const dir={getFileHandle:async(name,options)=>handle(name,options?.create)};
  async function inspectFile(){
    const row=rows.get(model.file);let receipt;
    try{receipt=JSON.parse(rows.get('verified.json').bytes.toString());}catch{}
    return{available:true,verified:row.bytes.length===model.bytes&&receipt?.sha256===model.sha256&&receipt.lastModified===row.modified,bytes:row.bytes.length,receipt};
  }
  const fetcher=async url=>{
    const index=Number(url.searchParams.get('chunk')),offset=index*5,body=original.subarray(offset,offset+5);
    requests.push(index);
    return new Response(body,{headers:{'content-length':body.length,'x-afrilearn-offset':offset}});
  };
  return {rows,events,requests,model,inspectFile,run:options=>downloadE4({model,chunkBytes:5,getDirectory:async()=>dir,inspectFile,fetcher,report:event=>events.push(event),estimate:async()=>({}),createHash:async()=>{let state;return{init(){state=createHash('sha256');},update:value=>state.update(value),digest:()=>state.digest('hex')};},...options})};
}
test('main app reconstructs the exact E4 bytes and reuses verified storage with all network calls forbidden',async()=>{
  const f=fixture();await f.run();
  assert.deepEqual(f.rows.get(f.model.file).bytes,original);
  assert.equal((await f.inspectFile()).verified,true);
  assert.ok(f.events.slice(0,-1).every(e=>e.percent<100));
  assert.equal(f.events.at(-1).percent,100);
  assert.equal((await f.run({fetcher:()=>{throw Error('Offline');}})).reused,true);
});
test('an interrupted chunk resumes from its last complete boundary without re-fetching earlier chunks',async()=>{
  const f=fixture(original.subarray(0,12));await f.run();
  assert.deepEqual(f.requests,[2,3,4]);assert.equal((await f.inspectFile()).verified,true);
});
test('a complete unverified original is hashed without another download',async()=>{
  const f=fixture(original);await f.run({fetcher:()=>{throw Error('No download allowed');}});
  assert.equal((await f.inspectFile()).verified,true);
});
test('a damaged full model is refused, then can be replaced on an explicit retry',async()=>{
  const f=fixture(Buffer.alloc(original.length));await assert.rejects(f.run(),/integrity/);
  assert.equal((await f.inspectFile()).verified,false);
  await f.run();assert.equal((await f.inspectFile()).verified,true);
});
test('quota and invalid chunk sizes cannot be mistaken for a completed E4 download',async()=>{
  const f=fixture();await assert.rejects(f.run({estimate:async()=>({quota:10,usage:9})}),/storage/);
  assert.equal(f.requests.length,0);
  await assert.rejects(f.run({fetcher:async()=>new Response('bad',{headers:{'content-length':'5','x-afrilearn-offset':'0'}})}),/interrupted/);
  assert.equal((await f.inspectFile()).verified,false);
});
test('main E4 startup refuses unsupported threads or missing weights without creating an engine',async()=>{
  const engineFactory=()=>{throw Error('Engine should not start');};
  await assert.rejects(loadE4({isolated:false,engineFactory}),/thread support/);
  await assert.rejects(loadE4({isolated:true,threadSupport:true,inspectFile:async()=>({verified:false}),engineFactory}),/missing or unverified/);
});
test('long conversation history drops old turns, preserving the newest user question and streaming only deltas',async()=>{
  const calls=[],tokens=[];
  const engine={getLoadedContextInfo:()=>({n_ctx:350}),tokenize:async text=>Array.from({length:text.includes('old')?350:5}),
    async createChatCompletion(options){calls.push(options);options.onData({choices:[{delta:{content:'hist('}}]});options.onData({choices:[{delta:{content:'x)'}}]});}};
  const latest={role:'user',content:'Write R code'};
  const answer=await completeE4(engine,[{role:'system',content:'AfriLearn'},{role:'user',content:'old question'},{role:'assistant',content:'old answer'},latest],{token:t=>tokens.push(t)});
  assert.equal(answer,'hist(x)');assert.deepEqual(tokens,['hist(','x)']);assert.deepEqual(calls[0].messages,[{role:'system',content:'AfriLearn'},latest]);
});
test('E4 transport is bounded and cannot fetch arbitrary URLs or invalid model versions',async()=>{
  assert.equal(chunkRange('-1'),null);assert.equal(chunkRange('9999'),null);assert.equal(chunkRange('0x1'),null);
  const last=chunkRange(String(Math.ceil(E4.bytes/CHUNK_BYTES)-1));assert.equal(last.start+last.bytes,E4.bytes);
  const headers={},response={writeHead(status,h){this.status=status;Object.assign(headers,h);return this;},end(){}};
  await createModelHandler(()=>{throw Error('No network');})({method:'GET',url:'/api/e4-model?chunk=0&v=wrong'},response);
  assert.equal(response.status,400);
});
test('E4 transport verifies the upstream range and returns at most 4 MiB',async()=>{
  const fetcher=async(url,options)=>{
    if(options.method==='HEAD')return new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/fixed-e4'}});
    assert.equal(options.headers.Range,'bytes=0-'+(CHUNK_BYTES-1));
    return new Response(new Uint8Array(CHUNK_BYTES),{status:206,headers:{'content-range':'bytes 0-'+(CHUNK_BYTES-1)+'/'+PART_BYTES}});
  };
  const response={writeHead(status,headers){this.status=status;this.headers=headers;return this;},end(body){this.body=body;}};
  await createModelHandler(fetcher)({method:'GET',url:'/api/e4-model?chunk=0&v='+E4.sha256},response);
  assert.equal(response.status,200);assert.equal(response.body.byteLength,CHUNK_BYTES);assert.equal(response.headers['X-AfriLearn-Offset'],'0');
});
test('the main offline manifest saves the entire E4 engine and excludes all model network endpoints',async()=>{
  const manifest=globalThis.AfriOffline;
  assert.ok(manifest.assets.includes('./e4/vendor/wllama-compat.wasm'));
  assert.ok(!manifest.assets.some(asset=>/\.gguf|\/api\/|vendor\/phone/.test(asset)));
  for(const asset of manifest.assets)assert.ok((await stat(new URL('../public/app/'+(asset==='./'?'index.html':asset.slice(2)),import.meta.url))).isFile(),asset);
  const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  for(const source of ['/app/','/app/:path*'])assert.equal(config.headers.find(r=>r.source===source).headers.find(h=>h.key==='Cross-Origin-Embedder-Policy').value,'require-corp');
});
