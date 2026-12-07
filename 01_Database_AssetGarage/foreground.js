/* Interactive foreground extraction using two fitted colour mixtures and a contrast-sensitive graph cut.
   Runs off the UI thread. Pixels outside the user's box supply negative training samples. */
'use strict';
function colourModel(samples,rgb){
 const parts=Math.min(5,samples.length),means=[],vars=[],weights=[];
 const step=Math.max(1,Math.ceil(samples.length/1800)),set=samples.filter((_,i)=>i%step===0);
 const distance=(p,c)=>{const j=4*p;return (rgb[j]-c[0])**2+(rgb[j+1]-c[1])**2+(rgb[j+2]-c[2])**2};
 let far=set[set.length>>1];
 for(let k=0;k<parts;k++){
   means.push(Array.from(rgb.subarray(4*far,4*far+3)));
   let largest=-1;for(const p of set){const d=Math.min(...means.map(c=>distance(p,c)));if(d>largest){largest=d;far=p}}
   if(largest<8)break;
 }
 for(let iter=0;iter<5;iter++){
   const counts=means.map(()=>0),sum=means.map(()=>[0,0,0]),sq=means.map(()=>[0,0,0]);
   for(const p of set){
     let best=Infinity,k=0;
     means.forEach((c,i)=>{let d=distance(p,c);if(d<best){k=i;best=d}});
     counts[k]++;for(let c=0;c<3;c++){let v=rgb[p*4+c];sum[k][c]+=v;sq[k][c]+=v*v}
   }
   means.forEach((m,k)=>{if(!counts[k]){weights[k]=0;return}
     vars[k]=[0,0,0];for(let c=0;c<3;c++){m[c]=sum[k][c]/counts[k];vars[k][c]=Math.max(95,sq[k][c]/counts[k]-m[c]**2)}
     weights[k]=counts[k]/set.length/Math.sqrt(vars[k][0]*vars[k][1]*vars[k][2])});
 }
 return p=>{let score=0;for(let k=0;k<means.length;k++){if(!weights[k])continue;let dist=0;for(let c=0;c<3;c++)dist+=(rgb[4*p+c]-means[k][c])**2/vars[k][c];score+=weights[k]*Math.exp(-.5*dist)}return -Math.log(score+1e-15)};
}
function graphCut(width,height,rgb,values,hard){
 const n=width*height,S=n,T=n+1,N=n+2,max=8*n+8;
 const to=new Int32Array(max),next=new Int32Array(max),cap=new Float64Array(max),head=new Int32Array(N).fill(-1);
 let tail=0;
 function arc(a,b,x,y){to[tail]=b;cap[tail]=x;next[tail]=head[a];head[a]=tail++;to[tail]=a;cap[tail]=y;next[tail]=head[b];head[b]=tail++}
 let diffs=0,edges=0;
 function delta(a,b){let v=0;for(let k=0;k<3;k++)v+=(rgb[a*4+k]-rgb[b*4+k])**2;return v}
 for(let i=0;i<n;i++){if(i%width){diffs+=delta(i,i-1);edges++}if(i>=width){diffs+=delta(i,i-width);edges++}}
 const beta=edges/(2*Math.max(1,diffs));
 function link(i,j){let weight=.12+5.5*Math.exp(-beta*delta(i,j));arc(i,j,weight,weight)}
 for(let i=0;i<n;i++){
 const v=hard[i]>0?150:hard[i]<0?-150:values[i];
 if(v>0)arc(S,i,v,0);else if(v<0)arc(i,T,-v,0);
 if(i%width)link(i,i-1);if(i>=width)link(i,i-width);
 }
 const levels=new Int32Array(N),active=new Int32Array(N),q=new Int32Array(N);
 function bfs(){levels.fill(-1);levels[S]=0;q[0]=S;let end=1;
 for(let k=0;k<end;k++){let a=q[k];for(let e=head[a];e!==-1;e=next[e]){let b=to[e];if(cap[e]>1e-6&&levels[b]<0){levels[b]=levels[a]+1;q[end++]=b}}}return levels[T]>=0}
 function flow(a,f){if(a===T)return f;while(active[a]!==-1){const e=active[a],b=to[e];
 if(cap[e]>1e-6&&levels[b]===levels[a]+1){let d=flow(b,Math.min(f,cap[e]));if(d>1e-6){cap[e]-=d;cap[e^1]+=d;return d}}active[a]=next[e]}return 0}
 while(bfs()){active.set(head);while(flow(S,1e8)>1e-6){}}
 return Uint8Array.from(levels.subarray(0,n),v=>v>=0?1:0);
}
function cleanMask(mask,w,h,hard){
 // Keep the main foreground, plus every island explicitly marked by the user.
 const n=w*h,seen=new Uint8Array(n),queue=new Int32Array(n),islands=[];
 function scan(root,target){
   queue[0]=root;seen[root]=1;let end=1,edge=false,pinned=false;
   for(let j=0;j<end;j++){const p=queue[j],x=p%w,y=Math.floor(p/w);
     if(!x||!y||x===w-1||y===h-1)edge=true;
     if(hard[p]===(target?2:-2))pinned=true;
     for(const k of [x?p-1:-1,x<w-1?p+1:-1,y?p-w:-1,y<h-1?p+w:-1]){
       if(k>=0&&!seen[k]&&mask[k]===target){seen[k]=1;queue[end++]=k}
     }
   }
   return {pixels:queue.slice(0,end),edge,pinned};
 }
 for(let i=0;i<n;i++)if(mask[i]&&!seen[i])islands.push(scan(i,1));
 islands.sort((a,b)=>b.pixels.length-a.pixels.length);
 for(const part of islands.slice(1))if(!part.pinned&&part.pixels.length<islands[0].pixels.length*.18)for(const p of part.pixels)mask[p]=0;
 seen.fill(0);
 for(let i=0;i<n;i++)if(!mask[i]&&!seen[i]){const part=scan(i,0);if(!part.edge&&!part.pinned&&part.pixels.length<n*.12)for(const p of part.pixels)mask[p]=1}
 return mask;
}
function foreground(w,h,rgb,box,marks){
 const n=w*h,[x,y,sw,sh]=box,hard=new Int8Array(n),prior=new Float32Array(n);
 let fg=[],bg=[],mask;
 for(let i=0;i<n;i++){
   const u=((i%w+.5)/w-x)/sw,v=((Math.floor(i/w)+.5)/h-y)/sh;
   const r=((u-.5)/.5)**2+((v-.5)/.5)**2;
   const border=i%w===0||i%w===w-1||i<w||i>=n-w;
   if(u<0||v<0||u>1||v>1||border){hard[i]=-1;bg.push(i)}
   else if(r<.55)fg.push(i);
   prior[i]=Math.max(-2.4,1.3-1.7*r);
 }
 const fgHints=[],bgHints=[];
 if(marks)for(let i=0;i<n;i++){
    if(marks[i]===1){hard[i]=2;fgHints.push(i)}
    if(marks[i]===2){hard[i]=-2;bgHints.push(i)}
 }
 function training(pool,hints){
   if(!hints.length)return pool;
   const total=Math.min(pool.length,1600),arr=[];
   for(let j=0;j<total;j++)arr.push(pool[Math.floor(j*pool.length/total)]);
   for(let j=0;j<600;j++)arr.push(hints[Math.floor(j*hints.length/600)]);
   return arr;
 }
 if(!fg.length||!bg.length)throw Error('Selection too small');
 for(let pass=0;pass<3;pass++){
   const foregroundCost=colourModel(training(fg,fgHints),rgb),backgroundCost=colourModel(training(bg,bgHints),rgb),scores=new Float32Array(n);
   for(let i=0;i<n;i++)if(!hard[i])scores[i]=Math.max(-12,Math.min(12,backgroundCost(i)-foregroundCost(i)))+prior[i];
   mask=graphCut(w,h,rgb,scores,hard);
   const nextFg=[],nextBg=[];for(let i=0;i<n;i++)(mask[i]?nextFg:nextBg).push(i);
   if(!nextFg.length||!nextBg.length)break;
   fg=nextFg;bg=nextBg;
 }
 return cleanMask(mask,w,h,hard);
}
self.onmessage=e=>{try{const {w,h,rgb,box,marks}=e.data;const mask=foreground(w,h,rgb,box,marks);self.postMessage({mask},[mask.buffer])}catch(e){self.postMessage({error:String(e.message)})}};
