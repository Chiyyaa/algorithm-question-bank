const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('js/christmas-home.js','utf8');
let now=Date.parse('2026-12-02T04:00:00Z');
class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const events=new Map(),observers=[],rafs=new Map(),intervals=[];let next=1;
class Element{
 constructor(){this.hidden=false;this.textContent='';this.attrs={};this.events={};this.classes=new Set();this.style={};this.offsetWidth=145;this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),toggle:(x,on)=>on?this.classes.add(x):this.classes.delete(x)};}
 set innerHTML(v){this.markup=v;if(v.includes('christmas-controls'))this.firstElementChild=controls}
 get innerHTML(){return this.markup}
 append(){} setAttribute(k,v){this.attrs[k]=v} addEventListener(k,f){this.events[k]=f}
 getBoundingClientRect(){return {left:100,top:300,width:280,height:285}}
 querySelector(s){return elements[s]}querySelectorAll(s){return s==='.subject-card'?cards:s==='.bell-chain'?bells:[]}
}
const cards=[new Element(),new Element(),new Element()],bells=[new Element(),new Element()],home=new Element(),controls=new Element(),gift=new Element();gift.textContent='大禮包';
const snowman=new Element(),hello=new Element();hello.textContent='聖誕快樂，讀書加油！';
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>k in o?o[k]:()=>{}});
const canvas=new Element();canvas.getContext=()=>ctx;
const elements={'#christmasSnow':canvas,'#christmasSnowToggle':new Element(),'#christmasMusicToggle':new Element(),'.snowman':snowman,'.hello':hello,'.home-content':new Element()};
const document={hidden:false,getElementById:k=>k==='subjectHome'?home:gift,createElement:()=>new Element(),addEventListener:(k,f)=>{if(!events.has(k))events.set(k,[]);events.get(k).push(f)}};
const context={document,window:{},Date:Clock,Intl,Math,innerWidth:1280,innerHeight:900,devicePixelRatio:1,performance:{now:()=>1000},matchMedia:()=>({matches:false,addEventListener(){}}),addEventListener(){},setTimeout:()=>next++,clearTimeout(){},setInterval:f=>intervals.push(f),requestAnimationFrame:f=>{const id=next++;rafs.set(id,f);return id},cancelAnimationFrame:id=>rafs.delete(id),MutationObserver:class{constructor(f){observers.push(f)}observe(){}},ResizeObserver:class{constructor(){}observe(){}}};
vm.createContext(context);
let code=source.replaceAll('export function','function');
code=code.replace('setInterval(applySchedule,30000);applySchedule();','globalThis.state=()=>({snowCount,enabled,holidayActive,surfaces,flakes});globalThis.pile=pile;setInterval(applySchedule,30000);applySchedule();');
vm.runInContext(code,context);
const layerMarkup=JSON.parse(source.slice(source.indexOf('layer.innerHTML=')+16,source.indexOf(';home.append(layer);')));assert.equal((layerMarkup.match(/class="bell-chain /g)||[]).length,2);

for(const [date,value]of [['2026-12-01',0],['2026-12-02',30],['2026-12-10',30],['2026-12-11',60],['2026-12-20',60],['2026-12-21',90],['2027-01-02',90],['2027-01-03',0]])assert.equal(context.christmasStage(date),value);
assert.equal(context.taiwanDate(new Date('2027-01-02T15:59:59Z')),'2027-01-02');assert.equal(context.taiwanDate(new Date('2027-01-02T16:00:00Z')),'2027-01-03');
assert(home.classes.has('christmas-active'));assert.equal(gift.textContent,'聖誕大禮包');assert.equal(context.state().snowCount,54);assert.equal(rafs.size,1);assert(!layerMarkup.includes('christmasSoundToggle'));assert(source.includes('背景音樂：開啟'));assert(!source.includes('soundEnabled'));
for(let i=1;i<=25;i++){snowman.onclick();assert.equal(hello.textContent,i<10?'聖誕快樂，讀書加油！':'你是湯凱翔嗎 一直按...')}
assert(snowman.classes.has('easter-egg'));
// Rescheduling must retain accumulated bottom snow rather than resetting it every 30 seconds.
const floor=context.state().surfaces.at(-1);context.pile(floor,500,15);const before=floor.depth[100];intervals[0]();assert.equal(context.state().surfaces.at(-1).depth[100],before);
for(const [date,count]of [['2026-12-11T04:00:00Z',108],['2026-12-21T04:00:00Z',162]]){now=Date.parse(date);intervals[0]();assert.equal(context.state().snowCount,count)}
home.hidden=true;observers.forEach(f=>f());assert.equal(rafs.size,0);home.hidden=false;observers.forEach(f=>f());assert.equal(rafs.size,1);
document.hidden=true;events.get('visibilitychange').forEach(f=>f());assert.equal(rafs.size,0);document.hidden=false;events.get('visibilitychange').forEach(f=>f());assert.equal(rafs.size,1);
now=Date.parse('2027-01-02T16:00:00Z');intervals[0]();assert(!home.classes.has('christmas-active'));assert.equal(gift.textContent,'大禮包');assert(controls.hidden);assert.equal(context.state().holidayActive,false);assert.equal(rafs.size,0);
const html=fs.readFileSync('index.html','utf8');for(const id of ['algorithmSubjectBtn','osSubjectBtn','englishSubjectLink','homeGiftDownload','homeThemeBtn','sidebar','batchCompare'])assert(html.includes(`id="${id}"`));assert(!html.includes('previewDate'));
console.log('PASS Christmas dates and Taipei midnight, 30/60/90% intensity, persistent 10-click Easter egg, snow retention, hidden/background suspension, expiry restoration and original controls');
// Exercise actual audio routing: gesture unlock, loop generation, independent music mute,
// persistent bell sound, and page/background/expiry suspension.
(async()=>{
 const audio=[];class Audio{
  constructor(){this.state='suspended';this.currentTime=10;this.destination={};this.buffers=[];this.oscillators=[];this.gains=[];audio.push(this)}
  async resume(){this.state='running'}async suspend(){this.state='suspended'}
  createGain(){const gain={gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},cancelScheduledValues(){},setTargetAtTime(v){gain.target=v}},connect(){}};this.gains.push(gain);return gain}
  createBuffer(channels,length,rate){const samples=new Float32Array(length);return {samples,getChannelData:()=>samples}}
  createBufferSource(){const source={connect(){},start(){source.started=true}};this.buffers.push(source);return source}
  createOscillator(){const osc={frequency:{},connect(){},start(){},stop(){}};this.oscillators.push(osc);return osc}
 }
 context.window.AudioContext=Audio;now=Date.parse('2026-12-02T04:00:00Z');intervals[0]();assert.equal(audio.length,0);
 const controlsMarkup=source.slice(source.indexOf('controlHost.innerHTML='),source.indexOf(';const controls='));assert(controlsMarkup.includes('christmasMusicToggle'));assert(!controlsMarkup.includes('christmasSoundToggle'));
 for(const handler of events.get('pointerdown'))await handler({type:'pointerdown'});
 assert.equal(audio.length,1);const a=audio[0];assert.equal(a.state,'running');assert.equal(a.buffers.length,1);assert(a.buffers[0].started&&a.buffers[0].loop);let peak=0;for(const sample of a.buffers[0].buffer.samples){assert(Number.isFinite(sample));peak=Math.max(peak,Math.abs(sample))}assert(peak>.03&&peak<1);
 await elements['#christmasMusicToggle'].onclick();assert.equal(elements['#christmasMusicToggle'].attrs['aria-pressed'],'false');assert.equal(a.gains[0].target,0);
 bells[0].events.pointerenter();await new Promise(setImmediate);assert.equal(a.oscillators.length,3);assert.equal(a.state,'running');
 await elements['#christmasMusicToggle'].onclick();assert.equal(a.gains[0].target,.45);assert.equal(a.buffers.length,1);
 document.hidden=true;events.get('visibilitychange').forEach(f=>f());await new Promise(setImmediate);assert.equal(a.state,'suspended');
 document.hidden=false;events.get('visibilitychange').forEach(f=>f());await new Promise(setImmediate);assert.equal(a.state,'running');
 home.hidden=true;observers.forEach(f=>f());await new Promise(setImmediate);assert.equal(a.state,'suspended');home.hidden=false;observers.forEach(f=>f());await new Promise(setImmediate);assert.equal(a.state,'running');
 now=Date.parse('2027-01-02T16:00:00Z');intervals[0]();await new Promise(setImmediate);assert.equal(a.state,'suspended');
 console.log('PASS gesture-only audio unlock, finite original music loop, music mute without muting bells, and audio suspension outside the active homepage');
})().catch(e=>{console.error(e);process.exitCode=1});
