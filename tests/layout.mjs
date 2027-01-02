// Opens every page as a Pixel 10a, also with larger text and display sizes, and as a computer, and looks for anything cut off or out of reach.
// node tests/layout.mjs <chrome> <outDir> <short clip> <clip over 90 seconds>. ONLY=computer does just that one.
import {createRequire} from 'node:module';const {chromium}=createRequire(import.meta.url)('playwright');
import http from 'node:http';import fs from 'node:fs';import {COMPUTER,PHONE} from './phone.mjs';import {song} from './song.mjs';
const R=new URL('..',import.meta.url).pathname;const [,,C,out,clip,clip2]=process.argv;let bad=0;fs.mkdirSync(out,{recursive:true});
const s=http.createServer((q,r)=>{const f=R+(new URL(q.url,'http://x').pathname.slice(1)||'index.html');if(!fs.existsSync(f))return r.writeHead(404).end();const b=fs.readFileSync(f);r.writeHead(200,{'content-type':{html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',wasm:'application/wasm'}[f.split('.').pop()]||'application/octet-stream','content-length':b.length}).end(b)}).listen(0);
const base=`http://localhost:${s.address().port}/`;const b=await chromium.launch({executablePath:C});
for(const [label,w,h,font] of [['normal',411,860,17],['bigdisplay',360,752,17],['bigtext',411,860,24],['both',360,752,24],['side',860,411,17],['computer',1280,860,17]].filter(([l])=>l.includes(process.env.ONLY||''))){
const x=await b.newContext({...(label==='computer'?{...COMPUTER,hasTouch:true}:PHONE),bypassCSP:true,deviceScaleFactor:1,viewport:{width:w,height:h}});await x.route(/redgifs\.com/,(r)=>r.fulfill({contentType:'text/html',body:'x'}));
const p=await x.newPage();p.on('pageerror',(e)=>{bad++;console.log('FAIL page error',e.message)});
const cdp=await x.newCDPSession(p);await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{bottom:24,top:0}}).catch((e)=>console.log(e.message));
await p.goto(base);await p.waitForFunction(()=>document.body.dataset.ready==='1');await p.addStyleTag({content:`:root{font-size:${font}px!important}`});
const audit=async(name)=>{const r=await p.evaluate(()=>{const o=[];const W=innerWidth;if(document.documentElement.scrollWidth>W)o.push('SIDEWAYS '+document.documentElement.scrollWidth);
const top=document.querySelector('dialog[open]')||document;
for(const e of top.querySelectorAll('a,button,input,select,label.row,textarea,h1,p,span,strong')){if(e.closest('#mix-track'))continue; // slides past
const r=e.getBoundingClientRect();if(!r.width||!e.checkVisibility())continue;const n=e.id||e.textContent.trim().slice(0,24);if(r.right>W+1||r.left<-1)o.push('OFF '+n);
if(e.scrollWidth>e.clientWidth+2&&e.clientWidth&&!['INPUT','TEXTAREA','STRONG'].includes(e.tagName))o.push('CUT '+n);if(/^(A|BUTTON)$/.test(e.tagName)&&(r.height<44))o.push('SMALL '+n+' '+Math.round(r.height))}
const f=document.querySelector('footer').getBoundingClientRect();if(f.height&&innerHeight-f.bottom>1)o.push('FOOTER up');
// can the last thing be scrolled clear of the bar?
if(!document.querySelector('dialog[open]')){scrollTo(0,1e6);const sec=[...document.querySelectorAll('[data-page]:not(body)')].find(e=>!e.hidden);const last=[...sec.querySelectorAll('*')].filter(e=>e.checkVisibility({contentVisibilityAuto:true})&&e.getBoundingClientRect().height).reduce((a,e)=>Math.max(a,e.getBoundingClientRect().bottom),0);const lim=f.height?f.top:innerHeight;if(last>lim+1)o.push('UNDER BAR '+Math.round(last-lim)+` of ${document.documentElement.scrollHeight}, at ${Math.round(scrollY)}, bar ${Math.round(f.height)}`);scrollTo(0,0)}
return [...new Set(o)]});if(r.length){bad++;console.log('FAIL',label,name,r.join(' | '))}};
const shot=(n)=>p.screenshot({path:`${out}/${label}-${n}.png`});
const go=async(h,name)=>{await p.evaluate((q)=>{location.hash=q},h);await p.waitForTimeout(150);await audit(name)};
// favourites by the real form
await go('new','new');await p.fill('#fav-names','Someone With A Really Long Name Indeed, Another Verylongusernamewithoutspaces123456, Third, Fourth, Fifth');await p.fill('#fav-mood','relaxing');await p.click('#fav-add button');await p.waitForTimeout(200);
await go('favourites','favs');await shot('favs');await go('people','people');await p.click('#fav-list a');await p.waitForTimeout(200);await audit('person');await shot('person');
await go('looks','looks');await p.fill('#look-name','My favourite look for long evening clips');await p.click('#look-add button');await p.waitForTimeout(100);await go('looks','looks2');await go('unlook','unlook');
await go('reverse','rev');await p.click('label:has(#reverse)');await audit('rev on');await shot('reverse');await p.click('label:has(#reverse)');
for(const v of ['black','solid','glass','pixelate']){await go('style','style');await p.click(`#style label:has([value=${v}])`);await audit('style '+v);if(v==='black')await shot('words')}
for(const g of ['kinds','best','settings','parts','clothed','tuning','find','button','download','link','backup','timings','background','pmv','learn','add','rest','logo'])await go(g,g);
await go('','cover');await p.setInputFiles('#files',[clip,clip2]);await p.waitForFunction(()=>window.__clips.length===2&&window.__clips.every(c=>c.info||c.state==='long'));await audit('clips');await shot('clips');
for(const v of ['black','solid','glass','blur','pixelate']){await p.click(`#look label:has([value=${v}])`);await p.waitForTimeout(150);await audit('first page '+v)}
if(label!=='side'){await p.tap('#go');await p.waitForTimeout(500);await audit('busy');await shot('busy');await p.waitForFunction(()=>window.__clips[0].out&&!document.querySelector('#go').classList.contains('stop'),null,{timeout:60000});await p.waitForTimeout(300);await audit('done');await shot('done');
const id=await p.evaluate(()=>window.__clips[0].id);await go('clip/'+id,'clip');await go('own/'+id,'own');await go('trim/'+id,'trim');await shot('trim');await go('copy/'+id,'copy');
await go('post/'+id,'post');await shot('post');for(const g of ['Audience','Theme','Doing'])await go('tags/'+g,'tags '+g);await go('post/'+id,'post2');await go('tags/Theme','theme');for(const t of ['Beta','Tease','Cuckold','Censored']){const b=p.locator('#tags-list label',{hasText:t}).first();if(!await b.locator('input').isChecked())await b.click()}
await go('niches','niches');await shot('niches');await p.click('label:has(#post-ok)');await p.click('#post-add');await p.waitForTimeout(400);await go('posts','posts');await shot('posts');await p.click('#posts-list a');await p.waitForTimeout(200);await audit('ready');await shot('ready');await p.click('#ready-posted');await audit('ready done');await p.click('#ready-spread');await p.waitForTimeout(200);await audit('spread');await shot('spread');await go('posted','posted');await go('mine','mine');await go('pmv','pmv2');await p.click('#pmv-shots');await p.waitForFunction(()=>document.querySelectorAll('.film').length>0);await p.locator('.film').first().click();await p.waitForTimeout(400);await audit('shots');await shot('shots');await p.click('#shots-done');await p.waitForTimeout(200);
await p.click('#pmv-next');await p.setInputFiles('#pmv-music',{name:'A song with a really long name that goes on and on.wav',mimeType:'audio/wav',buffer:song(9)});await p.waitForTimeout(100);await audit('music');await p.click('#pmv-go');await p.waitForFunction(()=>window.__clips.at(-1).mix,null,{timeout:60000});for(let i=0;i<3;i++){await p.evaluate(()=>scrollTo(0,1e6));await p.waitForTimeout(200)} // cards take their real size once they are in view
await audit('pmv done');await shot('pmv-done');
await p.evaluate(()=>{location.hash=`mix/${window.__clips.at(-1).id}`});await p.waitForTimeout(700);await p.evaluate(()=>document.querySelector('#mix-hits [value=zoom]').click());await p.waitForTimeout(300);await audit('mix');await shot('mix');for(const g of ['swap','moment','words','remix']){await go(g,g);if(g==='remix'){await p.selectOption('#remix-part','own');await audit('remix2')}if(label!=='normal')await shot(g);await p.evaluate(()=>{location.hash='#mix'});await p.waitForTimeout(200)}
await go('clip/'+id,'clip');await p.click('text=Add or remove covers');await p.waitForTimeout(600);await audit('editor');await shot('editor')}
const pull=await p.evaluate(()=>getComputedStyle(document.documentElement).overscrollBehaviorY);if(pull!=='contain'){bad++;console.log('FAIL',label,'pulling down would lose the clips')}
console.log(label,'looked at');await x.close()}
await b.close();s.close();console.log(bad?`${bad} problems`:'PASS nothing cut off or out of reach');process.exitCode=bad?1:0;
