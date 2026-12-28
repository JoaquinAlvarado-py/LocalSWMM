# Publicar swmm.cl, la documentación y LocalSWMM

## Qué va en cada dirección

| Dirección | Proyecto Pages sugerido | Construcción desde la raíz del repositorio | Carpeta publicada |
|---|---|---|---|
| `swmm.cl` | `swmm-portal` | Sitio estático, sin framework. Si Pages solicita un comando, usa `exit 0` | `portal` |
| `docs.swmm.cl` | `swmm-docs` | `npm run docs:standalone` con `SWMM_DOCS_BASE=/` | `docs/.vitepress/dist` |
| `local.swmm.cl` | Conservar el proyecto actual | GitHub Actions, archivo `.github/workflows/cloudflare.yml` | `public` |

Conviene separar los tres despliegues. El visor necesita aislamiento de origen para los hilos de WebAssembly. La portada y las guías se pueden publicar y revertir por separado. Los nombres de los proyectos nuevos son sugerencias. El nombre real de la aplicación depende de `CLOUDFLARE_PROJECT_NAME`.

La portada ya está escrita en [portal/index.html](portal/index.html). Contiene una presentación del proyecto, los accesos a la aplicación y a las guías en español, un esquema de drenaje, el alcance de las capas chilenas y enlaces a GitHub. Su dibujo es ilustrativo. Los vínculos a producción comenzarán a funcionar cuando estén configurados los dominios.

## 1. Preparar la publicación

