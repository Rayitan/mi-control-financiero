# Mis Finanzas

Aplicación web progresiva (PWA) de finanzas personales diseñada para **iPhone** y uso con una sola mano: privada, en español de Colombia (`es-CO`), pesos colombianos sin decimales (`COP`), hora de Colombia (`America/Bogota`, UTC-5), **sin servidor**, **sin cuentas**, **sin CDN** y funcional **sin internet**.

Todos los datos viven únicamente en el navegador del dispositivo mediante **IndexedDB**. Este repositorio no contiene datos personales ni movimientos precargados.

---

## Decisiones técnicas y de diseño (v1.2.0)

1. **Cero CDN y cero compilación**: HTML5, CSS Vanilla y JavaScript modular nativo (`type="module"`), con íconos SVG integrados, gráficas SVG interactivas propias y tipografía del sistema (`-apple-system`, SF Pro en iPhone) con `tabular-nums`. Ningún archivo de ejecución realiza peticiones a dominios externos.
2. **Rutas estrictamente relativas (`./`)**: Preparada para publicarse en una subruta de GitHub Pages (`https://<usuario>.github.io/mi-control-financiero/`), tanto en `index.html` como en `manifest.webmanifest`, `sw.js` e imports ES.
3. **Almacenamiento local (IndexedDB v2) con migración sin pérdida de datos**: Base de datos `mis_finanzas_db` (esquema **v2**) con almacenes para movimientos, cuentas, categorías, presupuestos, metas, pagos fijos, reglas aprendidas y ajustes.
   - Al actualizar desde v1.0 o v1.1, `src/db/migrations.js` conserva todos tus movimientos, presupuestos, metas, reglas aprendidas y cuentas personalizadas (incluida **Daviplata**), renombra `Banco` a **`Bancolombia (ahorros)`** sin cambiar su ID, normaliza `kind: 'asset' | 'credit'`, y agrega las cuentas faltantes sin duplicados.
   - Al iniciar, solicita `navigator.storage.persist()` y muestra el estado en **Ajustes → Persistencia del navegador** (*Protegido*, *Estándar* o *No soportado*, con botón para reintentar).
4. **Cuentas, tarjetas de crédito y categorías personalizables**:
   - Cuentas iniciales por defecto: **`Efectivo`**, **`Nequi`**, **`Bancolombia (ahorros)`**, **`Nu cuenta`**, **`Tarjeta de crédito Bancolombia`** y **`Tarjeta Nu`**.
   - Desde **Ajustes**, puedes **crear**, **renombrar** (cambiar tipo cuenta/tarjeta, color, ícono y saldo/deuda inicial) y **ocultar/mostrar** cuentas y categorías sin afectar los movimientos históricos.
5. **Contabilidad correcta de tarjetas de crédito**:
   - Una compra con tarjeta se registra como **gasto** (`expense`), suma a los gastos del mes y **sube la deuda** de esa tarjeta **sin restar** del dinero disponible.
   - Un pago de tarjeta desde otra cuenta se registra como **transferencia** (`transfer`, etiquetada como *Pago tarjeta*), baja el dinero disponible y **baja la deuda sin duplicar gastos**.
   - La tarjeta principal del Dashboard (**Saldo total disponible**) **nunca suma la deuda** como plata disponible. La sección **Deuda en tarjetas** muestra la deuda de cada tarjeta y un botón **Pagar** de 1 toque.
6. **Dashboard con filtros y desglose por medio de pago**:
   - Filtros interactivos (`Todos` / `Cuentas` / `Tarjetas`, selector de medio de pago y selector de categoría) que actualizan en vivo tanto la gráfica de **Gastos por categoría** como el desglose de **Gastos por medio de pago** (excluyendo transferencias y pagos de tarjeta).
7. **Actualizaciones fiables del Service Worker en iPhone (`v3`)**:
   - `sw.js` usa `CACHE_VERSION = 'v3'`, precarga con `cache: 'reload'` (evita la caché HTTP vieja de Safari), estrategia **network-first** con `cache: 'no-cache'`, tiempo máximo de 5 s (`AbortController`) y `ignoreSearch: true` para respaldo sin conexión.
   - `src/app.js` registra con `updateViaCache: 'none'` y comprueba actualizaciones al arrancar, `visibilitychange`, `pageshow` (clave en iOS PWA), `focus` y `online`. Muestra el aviso **"Nueva versión disponible"** con botón **Actualizar** sin borrar IndexedDB.
