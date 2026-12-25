# Engineer — guía del proyecto (para Claude Code)

App de **Electron** ("Engineer", nombre interno `webp-converter`): herramientas de desarrollo
web (conversión WebP, form estático → Contact Form 7, minificar/formatear JS·CSS, convertir
a WordPress, crear plantillas, crear temas WP) con interfaz bilingüe **EN/JP**.

Repo único: `Marcoslpz11/engineer-mac` (público). **Un solo codebase** sirve para macOS y
Windows (Electron es multiplataforma); las diferencias van con `process.platform` y en la
config de build (`mac`/`win`) de `package.json`. NO crear repos separados por plataforma.

## Desarrollo
- `npm start` — lanza la app con el código local (no hace falta build para probar cambios).
- Cambios en `renderer/` → recargar con Cmd+R. Cambios en `main.js` → reiniciar `npm start`.
- `npm run dist:unsigned` — build local sin firmar para probar el empaquetado.

## Publicar una versión (auto-update)
1. Subir `version` en `package.json` (p.ej. 0.1.5).
2. `git commit` + `git push origin main`.
3. `git tag vX.Y.Z && git push origin vX.Y.Z` → dispara GitHub Actions
   (`.github/workflows/release.yml`): construye, **firma + notariza** (Mac) y publica un
   **borrador** de release.
4. Publicar: `gh release edit vX.Y.Z -R Marcoslpz11/engineer-mac --draft=false --latest`.
   (El auto-update solo ve releases PUBLICADAS, no borradores.)

El auto-update usa **electron-updater** + **GitHub Releases** (no usa Cloudflare). Funciona
de una versión a la siguiente; el primer install de una build se hace a mano.

### Gotchas del CI (no re-romper)
- Runner fijado a `macos-15` (NO `macos-latest`: macOS 26 rompe electron-builder 24 al firmar).
- Build Mac **solo arm64** (Apple Silicon). Para x64 Mac hace falta runner propio.
- El `.p12` de firma debe generarse con `openssl ... -legacy` (OpenSSL 3 lo rechaza si no).
- `notarize.teamId` va **hardcodeado** en `package.json` (electron-builder 24 no expande el
  macro de env ni lo lee de env).
- El workflow necesita `permissions: contents: write` o la publicación de la release da 403.
- Secrets de Apple en GitHub Actions: `APPLE_ID`, `APPLE_TEAM_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD`, `CSC_LINK`, `CSC_KEY_PASSWORD`.

## Drag & drop (pestaña WebP)
Zona `#webpDropZone` en la pestaña WebP: acepta imágenes sueltas y carpetas (las expande con
`readDirImages`, recursivo, .jpg/.jpeg/.png). Botón y drop comparten
`applyWebpSelection()` en `renderer.js`.
- La ruta del archivo soltado se pide a `electronAPI.getDroppedPath(file)` (`preload.js`), que
  usa `webUtils.getPathForFile` si existe (Electron ≥ 29) y si no cae a `File.path`. Así el
  drop sigue funcionando al subir de Electron 25, donde `File.path` ya no existe (eliminado
  en la v32). No volver a leer `file.path` directo en el renderer.
- `window` cancela `dragover`/`drop` para que soltar fuera de la zona no haga navegar la
  ventana al archivo. Los hijos de la zona llevan `pointer-events: none` (si no, `dragleave`
  salta al pasar el cursor por encima del texto).

## WP Content — sitio estático → posts (hecho)
Sub-pestaña "WP Content" en el grupo WordPress (`renderer/wpContent.js` = UI,
`renderer/wpContentExtract.js` = extracción pura sobre un `Document`). Copia posts de un
sitio estático a WP con campos ACF, repeaters e imágenes.
- **El mapa selector → campo se deriva de la plantilla del tema**, no se escribe a mano:
  `renderer/modules/wpTemplateMap.js` recorre el PHP+HTML a la vez manteniendo la pila de
  elementos abiertos y la de `have_rows`, y de `the_field`/`the_sub_field` saca
  `{name, selector, kind}`. El selector es la **ruta** de clases (`.p-memberMv__info
  .p-memberMv__dept`), no solo la clase interna: `.c-label` aparece en varios sitios.
  - Literales pegados al campo (`<?php the_field('year') ?>年入社`) se guardan en
    `before`/`after` y se recortan al extraer.
  - Dos campos en el mismo elemento (`department` / `job` separados por `/` dentro de un
    `if`) se marcan como `split` y el texto se parte por el separador.
