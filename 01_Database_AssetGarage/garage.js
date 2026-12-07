'use strict';
const $=id=>document.getElementById(id);
let catalog,shot,report,tab='library',element='',style='factory',page=0,filtered=[],region=null,picking=false,startPt=null,mesh=null,angle=.55,pitch=.28,job=null,busy=false,sequence=0;
const anchors={
 'thumbs/80.jpg':{'岩石':[.015,.015,.236,.26],'车辆':[.27,.25,.38,.56],'山体':[.60,.10,.29,.13]},
 'thumbs/90.jpg':{'岩石':[.03,.77,.41,.20],'车辆':[.44,.38,.27,.26]},
 'thumbs/134.jpg':{'岩石':[.53,.03,.42,.30],'车辆':[.04,.32,.83,.57]},
 'thumbs/486.jpg':{'桶':[.16,.42,.27,.43]},
};
const names={factory:'写实工业',lowpoly:'几何低模',toon:'卡通色块',ruin:'废土旧化'};
function status(s){$('status').textContent=s}
async function api(path,data){
 const r=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 const j=await r.json();if(!r.ok){
 const messages=[['Ollama','Ollama did not return a usable response. Check the local service and model name.'],['找不到 Blender','Blender was not found. Configure BLENDER_BIN and restart the garage.'],['Blender 生成失败','Blender could not finish. See blender.log in the export folder.'],['模型返回','The model returned an incomplete report. Try again.'],['请选择','Select an element and target style.'],['请先选择','Select an element and target style.'],['当前元素','Choose relief mode for this element.']];
 const entry=messages.find(([key])=>String(j.error).includes(key));throw Error(lang==='en'&&entry?entry[1]:j.error||r.status)}return j;
}
function btn(name,fn){const b=document.createElement('button');b.textContent=name;b.onclick=fn;return b}
function safe(fn){return async(...args)=>{try{await fn(...args)}catch(e){status(e.message)}}}
function terms(){return $('query').value.toLowerCase().trim().split(/[\s,，]+/).filter(Boolean)}
function matchesTag(tag,q){return (tag+' '+(catalog.aliases[tag]||'')).toLowerCase().includes(q)}
function refilter(keep=false){
 const q=terms(),genre=$('genre').value,visual=$('visual').value;
 filtered=catalog.shots.filter(s=>(!genre||s.category===genre)&&(!visual||s.original_style===visual)&&q.every(w=>s.tags.some(t=>matchesTag(t,w))||s.game.toLowerCase().includes(w)||(s.original_style+' '+label(s.original_style)).toLowerCase().includes(w)));
 if(!keep)page=0;
 if(filtered.length&&!filtered.some(s=>s.id===shot?.id)){choose(filtered[0]);return}
 if(!filtered.length){clearSplit();sequence++;shot=null;report=null;mesh=null;region=null;job=null;$('hero').removeAttribute('src');$('photoBox').hidden=true;$('mesh').hidden=true;$('game').textContent=say("没有匹配的截图","No matching screenshots");$('filename').textContent=$('serial').textContent=$('sample').textContent='';$('source').hidden=true;$('chips').replaceChildren();$('downloads').replaceChildren();$('mapText').replaceChildren();$('build').disabled=true;$('hint').textContent=say("可更换关键词、游戏类型或原图风格。","Try another keyword, genre or source style.")}
 if(shot&&q.length){const matched=shot.tags.find(t=>q.some(w=>matchesTag(t,w)));if(matched&&matched!==element){clearSplit();selectElement(matched)}}
 shelf()
}
function shelf(){
 const pages=Math.max(1,Math.ceil(filtered.length/8));page=Math.max(0,Math.min(pages-1,page));$('matches').textContent=filtered.length+say(" 张 / "," / ")+catalog.shots.length+say(" 张"," frames");
 $('pageNum').textContent=(page+1)+' / '+pages;$('prev').disabled=!page;$('next').disabled=page>=pages-1;$('film').replaceChildren();
 for(const s of filtered.slice(page*8,page*8+8)){const b=btn('',()=>choose(s)),img=new Image(),caption=document.createElement('span');b.className='frame'+(s.id===shot?.id?' active':'');img.src=s.thumb?'/'+s.thumb:'/shot/'+s.id;img.alt='';caption.textContent=s.game;b.title=s.game+' · '+s.tags.map(label).join(' / ');b.append(img,caption);$('film').append(b)}
}
async function choose(s){
 clearSplit();const ticket=++sequence;shot=s;region=null;mesh=null;job=null;report=null;picking=false;startPt=null;
 $('game').textContent=s.game;$('category').textContent=({racing:'RACING',shooter:'SHOOTER',local:'LOCAL'}[s.category]||'GAME')+' / SCREENSHOT';
 $('serial').textContent='FRAME '+String(catalog.shots.indexOf(s)+1).padStart(3,'0');$('filename').textContent=s.name;
 $('hero').src='/shot/'+s.id;$('photoBox').classList.remove('picking');$('source').hidden=!s.source;$('source').href=/^https:\/\/store\.steampowered\.com\//.test(s.source)?s.source:'#';
 $('sample').textContent='';$('region').style.display='none';$('downloads').replaceChildren();
 const wanted=s.tags.find(t=>terms().some(w=>matchesTag(t,w)))||(s.thumb==='thumbs/80.jpg'?'岩石':s.tags[0]);
 selectElement(wanted||'');localHeader();renderTab();shelf();
 try{const reportLang=lang,r=await api('/report/'+s.id+'?lang='+reportLang);if(ticket===sequence&&reportLang===lang){report=r;showReport();await historyFor(s.id)}}catch(e){if(ticket===sequence)status(e.message)}
}
function selectElement(t){
 element=t;region=anchors[shot?.thumb]?.[t]||null;drawRegion();
 $('sample').textContent=region?say("已选示例取样区 · 可重新框选","Reference crop selected. Drag to replace it."):'';$('chips').replaceChildren();
 for(const v of shot?.tags||[]){const b=btn(label(v),()=>{
 if(splitState?.selected){splitState.labels[splitState.selected]=v;setElementForMask(v);drawParts();return}
 clearSplit();selectElement(v)});b.dataset.tag=v;b.classList.toggle('activeChip',v===t);$('chips').append(b)}
 const shape=catalog.procedural.includes(t);$('method').options[0].disabled=!shape;$('method').value=shape?'shape':'relief';$('build').disabled=!t||busy;
}
function showReport(){
 $('mapText').replaceChildren();if(!report)return;
 for(const [k,v] of [[say("画面风格","Visual style"),report.style],[say("地图设计与素材拆分","Level design and modular assets"),report.layout],[say("画面依据","Visual evidence"),report.evidence],[say("解读范围","Limitations"),report.limits],[say("分析来源","Analysis source"),report.origin]]){
 const h=document.createElement('h4'),p=document.createElement('p');h.textContent=k;p.textContent=v;$('mapText').append(h,p)}
 if(report.palette?.length){const bar=document.createElement('div');bar.className='palette';
 for(const color of report.palette){const sw=document.createElement('span');sw.style.background='#'+color;sw.title='#'+color;bar.append(sw)}$('mapText').append(bar)}
}
function renderTab(){
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 const map=tab==='map',viewModel=tab==='model'&&!!mesh;$('splitPanel').hidden=map;$('mapPanel').hidden=!map;$('stylePanel').hidden=$('buildPanel').hidden=$('selectPanel').hidden=map;
 $('panelTitle').textContent={map:say('地图设计','MAP DESIGN'),library:say('元素','ELEMENTS'),model:say('资源建模','ASSET BUILD')}[tab];$('panelSub').textContent={map:say("地图结构与画面风格","Layout and visual style"),library:say("从截图选择素材","Select elements in the frame"),model:say("选择元素与目标风格","Select an element and target style")}[tab];
 $('mesh').hidden=!viewModel;$('photoBox').hidden=viewModel||!shot;$('viewlabel').textContent=viewModel?say('模型网格','BLENDER MESH'):say('原始截图','SOURCE FRAME');
 $('hint').textContent=viewModel?say("拖动查看 Blender 网格。切换到图库可返回原截图。","Drag to rotate the mesh. Open Library to return to the frame."):picking?say("在原图中拖动鼠标框住一个物件。","Drag a rectangle on the image to segment its contents."):say("在底部选图，或用关键词筛选画面中的元素。","Choose a frame below or search for a visible element.");
 if(viewModel)drawMesh();
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;renderTab()});
document.querySelectorAll('[data-style]').forEach(b=>b.onclick=()=>{style=b.dataset.style;document.querySelectorAll('[data-style]').forEach(v=>v.classList.toggle('active',v===b))});
async function load(prefer){
 const first=!catalog;catalog=await api('/catalog');if(first)updatePrecisionUI();const v=$('visual'),old=v.value;v.replaceChildren(new Option(say("全部原图风格","All source styles"),''));
 [...new Set(catalog.shots.map(s=>s.original_style))].sort().forEach(s=>v.add(new Option(label(s),s)));v.value=[...v.options].some(o=>o.value===old)?old:'';
 $('engine').textContent=catalog.blender?say('Blender 已连接','BLENDER READY'):say('Blender 未连接','BLENDER OFFLINE');filtered=catalog.shots;
 const target=catalog.shots.find(s=>s.id===prefer)||catalog.shots.find(s=>s.thumb==='thumbs/80.jpg')||catalog.shots[0];
 if(target){page=Math.floor(filtered.indexOf(target)/8);await choose(target)}refilter(true);status(say("已读取 ","Loaded ")+catalog.shots.length+say(" 张截图 · "," frames \u00b7 ")+catalog.directory)
}
$('sync').onclick=safe(async()=>{await api('/refresh',{});await load(shot?.id)});
$('query').oninput=()=>refilter();$('genre').onchange=$('visual').onchange=()=>refilter();$('prev').onclick=()=>{page--;shelf()};$('next').onclick=()=>{page++;shelf()};
$('ask').onclick=safe(async()=>{if(!shot)return;const id=shot.id,b=$('ask');b.disabled=true;status(say("正在通过本机 Ollama 分析当前画面…","Analysing with local Ollama\u2026"));
 try{await api('/ai',{id,model:$('modelName').value,lang,prompt:$('prompt').value});if(shot?.id===id)await load(id);status(say("视觉分析已保存，识别的元素已加入搜索索引。","Analysis saved. Detected elements are searchable."))}finally{b.disabled=false}});
