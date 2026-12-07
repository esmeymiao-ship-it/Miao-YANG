"""Explicit installation into a private venv, with the same interpreter used for inference."""
import json, os, subprocess, sys, threading
from pathlib import Path

BASE=Path(__file__).resolve().parent
HOME=Path(os.environ.get("STRATA_MODEL_HOME",Path(os.environ.get("LOCALAPPDATA",Path.home()))/"STRATA"/"mask2former"))
VENV=HOME/"env"
PY=VENV/("Scripts/python.exe" if os.name=="nt" else "bin/python")
LOCK=threading.Lock()
STATE={"state":"unchecked","stage":"","detail":""}
def set_state(state,stage="",detail=""):
    with LOCK:STATE.update(state=state,stage=stage,detail=detail)
def status():
    with LOCK:return dict(STATE)
def invoke(args,seconds):
    HOME.mkdir(parents=True,exist_ok=True)
    with (HOME/"setup.log").open("a",encoding="utf8") as log:
        p=subprocess.run(args,stdout=log,stderr=subprocess.STDOUT,timeout=seconds,cwd=BASE,env={**os.environ,"PYTHONUTF8":"1"})
    if p.returncode:
        lines=(HOME/"setup.log").read_text(encoding="utf8",errors="replace").splitlines()
        interesting=[l for l in lines[-35:] if l.strip() and any(k in l.lower() for k in ("error","exception","unreachable","failed","no module","not a valid"))]
        raise RuntimeError((interesting or lines or ["Model setup failed"])[-1][-450:])
def interpreter():
    return str(PY) if PY.is_file() else sys.executable
def task(install):
    try:
        if install:
            set_state("working","environment")
            if not PY.is_file():invoke([sys.executable,"-m","venv",str(VENV)],240)
            set_state("working","packages")
            invoke([str(PY),"-m","pip","install","--disable-pip-version-check","--retries","1","--timeout","25","torch>=2.6","torchvision","transformers>=4.46,<5","timm","pillow","scipy"],2400)
            set_state("working","weights")
            invoke([str(PY),str(BASE/"model_worker.py"),"download"],1200)
        set_state("working","inference")
        invoke([interpreter(),str(BASE/"model_worker.py"),"probe"],300)
        set_state("ready","verified")
    except Exception as e:set_state("failed","install" if install else "probe",str(e))
def begin(install=False):
    with LOCK:
        if STATE["state"]=="working":return dict(STATE)
        STATE.update(state="working",stage="starting",detail="")
    threading.Thread(target=task,args=(install,),daemon=True).start()
    return status()
def segment(path,box):
    if status()["state"]=="working":raise ValueError("The model environment is still being checked.")
    cmd=[interpreter(),str(BASE/"model_worker.py"),"predict",str(path),json.dumps(box)]
    res=subprocess.run(cmd,capture_output=True,text=True,encoding="utf8",errors="replace",timeout=300)
    if res.returncode:
        msg=(res.stderr.strip().splitlines() or ["Model inference failed"])[-1][-450:]
        set_state("failed","inference",msg);raise ValueError(msg)
    result=json.loads(res.stdout)
    set_state("ready","verified")
    return result