- Extracción en el renderer con `DOMParser`; `<br>` → `\n` (ACF los vuelve a `<br>` con
  `new_lines`). Las URLs se absolutizan contra la de la página.
- **Campos que solo están en otras páginas** (一覧 / TOP / 関連…): lista de filas
  «plantilla de tarjeta + URL», con botón de añadir (`#wpcSourceList`). La misma
  `card-*.php` se reutiliza en varias páginas, por eso la plantilla va por fila y los mapas
  se cachean por ruta en `cardMaps`. Se parsea con `{ card: true }`: el primer elemento con
  clase es el contenedor de tarjeta (`.c-memberCard`) y los selectores se rebasan para
  buscarlos dentro de cada tarjeta. `the_permalink()` da el enlace al single, que es cómo se
  empareja cada tarjeta con su post (ojo: antes el parser lo confundía con el título).
  - con URLs de singles → la tarjeta **completa** los campos que falten (el single manda: no
    se pisa un valor ya extraído). Las tarjetas sin post pedido NO crean nada, pero se
    cuentan y se avisa, por si faltaba una URL en la lista.
  - sin URLs de singles → **cada tarjeta es un post** (post types sin `single-*.php`, como
    `works` en el DAIO).
  - un mismo post en varias páginas no se duplica: se empareja por `source_url` y el primer
    valor que llega gana.
- Grupos `split` (department / job): si el separador no aparece porque el segundo campo está
  vacío, el texto es del primero y el resto quedan vacíos; si aparece de más, el sobrante va
  al último campo. No asignar el texto entero a todos (bug corregido).
- **La revisión en pantalla antes de exportar no es opcional**: el markup condicional, los
  repeaters anidados y las clases repetidas se escapan. Avisa de los campos vacíos.
- Export: JSON, o **ZIP** (`content.json` + `images/`) si las imágenes no son alcanzables
  por HTTP desde el servidor (localhost/.test/IP privada). El ZIP se escribe a mano en
  `wpContentExport.js` (solo "stored", sin dependencias; las imágenes ya van comprimidas).
- Plugin: `wp-plugin/engineer-content-importer/` (independiente del de CF7), menú
  **ツール → Engineer コンテンツ取込**. Usa `update_field()`, así que ACF monta los repeaters:
  las *field keys* de §2 del doc de referencia NO hacen falta por esta vía.
  - Idempotencia por `_engineer_source_url`: reimportar **actualiza**, no duplica. Los
    adjuntos se reutilizan por `_engineer_source_file`.
  - Opción "下書きとして取り込む" para revisar antes de publicar.
- Si cambia el formato, subir `EXPORT_VERSION` (`wpContentExport.js`) y
  `ENGINEER_CONTENT_VERSION` (plugin) a la vez.
- Doc de referencia de las vías posibles (REST, WXR, WP-CLI…):
  `案件/DAIO採用サイト/テーマ/daio-recruit-theme/docs/wp-content-seeding.md`.
- Hay PHP para linter en `/Applications/MAMP/bin/php/php7.4.2/bin/php` (`php -l`).

## Reporte de errores (pestaña エラー報告)
La app envía el reporte a un **Cloudflare Worker** (`error-report-worker/`) que crea un
**issue** en el repo (label `error-report`). El token de GitHub vive en el Worker, no en la
app. Endpoint y clave en `main.js` (`ERROR_REPORT_ENDPOINT`, `ERROR_REPORT_KEY`).
Para redeploy del Worker: `cd error-report-worker && npx wrangler@3 deploy`
(usar **wrangler@3**: wrangler 4 requiere Node 22 y aquí hay Node 20).

## Windows (unificado)
La antigua copia de Windows (`engineer-app0604`, backup zip en `案件/`) era el **Initial
commit** + cambios de empaquetado; no tenía código propio. Portado: `images/logo.ico`,
`win.icon`, accesos directos NSIS. El job `release-win` (windows-latest, `needs: release-mac`
para que ambos suban a la misma release borrador) publica `Engineer Setup X.Y.Z.exe` +
`latest.yml`. Sin firma de código en Windows → SmartScreen avisa en el primer install.
- Build local en Windows: `npx electron-builder --win --publish never`.
- Diferencias descartadas a propósito: la copia vieja metía `template/template_code/node_modules`
  dentro de la app y usaba Electron 32; aquí seguimos con `extraResources` (sin node_modules,
  el usuario hace `npm install` en el proyecto generado) y Electron 25, igual que en Mac.