1. Revisa los cambios y súbelos a una rama de GitHub cuando decidas publicar. Asegúrate de incluir las carpetas `portal/`, `docs/`, los archivos de configuración de VitePress, el código de la aplicación y los binarios. La versión del motor queda registrada en `public/swmm6wasm.version.json`.
2. Revisa los despliegues automáticos **antes del push**. El workflow de Cloudflare escucha `main`, `experimental` y `website`. Para probar primero puedes usar una rama con otro nombre y verificar cuál es la rama de producción de cada proyecto.
3. En la zona DNS de `swmm.cl`, registra los nombres, valores y TTL actuales de `@`, `www`, `docs` y `local`. Conserva las entradas de correo, validación, DNSSEC y otros servicios. Si el dominio ya usa Cloudflare, comprueba que la zona esté activa. En caso contrario, para servir el dominio raíz con Pages, primero prepara toda la zona en Cloudflare y luego delega en el registrador los servidores que Cloudflare indique. [Dominios personalizados en Pages](https://developers.cloudflare.com/pages/configuration/custom-domains/).

## 2. Comprobar los tres sitios antes de cambiar DNS

Usa PowerShell desde la raíz del proyecto. Para la documentación instala Node.js 22 y las dependencias con `npm.cmd ci`. Ejecuta los tres servidores en terminales separadas.

**Aplicación** en [localhost:8080](http://127.0.0.1:8080/)

```powershell
python server.py
```

**Documentación** en [localhost:8081/es/](http://127.0.0.1:8081/es/)

```powershell
$env:SWMM_DOCS_BASE = '/'
npm.cmd run docs:standalone
Remove-Item Env:SWMM_DOCS_BASE
python -m http.server 8081 --bind 127.0.0.1 --directory docs/.vitepress/dist
```

**Portada** en [localhost:8082](http://127.0.0.1:8082/)

```powershell
python -m http.server 8082 --bind 127.0.0.1 --directory portal
```

La documentación usa `/docs/` por defecto para conservar los enlaces incluidos en la aplicación. El comando `npm run docs:build` compila y copia a `public/docs/`. Para el subdominio independiente usa `docs:standalone` y la base `/`. [Cómo desplegar VitePress](https://vitepress.dev/guide/deploy).

## 3. Crear primero docs.swmm.cl

1. En **Workers & Pages**, crea un proyecto de Pages conectado al repositorio de GitHub `JoaquinAlvarado-py/LocalSWMM`. Elige la rama de producción prevista. Para los dos proyectos nuevos conserva la raíz del repositorio como directorio de trabajo.
2. Configura el comando y la salida de la tabla. Define `NODE_VERSION=22` y `SWMM_DOCS_BASE=/` tanto en producción como en las vistas previas. Comprueba que las opciones del proyecto se correspondan con la tabla. El archivo raíz `wrangler.toml` pertenece a la aplicación y apunta a `public`. Si Pages lo aplica automáticamente a los otros sitios, usa la alternativa de despliegue directo del apartado 5.
3. Abre la URL temporal que entregue Pages. Comprueba `/es/`, `/es/how-to/08-infraestructura-chile.html` y `/es/how-to/09-superficie-2d.html`. Los estilos deben cargar desde `/assets/`.
4. En el proyecto abre **Custom domains → Set up a domain** y añade `docs.swmm.cl`. Sigue el flujo de asociación y espera que el certificado HTTPS figure activo. Con DNS externo crea el CNAME de `docs` al nombre real de Pages después de asociar el dominio.
5. Conserva la copia histórica bajo `local.swmm.cl/docs/` mientras compruebas enlaces. El inicio de VitePress es bilingüe y la portada enlaza directamente a `/es/`.

## 4. Crear la portada y conectar swmm.cl

1. Crea un segundo proyecto Pages para el mismo repositorio. Usa la configuración de `swmm-portal` de la tabla. [Configuración de compilación de Pages](https://developers.cloudflare.com/pages/configuration/build-configuration/).
2. Abre la vista previa desde un teléfono y un computador. Verifica el botón **Abrir LocalSWMM** y ambos tutoriales.
3. Asocia `swmm.cl` en **Custom domains** de la portada y revisa el cambio propuesto para el dominio raíz. Mantén intacto `local.swmm.cl`. Si existe un sitio en la raíz, haz la transición cuando la vista previa esté aprobada y tengas documentada la vuelta atrás.
4. Si deseas `www.swmm.cl`, configura una redirección a la raíz conservando ruta y consulta. Comprueba HTTPS en ambos nombres.

## 5. Alternativa para aislar el wrangler.toml de la aplicación

Si la integración Git de Pages hereda la configuración de la app, emplea dos proyectos nuevos de **Direct Upload** en lugar de los proyectos Git anteriores. En cada proyecto, abre la opción de carga de archivos y sube solo el contenido de su carpeta de salida de la tabla. El archivo `index.html` debe quedar en la raíz del despliegue. Repite la carga al cambiar la página o las guías. Para automatizarlo después, ejecuta la compilación en GitHub Actions y despliega cada carpeta con su propio nombre de proyecto desde un directorio que no contenga el `wrangler.toml` de la aplicación. [Direct Upload de Cloudflare](https://developers.cloudflare.com/pages/get-started/direct-upload/).

## 6. Mantener local.swmm.cl

- Conserva el proyecto actual y su asociación de dominio. Comprueba en GitHub Actions los secretos `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_PROJECT_NAME`. La portada y la documentación funcionan sin las claves de mapas.
- El workflow escribe `public/config.js`. Todo valor enviado al navegador puede ser leído por sus visitantes. Limita las claves públicas por origen, API y cuota. Mantén los secretos privados en un servicio de servidor.
- El workflow genera `build-version.js` y publica `public/` con el motor ya compilado. Para cambiarlo sigue la [receta de compilación](docs/es/how-to/03-compilar-desde-fuente.md). Conserva el archivo [public/_headers](public/_headers) y evita una regla de caché que ignore las versiones de recursos. [Cabeceras de Pages](https://developers.cloudflare.com/pages/configuration/headers/).

## 7. Verificación y vuelta atrás

```powershell
curl.exe -I https://swmm.cl/
curl.exe -I https://docs.swmm.cl/es/
curl.exe -I https://local.swmm.cl/
curl.exe -I https://local.swmm.cl/swmm6wasm.wasm
curl.exe https://local.swmm.cl/swmm6wasm.version.json
```

Comprueba el certificado, el contenido de cada sitio, el tipo `application/wasm`, las cabeceras COOP `same-origin` y COEP `credentialless` en el documento de la app y `window.crossOriginIsolated === true` en su consola. Ejecuta Pedro Lagos y los dos ejemplos de **Visor 2D**. La lluvia de ejemplo debe producir 1.152 m³.

Si una versión falla, vuelve al despliegue anterior del proyecto afectado. Si el problema es de DNS, restaura solo el registro modificado con los valores que guardaste. Verifica nuevamente los tres nombres.
