'use strict';
let lang=localStorage.getItem('strata.language')==='en'?'en':'zh';
const say=(zh,en)=>lang==='en'?en:zh;
const label=t=>t==='选区'?say('选区','Selection'):lang==='en'?(catalog?.taxonomy?.[t]?.en||styleNames[t]||t):t;
const styleNames={'菜单 / 宣传图形':'Menu / promotional graphic','漫画描线 / 高对比色块':'Comic outlines / bold colour blocks','卡通化 / 大色块':'Cartoon / broad colour blocks','写实车辆 / 街头图形':'Realistic cars / street graphics','写实竞速':'Realistic racing','科幻场景':'Science fiction','末世写实':'Post-apocalyptic realism','写实战场':'Realistic battlefield','待判读':'Unreviewed'};
const promptText={zh:'分析路线、地标、镜头和材质，并指出画面依据。',en:'Analyse routes, landmarks, camera placement and materials. Give visual evidence.'};
function staticLanguage(){
 const d=document;d.documentElement.lang=lang==='en'?'en':'zh-CN';
 const put=(sel,zh,en)=>d.querySelector(sel).textContent=say(zh,en);
 for(const [i,[key,zh,en]] of [['library','图库','Library'],['map','地图分析','Map lab'],['model','模型','Blender']].entries()){
    put('nav [data-tab="'+key+'"]',zh,en.toUpperCase());
 }
 const rails=[['搜索','SELECT','素材','Assets'],['分析','ANALYSE','地图','Map'],['建模','BUILD','模型','Models'],['刷新','SYNC','图库','Library']];
 d.querySelectorAll('.rail button').forEach((b,i)=>{const [a,c,e,f]=rails[i];b.querySelector('strong').textContent=say(a,c);b.querySelector('small').textContent=say(e,f)});
 for(const [sel,zh,en] of [
 ['.inspector>.micro','资源检查器','ASSET INSPECTOR'],['#selectPanel h3','可见元素','VISIBLE ELEMENTS'],['#stylePanel h3','生成风格','ASSET STYLE'],['#mapPanel h3','地图分析','MAP ANALYSIS'],['.shelfhead h3','截图库','FRAMES'],['#selectPanel .help','选择元素或框选画面，查看分色区域。','Choose an element or drag a box to split the image into coloured regions.'],['#pick','框选并拆解','Select & segment'],['#resetRegion','清除选区','Clear selection'],['#build','在 Blender 中生成 ↗','BUILD IN BLENDER ↗'],['#mapPanel summary','视觉模型追问','Ask a vision model'],['#ask','分析当前截图','Analyse frame'],['#saveReport','下载分析 JSON ↓','Download report ↓'],['#whole','拆解整张图','Segment full frame']])put(sel,zh,en);
 const caps=[['#genre','全部类型|赛车|射击|本地图片','All genres|Racing|Shooter|Local images'],['#method','元素参数化建模|选区色块浮雕','Procedural asset|Image relief'],['#detail','粗分|标准|精细','Coarse|Standard|Fine'],['#backend','智能前景抠图|颜色分区|AI 语义分割','Smart foreground|Colour regions|AI semantic masks']];
 for(const [sel,zh,en] of caps)Array.from(d.querySelector(sel).options).forEach((o,i)=>o.textContent=say(zh,en).split('|')[i]);
 const n=d.querySelector('#prompt');if(Object.values(promptText).includes(n.value))n.value=promptText[lang];
 for(const [sel,zh,en] of [['#buildPanel>label','建模方式','Model method'],['#mapPanel details label:first-of-type','Ollama 模型','Ollama model'],['#mapPanel details label:last-of-type','分析提示词','Analysis prompt']])d.querySelector(sel).firstChild.nodeValue=say(zh,en);
 for(const [id,zh,en] of [['query','搜索元素或游戏，例如「石头」「树木」','Search elements or games, e.g. rock, tree'],['genre','游戏类型','Game genre'],['visual','原图风格','Source style'],['hero','选中的游戏截图','Selected game screenshot'],['prev','上一页','Previous page'],['next','下一页','Next page']])d.getElementById(id).setAttribute(id==='query'?'placeholder':id==='hero'?'alt':'aria-label',say(zh,en));
 d.querySelectorAll('[data-style]').forEach(b=>{const val=b.dataset.style;b.firstChild.nodeValue=say({factory:'原厂',lowpoly:'切面',toon:'漫画',ruin:'废土'}[val],val.toUpperCase());b.querySelector('small').textContent=styleName(val)});
 d.querySelectorAll('[data-lang]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lang===lang)));
 document.getElementById('segmentTitle').textContent=say('选区拆解','REGION MASKS');document.getElementById('backend').setAttribute('aria-label',say('分割方式','Segmentation method'));document.getElementById('detail').setAttribute('aria-label',say('拆分精细度','Segmentation detail'));document.getElementById('cutout').textContent=say('导出透明 PNG','Export cutout PNG');
}
function styleName(k){return say({factory:'写实工业',lowpoly:'几何低模',toon:'卡通色块',ruin:'废土旧化'}[k],{factory:'Industrial',lowpoly:'Low-poly',toon:'Cel shaded',ruin:'Weathered'}[k])}