$('saveReport').onclick=()=>{if(!report||!shot)return;const url=URL.createObjectURL(new Blob([JSON.stringify({game:shot.game,source:shot.source,image:shot.name,...report},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='STRATA-'+shot.id.slice(0,8)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
const box=$('photoBox'),hero=$('hero');
hero.onload=()=>box.style.setProperty('--image-ratio',hero.naturalWidth/hero.naturalHeight);
function point(e){const r=hero.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]}
function drawRegion(){const el=$('region');if(!region){el.style.display='none';return}const [x,y,w,h]=region;Object.assign(el.style,{display:'block',left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'})}
$('pick').onclick=()=>{if(!shot)return;editing='';box.classList.remove('painting');updatePrecisionUI();picking=true;tab='library';box.classList.add('picking');renderTab()};
$('resetRegion').onclick=()=>{clearSplit();if(element==='选区')selectElement(shot?.tags[0]||'');region=null;picking=false;box.classList.remove('picking');drawRegion();$('sample').textContent='';renderTab()};
box.onpointerdown=e=>{if(!picking||!hero.naturalWidth)return;clearSplit();startPt=point(e);box.setPointerCapture(e.pointerId)};
box.onpointermove=e=>{if(!startPt)return;const end=point(e);region=[Math.min(end[0],startPt[0]),Math.min(end[1],startPt[1]),Math.abs(end[0]-startPt[0]),Math.abs(end[1]-startPt[1])];drawRegion()};
box.onpointerup=async e=>{if(!startPt)return;box.onpointermove(e);startPt=null;picking=false;box.classList.remove('picking');if(!region||region[2]<.008||region[3]<.008){region=null;drawRegion();status(say("框选范围过小，请重试。","Selection too small. Try a larger box."))}else{$('sample').textContent=say("已取样 · ","Sampled \u00b7 ")+Math.round(region[2]*hero.naturalWidth)+' × '+Math.round(region[3]*hero.naturalHeight)+say(" 像素"," pixels");await splitRegion().catch(e=>status(e.message))}renderTab()};
function sample(){
 if(splitState?.selected)return maskedSample();
 if(!region)return {};
 const [x,y,dx,dy]=region,W=hero.naturalWidth,H=hero.naturalHeight,ratio=dx*W/(dy*H),c=document.createElement('canvas');
 c.width=Math.max(2,Math.round(36*Math.min(1,ratio)));c.height=Math.max(2,Math.round(36*Math.min(1,1/ratio)));
 const g=c.getContext('2d');g.drawImage(hero,x*W,y*H,dx*W,dy*H,0,0,c.width,c.height);const a=g.getImageData(0,0,c.width,c.height).data,rgb=[],sum=[0,0,0];
 for(let i=0;i<a.length;i+=4){let px=[a[i],a[i+1],a[i+2]];rgb.push(px);px.forEach((v,j)=>sum[j]+=v)}
 return {region,aspect:ratio,color:sum.map(v=>Math.round(v/rgb.length).toString(16).padStart(2,'0')).join(''),grid:{w:c.width,h:c.height,rgb}};
}
$('build').onclick=safe(async()=>{if(!shot||!element||busy)return;if($('method').value==='relief'&&!region){$('pick').click();status(say("请先在原图上拖出物件范围，再生成浮雕。","Draw a region on the image before generating a relief."));return}
 const id=shot.id,t=element,st=style;busy=true;$('build').disabled=true;status(say("Blender 正在生成 ","Blender is generating ")+styleName(style)+' · '+label(element)+'…');
 try{const r=await api('/generate',{id,element,style,mode:$('method').value,...sample()});const data=await api('/export/'+r.job+'/preview.json');
 if(id!==shot?.id){status(say("模型已生成，保存在 exports/","Model saved in exports/")+r.job);return}
 mesh=data;job=r.job;tab='model';angle=.55;pitch=.28;renderTab();const d=$('downloads');d.replaceChildren();
 for(const ext of ['blend','glb']){const a=document.createElement('a');a.href='/export/'+job+'/asset.'+ext;a.download=t+'-'+st+'.'+ext;a.textContent='↓ '+ext.toUpperCase();d.append(a)}await historyFor(id);status(say("已生成 ","Generated ")+styleName(st)+' · '+label(t)+say("，可以旋转预览或下载。",". Rotate to inspect or download."))
 }finally{busy=false;$('build').disabled=!element}});
async function historyFor(id){
 const list=await api('/assets/'+id);if(id!==shot?.id)return;
 const d=$('downloads');d.replaceChildren();
 for(const item of list){const row=document.createElement('div'),b=btn(label(item.element)+' · '+styleName(item.style),safe(async()=>{
 const v=await api('/export/'+item.job+'/preview.json');if(id!==shot?.id)return;mesh=v;job=item.job;tab='model';renderTab()}));b.className='assetLink';b.title=say("查看模型","Inspect model");row.append(b);
 for(const ext of ['blend','glb']){const a=document.createElement('a');a.href='/export/'+item.job+'/asset.'+ext;a.download=item.element+'-'+item.style+'.'+ext;a.textContent='↓ '+ext.toUpperCase();row.append(a)}d.append(row)}
}
function drawMesh(){
 if(!mesh||$('mesh').hidden)return;const c=$('mesh'),w=c.width=Math.max(500,Math.round(c.clientWidth)),h=c.height=Math.round(c.clientHeight),g=c.getContext('2d');g.clearRect(0,0,w,h);
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];mesh.v.forEach(p=>p.forEach((x,i)=>{lo[i]=Math.min(lo[i],x);hi[i]=Math.max(hi[i],x)}));
 const mid=lo.map((v,i)=>(v+hi[i])/2),scale=Math.min(w,h)*.70/Math.max(.01,...lo.map((v,i)=>hi[i]-v));
 const projected=mesh.v.map(p=>{let [x,y,z]=p.map((v,i)=>v-mid[i]);let a=x*Math.cos(angle)-y*Math.sin(angle),b=x*Math.sin(angle)+y*Math.cos(angle);return [w/2+a*scale,h/2-(z*Math.cos(pitch)+b*Math.sin(pitch))*scale,b*Math.cos(pitch)-z*Math.sin(pitch)]});
 const faces=mesh.f.map(f=>{const [a,b,c]=f.slice(0,3).map(i=>projected[i]);return [-(a[2]+b[2]+c[2]),a,b,c,f]}).sort((a,b)=>a[0]-b[0]);
 for(const [,a,b,c,f] of faces){const A=mesh.v[f[0]],B=mesh.v[f[1]],C=mesh.v[f[2]],u=B.map((x,i)=>x-A[i]),v=C.map((x,i)=>x-A[i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n)||1,shade=.72+.28*Math.max(0,(-.4*n[0]-.4*n[1]+.8*n[2])/l);
 g.fillStyle='rgb('+f.slice(3).map(v=>Math.round(v*shade)).join(',')+')';g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1]);g.lineTo(c[0],c[1]);g.closePath();g.fill()}
}
let drag=null;$('mesh').onpointerdown=e=>{drag=[e.clientX,e.clientY];e.target.setPointerCapture(e.pointerId)};$('mesh').onpointermove=e=>{if(!drag)return;angle+=(e.clientX-drag[0])*.012;pitch=Math.max(-1.3,Math.min(1.3,pitch+(e.clientY-drag[1])*.008));drag=[e.clientX,e.clientY];drawMesh()};$('mesh').onpointerup=$('mesh').onpointercancel=()=>drag=null;window.addEventListener('resize',drawMesh);
function localHeader(){
 if(!shot)return;
 $('category').textContent=({racing:say('赛车','RACING'),shooter:say('射击','SHOOTER'),local:say('本地','LOCAL')}[shot.category]||'GAME')+say(' / 截图',' / SCREENSHOT');
 $('serial').textContent=say('画面 ','FRAME ')+String(catalog.shots.indexOf(shot)+1).padStart(3,'0');
}
let languageRev=0;
async function switchLanguage(code){
 const rev=++languageRev;lang=code;localStorage.setItem('strata.language',code);staticLanguage();updatePrecisionUI();
 if(!catalog)return;
 $('engine').textContent=catalog.blender?say('Blender 已连接','BLENDER READY'):say('Blender 未连接','BLENDER OFFLINE');
 const options=$('visual').options;for(const o of options)o.textContent=o.value?label(o.value):say('全部原图风格','All source styles');
 if(shot){
 for(const b of $('chips').children)b.textContent=label(b.dataset.tag);
 localHeader();$('sample').textContent=region?say('已选取样区','Reference crop selected'):'';
 renderTab();shelf();drawParts();const id=shot.id;
 const r=await api('/report/'+id+'?lang='+code);if(rev!==languageRev||shot?.id!==id)return;report=r;showReport();await historyFor(id)
 }else refilter(true);
 status(say('已读取 ','Loaded ')+catalog.shots.length+say(' 张截图',' frames'));
}
document.querySelectorAll('[data-lang]').forEach(b=>b.onclick=safe(()=>switchLanguage(b.dataset.lang)));
$('whole').onclick=safe(async()=>{if(!shot)return;region=[0,0,1,1];picking=false;box.classList.remove('picking');tab='library';drawRegion();renderTab();await splitRegion()});
$('detail').onchange=$('backend').onchange=safe(async()=>{updatePrecisionUI();if($('backend').value==='ai')await pollModel();if(region)await splitRegion()});
$('cutout').onclick=safe(async()=>{if(!splitState?.selected)return;const name=partName(splitState.selected);const c=maskedCanvas(4096),blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=shot.game+'-'+name+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
box.addEventListener('pointerdown',e=>{if(!splitState||picking||startPt)return;const s=splitState,[x,y]=point(e),[a,b,w,h]=s.bounds,i=Math.floor((x-a)/w*s.w),j=Math.floor((y-b)/h*s.h);if(i>=0&&j>=0&&i<s.w&&j<s.h)activatePart(s.mask[j*s.w+i])});
staticLanguage();bindPrecision();load().then(localHeader).catch(e=>status(e.message));

