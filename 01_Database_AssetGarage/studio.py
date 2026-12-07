from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from threading import Thread,Event
from contextlib import closing
import base64,csv,hashlib,json,os,re,shutil,sqlite3,subprocess,uuid

BASE=Path(__file__).resolve().parent
DATA=Path(os.environ.get("STRATA_DATA",r"G:\Data")).expanduser()
OUT=BASE/"exports"
OUT.mkdir(exist_ok=True)
DB=OUT/"analyses.sqlite"
PROCEDURAL="树木 岩石 山体 植被 建筑 箱体 护栏 桥梁 道路 路灯 路牌 桶 车辆 水面 积雪".split()
STYLES={"factory","lowpoly","toon","ruin"}
ALIASES={"岩石":"石头 岩块 碎石 rock stone boulder","树木":"树 树林 棕榈 松树 tree trees forest","植被":"草地 草丛 灌木 植物 grass bush foliage","路牌":"指示牌 标识 sign billboard","道路":"赛道 公路 马路 road track","建筑":"房子 楼房 楼宇 房屋 building house","箱体":"箱子 木箱 集装箱 crate box","水面":"河流 水域 瀑布 water river","车辆":"汽车 赛车 越野车 car vehicle","护栏":"栏杆 围栏 护墙 barrier fence","桥梁":"桥 高架 bridge","山体":"山脉 山峰 mountain","路灯":"灯杆 streetlight","桶":"木桶 油桶 barrel","机械":"机器 机甲 machine","飞行器":"飞机 直升机 aircraft","生物":"怪物 creature","人物":"角色 人 soldier character","积雪":"雪 snow","火焰":"火 fire","界面":"菜单 UI menu"}
with sqlite3.connect(DB) as db:db.execute("CREATE TABLE IF NOT EXISTS reports(k TEXT PRIMARY KEY, report TEXT)")
TAXONOMY=json.loads((BASE/"taxonomy.json").read_text(encoding="utf8"))
for tag,entry in TAXONOMY.items():
    ALIASES[tag]=" ".join((ALIASES.get(tag,""),entry["en"],entry["aliases"]))
import model_service
from english import english_report
def semantic_ready():
    from importlib.util import find_spec
    if not all(find_spec(k) for k in ("torch","transformers","PIL","timm")):return False
    if os.environ.get("STRATA_SEG_MODEL"):return Path(os.environ["STRATA_SEG_MODEL"]).is_dir()
    root=Path(os.environ.get("HF_HUB_CACHE",Path(os.environ.get("HF_HOME",Path.home()/".cache"/"huggingface"))/"hub"))
    return any((root/"models--facebook--mask2former-swin-small-coco-panoptic"/"snapshots").glob("*/model.safetensors"))
def blender_path():
    override=os.environ.get("BLENDER_BIN")
    if override and Path(override).is_file():return override
    if shutil.which("blender"):return shutil.which("blender")
    for root in [Path("K:/blender5.4.0"),Path(os.environ.get("ProgramFiles","C:/Program Files"))/"Blender Foundation",Path("/Applications/Blender.app/Contents/MacOS")]:
        for pattern in ("blender","blender.exe","*/blender.exe"):
            found=sorted(root.glob(pattern),reverse=True)
            if found:return str(found[0])
    return None
INDEX={}
REVIEWS={r["key"]:r for r in json.loads((BASE/"review.json").read_text(encoding="utf8"))}

TONES=json.loads((BASE/"tones.json").read_text(encoding="utf-8-sig"))

