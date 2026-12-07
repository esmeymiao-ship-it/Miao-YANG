'use strict';
let cutter=null,editing='',undoMasks=[],brushStroke=null,lastModeStatus='',modelTimer=null;
function cancelCutter(){if(cutter){cutter.cancel?.();cutter.terminate();cutter=null}editing='';undoMasks=[];brushStroke=null;box?.classList.remove('painting')}
function setEditMode(mode){editing=editing===mode?'':mode;box.classList.toggle('painting',!!editing);updatePrecisionUI()}
function updatePrecisionUI(){
 const has=!!splitState?.selected;
 $('editMask').hidden=!has;
 $('undoMask').disabled=!undoMasks.length;$('refit').hidden=!splitState?.smart;$('refit').disabled=!undoMasks.length;$('refit').textContent=say('按笔刷重新识别','Refit from strokes');
 for(const [id,zh,en] of [['keepPixels','补入','Add'],['dropPixels','擦除','Erase'],['undoMask','撤回','Undo'],['zoomShot','放大修边','Enlarge'],['checkModel','检测 AI','Check AI'],['installModel','安装 / 修复 AI 模型','Install / repair AI model']]){
 const b=$(id);b.textContent=say(zh,en);b.setAttribute('aria-pressed',String(id==='keepPixels'&&editing==='add'||id==='dropPixels'&&editing==='erase'))}
 $('brushLabel').textContent=say('笔刷大小','Brush size');
 $('installHint').textContent=say('安装会联网下载 PyTorch 和模型权重到独立环境。','Installation downloads PyTorch and model weights to a separate environment.');
 $('modelActions').hidden=$('backend').value!=='ai';$('detail').disabled=$('backend').value!=='local';
 if(lastModeStatus)showModelState(lastModeStatus);
}
function showModelState(info){
 lastModeStatus=info;const stages={starting:['准备中','Starting'],environment:['准备独立环境','Creating model environment'],packages:['安装依赖','Installing packages'],weights:['下载模型权重','Downloading model weights'],inference:['验证推理','Testing inference'],verified:['模型已通过推理测试','Inference verified']};
 const stage=stages[info.stage]||['',''];
 $('modelHealth').textContent=info.state==='failed'?say('AI 未就绪 · ','AI unavailable · ')+info.detail:info.state==='unchecked'?say('尚未检测','Not checked'):say(...stage);
 $('checkModel').disabled=$('installModel').disabled=info.state==='working';
}
async function pollModel(){
 clearTimeout(modelTimer);let state;
 try{state=await api('/model-status');showModelState(state)}catch(e){$('modelHealth').textContent=e.message;return}
 if(state.state==='working')modelTimer=setTimeout(pollModel,1500);
}
async function modelAction(install){
 const state=await api(install?'/model-install':'/model-check',{});showModelState(state);await pollModel();
}
function guidedMask(src,low,w,h,lowRgb){
 const ctx=src.getContext('2d'),data=ctx.getImageData(0,0,src.width,src.height).data,nw=src.width,nh=src.height,mask=new Uint8Array(nw*nh);
 for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
 const j=y*nw+x,u=(x+.5)*w/nw-.5,v=(y+.5)*h/nh-.5,ix=Math.min(w-1,Math.max(0,Math.round(u))),iy=Math.min(h-1,Math.max(0,Math.round(v))),idx=iy*w+ix,orig=low[idx];
 if(ix>0&&ix<w-1&&iy>0&&iy<h-1&&low[idx-1]===orig&&low[idx+1]===orig&&low[idx-w]===orig&&low[idx+w]===orig){mask[j]=orig;continue}
 let best=1e12;
 for(let yy=Math.max(0,iy-1);yy<=Math.min(h-1,iy+1);yy++)for(let xx=Math.max(0,ix-1);xx<=Math.min(w-1,ix+1);xx++){
 const p=yy*w+xx;let d=180*((u-xx)**2+(v-yy)**2);for(let k=0;k<3;k++)d+=(data[4*j+k]-lowRgb[4*p+k])**2;if(d<best){best=d;mask[j]=low[p]}}
 }return mask;
}
function smallImage(src,max){
 let r=Math.min(1,max/Math.max(src.width,src.height));const c=document.createElement('canvas');c.width=Math.max(2,Math.round(src.width*r));c.height=Math.max(2,Math.round(src.height*r));let g=c.getContext('2d');g.drawImage(src,0,0,c.width,c.height);return {w:c.width,h:c.height,rgb:g.getImageData(0,0,c.width,c.height).data};
}
async function smartCut(bounds,ticket,source,prior=null){
 const [x,y,w,h]=bounds,px=w*.16,py=h*.16,X=Math.max(0,x-px),Y=Math.max(0,y-py),W=Math.min(1,x+w+px)-X,H=Math.min(1,y+h+py)-Y,ext=[X,Y,W,H];
 const large=cropCanvas(ext,1200),low=smallImage(large,360);const myWorker=new Worker('/foreground.js');cutter=myWorker;
 const marks=new Uint8Array(low.w*low.h);
 if(prior?.hints)for(let j=0;j<prior.hints.length;j++){if(!prior.hints[j])continue;const x=Math.floor((j%prior.w+.5)*low.w/prior.w),y=Math.floor((Math.floor(j/prior.w)+.5)*low.h/prior.h);marks[y*low.w+x]=prior.hints[j]}
 const out=await new Promise((resolve,reject)=>{myWorker.cancel=()=>resolve(null);myWorker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.mask);myWorker.onerror=e=>reject(Error(e.message));myWorker.postMessage({...low,marks,box:[(x-X)/W,(y-Y)/H,w/W,h/H]})}).finally(()=>{myWorker.terminate();if(cutter===myWorker)cutter=null});
 if(!out||ticket!==splitTicket||source!==shot?.id)return null;
 const mask=guidedMask(large,out,low.w,low.h,low.rgb),count=mask.reduce((a,b)=>a+b,0);
 const hints=prior?.hints||new Uint8Array(mask.length);for(let i=0;i<mask.length;i++)if(hints[i])mask[i]=hints[i]===1?1:0;
 return {w:large.width,h:large.height,mask,hints,bounds:ext,selected:1,names:{1:''},labels:{},smart:true,empty:!count};
}
function prepareEdit(){undoMasks.push({mask:splitState.mask.slice(),hints:splitState.hints?.slice()});if(undoMasks.length>10)undoMasks.shift()}
function dabLine(e){
 const s=splitState;if(!s||!brushStroke)return;
 const [x,y]=point(e),[a,b,w,h]=s.bounds,nx=(x-a)/w*s.w,ny=(y-b)/h*s.h;
 const radius=Math.max(1,Number($('brushSize').value)*s.w/(hero.getBoundingClientRect().width*w)),prev=brushStroke.last||[nx,ny],steps=Math.max(1,Math.ceil(Math.hypot(nx-prev[0],ny-prev[1])/Math.max(1,radius*.45)));
 for(let i=1;i<=steps;i++){const cx=prev[0]+(nx-prev[0])*i/steps,cy=prev[1]+(ny-prev[1])*i/steps;
 for(let yy=Math.max(0,Math.floor(cy-radius));yy<=Math.min(s.h-1,Math.ceil(cy+radius));yy++)for(let xx=Math.max(0,Math.floor(cx-radius));xx<=Math.min(s.w-1,Math.ceil(cx+radius));xx++)if((xx-cx)**2+(yy-cy)**2<=radius**2){const k=yy*s.w+xx;if(s.hints)s.hints[k]=editing==='add'?1:2;if(editing==='add')s.mask[k]=s.selected;else if(s.mask[k]===s.selected)s.mask[k]=0}}
 brushStroke.last=[nx,ny];if(!brushStroke.queued){brushStroke.queued=true;requestAnimationFrame(()=>{if(brushStroke)brushStroke.queued=false;if(s===splitState)drawParts()})}
}
function bindPrecision(){
 $('keepPixels').onclick=()=>setEditMode('add');$('dropPixels').onclick=()=>setEditMode('erase');
 $('undoMask').onclick=()=>{if(undoMasks.length&&splitState){const prev=undoMasks.pop();splitState.mask=prev.mask;splitState.hints=prev.hints;drawParts();updatePrecisionUI()}};
 $('refit').onclick=safe(async()=>{
 const old=splitState;if(!old?.smart||!region)return;const ticket=++splitTicket;editing='';box.classList.remove('painting');prepareEdit();$('refit').disabled=true;
 const next=await smartCut(region.slice(),ticket,shot.id,old);
 if(next&&old===splitState){next.labels=old.labels;splitState=next;drawParts();status(say('已根据保留和排除笔迹重新拟合轮廓。','Refined using foreground and background strokes.'))}
 });
 $('checkModel').onclick=safe(()=>modelAction(false));$('installModel').onclick=safe(()=>modelAction(true));
 $('zoomShot').onclick=safe(async()=>{if(document.fullscreenElement)await document.exitFullscreen();else await document.querySelector('main').requestFullscreen()});
 box.addEventListener('pointerdown',e=>{if(!editing||picking||!splitState?.selected)return;e.preventDefault();e.stopImmediatePropagation();box.setPointerCapture(e.pointerId);prepareEdit();brushStroke={};dabLine(e)},true);
 box.addEventListener('pointermove',e=>{if(brushStroke){e.preventDefault();e.stopImmediatePropagation();dabLine(e)}},true);
 for(const type of ['pointerup','pointercancel'])box.addEventListener(type,e=>{if(brushStroke){e.stopImmediatePropagation();if(type==='pointerup')dabLine(e);brushStroke=null;drawParts();updatePrecisionUI()}},true);
 updatePrecisionUI();pollModel();
}
