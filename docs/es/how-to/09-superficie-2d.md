# Superficies 2D y acoplamiento 1D–2D

La malla es parte del proyecto de LocalSWMM. **Malla 2D** abre los controles del modelo activo. **Run** simula con el mismo motor WASM la red, la superficie o las dos juntas. **Visor 2D** permite revisar los ejemplos o correr un INP aislado sin cambiar la red abierta.

## Abrir el Bellinge original de HydroCouple

1. Guarda juntos los tres archivos del [ejemplo oficial](https://www.hydrocouple.org/openswmm/examples/bellinge/example.json) sin cambiar los nombres. Descarga el [INP](https://www.hydrocouple.org/openswmm/examples/bellinge/BellingeSWMM_v021_nopervious.inp), la [malla 2DM](https://www.hydrocouple.org/openswmm/examples/bellinge/BellingeSWMM_v021_nopervious.2dm) y la [lluvia DAT](https://www.hydrocouple.org/openswmm/examples/bellinge/rg_bellinge_2012-06-28_30.dat).
2. En **Load / Import → Proyecto acoplado**, selecciona los tres archivos a la vez con Ctrl o Cmd. Para hacer una prueba sin modificar el editor usa **Visor 2D → Abrir proyecto**.
3. Comprueba que el proyecto tenga 27.628 celdas y 1.020 acoplamientos. Conserva la proyección EPSG:25832. La malla incluye 27.608 triángulos, 20 cuadriláteros y 66 condiciones de borde. **Generar malla** reemplazaría la geometría original.
4. Mantén **Simular 2D** activo y pulsa **Run**. La simulación original va de 03:00 a 09:00 del 29 de junio de 2012. El INP multiplica por 30 los registros de ambos pluviómetros. Revisa este factor antes de interpretar las profundidades.
5. Abre **Resultados 2D** para consultar el balance o descargar el CSV. En el navegador se omite la escritura HDF5. El motor calcula sobre los cuadriláteros originales y el visor los divide solo para dibujarlos.

También puedes importar una malla OpenSWMM sobre una red existente con **Malla OpenSWMM**. Los nodos referenciados deben existir. Para elegir un modelo de elevación al generar una malla nueva usa **Terreno GeoTIFF**.

## Generar una superficie desde la red

1. Abre tu INP o prepara una [zona de Chile](08-infraestructura-chile). Para la primera prueba puedes usar Pedro Lagos. Guarda una referencia 1D antes de generar la malla.
2. Selecciona **Malla 2D → Terreno y red**. Usa un proyecto SI para generar. Puedes elegir un GeoTIFF de elevaciones, el terreno cargado en el mapa o una interpolación usando cotas de nodos. Verifica sistema de referencia, unidades verticales y datum. Las cotas de tapa se estiman sumando radier y profundidad máxima. Una interpolación sirve para ensayar el flujo de trabajo, pero no reproduce soleras, calles, muros ni depresiones reales.
3. Elige un polígono de borde o usa el dominio automático. Revisa el tamaño antes de usar un GeoTIFF completo. Las capas de restricción permiten incorporar geometrías importadas. Las subcuencas y el terreno cumplen funciones distintas.
4. En **Malla**, ajusta el área máxima, ángulo mínimo y separación entre puntos. En **Terreno y red** decide si quieres introducir nodos como vértices y crear vínculos hidráulicos. Puedes excluir las descargas, que inicialmente quedan fuera del acoplamiento automático. Una descarga conectada puede aportar caudal directamente a la superficie.
5. En **Hidráulica 2D** elige la rugosidad inicial y los parámetros del solver. Pulsa **Generar malla**. Revisa en el registro cuántos nodos quedaron vinculados. Puntos cercanos pueden compartir posición y requerir revisión. La regeneración reemplaza las conexiones y los bordes del modelo anterior.
6. En el mapa, mueve el cursor sobre una celda para ver el índice del triángulo y los tres índices de vértice. Al abrir **Acoplamiento**, puedes editar o quitar vínculos, proponer vértices libres dentro de una distancia máxima o conectar manualmente un nodo a un triángulo o vértice. Usa índices desde cero. Pulsa **Aplicar cambios** para conservar los ajustes sin regenerar la geometría.

## Parámetros que afectan los resultados

| Control | Qué revisar |
|---|---|
| `COUPLING_CD`, `COUPLING_AREA` | Coeficiente de descarga y política de área de intercambio. Para una conexión específica puedes indicar Cd y área en m². Los campos vacíos dejan la decisión al motor. |
| `COUPLING_SYNC` | Intervalo de sincronización en segundos. Comprueba sensibilidad del intercambio al intervalo y al paso hidráulico 1D. |
| `MOMENTUM_EQUATION` | HydroCouple alpha.4 usa aguas someras completas (`FULL_SWE`) por defecto. También admite la aproximación inercial local (`LOCAL_INERTIAL`) y la onda difusiva (`DIFFUSIVE_WAVE`). Al comparar con alpha.3, fija la formulación y el CFL en ambos casos. |
| `MAX_TIMESTEP`, `CFL_NUMBER`, `LTS_TIERS` | Paso máximo, límite de Courant y niveles temporales del método explícito. |
| `DRY_DEPTH`, `H_MOVE`, `ADVECTION` | Umbral seco, activación del movimiento y advección. |
| `RAINFALL_MODE` | NONE desactiva lluvia directa sobre la malla. SYSTEM usa lluvia uniforme del sistema. NATURAL_NEIGHBOUR utiliza la ubicación de pluviómetros. Evita contabilizar dos veces la misma tormenta sobre subcuencas y superficie. |
| **Bordes** | Edita las filas de `[2D_BOUNDARY_CONDITIONS]` y `[2D_EDGE_CONVEYANCE]`. Comprueba aristas exteriores y referencias a series o curvas. |
| **Simular 2D** | Desmarca para comparar solo la red. La malla y sus opciones permanecen en el proyecto y en la exportación INP. Ocultar la capa únicamente cambia la vista. |

El editor conserva las filas importadas de `[2D_VERTEX_NODE_MAP]` y `[2D_TRIANGLE_NODE_MAP]`. Cada triángulo admite varios nodos. Cada fila de acoplamiento por triángulo cuenta por separado. Si repites un vértice, prevalece el último nodo asignado. Para especificar un área con el Cd global, deja vacío el Cd en el editor o escribe `*` en esa columna del INP. Revisa las filas marcadas como sustituidas antes de decidir si hay que refinar la malla. El mapa marca las posiciones acopladas en naranja.

## Ejecutar y revisar

Pulsa **Run**. El selector del mapa ofrece malla, cotas, profundidad final, profundidad máxima y velocidad máxima. Los máximos de cada celda pueden corresponder a instantes distintos. El control temporal 1D no anima estos máximos. Abre **Resultados 2D** para consultar los volúmenes en ambos sentidos y descargar el CSV de celdas, RPT, OUT e INP.

Revisa el informe RPT completo. Una superficie con cero intercambio puede indicar que nunca hubo desborde. También puede revelar cotas incorrectas, una conexión mal asignada o una pérdida registrada como inundación en 1D. En particular, verifica por separado el intercambio al cambiar entre DYNWAVE y FV. Una continuidad 2D cercana a cero por sí sola no valida el modelo.

**Save** guarda el proyecto con su malla. **Export INP** incluye las secciones 2D. En **Hidráulica 2D** también puedes descargar la malla como archivo de texto OpenSWMM `.2dm`. El proyecto guardado incluye los datos de lluvia. Si exportas un INP con pluviómetros de archivo, conserva también el DAT para volver a importarlo. Si se indica una posición ilustrativa, falta un origen geográfico conocido. No uses esa superposición para situar obras. Los INP generados localmente conservan `;; 2D_ORIGIN longitud latitud`.

## Ensayos de referencia

- **Visor 2D → Ejemplo de lluvia → Simular** utiliza 768 triángulos, sin red. La lluvia uniforme de 60 mm/h durante media hora sobre 38.400 m² entrega 1.152 m³. En este ejemplo cerrado el volumen final debe coincidir con el aporte.
- **Visor 2D → Ejemplo acoplado → Simular** utiliza S1, un conducto y una descarga. El aporte a S1 es de 0,5 m³/s durante una hora. La conexión al triángulo 0 transfiere agua a la malla. Descarga el INP y usa **Load / Import** para editarlo en el proyecto.

Esta función sigue en fase experimental. Consulta la [receta de compilación](03-compilar-desde-fuente) para reproducir las pruebas.