def load_catalog():
    new={}
    manifest=DATA/"strata_steam_manifest.csv"
    if manifest.is_file():
        with manifest.open(encoding="utf-8-sig",newline="") as f:
            for row in csv.DictReader(f):
                name=row.get("filename","")
                if not name or Path(name).name!=name:continue
                path=DATA/name
                if not path.is_file():continue
                k=row.get("sha256") or hashlib.sha256(path.read_bytes()).hexdigest()
                new[k]=dict(id=k,name=name,path=path,game=row.get("game",""),category=row.get("category",""),source=row.get("store_url",""),**{a:v for a,v in REVIEWS.get(k,{}).items() if a in ("thumb","tags","note")})
    paths={s["name"] for s in new.values()}
    if DATA.is_dir():
        for path in DATA.iterdir():
            if path.name in paths or path.suffix.lower() not in (".jpg",".jpeg",".png",".webp") or not path.is_file():continue
            k=hashlib.sha256(path.read_bytes()).hexdigest()
            if k not in new:new[k]=dict(id=k,name=path.name,path=path,game=path.stem,category="local",source="")
    with closing(sqlite3.connect(DB)) as db:
        additions=dict(db.execute("SELECT k,report FROM reports"))
    for k,s in new.items():
        s.setdefault("tags",[]);s.setdefault("note","");s["report"]=json.loads(additions[k]) if k in additions else None
        s["en_report"]=json.loads(additions[k+"|en"]) if k+"|en" in additions else None
        if s["en_report"]:s["tags"]=list(dict.fromkeys(s["tags"]+s["en_report"]["elements"]))
        if s["report"]:s["tags"]=list(dict.fromkeys(s["tags"]+s["report"]["elements"]))
        s["original_style"]=style_for(s)
    return new

def style_for(s):
    game=s["game"].lower()
    if s["report"]:return s["report"]["style"][:100]
    if "界面" in s["tags"]:return "菜单 / 宣传图形"
    if "borderlands" in game:return "漫画描线 / 高对比色块"
    if "team fortress" in game:return "卡通化 / 大色块"
    if "unbound" in game:return "写实车辆 / 街头图形"
    if s["category"]=="racing":return "写实竞速"
    if any(w in game for w in ("doom","destiny","titanfall","apex","black mesa","half-life")):return "科幻场景"
    if any(w in game for w in ("metro","dead")):return "末世写实"
    if s["category"]=="shooter":return "写实战场"
    return "待判读"

def review(s):
    if s["report"]:return s["report"]
    tags=s["tags"]
    if not tags:return dict(origin="待分析",elements=[],layout="这张新图尚未建立元素索引。可使用右下方的视觉模型分析。",style="待判读",evidence="",limits="尚无视觉标注。")
    game=s["game"]
    if "界面" in tags:layout="该帧以菜单、选项或宣传构图为主。用于平面视觉参考，地图路线信息有限。"
    elif "桥梁" in tags and "道路" in tags:layout="桥梁和道路可拆成连接段与引道。检查桥面接缝、入口宽度及远处出口是否可读。"
    elif "道路" in tags and "护栏" in tags:layout="路面承担通行功能，护栏形成边界。可分别提取路面、路沿和重复护栏段，检查弯道入口的识别距离。"
    elif "道路" in tags and "树木" in tags:layout="可把道路与林地拆成行驶面、路肩和植被带，比较前景枝叶对路线视野的遮挡。"
    elif "道路" in tags:layout="可提取路面作为通行层。判断后续弯道和分支前，还需要观察相邻帧。"
    elif "建筑" in tags:layout="建筑可按外壳、开口与小型道具拆分。检查图中门洞、墙边留白是否构成潜在通行空间。"
    elif "山体" in tags or "岩石" in tags:layout="岩体可作为地形边界或远景轮廓。可优先提取形状和材质，再用关卡尺度确定通行间隙。"
    else:layout="画面支持研究主体轮廓和附近道具；单凭当前构图较难判断完整地图路线。"
    style=s["original_style"]
    evidence="本帧可辨识："+ "、".join(tags)+"。"
    if style.startswith("漫画"):evidence+=" 描边与分块明暗可作为材质简化方向。"
    elif style.startswith("卡通"):evidence+=" 可优先保留大轮廓和物件间的色块区分。"
    tone=TONES[int(Path(s["thumb"]).stem)] if s.get("thumb") else None
    if tone:
        contrast="高反差" if tone["range"]>=150 else "柔和" if tone["range"]<85 else "中等反差"
        light="上部较亮" if tone["upper"]-tone["lower"]>18 else "下部较亮" if tone["lower"]-tone["upper"]>18 else "上下亮度接近"
        evidence+=f" 缩略图测得{contrast}、{light}（亮度跨度 {tone['range']}/255）。"
    return dict(palette=tone["palette"] if tone else [],origin="首轮 AI 画面标注 · 本地解读",elements=tags,layout=s["note"] or layout,style=style,evidence=evidence,limits="风格分类参考画面与游戏语境。单帧无法确定隐藏路线、碰撞体或真实尺度。")