8. **Hora de Colombia y moneda COP entera**: Todas las fechas, meses y expresiones relativas (`hoy`, `ayer`, `antier`, `hace 3 días`, `el lunes`) se calculan en `America/Bogota` (`UTC-5`). Montos enteros en COP con punto de miles (`$15.000`).
9. **Registro rápido por voz / frase con confirmaciones interactivas**:
   - Entiende frases como `"pagué 30 mil con la Nu"`, `"compré mercado por 120 mil con la tarjeta Bancolombia"`, `"pagué la tarjeta Nu con 200 mil desde Nequi"` y `"me transfirieron 500 mil a Bancolombia"`.
   - Corrige números compuestos (`"mil quinientos"` → `$1.500`, `"mil doscientos en bus"` → `$1.200`, `"ciento veinte mil"` → `$120.000`, `"doscientos treinta y cinco mil"` → `$235.000`, `"millón quinientos"` → `$1.500.000`) sin confundir conteos pequeños (`"10 mil dos empanadas"` → `$10.000`).
   - **Nunca asume Efectivo**: si falta el monto, falta la cuenta (origen o destino), la tarjeta es ambigua (`"con tarjeta"`, `"pagué la tarjeta"`), se dice `"Nu"` sin aclarar, o la cuenta no existe / está oculta, **muestra botones para elegir o crear antes de permitir guardar**.
   - Reconoce comidas comunes colombianas (`empanada`, `arepa`, `buñuelo`, `pandebono`, `almojábana`, `tamal`, `bandeja paisa`, `salchipapa`, `tinto`, etc.) como *Alimentación*, y recibos de agua como *Servicios*.
   - Aprende tus correcciones de categoría localmente y cae automáticamente al **dictado del teclado del iPhone** si falla el micrófono del navegador.
10. **Registro manual en máximo 3 toques y protecciones**: Bloqueo contra guardados dobles, alerta de duplicado en 60 s, confirmaciones propias (sin diálogos nativos) y barra **Deshacer** tras borrar.

---

## Estructura del proyecto

```text
.
├── index.html                  # Entrada PWA con banner de actualización y rutas relativas
├── manifest.webmanifest        # Manifiesto instalable (es-CO, standalone)
├── sw.js                       # Service Worker network-first versionado (v3, iOS-safe)
├── assets/icons/               # Ícono SVG y PNGs (192, 512, maskable, apple-touch-icon)
├── styles/
│   ├── tokens.css              # Variables de tema claro/oscuro y zonas seguras
│   ├── base.css                # Reset, tipografía del sistema, [hidden], inputs 16px
│   ├── layout.css              # Shell móvil, header, banner actualización, nav inferior, sheets
│   └── components.css          # Tarjetas, deuda TC, filtros, barras medio de pago, prompts voz
├── src/
│   ├── app.js                  # Arranque, detección SW iOS (pageshow/visibilitychange), persistencia
│   ├── core/                   # Lógica pura sin DOM (probada con Node)
│   │   ├── constants.js        # Esquema v2, APP_VERSION 1.2.0, 6 cuentas iniciales
│   │   ├── colombia-time.js
│   │   ├── currency.js
│   │   ├── learning.js
│   │   ├── calculations.js     # Saldo disponible vs deuda TC, filtros Dashboard, medio de pago
│   │   ├── voice-parser.js     # Parser CO, tarjetas, pagos, ambigüedades sin asumir Efectivo
│   │   ├── validation.js
│   │   └── csv.js
│   ├── db/
│   │   ├── indexeddb.js        # Envoltorio IndexedDB v2 + índice toAccountId
│   │   ├── migrations.js       # Migración pura e idempotente v1 -> v2 sin pérdida de datos
│   │   └── repository.js       # CRUD, respaldo/restauración JSON con migración automática
│   ├── services/
│   │   ├── state.js            # Estado reactivo, filtros Dashboard, CRUD cuentas/categorías
│   │   ├── speech.js           # Controlador Web Speech API (es-CO) con fallback
│   │   └── storage-persistence.js # navigator.storage.persist() y estimate()
│   └── ui/
│       ├── icons.js            # Íconos SVG integrados (incluye credit-card) + escapeHtml()
│       ├── toast.js            # Avisos flotantes y barra Deshacer
│       ├── sheet.js            # Hojas inferiores y diálogo de confirmación
│       ├── charts.js           # Dona de categorías, barras por medio de pago y 6 meses
│       ├── file-utils.js       # Descarga y lectura local de JSON / CSV
│       ├── tx-row.js           # Fila de movimiento (etiqueta "Pago tarjeta")
│       ├── quick-add.js        # Manual (preset pago TC) + voz con botones de aclaración
│       ├── view-dashboard.js   # Inicio, Deuda en tarjetas, filtros y gráficas
│       ├── view-history.js     # Historial, búsqueda y filtros
│       ├── view-budget.js      # Presupuesto, Metas y Pagos fijos
│       └── view-settings.js    # Ajustes, cuentas/tarjetas, categorías, persistencia y JSON/CSV
└── tests/
    ├── calculations.test.mjs   # Saldos, deuda TC, pagos, filtros y medio de pago
    ├── migrations.test.mjs     # Migración v1.0 / v1.1 / renombrados e idempotencia
    ├── voice-parser.test.mjs   # 64+ frases colombianas, tarjetas, pagos y ambigüedades
    ├── validation-csv.test.mjs # Fechas, validación (kind/40 chars), persistencia, CSV y SW v3
    └── e2e_iphone.py           # Migración real IndexedDB v1->v2, E2E iPhone, SW update y offline
```

