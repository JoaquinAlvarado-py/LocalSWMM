# Compilar OpenSWMM para 1D y 2D

Para ejecutar la aplicación basta con [iniciar el servidor](01-ejecutar-localmente). Recompila solo cuando necesites cambiar el motor. La aplicación incluye el JS y el WASM ya compilados.

## Entorno de referencia

Desde la raíz del repositorio, usa Git, Python 3.10 o posterior, CMake 3.21 o posterior, Ninja y Node.js 22 o posterior. En Windows utiliza PowerShell. Omite la instalación del SDK si ya está en la versión indicada y activa su entorno en cada consola nueva.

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

Detente ante cualquier error de compilación o prueba. `SWMM_BUILD` permite probar los binarios de `build/wasm/` antes de reemplazar los de `public/`. En Linux o macOS activa el entorno con `source .tools/emsdk/emsdk_env.sh`, usa `export SWMM_BUILD=1`, `npm` y luego `unset SWMM_BUILD`.

## Origen y adaptaciones

`scripts/build-engine.py` obtiene la [revisión fijada de HydroCouple](https://github.com/HydroCouple/openswmm.engine/tree/ec79ccb5810ed2ae315f88b6574b4aa05309c209) en `.tools/hydro-engine`. Extrae los archivos de Git en `build/wasm/source-ec79ccb5810e`. El submódulo histórico y vcpkg quedan fuera de esta receta.

La configuración usa el objetivo `openswmm_engine` de HydroCouple. El motor ya admite el avance sin nodos y la reactivación de celdas por lluvia. LocalSWMM añade la cabecera C++ `<new>` en la unidad de salida y llama a `flushPendingBatch` antes de leer los resultados 2D. HDF5, GeoPackage y los complementos GPU nativos quedan desactivados. CMake compila el motor con OpenMP y un grupo inicial de cuatro workers. Comprueba los encabezados de aislamiento de origen en el servidor.

Al actualizar la revisión, revisa las exportaciones de CMake, el SHA completo en `simWorker.js` y los identificadores de caché en ese archivo, `index.html`, `app.js` y `surface.js`. Para distribuir el motor conserva juntos `swmm6wasm.js`, `swmm6wasm.wasm`, `swmm6wasm.version.json`, `openswmm-LICENSE.txt` y `openswmm-NOTICE.txt`. Comprueba ambos [ejemplos 2D](09-superficie-2d) y una red 1D en el navegador antes de publicar.