def ai_report(s,model,prompt,language="zh"):
    raw=Path(s["path"]).read_bytes()
    fields="仅输出 JSON 对象。elements 是中文可见物件名数组（优先使用 "+'、'.join(ALIASES)+"，也可添加新类别），layout 描述地标、路线及可拆分素材，style 概括视觉风格，evidence 给出本帧具体视觉依据，limits 说明不确定之处。后三者以及 layout 均为中文字符串。"
    if language=="en":fields+=" Keep the elements array in canonical Chinese for indexing. Write layout, style, evidence and limits in English."
    payload={"model":model,"format":"json","stream":False,"messages":[{"role":"user","content":fields+"\n重点分析："+prompt,"images":[base64.b64encode(raw).decode()]}]}
    try:
        req=Request("http://127.0.0.1:11434/api/chat",data=json.dumps(payload).encode(),headers={"Content-Type":"application/json"})
        with urlopen(req,timeout=240) as res:result=json.loads(json.load(res)["message"]["content"])
    except Exception as exc:raise ValueError("Ollama 视觉模型未返回可用结果，请检查本机服务及模型名。 "+str(exc))
    if not isinstance(result.get("elements"),list) or any(not isinstance(result.get(k),str) or not result[k].strip() for k in ("style","layout","evidence","limits")):raise ValueError("模型返回的分析字段不完整，请重试")
    result["elements"]=[t.strip()[:40] for t in result["elements"][:40] if isinstance(t,str) and t.strip()]
    result.update(origin="Ollama · "+model,prompt=prompt,language=language)
    with sqlite3.connect(DB) as db:db.execute("INSERT OR REPLACE INTO reports VALUES(?,?)",(s["id"]+("|en" if language=="en" else ""),json.dumps(result,ensure_ascii=False)))
    return result

def generate(s,p):
    element=p.get("element");style=p.get("style");mode=p.get("mode")
    if (element not in s["tags"] and not (mode=="relief" and element=="选区" and p.get("grid",{}).get("mask"))) or style not in STYLES or mode not in ("shape","relief"):raise ValueError("请先选择当前截图的元素和风格")
    if mode=="shape" and element not in PROCEDURAL:raise ValueError("该元素可使用截图浮雕模式")
    color=p.get("color")
    if color and not re.fullmatch("[0-9a-fA-F]{6}",color):raise ValueError("取样颜色无效")
    grid=p.get("grid",{})
    if mode=="relief":
        w,h=grid.get("w",0),grid.get("h",0);rgb=grid.get("rgb",[])
        if not (2<=w<=48 and 2<=h<=48 and len(rgb)==w*h and all(isinstance(c,list) and len(c)==3 and all(type(v)==int and 0<=v<=255 for v in c) for c in rgb)):raise ValueError("请先框选截图中的物件")
        if "mask" in grid and (len(grid["mask"])!=w*h or not any(grid["mask"]) or not all(type(v)==int and v in (0,1) for v in grid["mask"])):raise ValueError("Invalid pixel mask")
    exe=blender_path()
    if not exe:raise ValueError("找不到 Blender，请在启动 notebook 前设置 BLENDER_BIN")
    key=uuid.uuid4().hex;job=OUT/key;job.mkdir()
    spec=dict(element=element,style=style,mode=mode,color=color,grid=grid if mode=="relief" else {},seed=int(s["id"][:8],16),shot=s["id"],game=s["game"],region=p.get("region"),aspect=max(.25,min(4,float(p.get("aspect",1)))))
    (job/"input.json").write_text(json.dumps(spec,ensure_ascii=False),encoding="utf8")
    cmd=[exe,"-b","-t","2","--factory-startup","--python-exit-code","1","-P",str(BASE/"generate.py"),"--",str(job)]
    with (job/"blender.log").open("wb") as log:res=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,timeout=240)
    if res.returncode or not all((job/f).is_file() for f in ("asset.blend","asset.glb","preview.json")):raise ValueError("Blender 生成失败，日志位于 "+str(job/"blender.log"))
    return {"job":key}

