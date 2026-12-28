# Motor 1D y 2D de LocalSWMM

## Estado de la compilación

El motor usa [HydroCouple ec79ccb5](https://github.com/HydroCouple/openswmm.engine/tree/ec79ccb5810ed2ae315f88b6574b4aa05309c209) de la rama `swmm6_rel`, del 28 de diciembre de 2026. El CMake de HydroCouple identifica esta versión como **6.0.0-alpha.4**. Es una compilación experimental con adaptaciones de LocalSWMM. Para verificar la procedencia usa [el manifiesto](public/swmm6wasm.version.json) y [el script de compilación](scripts/build-engine.py). El submódulo histórico apunta a otro código y queda fuera de esta receta.

- Emscripten 7.0.5, C++20, OpenMP y pthreads. El grupo inicial es de cuatro workers. El número de hilos que usa el motor depende del modelo y del entorno. El servidor debe permitir [memoria compartida y aislamiento de origen](https://emscripten.org/docs/porting/pthreads.html).
- El cálculo ocurre en un worker dedicado. Al terminar o cancelar se libera ese worker con sus hilos. La interfaz recibe copias transferibles de la malla y los resultados. La descarga de la aplicación y las consultas cartográficas pueden usar la red.
- **Malla 2D** incorpora la superficie al modelo activo y **Run** ejecuta el proyecto. **Visor 2D** abre casos independientes. [Guía de uso](docs/es/how-to/09-superficie-2d.md).
- La extracción se hace con la API C antes de cerrar el enrutador de superficie. El visor ofrece profundidad máxima, profundidad final y velocidad máxima. El CSV contiene coordenadas medias de vértices y valores por celda. El RPT incluye los balances del motor. El OUT conserva la salida convencional. La salida HDF5 y los complementos dinámicos quedan fuera de esta compilación.
- El proceso verifica estados del motor, avance del tiempo y cantidad de triángulos. El panel comprueba opciones incompatibles e índices fuera de rango. Estos controles dejan pendiente la revisión hidráulica y topológica del proyecto.

## Comparación con el WASM de HydroCouple

La [documentación de HydroCouple](https://www.hydrocouple.org/docs.html#openswmm) distingue el motor, sus interfaces y la aplicación. El proyecto [openswmm.engine.wasm](https://github.com/HydroCouple/openswmm.engine.wasm/tree/988fb6a3dbbf2e16a4f394d544aa3ed3692026c5) también utiliza Emscripten. Su [submódulo de motor](https://github.com/HydroCouple/openswmm.engine/tree/fdef8d329e0d43ce1d1a3e0dc17180d5dd08b5be) corresponde a la línea `swmm6_rel` alpha.4. LocalSWMM se compila desde una revisión posterior de esa misma rama. La fecha del commit y el número de versión no bastan para ordenar su rendimiento.

| Aspecto | LocalSWMM en esta revisión | WASM oficial consultado |
|---|---|---|
| Interfaz | API C y worker de la aplicación | Interfaz TypeScript, acceso de bajo nivel y API Surface2D |
| Superficie | Triángulos y cuadriláteros, lluvia e intercambio por vértice o celda | Triángulos, cuadriláteros, edición programática y más operaciones en tiempo de ejecución |
| CPU | WASM con pthreads y OpenMP | La configuración publicada emplea CPU y ofrece compilación con hilos como opción |
| GPU | Visor WebGPU con alternativa Canvas | La compilación opcional con hilos y WebGPU ofrece marcha 2D en f32, con retorno a CPU según el modelo y la disponibilidad |
| Archivos | INP, 2DM, DAT, OUT, RPT y extracción por API a CSV | Incluye opciones HDF5 y GeoPackage |

Fuentes directas en la [guía de superficie](https://www.hydrocouple.org/openswmm.engine.wasm/guide/surface-2d.html) y la [configuración de compilación oficial](https://github.com/HydroCouple/openswmm.engine.wasm/blob/988fb6a3dbbf2e16a4f394d544aa3ed3692026c5/docs/development/building.md). Para evaluar la marcha en GPU conviene comparar primero esa implementación oficial con las mismas entradas y la misma ventana. El motor local ya resuelve los dos dominios en una única instancia. La evaluación de rendimiento entre ambos binarios queda pendiente.

## Recuperación del editor

Los cambios históricos `89f4d7e` y `c76211e` de LocalSWMM quitaron módulos de generación y conexiones con el editor. Se recuperaron desde `8550e57` componentes de Triangle, proyección, terreno y restricciones. La adaptación integra el modelo indexado en Net, el lector y escritor INP, el worker compartido, el mapa y el guardado. La simulación 1D se puede ejecutar por separado conservando la malla.

En la prueba del editor con alpha.3 en Pedro Lagos se generaron 1.213 vértices y 2.304 triángulos. Con interpolación desde los nodos, 2 m de separación mínima y descargas excluidas se establecieron 48 de 50 vínculos posibles. S1 es la descarga y J43 quedó sin vínculo automático. En el pulso de referencia sin lluvia directa se observó intercambio cero. El caso de Bellinge sí mostró intercambio bidireccional. Sus 1.020 filas de vértices se conservaron y se identificaron 1.008 índices distintos. En vértices rige el último nodo por índice y en triángulos se conserva cada vínculo, de acuerdo con el [lector de acoplamientos](https://github.com/HydroCouple/openswmm.engine/blob/ec79ccb5810ed2ae315f88b6574b4aa05309c209/src/engine/2d/input/SectionHandlers2D.cpp).

### Cambios respecto de la revisión original

El script extrae una copia del código fijado y usa el objetivo CMake de HydroCouple. La rama ya avanza mallas sin nodos 1D y reactiva las celdas mojadas durante el arranque en seco. Los ensayos de pendiente verifican tanto el volumen como la redistribución del agua.

- El compilador incluye la cabecera `<new>` en `openswmm_output_impl.cpp` para disponer de `std::nothrow`.
- Antes de leer el estado final, [el adaptador de superficie](cmake/wasm/surface.cpp) llama a `flushPendingBatch` del motor. Así se incluye el intervalo pendiente aunque el reloj termine entre dos informes.
- El worker comprueba que el commit integrado en el binario coincide con el esperado. El [procedimiento de compilación](docs/es/how-to/03-compilar-desde-fuente.md) permite probar el motor antes de instalarlo.

## Qué se comprobó

| Ensayo | Resultado observado |
|---|---|
| Catastro de Chile | 1.050 componentes abrieron e inicializaron. Se ejecutaron tres escenarios completos de referencia, con puntas de 57,81, 18,28 y 213,40 L/s. |
| 8 triángulos, lluvia sin red | 144 m³ almacenados en 400 m². Hay movimiento sobre la pendiente. |
| 768 triángulos, lluvia sin red | 1.152 m³ almacenados, máximo de 0,13216 m y velocidad máxima de 0,10886 m/s. |
| 5.000 triángulos, cuenca cerrada | 180.000 m³ almacenados. |
| Último intervalo incompleto | 142,64 m³ de lluvia contabilizados. |
| Red DYNWAVE y 8 triángulos | El aporte de S1 transfirió 942,746 m³ a la superficie. |
| Red FV y 8 triángulos | S1 transfirió 969,896 m³ a la malla. En un ensayo independiente con lluvia y sin aporte externo, la red captó 157,947 m³. |
| Dos nodos en un triángulo | Ingresaron 1.057,244 m³ por sobrecarga y la red captó 623,095 m³. La malla retuvo 434,149 m³. |
| Bellinge original de HydroCouple, 27.628 celdas | En seis horas simuladas en WASM se registraron 22.313.705,42 m³ de lluvia y 16.757.795,85 m³ finales. El archivo aplica un factor 30 a ambas estaciones. |
| Bellinge, 34.709 triángulos | Se ejecutó la ventana de 04:33 a 04:43 del 29 de junio de 2012. Entraron 19.401,108 m³ de lluvia, la red captó 206,748 m³, ingresaron 0,889 m³ por descargas, salieron 1,058 m³ por ellas y quedaron 19.194,190 m³ en superficie. |

Estos valores corresponden a una compilación experimental en CPU. La ventana de Bellinge dura diez minutos y no representa toda la tormenta. Las pruebas verifican ejecución y balances. El uso en diseño requiere validar el modelo y sus parámetros. Falta una comparación de rendimiento en condiciones iguales con el visor de HydroCouple.

**Cambios frente a alpha.3**

El error de continuidad 1D del ensayo de Pedro Lagos pasó de −0,835 % a −0,237 %. El ejemplo sintético con FV antes entregaba cero a la superficie. La nueva prueba exige intercambio positivo tanto en ese caso como en el ensayo inverso con lluvia. Las profundidades y los volúmenes en Bellinge también cambiaron. Al migrar un proyecto, revisa la lluvia efectiva y compara ambos balances antes de interpretar las diferencias.

Ejecuta estas pruebas desde la raíz del proyecto. Para los dos ensayos con archivos externos guarda los tres [archivos originales](docs/es/how-to/09-superficie-2d.md) en `.tools/bell`. Agrega `--full` a la prueba `--original` para simular seis horas en lugar de tres minutos.

```sh
npm run test:chile
npm run test:mesh
node scripts/test-project-files.mjs .tools/bell
node scripts/test-surface.mjs --original .tools/bell
npm run test:surface
node scripts/test-surface.mjs --bellinge
npm run test:3d
```

## Qué conviene acelerar

El [solver 2D de esta revisión](https://github.com/HydroCouple/openswmm.engine/blob/ec79ccb5810ed2ae315f88b6574b4aa05309c209/src/engine/2d/solver/ExplicitInertialSolver.cpp) usa volúmenes finitos. La [configuración de HydroCouple](https://github.com/HydroCouple/openswmm.engine/blob/ec79ccb5810ed2ae315f88b6574b4aa05309c209/src/engine/2d/data/SolverOptions2D.hpp) selecciona por defecto las ecuaciones completas de aguas someras (`FULL_SWE`). El panel de hidráulica también ofrece `LOCAL_INERTIAL` y `DIFFUSIVE_WAVE`. La malla triangular por sí sola no determina el método numérico. Un problema que requiera elementos finitos (FEM) necesita su propia formulación, ensamblaje y resolución del sistema resultante.

| Alternativa | Aplicación y decisión |
|---|---|
| WASM con workers y OpenMP | Base instalada. Conserva los cálculos del motor en doble precisión. Primero medir 1, 2 y 4 hilos con el mismo evento y la misma malla. Comparar carga, tiempo de cálculo y extracción por separado. |
| SIMD de WebAssembly | Próxima variante de CPU a evaluar. El código actual usa la ruta escalar. Ensayar vectorización en cálculos por celda sin cambiar el orden de reducciones críticas. Medir dónde aparece una mejora antes de distribuir otro binario. |
| WebGPU para dibujar | Implementado en [surface.js](public/surface.js). El visor convierte las coordenadas locales a escala de pantalla antes de pasarlas a precisión simple. Si falla el adaptador, el dispositivo o la canalización gráfica, se utiliza Canvas. [Disponibilidad y contexto seguro](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API). |
| WebGPU para calcular | Experimento futuro. Mantener topología, profundidades y flujos residentes en GPU. Calcular una vez el flujo por arista y luego reunir contribuciones por celda para evitar carreras de escritura. Intercambiar con la CPU solo los nodos acoplados y los resúmenes necesarios. Evaluar el coste de sincronizar el paso de tiempo. [WGSL](https://www.w3.org/TR/WGSL/) y [WebGPU en Emscripten](https://emscripten.org/docs/porting/multimedia_and_graphics/WebGPU-support.html). |
| Solver nativo | Para estudios grandes, comparar con la [fábrica de solvers de HydroCouple](https://github.com/HydroCouple/openswmm.engine/blob/ec79ccb5810ed2ae315f88b6574b4aa05309c209/src/engine/2d/solver/SurfaceSolverFactory.cpp) y su complemento Kokkos para CUDA, HIP o SYCL. Requiere ejecución nativa y un flujo de datos separado. |
| FEM si se requiere | Definir primero la ecuación, el dominio y las condiciones de borde. Crear un módulo independiente con una referencia de doble precisión y matrices dispersas. Evaluar productos matriz-vector y un solver iterativo en GPU según las propiedades de la matriz. |

El repositorio tenía detección de WebGPU y pruebas históricas que apuntaban a un worker de cálculo ausente. El visor actual sí dibuja con WebGPU. El cálculo hidráulico continúa en WASM. La precisión habitual de WGSL es f32 y la conversión desde f64 requiere validación especialmente cerca de frentes secos y en coordenadas con valores grandes.

### Próxima prueba recomendada

Usar la misma tormenta, topografía, malla, opciones, frecuencia de informe y equipo en todas las variantes. Registrar una ejecución en frío y al menos cinco en caliente. Comparar mediana de tiempo, memoria, número de celdas mojadas, máximo de profundidad, tiempo al pico, caudales, volumen acumulado por conexión y errores de continuidad 1D y 2D. Incluir una cuenca seca, otra inundada, un frente de mojado, descarga sumergida y lluvia con variación espacial. La referencia de contraste debe incluir un ejecutable nativo independiente. Las pruebas actuales son de regresión y conservación, sin validación de diseño para una ciudad chilena.
