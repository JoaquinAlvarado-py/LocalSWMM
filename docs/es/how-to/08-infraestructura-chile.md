# Simular una zona de Chile

Abre **Chile** sobre el mapa o entra en **Map Settings → Infraestructura Chile**. Puedes explorar el catastro y exportar redes sin reemplazar tu proyecto. Guarda el trabajo que necesites conservar antes de crear otro modelo. Si ya hay una red, la aplicación pide confirmación. **Deshacer** recupera el modelo anterior durante la sesión, pero sus resultados deben volver a calcularse.

## Prueba en Río Bueno

1. Elige **Probar Pedro Lagos**. La aplicación selecciona 49 conductos existentes del sistema AL14SA000183. El rectángulo delimita el ejemplo, sin representar una cuenca real.
2. Revisa **Parámetros y descarga**. Hay 40 cotas de terreno asociadas a cámaras por proximidad. Para otros nueve nodos se supone 1 m de recubrimiento sobre la clave más alta. Se supone una descarga S1 con nivel fijo 0,40 m sobre su radier.
3. Mantén el pulso triangular de 15 L/s en cada una de las cinco cabeceras. Acepta los supuestos y pulsa **Crear y ejecutar**.
4. En **Comparar alternativas**, el informe del piloto da 57,81 L/s de punta en S1 y −0,237 % de error de continuidad hidráulica con el motor incluido. El valor máximo de un conducto puede diferir del de la descarga. El ejemplo prueba la transferencia de caudal. Los aportes son sintéticos y la red carece de calibración.

## Elegir otra zona

1. Activa **Colectores existentes**, **Colectores proyectados** o **Sin información de estado**. Acércate al menos a zoom 11. Los trazos finos corresponden al catastro complementario SIALL_SC.
2. Activa **Subáreas tributarias · SIALL** para ver los polígonos locales en magenta desde zoom 14. Las cámaras, sumideros, descargas, áreas tributarias mayores, puntos de inundación y zonas de planes maestros son referencias en línea. Al activarlas se consulta al MOP con la extensión visible. Para los puntos de infraestructura acércate a zoom 15. Si el servicio tarda o falla, la última imagen permanece sobre su ubicación original. La ausencia de símbolos puede deberse a límites de escala o cobertura.
3. Elige **Dibujar polígono**. Haz clic en los vértices, termina con **Cerrar zona**, doble clic o Enter. Usa Retroceso para deshacer un punto o Esc para cancelar.
4. Elige una **Red conectada**. El selector encuentra los tramos que cruzan o están dentro del área y conserva su componente completa aguas arriba y abajo. Las cabeceras externas son posibles aportes que requieren evaluación. **Ver red** ajusta el encuadre. **Exportar GeoJSON** descarga la componente completa con sus atributos.
5. Las redes marcadas **Revisar** muestran los datos pendientes. Las marcadas **Preliminar** permiten crear un modelo. Comprueba trazados, secciones, pendientes adversas, cotas, condiciones de borde y vigencia de las obras. La salida magenta se deduce de la conectividad, sin comprobar que sea una descarga real. Un tramo cortado en el catastro también puede parecer una salida.
6. Revisa el recubrimiento, el coeficiente de Manning para datos faltantes y el tipo de descarga. En **Nivel fijo** el tirante se mide desde el radier de S1. Al crear el modelo se ocultan los colectores de referencia. Puedes reactivarlos en **Capas de referencia**.

## Crear subcuencas desde SIALL

En una red preliminar, elige **Aporte al modelo → Lluvia · Subcuencas SIALL**. La aplicación busca los polígonos que intersectan la zona incluso si la capa de referencia está apagada. La selección usa el polígono completo. No se recorta la superficie aportante al borde de la vista o de la zona.

1. Revisa en azul las subáreas incluidas y en gris las excluidas. Haz clic en un polígono o usa **Anterior** y **Siguiente**. La selección se resalta en naranjo y el receptor en azul.
2. En **Asignación de esta subárea** elige un nodo o **Excluir del modelo**. **Usar sugeridas** restablece las propuestas y descarta las asignaciones manuales de esta selección. **Quitar todas** permite comenzar con una selección vacía.
3. Verifica pendientes e impermeabilidad en **Parámetros hidrológicos**. Puedes sustituir cada atributo del catastro por un valor común. Cuando falta un dato se aplica el valor de respaldo mostrado.
4. Indica el período de retorno y la P60 local. Revisa los supuestos y elige **Crear modelo** para ajustar las subcuencas antes de simular, o **Crear y ejecutar**. Cada subcuenca aparece en el editor y se exporta a INP con un identificador `SA` seguido del `OBJECTID` de la DOH. El proyecto JSON también conserva el identificador original y las asignaciones iniciales.