---

## Ejecutar pruebas y servidor local

Requisitos locales para pruebas: Node.js 22+ y Python 3 con Playwright (Chromium).

```bash
# Pruebas unitarias (105 tests: migración, cálculos TC, 64+ frases CO, validación e integridad SW)
node --test tests/*.test.mjs

# Pruebas E2E en viewport de iPhone (390x844, migración real v1->v2, tarjetas, filtros, SW y offline)
python3 tests/e2e_iphone.py

# Servidor local para probar en navegador
python3 -m http.server 8000
# Abrir http://localhost:8000/
```

---

## Cómo publicar en GitHub Pages

Cada vez que subas cambios a `main`, recuerda **incrementar `CACHE_VERSION` en `sw.js`** (por ejemplo `'v3'` → `'v4'`) para que el iPhone detecte la nueva versión y muestre el botón **Actualizar**.

1. En GitHub, abre el repositorio y ve a **Settings → Pages**.
   *(En plan gratuito de GitHub, el repositorio debe ser **Público** para usar Pages; no hay datos financieros tuyos en el repo.)*
2. En **Build and deployment → Source**, elige **Deploy from a branch**.
3. Selecciona la rama **`main`** y la carpeta **`/ (root)`**, luego haz clic en **Save**.
4. Espera 1–2 minutos y abre **`https://rayitan.github.io/mi-control-financiero/`** desde **Safari** en tu iPhone → **Compartir → Agregar a pantalla de inicio**.

---

## Limitaciones conocidas

- **Notificaciones push fuera de la app**: Sin servidor backend no es posible enviar notificaciones push con la app cerrada; todos los avisos funcionan dentro de la app al abrirla.
- **Dictado directo en iOS PWA**: En algunos iPhone/versiones de iOS, Web Speech API falla dentro de web apps instaladas; la app cae automáticamente al cuadro de texto con el dictado nativo del teclado de iOS.
- **Persistencia controlada por Safari/iOS**: Aunque se invoca `navigator.storage.persist()`, Safari decide según el uso del sitio. Instalarla en pantalla de inicio y exportar **Respaldo JSON** periódicamente sigue siendo la mejor protección.
- **Sin borrado definitivo de cuentas/categorías**: Para no dejar movimientos históricos huérfanos, las cuentas y categorías se **ocultan** en lugar de borrarse (siempre se conserva al menos una visible por tipo).
- **Sin sincronización entre dispositivos**: Los datos viven únicamente en IndexedDB del iPhone.
- **Validación en Safari/iPhone físico**: Las pruebas automatizadas corren en Chromium emulando iPhone (`390×844`, DPR 3, `America/Bogota`, `es-CO`); conviene comprobar en el iPhone físico el comportamiento de la caché de iOS al actualizar, el dictado del teclado y las descargas a *Archivos*.