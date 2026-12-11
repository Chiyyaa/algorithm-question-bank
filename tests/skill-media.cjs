const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const {skillMedia,SKILL_MEDIA_BYTES}=await import(pathToFileURL(path.resolve(__dirname,'../worker/skill-media.js')));
 const fs=require('node:fs'),{Readable}=require('node:stream'),movie=path.resolve(__dirname,'../media/lemon-attack.mp4');assert.equal(fs.statSync(movie).size,SKILL_MEDIA_BYTES);
 const withoutLength=await skillMedia(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:'bytes=0-31'}}),{ASSETS:{fetch:async()=>new Response(Readable.toWeb(fs.createReadStream(movie)),{headers:{'Content-Type':'video/mp4'}})}});
 assert.equal(withoutLength.status,206);assert.equal(withoutLength.headers.get('Content-Range'),'bytes 0-31/'+SKILL_MEDIA_BYTES);assert.equal((await withoutLength.arrayBuffer()).byteLength,32);
 const bytes=Uint8Array.from({length:100},(_,i)=>i);let cancelled=false,requested;
 const env={ASSETS:{fetch:async r=>{requested=r;let offset=0;return new Response(r.method==='HEAD'?null:new ReadableStream({pull(c){if(offset>=bytes.length)return c.close();c.enqueue(bytes.slice(offset,offset+7));offset+=7;},cancel(){cancelled=true;}}),{headers:{'Content-Length':'100','Content-Type':'video/mp4',ETag:'"movie"'}});}}};
 async function check(range,start,end,extra={}){cancelled=false;const result=await skillMedia(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:range,...extra}}),env);assert.equal(result.status,206);assert.equal(result.headers.get('Content-Range'),'bytes '+start+'-'+end+'/100');assert.equal(result.headers.get('Content-Length'),String(end-start+1));assert.equal(result.headers.get('Content-Type'),'video/mp4');assert.deepEqual(new Uint8Array(await result.arrayBuffer()),bytes.slice(start,end+1));assert.equal(requested.headers.has('Range'),false);if(end<99)assert.equal(cancelled,true);}
 await check('bytes=0-9',0,9);await check('bytes=10-15',10,15);await check('bytes=95-',95,99);await check('bytes=-8',92,99);await check('bytes=98-999',98,99);await check('bytes=0-9',0,9,{'If-Range':'"movie"'});
 for(const range of ['bytes=100-','bytes=20-10','bytes=-0','bytes=-','bytes=0-1,3-4','bytes=9007199254740993-']){const result=await skillMedia(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:range}}),env);assert.equal(result.status,416);assert.equal(result.headers.get('Content-Range'),'bytes */100');}
 const full=await skillMedia(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:'bytes=0-9','If-Range':'"old"'}}),env);assert.equal(full.status,200);assert.deepEqual(new Uint8Array(await full.arrayBuffer()),bytes);
 const head=await skillMedia(new Request('https://bank.test/media/lemon-attack.mp4',{method:'HEAD'}),env);assert.equal(head.headers.get('Accept-Ranges'),'bytes');assert.equal(head.body,null);
 const worker=(await import(pathToFileURL(path.resolve(__dirname,'../worker/submissions.js')))).default;
 const routed=await worker.fetch(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:'bytes=0-9'}}),{...env,SITE_GUARD_ENABLED:'true',SUPABASE_SECRET_KEY:'fixture',SUPABASE_URL:'https://fixture.test',__fetch:async()=>Response.json([])},{waitUntil(){}});
 // No connecting IP must still be rejected by the existing site guard before serving media.
 assert.equal(routed.status,503);
 const allowed=await worker.fetch(new Request('https://bank.test/media/lemon-attack.mp4',{headers:{Range:'bytes=10-19','CF-Connecting-IP':'192.0.2.1'}}),{...env,SITE_GUARD_ENABLED:'true',SUPABASE_SECRET_KEY:'fixture',SUPABASE_URL:'https://fixture.test',__fetch:async()=>Response.json([])},{waitUntil(){}});
 assert.equal(allowed.status,206);assert.deepEqual(new Uint8Array(await allowed.arrayBuffer()),bytes.slice(10,20));
 console.log('PASS skill media: bounded streaming ranges across chunks, suffix/open/clamped ranges, cancellation, invalid bounds, If-Range, HEAD, type/length and guard-first routing');
})().catch(e=>{console.error(e);process.exitCode=1});
