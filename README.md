# Mis Finanzas

Aplicación web progresiva (PWA) de finanzas personales diseñada para **iPhone** y uso con una sola mano: privada, en español de Colombia (`es-CO`), pesos colombianos sin decimales (`COP`), hora de Colombia (`America/Bogota`, UTC-5), **sin servidor**, **sin cuentas**, **sin CDN** y funcional **sin internet**.

Todos los datos viven únicamente en el navegador del dispositivo mediante **IndexedDB**. Este repositorio no contiene datos personales ni movimientos precargados.

---

## Decisiones técnicas y de diseño

1. **Cero CDN y cero compilación**: HTML5, CSS Vanilla y JavaScript modular nativo (`type="module"`), con íconos SVG integrados, gráficas SVG interactivas propias y tipografía del sistema (`-apple-system`, SF Pro en iPhone) con `tabular-nums`. Ningún archivo de ejecución realiza peticiones a dominios externos.
2. **Rutas estrictamente relativas (`./`)**: Preparada para publicarse en una subruta de GitHub Pages (por ejemplo, `https://<usuario>.github.io/mi-control-financiero/`), tanto en `index.html` como en `manifest.webmanifest`, `sw.js` e imports ES.
3. **Almacenamiento local (IndexedDB) y persistencia**: Base de datos `mis_finanzas_db` (versión 1) con almacenes para movimientos, cuentas, categorías, presupuestos, metas, pagos fijos, reglas aprendidas y ajustes. Al iniciar, solicita `navigator.storage.persist()` para reducir el riesgo de limpieza automática y muestra el estado en **Ajustes → Persistencia del navegador** (*Protegido*, *Estándar* o *No soportado*, con botón para reintentar si está en *Estándar*).
4. **Cuentas y categorías personalizables + Daviplata**: Incluye por defecto **`Efectivo`**, **`Nequi`**, **`Daviplata`** y **`Banco`** (con migración automática de un solo uso para añadir *Daviplata* a usuarios existentes sin borrar datos). Desde **Ajustes**, puedes **crear**, **renombrar** (cambiar color e ícono) y **ocultar/mostrar** cuentas y categorías sin afectar los movimientos históricos ni el saldo total.
5. **Actualizaciones seguras del Service Worker (`v2`)**: `sw.js` usa estrategia **network-first** (con `cache: 'no-cache'`) para HTML, JS, CSS y manifiesto, caché con versión (`CACHE_VERSION`), `updateViaCache: 'none'`, y nunca toca IndexedDB. Cuando publicas una nueva versión, aparece el aviso superior **"Nueva versión disponible"** con botón **Actualizar** (y en *Ajustes → Buscar actualización*).
6. **Hora de Colombia y moneda COP entera**: Todas las fechas, meses y expresiones relativas (`hoy`, `ayer`, `antier`, `hace 3 días`, `el lunes`) se calculan en `America/Bogota` (`UTC-5`), evitando errores cuando UTC ya cambió de día (después de las 7:00 p. m. hora Colombia). Los montos son enteros en COP con separador de miles por punto (`$15.000`).
7. **Transferencias neutras**: Las transferencias restan de la cuenta origen y suman en la cuenta destino, pero **no alteran** el saldo total, los totales mensuales de ingresos/gastos, las gráficas por categoría ni los presupuestos.
8. **Presupuestos mensuales continuos**: El límite mensual configurado por categoría aplica mes tras mes sin necesidad de recrearlo y se puede editar en cualquier momento. Dispara avisos visuales dentro de la app al **80 %** y al **100 %**.
9. **Registro manual en máximo 3 toques**: Al abrir `Agregar`, el formulario inicia en *Gasto*, fecha de hoy y última cuenta/categoría visible preseleccionada. Incluye bloqueo contra guardados dobles (token por sesión + bloqueo de botón) y alerta de posible duplicado en ventana de 60 segundos.
10. **Registro rápido por voz / frase y aprendizaje**:
    - Reconoce montos compuestos con `1` implícito (`"mil quinientos"` → `$1.500`, `"mil doscientos en bus"` → `$1.200`, `"mil y medio"` → `$1.500`, `"millón quinientos"` → `$1.500.000`) sin confundir conteos pequeños (`"10 mil dos empanadas"` → `$10.000`).
    - Reconoce comidas comunes colombianas (`empanada`, `arepa`, `buñuelo`, `pandebono`, `almojábana`, `tamal`, `bandeja paisa`, `salchipapa`, `tinto`, etc.) como *Alimentación*, y recibos de agua como *Servicios*.
    - Reconoce **Daviplata**, cuentas y categorías creadas o renombradas por ti, y **avisa en la vista previa** si mencionas una cuenta que no existe (ej. `PayPal`, `Nu`, `cuenta Viajes`) o está oculta, ofreciendo crearla o mostrarla con un toque (sin falsos positivos en frases como `"arepa con queso"` o `"almuerzo con amigos"`).
    - Soporta jerga colombiana (`lucas`, `palos`, `15k`, `$18.500`), números compuestos (`treinta y cinco mil`), fechas relativas protegidas antes de extraer montos y **varios movimientos en una sola frase**.
    - Siempre muestra una vista previa editable antes de guardar, aprende tus correcciones de categoría localmente y cae automáticamente al **dictado del teclado del iPhone** si falla el micrófono del navegador.
11. **Confirmaciones sin diálogos nativos**: Usa hojas inferiores y modales propios (compatibles con iOS standalone) y barra **Deshacer** tras borrar movimientos.

---

## Estructura del proyecto

