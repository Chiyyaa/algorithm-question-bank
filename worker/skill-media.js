// Static Assets currently returns the complete movie for Range requests.
// Stream only the requested bytes without buffering the whole movie in Worker memory.
// The binding omits Content-Length even though the public response adds it later.
// CI verifies this reviewed asset size before publishing a replacement movie.
export const SKILL_MEDIA_BYTES=20764916;
export async function skillMedia(request,env){
 const sourceHeaders=new Headers(request.headers);sourceHeaders.delete('Range');sourceHeaders.delete('If-Range');
 const source=await env.ASSETS.fetch(new Request(request,{headers:sourceHeaders}));
 if(!source.ok||!['GET','HEAD'].includes(request.method))return source;
 const declared=source.headers.get('Content-Length'),size=declared===null?SKILL_MEDIA_BYTES:Number(declared);
 if(!Number.isSafeInteger(size)||size<=0||source.headers.get('Content-Encoding')&&!/^identity$/i.test(source.headers.get('Content-Encoding')))return source;
 const headers=new Headers(source.headers);headers.set('Accept-Ranges','bytes');
 const range=request.headers.get('Range'),condition=request.headers.get('If-Range');
 if(request.method==='HEAD'||!range||condition&&condition!==source.headers.get('ETag')&&condition!==source.headers.get('Last-Modified'))return new Response(source.body,{status:source.status,headers});
 const match=range.length<=100&&range.match(/^bytes=(\d*)-(\d*)$/);
 let start,end;
 if(match&&(match[1]||match[2])){
  if(match[1]){start=Number(match[1]);end=match[2]?Math.min(size-1,Number(match[2])):size-1;}
  else{const suffix=Number(match[2]);start=Math.max(0,size-suffix);end=size-1;}
 }
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start){await source.body?.cancel();headers.set('Content-Range','bytes */'+size);headers.set('Content-Length','0');return new Response(null,{status:416,headers});}
 headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);headers.set('Content-Length',String(end-start+1));
 if(!source.body)return new Response(null,{status:502});
 const reader=source.body.getReader();let offset=0,left=end-start+1;
 const body=new ReadableStream({async pull(controller){try{
  while(left>0){const {done,value}=await reader.read();if(done){controller.error(new Error('Incomplete media asset'));return;}
   const begin=Math.max(0,start-offset),stop=Math.min(value.byteLength,begin+left);offset+=value.byteLength;
   if(begin<value.byteLength){const chunk=value.subarray(begin,stop);left-=chunk.byteLength;controller.enqueue(chunk);if(left===0){controller.close();await reader.cancel().catch(()=>{});}return;}
  }
 }catch(error){controller.error(error);}},cancel(reason){return reader.cancel(reason);}});
 return new Response(body,{status:206,headers});
}
