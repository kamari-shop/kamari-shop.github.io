# Kamari Shop

Tienda responsive en español con catálogo, búsqueda y filtros, carrito guardado localmente, selector claro/oscuro y experiencia PWA. Cada producto admite hasta 10 imágenes, una ficha detallada enlazable mediante `#p1`, `#p2`, etc. y un botón de WhatsApp con el nombre del artículo. El pie de página enlaza las redes de Instagram y TikTok, el canal de WhatsApp y el correo de soporte. El panel `admin.html` permite publicar y borrar productos, subir imágenes a Drive y configurar el contacto. Google Sheets contiene el catálogo; Apps Script protege las acciones administrativas.

## Conectar Google Sheets y Drive

1. Crea un proyecto en [script.google.com](https://script.google.com/) y copia el contenido de `Code.gs` en el editor. `setupStore()` usará la hoja existente con ID `1KDDZgM_rzhvG40f65-K6Dz-KLFNqrKgBOwHLnQ4e4As` y la carpeta de Drive con ID `1cD60ZA9483YMOsvqhH4GzwG10i3TAAt4` (el sufijo `?hl` del enlace de carpeta no forma parte del ID). Añadirá la pestaña `Productos` si hace falta.
2. En **Configuración del proyecto → Propiedades del script**, agrega:
   - `ADMIN_EMAIL`: correo que tendrá acceso al panel.
   - `ADMIN_PASSWORD`: contraseña inicial segura de al menos 12 caracteres.
3. Ejecuta `setupStore()` desde el editor y acepta los permisos solicitados. Preparará la hoja, la pestaña `Productos` y usará la carpeta de Drive configurada.
4. Ejecuta `setInitialAdminPassword()`. Guarda la contraseña con hash y sal únicos y elimina la propiedad temporal `ADMIN_PASSWORD`.
5. Despliega como **Aplicación web**: ejecutar como **tú** y acceso **cualquier persona**. La tienda necesita leer productos públicamente; las operaciones de edición exigen sesión de administrador.
6. Copia la URL del despliegue que termina en `/exec` en `scriptUrl` dentro de `config.js`. Para aplicar cambios a Apps Script, actualiza el despliegue a una versión nueva.
7. Publica los archivos de esta carpeta en un hosting estático con HTTPS (por ejemplo, GitHub Pages o Netlify). Conserva la carpeta `icon/`. HTTPS es necesario para instalar la PWA.
8. Abre `admin.html`, inicia sesión y añade el teléfono internacional de WhatsApp, incluido el código de país y sin espacios (por ejemplo, `15551234567`). Añade productos desde el panel.

Si Apps Script no está configurado o todavía no hay productos publicados, el catálogo queda vacío: no se muestran artículos de prueba. Añade los productos reales desde el panel. La lista y las URL de las imágenes se conservan en caché en cada dispositivo. Al abrir la tienda se consulta solo la versión del catálogo; se descargan los productos completos cuando esa versión cambia. Publicar, añadir fotos o eliminar un producto actualiza la versión. Cada artículo crea una subcarpeta `Nombre del producto - ID` dentro de la carpeta principal de Drive; la imagen y el ID de esa carpeta quedan vinculados a su fila en Sheets. La pestaña muestra una miniatura mediante `IMAGE()` y conserva la URL directa de Googleusercontent para el catálogo. Se aceptan imágenes JPG, PNG, WebP y GIF de hasta 5 MB; Apps Script valida su contenido antes de guardarlas. Al ejecutar la versión nueva, Apps Script adapta las columnas de la pestaña `Productos` si ya tiene el esquema anterior.

## Notas

- Los artículos guardados en el carrito viven solo en el almacenamiento local de ese navegador. La consulta abre WhatsApp con el resumen del carrito; si aún no se configuró el teléfono, abre el correo de soporte `kamarishop15@gmail.com`.
- Las credenciales y la contraseña no están incluidas en estos archivos. Apps Script conserva solo el hash de la contraseña y las sesiones administrativas expiran después de seis horas.
- La lectura usa JSONP y las escrituras envían datos sin credenciales del navegador; cada resultado de escritura se consulta con un identificador aleatorio de un solo uso. Publica el sitio por HTTPS y verifica el dominio final después de desplegar Apps Script.