def public(s):
    return {k:v for k,v in s.items() if k not in ("path","report","en_report","note")}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def send(self,data,mime,status=200):
        self.send_response(status);self.send_header("Content-Type",mime);self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
    def out(self,data,status=200):self.send(json.dumps(data,ensure_ascii=False).encode(),"application/json; charset=utf-8",status)
    def do_GET(self):
        path=urlsplit(self.path).path
        if path.startswith("/assets/"):
            shot=path.split("/")[-1]
            if shot not in INDEX:return self.out({"error":"未知截图"},404)
            results=[]
            for f in sorted(OUT.glob("*/input.json"),key=lambda f:f.stat().st_mtime,reverse=True):
                try:spec=json.loads(f.read_text(encoding="utf8"))
                except (OSError,ValueError):continue
                if spec.get("shot")==shot and (f.parent/"preview.json").exists():
                    results.append({"job":f.parent.name,"element":spec["element"],"style":spec["style"]})
            return self.out(results)
        if path=="/model-status":return self.out(model_service.status())
        if path=="/catalog":return self.out(dict(shots=[public(s) for s in INDEX.values()],semantic_ready=semantic_ready(),taxonomy=TAXONOMY,aliases=ALIASES,procedural=PROCEDURAL,blender=bool(blender_path()),directory=str(DATA)))
        if path=="/":return self.send((BASE/"index.html").read_bytes(),"text/html; charset=utf-8")
        if path in ("/garage.js","/language.js","/segments.js","/precision.js","/foreground.js","/garage.css"):return self.send((BASE/path[1:]).read_bytes(),"text/javascript" if path.endswith(".js") else "text/css")
        if re.fullmatch(r"/thumbs/\d+\.jpg",path) and (BASE/path[1:]).exists():return self.send((BASE/path[1:]).read_bytes(),"image/jpeg")
        if path.startswith(("/shot/","/report/")):
            s=INDEX.get(path.split("/")[-1])
            if s:
                if path.startswith("/report/"):
                    if urlsplit(self.path).query=="lang=en":
                        r=s["en_report"] or english_report(s,review(s),TAXONOMY,TONES)
                        if s["en_report"]:r={**r,"elements":[TAXONOMY.get(t,{}).get("en",t) for t in r["elements"]]}
                        return self.out(r)
                    return self.out(review(s))
                ext=s["path"].suffix.lower()
                return self.send(s["path"].read_bytes(),{".png":"image/png",".webp":"image/webp"}.get(ext,"image/jpeg"))
        match=re.fullmatch(r"/export/([a-f0-9]{32})/(asset\.blend|asset\.glb|preview\.json|input\.json)",path)
        if match:
            file=OUT/match[1]/match[2]
            if file.is_file():return self.send(file.read_bytes(),"application/json" if file.suffix==".json" else "application/octet-stream")
        self.send_error(404)
    def do_POST(self):
        global INDEX
        try:
            if self.headers.get_content_type()!="application/json" or self.headers.get("Origin") not in (None,"http://"+self.headers.get("Host","")):return self.out({"error":"请求来源无效"},403)
            n=int(self.headers.get("Content-Length",0))
            if not 0<n<=750000:raise ValueError("请求大小无效")
            p=json.loads(self.rfile.read(n))
            if self.path=="/refresh":INDEX=load_catalog();return self.out({"count":len(INDEX)})
            if self.path in ("/model-check","/model-install"):return self.out(model_service.begin(self.path=="/model-install"))
            s=INDEX[p["id"]]
            if self.path=="/segment":
                import semantic
                b=p.get("box",[])
                if not (len(b)==4 and all(type(v) in (int,float) and 0<=v<=1 for v in b) and min(b[2:])>0 and b[0]+b[2]<=1.00001 and b[1]+b[3]<=1.00001):raise ValueError("Invalid crop")
                return self.out(model_service.segment(s["path"],b))
            if self.path=="/ai":
                report=ai_report(s,str(p["model"])[:120],str(p["prompt"])[:6000],p.get("lang","zh"));INDEX=load_catalog();return self.out(report)
            if self.path=="/generate":return self.out(generate(s,p))
            self.send_error(404)
        except Exception as e:self.out({"error":str(e)},400)

def start(port=0):
    global INDEX
    INDEX=load_catalog()
    server=ThreadingHTTPServer(("127.0.0.1",port),Handler)
    Thread(target=server.serve_forever,daemon=True).start()
    return server
if __name__=="__main__":
    import sys
    server=start(int(sys.argv[1]) if len(sys.argv)>1 else 0)
    print(f"http://127.0.0.1:{server.server_port}/  {len(INDEX)} screenshots",flush=True)
    try:Event().wait()
    except KeyboardInterrupt:server.shutdown()