La [capa 12 de SIALL](https://rest-sit.mop.gob.cl/arcgis/rest/services/DOH/SIALL/MapServer/12) informa el área tributaria mayor, sin identificar la cámara receptora. LocalSWMM propone una conexión únicamente si el centroide está dentro de la zona, la fuente del estudio coincide con la red y existe un solo nodo de unión de esa red dentro del polígono o a 5 m o menos del borde. La distancia es un criterio de preselección del programa. **No demuestra conectividad hidráulica**. Comprueba sumideros, pendientes, redes cercanas, traslapes y superficies que quedan fuera. Los polígonos inválidos, con huecos o con varias partes se omiten y se informa su cantidad.

La superficie se convierte de km² a ha. Si falta o difiere más de un 10 % de la superficie calculada para la geometría, se utiliza la geométrica. El ancho inicial es la raíz del área en m². La pendiente se interpreta en grados según la ficha del MOP y se transforma en porcentaje mediante `100 × tan(ángulo)`. Se descartan pendientes fuera del intervalo de 0 a 90 grados, incluidos ambos extremos. Se usa `N_IMPERME` como porcentaje impermeable entre 0 y 100. El valor −99 indica ausencia de información. Verifica especialmente los valores altos y las unidades contra el plan maestro original.

En el ejemplo Pedro Lagos se detectan 148 polígonos. La propuesta inicial incluye 20 y suma 6,204 ha. Para repetir una prueba de funcionamiento con el motor incluido, usa un período de 10 años y una lluvia **ilustrativa** de 10,5 mm en 60 minutos con bloques alternados. El caudal punta de prueba en S1 es 213,4 L/s. Esta lluvia no se obtuvo de una curva IDF de Río Bueno y el resultado solo corresponde a las superficies incluidas.

## Lluvia de diseño

Para representar una sola subcuenca, dibuja su límite y elige **Lluvia · Polígono como subcuenca**. En cualquiera de los dos modos de lluvia ingresa el período de retorno y la **P60 en mm** obtenida para esa duración y período en un estudio local. El período se registra como dato del escenario. Cambiarlo por sí solo no calcula otra P60.

El procedimiento simplificado usa la relación de Bell `P(t)/P60 = 0,54 × t^0,25 − 0,50` para 5 a 55 minutos. Fija la precipitación acumulada en cero al inicio y en P60 al minuto 60. Ordena los doce incrementos de 5 minutos al inicio, al final o alternados en torno al centro. Consulta el [Manual de Drenaje Urbano de la DOH](https://doh.mop.gob.cl/manual-de-drenaje-urbano/) de 2013, apartados 4.3.1.3 y 4.3.1.4, y verifica el método, la duración crítica y el tiempo de concentración del proyecto.

Revisa el nodo receptor, el ancho, la pendiente y la impermeabilidad de cada subcuenca. La lluvia reemplaza al pulso de prueba. **No se incluyen aportes de otras cuencas**. Completa los hidrogramas externos y la subdivisión hidrológica que requiera el proyecto.

Se consideran inicialmente infiltración de Horton de 50 a 5 mm/h, decaimiento de 4/h y secado de 7 días. Para las superficies impermeables y permeables se adoptan valores de Manning de 0,015 y 0,15 y almacenamiento superficial de 1,5 y 3 mm, respectivamente. Se supone que el 25 % del área impermeable carece de almacenamiento. Edita los parámetros del modelo antes de extraer conclusiones. La simulación dura 3 h con lluvia y 1 h con el pulso.

## Comparar alternativas

Ejecuta el caso base y pulsa **Fijar como referencia**. Modifica, por ejemplo, un diámetro y vuelve a pulsar **Run**. El panel compara la punta de caudal en S1, las pérdidas por inundación del balance hidráulico, el error de continuidad y el porcentaje de pasos sin convergencia. La diferencia es el valor actual menos el de referencia. Las pérdidas se leen del informe con su precisión original. Usa la misma lluvia y condiciones de borde para aislar el efecto de una obra.

La referencia se conserva en memoria para la misma red durante la sesión. Guarda el proyecto JSON para conservar los supuestos iniciales, la zona y los identificadores de las cámaras asociadas. **Export INP** permite examinar las entradas del motor.

## Cobertura y preparación de datos

La copia de trabajo del 27 de diciembre de 2026 reúne 42.212 registros de la Dirección de Obras Hidráulicas del MOP de Chile. La fecha corresponde a la consulta. Los estudios son de distintas épocas y pueden solaparse. La cobertura es parcial y los trazados proyectados no necesariamente se construyeron.

| Fuente | Existentes | Proyectados | Sin estado |
| --- | ---: | ---: | ---: |
| [SIALL, tramos](https://rest-sit.mop.gob.cl/arcgis/rest/services/DOH/SIALL/MapServer/6) | 20.515 | 7.584 | 0 |
| [SIALL_SC, tramos](https://rest-sit.mop.gob.cl/arcgis/rest/services/DOH/SIALL_SC/MapServer/3) | 6.696 | 6.425 | 992 |

La aplicación conserva separados los estados y catastros. Une extremos coincidentes en WGS84 redondeados a siete decimales. Los cruces sin extremo común no crean nodos. El sentido sigue el orden de las coordenadas. Los radieres de nodo son los mínimos de los extremos incidentes y los desfases preservan las cotas de cada tramo. Las dimensiones de sección pasan de mm a m.

Para generar un modelo se exige una salida única con un solo conducto entrante, sin ciclos ni geometrías múltiples, con longitudes, dimensiones, identificadores y cotas utilizables. Se interpretan las secciones circulares y los cajones o secciones rectangulares cerradas. Verifica en terreno si la sección es abierta. SIALL_SC queda como referencia. La asociación de terrenos a cámaras solo se incluyó para el piloto. Las demás redes requieren verificar las profundidades estimadas.

Para regenerar los sectores de colectores, ejecuta `python scripts/build-chile.py RUTA_AL_DIRECTORIO_CAPAS_SIALL` desde la raíz. Se requieren `Colectores-DOH-Chile.zip` con los GeoJSON en `01-nacional/` y `Pedro-Lagos/nodos.csv` con el cruce de cámaras.

La copia de la capa 12 incluye 21.647 polígonos en 73 archivos de carga local en `public/chile/basins/`. Para actualizarla usa `python scripts/build-basins.py RUTA_A_CACHE_NUEVA` con una carpeta vacía. Para reanudar una descarga interrumpida utiliza la misma carpeta. Ejecuta `npm run test:chile` para comprobar los conteos, la inicialización de las redes preliminares y las tres pruebas hidráulicas del piloto. Al actualizar el catastro revisa los conteos esperados y la asociación de cámaras.
