"""Rebuild the game cat from its painted mesh: python build.py [OUT_DIR]"""
import os,shutil,subprocess,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent; REPO=HERE.parents[4]; SRC=REPO/"assets/library/source/silver-tabby/game"
out=Path(sys.argv[1] if len(sys.argv)>1 else REPO/"tools/blender/out/silver-tabby/game").resolve(); out.mkdir(parents=True,exist_ok=True)
for f in SRC.iterdir():
    if f.suffix in (".npz",".npy",".png"): shutil.copy(f,out/f.name)
def run(script,*args): print("==",script,flush=True); subprocess.run([sys.executable,str(HERE/script),*map(str,args)],env={**os.environ,"CAT_WORK":str(out)},check=True)
run("reduce_mesh.py",4990); run("build_gaits.py"); run("build_sits.py"); run("write_glb.py",out/"plain.glb"); run("add_jaw.py",out/"plain.glb",out/"jaw.glb",14)
run("encode_glb.py",out/"jaw.glb",out/"cat.glb",out/"coat.png",75,.35,32); run("preview_page.py",out)
