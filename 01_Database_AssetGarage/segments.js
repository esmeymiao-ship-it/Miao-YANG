'use strict';
let splitState=null,splitTicket=0;
const hues=['#ff3c79','#00aaef','#d7b400','#2ab080','#a96aff','#fb7839','#3ecfda','#e95ea7','#91bc34','#6777ee','#f09a1f','#6ea9a9'];
function regionColor(id){return id<=hues.length?hues[id-1]:'hsl('+Math.round(id*137.508%360)+' 77% 57%)'}
function localParts(crop,detail){
 const factor=[145,190,230][detail],ratio=crop.width/crop.height,w=Math.max(2,Math.round(factor*Math.min(1,ratio))),h=Math.max(2,Math.round(factor*Math.min(1,1/ratio)));
 const c=document.createElement('canvas');c.width=w;c.height=h;
 const g=c.getContext('2d');g.drawImage(crop,0,0,w,h);const rgb=g.getImageData(0,0,w,h).data,n=w*h;
 const p=new Int32Array(n),size=new Int32Array(n).fill(1),cost=new Float32Array(n),edges=[];
 for(let i=0;i<n;i++)p[i]=i;
 function find(i){while(i!==p[i]){p[i]=p[p[i]];i=p[i]}return i}
 let count=n;
 function merge(a,b,d){if(size[a]<size[b])[a,b]=[b,a];p[b]=a;size[a]+=size[b];cost[a]=d;count--}
 function edge(a,b){let v=0;for(let k=0;k<3;k++)v+=(rgb[4*a+k]-rgb[4*b+k])**2;edges.push([Math.sqrt(v),a,b])}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(x)edge(i-1,i);if(y)edge(i-w,i)}
 edges.sort((a,b)=>a[0]-b[0]);
 const limit=[620,420,250][detail],small=Math.max(6,n/[180,340,680][detail]);
 for(const [d,i,j] of edges){const a=find(i),b=find(j);if(a!==b&&d<=Math.min(cost[a]+limit/size[a],cost[b]+limit/size[b]))merge(a,b,d)}
 for(const [d,i,j] of edges){const a=find(i),b=find(j);if(a!==b&&Math.min(size[a],size[b])<small)merge(a,b,d)}
 // Merge the smallest adjacent pieces first to keep large shapes legible.
 const max=[7,13,24][detail];
 while(count>max){let tiny=-1;for(let i=0;i<n;i++)if(p[i]===i&&(tiny<0||size[i]<size[tiny]))tiny=i;
 let adjacent=false;for(const [d,i,j] of edges){const a=find(i),b=find(j);if(a!==b&&(a===tiny||b===tiny)){merge(a,b,d);adjacent=true;break}}if(!adjacent)break}
 const ids=new Map(),mask=new Uint8Array(n);
 for(let i=0;i<n;i++){const r=find(i);if(!ids.has(r))ids.set(r,ids.size+1);mask[i]=ids.get(r)}
 return {w,h,mask,names:{}};
}
function cropCanvas(bounds,max=1024){
 const [x,y,w,h]=bounds,W=hero.naturalWidth,H=hero.naturalHeight,scale=Math.min(1,max/Math.max(w*W,h*H));
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*W*scale));c.height=Math.max(1,Math.round(h*H*scale));
 c.getContext('2d').drawImage(hero,x*W,y*H,w*W,h*H,0,0,c.width,c.height);return c
}
function clearSplit(){cancelCutter();$('editMask').hidden=true;splitTicket++;splitState=null;$('parts').replaceChildren();$('maskCanvas').hidden=true;$('cutout').disabled=true}
async function splitRegion(){
 if(!shot||!region)return;
 const ticket=++splitTicket,bounds=region.slice(),source=shot.id;await hero.decode();
 if(ticket!==splitTicket||shot?.id!==source)return;
 cancelCutter();
 const mode=$('backend').value;let result,reason='';
 if(mode==='ai'){
   try{status(say('正在请求 AI 物体遮罩…','Requesting semantic masks…'));const r=await api('/segment',{id:source,box:bounds});
     if(ticket!==splitTicket||shot?.id!==source)return;
     const c=cropCanvas(bounds,1200),sm=document.createElement('canvas');sm.width=r.w;sm.height=r.h;const g=sm.getContext('2d');g.drawImage(c,0,0,r.w,r.h);const raw=Uint8Array.from(atob(r.mask),v=>v.charCodeAt(0));
     result={w:c.width,h:c.height,mask:guidedMask(c,raw,r.w,r.h,g.getImageData(0,0,r.w,r.h).data),names:r.names,bounds,selected:0,labels:{},ai:true};
   }catch(e){if(ticket!==splitTicket||shot?.id!==source)return;reason=say('AI 语义分割不可用，已使用智能前景抠图。','Semantic model unavailable; using smart foreground. ');await pollModel()}
 }
 if(!result&&mode!=='local'){
   status(say('正在拟合前景和背景并细化轮廓…','Fitting foreground and background, refining the boundary…'));result=await smartCut(bounds,ticket,source);
 }else if(mode==='local'){
   const full=cropCanvas(bounds,1200),parts=localParts(full,Number($('detail').value));
   const sm=document.createElement('canvas');sm.width=parts.w;sm.height=parts.h;const g=sm.getContext('2d');g.drawImage(full,0,0,parts.w,parts.h);
   result={w:full.width,h:full.height,mask:guidedMask(full,parts.mask,parts.w,parts.h,g.getImageData(0,0,parts.w,parts.h).data),names:{},bounds,selected:0,labels:{}};
 }
 if(!result||ticket!==splitTicket||shot?.id!==source)return;
 splitState=result;
 if(result.smart){setElementForMask(element||'选区');$('method').value='relief'}
 drawParts();updatePrecisionUI();status(reason+(result.smart?(result.empty?say('未找到明确前景，请用补入笔刷或重框。','No clear foreground. Use Add or draw a tighter box.'):say('前景已选中。用补入或擦除修正边缘。','Foreground selected. Use Add or Erase to refine edges.')):say('点击一个分区开始修边。','Select a region to refine its mask.')));

}
function partName(id){
 const s=splitState,tag=s.labels[id],raw=(s.names[id]||'').replace(/-merged|-stuff|-other/g,'').trim();
 if(tag)return label(tag);if(s.smart)return say('前景','Foreground');
 if(raw){const known=Object.keys(catalog.taxonomy).find(k=>catalog.taxonomy[k].en.toLowerCase()===raw.toLowerCase()||catalog.aliases[k]?.toLowerCase().split(' ').includes(raw.toLowerCase()));return known?label(known):raw}
 return say('区域 ','Region ')+String(id).padStart(2,'0')
}
function drawParts(){
 const s=splitState;if(!s)return;
 const canvas=$('maskCanvas');canvas.hidden=false;canvas.width=s.w;canvas.height=s.h;
 const [x,y,w,h]=s.bounds;Object.assign(canvas.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});
 const g=canvas.getContext('2d'),data=g.createImageData(s.w,s.h),ids=[...new Set(s.smart?[1]:s.mask)].filter(Boolean).sort((a,b)=>a-b),colors={};
 for(const id of ids){g.fillStyle=regionColor(id);g.fillRect(0,0,1,1);colors[id]=g.getImageData(0,0,1,1).data.slice(0,3)}
 for(let i=0;i<s.mask.length;i++){const id=s.mask[i];if(!id)continue;const boundary=(i%s.w&&s.mask[i-1]!==id)||(i>=s.w&&s.mask[i-s.w]!==id);const col=colors[id],j=4*i;data.data[j]=boundary?255:col[0];data.data[j+1]=boundary?255:col[1];data.data[j+2]=boundary?255:col[2];data.data[4*i+3]=boundary?205:s.selected===id?183:s.selected?38:110}
 g.putImageData(data,0,0);$('parts').replaceChildren();
 for(const id of ids){const b=btn('',()=>activatePart(id));b.className='part';b.setAttribute('aria-pressed',String(s.selected===id));let dot=document.createElement('i');dot.style.background=regionColor(id);b.append(dot,document.createTextNode(partName(id)));$('parts').append(b)}
 $('cutout').disabled=!s.selected||!s.mask.includes(s.selected);updatePrecisionUI();
}
function activatePart(id){
 if(!id||!splitState)return;editing='';box.classList.remove('painting');undoMasks=[];
 splitState.selected=id;
 const raw=partName(id);const matching=shot.tags.find(t=>label(t)===raw||t===raw);setElementForMask(matching||'选区');
 $('method').value='relief';drawParts();status(say('已选择 ','Selected ')+raw+say('。可导出透明图片，或生成该区域的浮雕。','. Export a cutout or build a relief from this mask.'));
}
function setElementForMask(t){element=t;for(const b of $('chips').children)b.classList.toggle('activeChip',b.dataset.tag===t);$('method').options[0].disabled=!catalog.procedural.includes(t);$('build').disabled=busy}
function maskedCanvas(max=1024){
 const s=splitState,src=cropCanvas(s.bounds,max),g=src.getContext('2d'),im=g.getImageData(0,0,src.width,src.height);
 let x0=src.width,y0=src.height,x1=-1,y1=-1;
 for(let y=0;y<src.height;y++)for(let x=0;x<src.width;x++){
 const id=s.mask[Math.min(s.h-1,Math.floor(y*s.h/src.height))*s.w+Math.min(s.w-1,Math.floor(x*s.w/src.width))];
 if(id!==s.selected)im.data[(y*src.width+x)*4+3]=0;else{x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}}
 if(x1<0)throw Error(say('区域过小，请放大选区。','Mask too small. Select a larger area.'));
 g.putImageData(im,0,0);const c=document.createElement('canvas');c.width=x1-x0+1;c.height=y1-y0+1;c.getContext('2d').drawImage(src,-x0,-y0);return c;
}
function maskedSample(){
 const c=maskedCanvas(768),ratio=c.width/c.height,small=document.createElement('canvas');small.width=Math.max(2,Math.round(48*Math.min(1,ratio)));small.height=Math.max(2,Math.round(48*Math.min(1,1/ratio)));const g=small.getContext('2d');g.drawImage(c,0,0,small.width,small.height);const data=g.getImageData(0,0,small.width,small.height).data,rgb=[],mask=[],sum=[0,0,0];let count=0;
 for(let i=0;i<data.length;i+=4){const px=Array.from(data.slice(i,i+3)),visible=data[i+3]>=64;rgb.push(px);mask.push(+visible);if(visible){count++;px.forEach((v,k)=>sum[k]+=v)}}
 if(!count)throw Error(say('选区过小','Mask too small'));
 return {region,aspect:ratio,color:sum.map(v=>Math.round(v/count).toString(16).padStart(2,'0')).join(''),grid:{w:small.width,h:small.height,rgb,mask}};
}