## Convertidor Form → CF7 (hecho)
Pestaña "Form → CF7" (`renderer/cf7converter.js`): convierte los forms estáticos de la
empresa (estructura `.p-form__item` > `.p-form__title` + `.p-form__content`) a Contact
Form 7. Soporta **Multi-Step Forms** (form principal + confirm + estilos de botones) y
**Confirm Plus** (un solo form + clases `title-contactform7 for-{nombre}` en cada `<dt>` +
estilos `#wpcf7cpcnf`). Tipos: text/email/tel/textarea/radio/checkbox/select/address
(YubinBango: `p-postal-code`/`p-region`/… + span `p-country-name`)/file. DTX (post title o
taxonomy+slug). Privacy (`.p-form__privacy`) se deja intacta; `c-fontB` solo si ya estaba.

## Página 404 (WP)
Tanto "convertir a WordPress" (`wpConvert.js`) como "crear tema WP" (`wpThemeCreator.js`)
generan un **`404.php`** autocontenido (markup + `<style>` en el mismo archivo, japonés, link a
トップページ) desde `renderer/modules/wp404.js`; si el proyecto fuente ya trae su propio
`404.php`, no se sobrescribe. El `functions.php` generado **ya no redirige** los 404 a home:
`show_404_page()` (hook `template_redirect`) marca `set_404()` + `status_header(404)` para
adjuntos, archivos de autor y `?author=N`, así que esos casos muestran el `404.php`.
`wp-template/404.php` es la copia de referencia (regenerar con `wp404.js` si se cambia).

## Parte 2 — export JSON + plugin de WordPress (hecho)
En el resultado del convertidor: **"JSON を書き出す"** (export) y **"WordPress プラグインを
ダウンロード"** (abre `…/releases/latest/download/engineer-cf7-importer.zip`).
Reparto: **la app construye todo** (markup de los forms, mails y その他の設定); el plugin
(`wp-plugin/engineer-cf7-importer/`, un solo PHP) solo lo aplica. Motivo: el plugin vive en
cada WordPress y se actualiza a mano; la app se auto-actualiza. Cambiar textos de mails =
release de la app, no del plugin.
- JSON: `{format:"engineer-cf7", version:1, plugin, category, forms:[{role, title, form,
  mail?, mail_2?, additional_settings}]}`. Si cambia el formato, subir `EXPORT_VERSION`
  (cf7converter.js) y `ENGINEER_CF7_VERSION` (plugin) a la vez.
- Multi-Step: `main` (`do_not_store: true`, mails por defecto de CF7, no envía) + `confirm`
  (mails + `flamingo_subject: "{form}から"`). Confirm Plus: un `single` con mails + flamingo.
- Mails: 送信先/送信元 `info@platin.co.jp`, Reply-To, cuerpo = todos los campos
  `{label}：[tag]` (address `〒[zip] [addr]`, textarea con el tag en la línea siguiente).
  ファイル添付 = campo "File attachments" de CF7 con los `[file-NN]`. Textos según tipo
  お問い合わせ / エントリー (`MAIL_TEXTS` en cf7converter.js).
  Al final del cuerpo del mail **a la empresa** (no en el de respuesta automática) van
  `IPアドレス: [_remote_ip]` y `ブラウザ: [_user_agent]` (`MAIL_META_LINES`).
- Plugin: página bajo el menú de CF7 → subir JSON → crea forms (si el título ya existe,
  crea otro y avisa) → muestra un snippet `do_shortcode` por form con `html_class="h-adr"`.
- CI: el job `release-mac` comprime `wp-plugin/` y lo sube a la release (`gh release upload`).
- Avisos de CF7 esperables: Multi-Step confirm marca "Invalid mailbox syntax" en
  `[your-email]` (allí es `[multiform]`); Confirm Plus marca "Unsafe email config" en el
  mail 2 si la web no tiene reCAPTCHA/Turnstile/Akismet.
- Confirm Plus: casilla «送信後に完了ページへ遷移するJSを表示する» en el paso 1
  (`#cf7CpRedirect`) que muestra el JS de redirección a la página de complete, con la URL
  editable. Es un snippet **para copiar al tema**, NO va en el JSON: el plugin solo crea los
  forms. Confirm Plus no cambia de página al enviar, de ahí que haga falta.
- Probar el plugin sin PHP local: WordPress Playground CLI (`@wp-playground/cli`, necesita
  Node ≥ 24 → `npx -p node@24 -p @wp-playground/cli …`).
