# Build the browser engine

The application ships with a compiled engine. To rebuild it, start in the repository root with Git, Python 3.10+, CMake 3.21+, Ninja and Node.js 22+. These commands target PowerShell on Windows. Skip the SDK installation if already present.

```powershell
git clone https://github.com/emscripten-core/emsdk.git .tools/emsdk
python .tools/emsdk/emsdk.py install 7.0.5
python .tools/emsdk/emsdk.py activate 7.0.5
. .\.tools\emsdk\emsdk_env.ps1
python scripts/build-engine.py --jobs 6
$env:SWMM_BUILD = '1'
npm.cmd run test:surface
node scripts/test-surface.mjs --bellinge
npm.cmd run test:chile
Remove-Item Env:SWMM_BUILD
python scripts/build-engine.py --install
python server.py
```

Stop on any error before installation. On Linux or macOS, use `source .tools/emsdk/emsdk_env.sh`, `export SWMM_BUILD=1`, `npm` and `unset SWMM_BUILD`.

The build script stages a clean archive of the [pinned upstream source](https://github.com/HydroCouple/openswmm.engine/tree/ec79ccb5810ed2ae315f88b6574b4aa05309c209) under `build/wasm/source-ec79ccb5810e`. It builds HydroCouple’s own `openswmm_engine` target with a missing C++ header supplied to the output translation unit. LocalSWMM calls the router’s `flushPendingBatch` before the final read. The browser build reads bulk results through the C API and excludes native dynamic plugins and HDF5. The legacy submodule is unused.

After testing, `--install` copies the JS, WASM, version manifest, license and NOTICE into `public/`. Keep these files together and update the worker commit check and cache version when changing the engine. Run the application on localhost or HTTPS with cross-origin isolation for pthreads. Test both **Visor 2D** samples and an editor model before release.
