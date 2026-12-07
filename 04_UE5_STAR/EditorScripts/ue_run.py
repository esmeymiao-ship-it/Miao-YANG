# runner: executes Saved/strata_cmd.py, writes stdout to Saved/strata_out.txt
import unreal, os, traceback, io, contextlib
d = unreal.Paths.project_saved_dir()
src = open(os.path.join(d, "strata_cmd.py"), encoding="utf-8").read()
buf = io.StringIO(); g = {"unreal": unreal, "__name__": "strata_cmd"}
try:
    with contextlib.redirect_stdout(buf): exec(compile(src, "strata_cmd.py", "exec"), g)
except Exception: buf.write(traceback.format_exc())
open(os.path.join(d, "strata_out.txt"), "w", encoding="utf-8").write(buf.getvalue())
