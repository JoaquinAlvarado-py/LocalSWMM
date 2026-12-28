"""Rebuild the pinned browser engine in build/wasm, leaving public/ untouched by default."""
import argparse
import datetime
import io
import json
from pathlib import Path
import shutil
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
REPO = 'https://github.com/HydroCouple/openswmm.engine.git'
SHA = 'ec79ccb5810ed2ae315f88b6574b4aa05309c209'
BRANCH = 'swmm6_rel'
CHECKOUT = ROOT / '.tools/hydro-engine'
BUILD = ROOT / 'build/wasm'
SRC = BUILD / ('source-' + SHA[:12])


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def prepare():
    if not (CHECKOUT / '.git').is_dir():
        run('git','clone','--depth','1',REPO,CHECKOUT)
    if subprocess.call(['git','-C',CHECKOUT,'cat-file','-e',SHA]):
        run('git','-C',CHECKOUT,'fetch','--depth','1','origin',SHA)
    # Build from pristine tracked files, never modify the upstream checkout.
    archive = subprocess.check_output(['git','-C',CHECKOUT,'archive',SHA,'include','src','cmake','CMakeLists.txt','LICENSE','NOTICE','README.md'])
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        for member in tar:
            if not member.isfile():
                continue
            path = SRC / member.name
            data = tar.extractfile(member).read()
            if not path.exists() or path.read_bytes() != data:
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=4)
    parser.add_argument('--install',action='store_true',help='Copy the build to public/')
    args = parser.parse_args()
    prepare()
    source_date = subprocess.check_output(['git','-C',CHECKOUT,'show','-s','--format=%cs',SHA],text=True).strip()
    run('emcmake','cmake','-S','cmake/wasm','-B',BUILD,'-G','Ninja',
        '-DCMAKE_BUILD_TYPE=Release','-DENGINE_ROOT='+SRC.as_posix(),'-DENGINE_DATE='+source_date,'-DENGINE_BRANCH='+BRANCH,'-DENGINE_SHA='+SHA)
    run('cmake','--build',BUILD,'--parallel',str(args.jobs),'--','-k','0')
    version = (BUILD/'engine-version.txt').read_text().strip()
    print('OpenSWMM', version, SHA)
    if args.install:
        info = dict(engineRepository=REPO,engineCommit=SHA,engineBranch=BRANCH,
                    engineDescribe=version+'+'+SHA[:8],
                    emscripten=subprocess.check_output(['emcc','--version'],text=True).splitlines()[0],
                    builtAtUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
                    surfaceOutput='bulk C API, no HDF5',threads=4)
        (ROOT/'public/openswmm-LICENSE.txt').write_bytes((SRC/'LICENSE').read_bytes())
        (ROOT/'public/openswmm-NOTICE.txt').write_bytes((SRC/'NOTICE').read_bytes())
        for file in ('swmm6wasm.wasm','swmm6wasm.js'):
            shutil.copy2(BUILD/file,ROOT/'public'/file)
        (ROOT/'public/swmm6wasm.version.json').write_text(json.dumps(info,indent=2)+'\n',encoding='utf8')