```text
.
├── index.html                  # Entrada PWA con banner de actualización y rutas relativas
├── manifest.webmanifest        # Manifiesto instalable (es-CO, standalone)
├── sw.js                       # Service Worker network-first versionado (v2, SKIP_WAITING)
├── assets/icons/               # Ícono SVG y PNGs (192, 512, maskable, apple-touch-icon)
├── styles/
│   ├── tokens.css              # Variables de tema claro/oscuro y zonas seguras
│   ├── base.css                # Reset, tipografía del sistema, [hidden], inputs 16px
│   ├── layout.css              # Shell móvil, header, banner actualización, nav inferior, sheets
│   └── components.css          # Tarjetas, alertas, gráficas SVG, formularios y pickers
├── src/
│   ├── app.js                  # Arranque, actualizaciones SW, persistencia y enrutamiento
│   ├── core/                   # Lógica pura sin DOM (probada con Node)
│   │   ├── constants.js
│   │   ├── colombia-time.js
│   │   ├── currency.js
│   │   ├── learning.js
│   │   ├── calculations.js
│   │   ├── voice-parser.js
│   │   ├── validation.js
│   │   └── csv.js
│   ├── db/
│   │   ├── indexeddb.js        # Envoltorio Promise de IndexedDB
│   │   └── repository.js       # CRUD, migración Daviplata, respaldo/restauración JSON
│   ├── services/
│   │   ├── state.js            # Estado reactivo, CRUD cuentas/categorías, bloqueo doble-guardado
│   │   ├── speech.js           # Controlador Web Speech API (es-CO) con fallback
│   │   └── storage-persistence.js # navigator.storage.persist() y estimate()
│   └── ui/
│       ├── icons.js            # Íconos SVG integrados + escapeHtml()
│       ├── toast.js            # Avisos flotantes y barra Deshacer
│       ├── sheet.js            # Hojas inferiores y diálogo de confirmación
│       ├── charts.js           # Dona de categorías y evolución de 6 meses (SVG)
│       ├── file-utils.js       # Descarga y lectura local de JSON / CSV
│       ├── tx-row.js           # Fila de movimiento y hoja de acciones
│       ├── quick-add.js        # Flujo manual + voz/frase + avisos de cuenta desconocida
│       ├── view-dashboard.js   # Inicio (cuadrícula adaptable de cuentas visibles)
│       ├── view-history.js     # Historial, búsqueda y filtros
│       ├── view-budget.js      # Presupuesto, Metas y Pagos fijos
│       └── view-settings.js    # Ajustes, gestión cuentas/categorías, persistencia y JSON/CSV
└── tests/
    ├── calculations.test.mjs   # Pruebas unitarias de cálculos, Daviplata, alertas y filtros
    ├── voice-parser.test.mjs   # Pruebas de frases CO, mil quinientos, comidas y cuentas
    ├── validation-csv.test.mjs # Pruebas de fechas, validación, persistencia, CSV e integridad SW
    └── e2e_iphone.py           # Pruebas E2E en Chromium (390×844, actualización SW y offline)
```

---

## Ejecutar pruebas y servidor local

Requisitos locales para pruebas: Node.js 22+ y Python 3 con Playwright (Chromium).

```bash
# Pruebas unitarias (cálculos, voz, cuentas/categorías, persistencia, CSV e integridad de SW)
node --test tests/*.test.mjs

# Pruebas E2E en viewport de iPhone (390x844, UTC-5, subruta GitHub Pages, actualización SW y offline)
python3 tests/e2e_iphone.py

# Servidor local para probar en navegador
python3 -m http.server 8000
# Abrir http://localhost:8000/
```

---

## Cómo publicar en GitHub Pages

Cada vez que subas cambios a `main`, recuerda **incrementar `CACHE_VERSION` en `sw.js`** (por ejemplo `'v2'` → `'v3'`) para que el celular detecte la nueva versión y muestre el botón **Actualizar**.

1. En GitHub, abre el repositorio y ve a **Settings → Pages**.
   *(En plan gratuito de GitHub, el repositorio debe ser **Público** para usar Pages; tranquilo, no hay datos financieros tuyos en el repo.)*
2. En **Build and deployment → Source**, elige **Deploy from a branch**.
3. Selecciona la rama **`main`** y la carpeta **`/ (root)`**, luego haz clic en **Save**.
4. Espera 1–2 minutos y abre **`https://rayitan.github.io/mi-control-financiero/`** desde **Safari** en tu iPhone → **Compartir → Agregar a pantalla de inicio**.

---

## Limitaciones conocidas

- **Notificaciones push fuera de la app**: Sin servidor backend no es posible enviar notificaciones push con la app cerrada; todos los avisos funcionan dentro de la app al abrirla.
- **Dictado directo en iOS PWA**: En algunos iPhone/versiones de iOS, Web Speech API falla dentro de web apps instaladas; la app cae automáticamente al cuadro de texto con el dictado nativo del teclado de iOS.
- **Persistencia controlada por Safari/iOS**: Aunque se invoca `navigator.storage.persist()`, Safari puede seguir decidiendo según el uso del sitio. Agregarla a la pantalla de inicio y hacer **Respaldo JSON** periódicamente sigue siendo la protección más segura.
- **Sin borrado definitivo de cuentas/categorías**: Para no dejar movimientos históricos huérfanos, las cuentas y categorías se **ocultan** en lugar de eliminarse (y siempre se mantiene al menos una cuenta y una categoría visible por tipo).
- **Sin sincronización entre dispositivos**: Los datos viven únicamente en IndexedDB del iPhone.
- **Validación en Safari/iPhone físico**: Las pruebas automatizadas corren en Chromium emulando iPhone (`390×844`, DPR 3, `America/Bogota`, `es-CO`); conviene confirmar el selector nativo de fecha, descargas a *Archivos* y el dictado del teclado en el teléfono real.