# Mis Finanzas

Aplicación web progresiva (PWA) de finanzas personales diseñada para **iPhone** y uso con una sola mano (adaptable a iPad/escritorio): privada, en español de Colombia (`es-CO`), pesos colombianos sin decimales (`COP`), hora de Colombia (`America/Bogota`, UTC-5), **sin servidor**, **sin cuentas**, **sin CDN** y funcional **sin internet**.

Todos los datos viven únicamente en el navegador del dispositivo mediante **IndexedDB**. Este repositorio no contiene datos personales ni movimientos precargados.

---

## Decisiones técnicas y de diseño (v1.3.0)

1. **Cero CDN y cero compilación**: HTML5, CSS Vanilla y JavaScript modular nativo (`type="module"`), con íconos SVG integrados, gráficas SVG interactivas accesibles y tipografía del sistema (`-apple-system`, SF Pro en iPhone) con `tabular-nums`. Ningún archivo de ejecución realiza peticiones a dominios externos.
2. **Rutas estrictamente relativas (`./`)**: Preparada para publicarse en una subruta de GitHub Pages (`https://<usuario>.github.io/mi-control-financiero/`), tanto en `index.html` como en `manifest.webmanifest`, `sw.js` e imports ES.
3. **Almacenamiento local (IndexedDB v3) con migración sin pérdida de datos**: Base de datos `mis_finanzas_db` (esquema **v3**) con almacenes para movimientos, cuentas, categorías, presupuestos, metas, pagos/ingresos fijos, reglas aprendidas y ajustes.
   - `src/db/migrations.js` conserva todos tus datos al migrar `v1 → v2 → v3`: normaliza cuentas de crédito (`creditLimit`, `cutoffDay`, `paymentDueDay`), añade `kind: 'expense' | 'income'` a recurrentes y agrega ajustes de privacidad/PIN sin sobrescribir preferencias existentes.
   - Sincronización entre pestañas con `BroadcastChannel`, fusión atómica de respaldos (`mergeStoresAtomic`), y persistencia vía `navigator.storage.persist()` visible en **Ajustes → Persistencia del navegador**.
4. **Cuentas, tarjetas de crédito, patrimonio neto y categorías**:
   - Cuentas iniciales por defecto: **`Efectivo`**, **`Nequi`**, **`Bancolombia (ahorros)`**, **`Nu cuenta`**, **`Tarjeta de crédito Bancolombia`** y **`Tarjeta Nu`**.
   - Cupo total opcional, barra de uso (advertencia ≥ 30 %, peligro ≥ 70 %), cupo disponible, día de corte/pago y alertas de vencimiento en **Inicio**.
   - Muestra **Patrimonio neto** (disponible menos deuda total en tarjetas) y **Ritmo del mes** (promedio diario, proyección a fin de mes y presupuesto diario restante) con comparación justa al mismo día del mes anterior (MTD).
   - Desde **Ajustes** o desde **Agregar movimiento** (`+ Nueva categoría`), puedes crear, editar y ocultar cuentas y categorías sin afectar el historial.
5. **Metas, pagos e ingresos fijos y exportación**:
   - Abono a metas con 3 modos: *Solo meta*, *Transferir* (entre cuentas sin tarjeta ni inflar gastos) o *Como gasto*.
   - Recurrentes para **pagos fijos** e **ingresos fijos** con hoja de registro de monto real variable, fecha, cuenta y botón **Deshacer**.
   - Exportación JSON/CSV compatible con **Web Share API** (guardar en *Archivos* en iOS sin marcar respaldo si se cancela).
   - Importación CSV con autodetección de delimitador (`,` / `;`), protección contra fórmulas de Excel, detección de duplicados y avisos por cuentas desconocidas.
6. **Privacidad y accesibilidad (WCAG AA)**:
   - Tema claro/oscuro/sistema (`data-resolved-theme`) con contraste WCAG AA y soporte de foco por teclado, `inert` y *focus trap* en hojas modales y diálogos.
   - Opción **Ocultar montos al salir** (`autoPrivacyOnHide`) y **Bloqueo con PIN local** opcional (4–6 dígitos con SHA-256 + sal en Web Crypto API, solo en el dispositivo).
7. **Service Worker rápido (`v6`) y rendimiento**:
   - Precarga todos los módulos JS/CSS/iconos optimizados con `cache: 'reload'`, usa **cache-first** para código versionado (arranque instantáneo) y **network-first** de 1.8 s para navegación HTML.
   - Historial con búsqueda debounced (90 ms), ordenamiento (`date_desc`, `amount_desc`, `amount_asc`), paginación incremental de 50 filas y exportación de **CSV filtrado**.
   - Diseño responsivo en 2 columnas para pantallas ≥ 900 px (iPad/escritorio) con barra flotante y hojas centradas.
8. **Registro por voz / frase en español de Colombia**:
   - Módulos separados (`voice-amounts.js`, `voice-dates.js`, `voice-accounts.js`, `voice-categories.js` y `voice-parser.js`).
   - Entiende jerga colombiana (`lucas`, `luquitas`, `barras`, `palos`, `k`), abrevia montos `1–499` como miles y pregunta con botones para `500–999` sin unidad.
   - Distingue días del mes (`del 15` / `el 15` tras *recibo*, *factura* o *cuota*), fechas relativas (`America/Bogota`), compras vs. pagos de tarjeta, y nunca asume *Efectivo*.
9. **Campos numéricos estrictos**: Todos los campos numéricos abren teclado numérico (`inputmode="numeric" pattern="[0-9]*"`) y filtran letras/símbolos al escribir, pegar o dictar; saldos iniciales que admiten negativos usan botón `+/-`.

---

## Estructura del proyecto

```text
.
├── .github/workflows/ci.yml    # CI en GitHub Actions (Node 22 + Chromium & WebKit)
├── index.html                  # Entrada PWA con banner de actualización y rutas relativas
├── manifest.webmanifest        # Manifiesto instalable (es-CO, shortcuts, standalone)
├── sw.js                       # Service Worker (v6, cache-first código, network-first HTML)
├── assets/icons/               # Ícono SVG y PNGs optimizados (192, 512, maskable, apple)
├── styles/
│   ├── tokens.css              # Tokens semánticos claro/oscuro (WCAG AA) y zonas seguras
│   ├── base.css                # Reset, tipografía del sistema, [hidden], inputs 16px
│   ├── layout.css              # Shell móvil + grid 2 columnas >= 900px, sheets, nav
│   └── components.css          # Tarjetas, barras de cupo, ritmo, filtros, PIN, prompts
├── src/
│   ├── app.js                  # Arranque, tema resuelto, shortcuts, PIN y ciclo SW iOS
│   ├── core/                   # Lógica pura sin DOM (probada con Node)
│   │   ├── constants.js        # Esquema v3, APP_VERSION 1.3.0, cuentas iniciales
│   │   ├── colombia-time.js
│   │   ├── currency.js
│   │   ├── learning.js
│   │   ├── calculations.js     # Saldos, deuda TC, patrimonio, MTD, ritmo y filtros
│   │   ├── voice-amounts.js    # Montos, jerga CO, ambigüedad 500–999 y utilidades texto
│   │   ├── voice-dates.js      # Fechas relativas, meses y días de recibo/factura
│   │   ├── voice-accounts.js   # Detección de cuentas, alias y tarjetas
│   │   ├── voice-categories.js # Categorías, palabras clave y limpieza de notas
│   │   ├── voice-parser.js     # Fachada: multi-gasto, pagos TC y parseUtterance
│   │   ├── validation.js       # Validaciones (cupo TC, días, quincenal, respaldos)
│   │   └── csv.js              # CSV con detección ,/;, anti-fórmulas y duplicados
│   ├── db/
│   │   ├── indexeddb.js        # IndexedDB v3 + mergeStoresAtomic
│   │   ├── migrations.js       # Migraciones puras e idempotentes v1 -> v2 -> v3
│   │   └── repository.js       # CRUD, respaldo JSON cancel-safe y migración automática
│   ├── services/
│   │   ├── state.js            # Estado reactivo, BroadcastChannel, undo recurrentes
│   │   ├── pin-lock.js         # Bloqueo local SHA-256 con sal (Web Crypto API)
│   │   ├── speech.js           # Controlador Web Speech API (es-CO) con fallback
│   │   └── storage-persistence.js # navigator.storage.persist() y estimate()
│   └── ui/
│       ├── icons.js            # Íconos SVG integrados + escapeHtml()
│       ├── toast.js            # Avisos flotantes y barra Deshacer
│       ├── sheet.js            # Hojas con focus trap, inert, Escape y swipe-to-close
│       ├── numeric-input.js    # Bloqueo estricto de letras/símbolos en campos numéricos
│       ├── charts.js           # Dona expandible + barras 6 meses accesibles por teclado
│       ├── file-utils.js       # Web Share API + descarga fallback y lectura local
│       ├── tx-row.js           # Fila de movimiento
│       ├── quick-add-manual.js # Plantilla de registro manual
│       ├── quick-add-voice.js  # Plantilla de voz y tarjetas de borrador con aclaraciones
│       ├── quick-add.js        # Controlador de hoja Agregar / Editar / Voz
│       ├── view-dashboard.js   # Inicio, patrimonio, tarjetas, ritmo y filtros
│       ├── view-history.js     # Historial debounced, paginación 50, orden y CSV filtrado
│       ├── view-budget.js      # Presupuesto, metas (3 modos) y pagos/ingresos fijos
│       └── view-settings.js    # Ajustes, cupos TC, PIN local, privacidad y JSON/CSV
└── tests/
    ├── calculations.test.mjs   # Saldos, TC, MTD, ritmo, alertas y ordenamiento
    ├── migrations.test.mjs     # Migraciones v1 -> v2 -> v3 e idempotencia
    ├── voice-parser.test.mjs   # 80 frases/casos colombianos, jerga y ambigüedades
    ├── validation-csv.test.mjs # Validación, CSV, PIN, SW v6 y cobertura PRECACHE
    └── e2e_iphone.py           # E2E Chromium + WebKit (móvil, oscuro, a11y, escritorio)
```

---

## Ejecutar pruebas y servidor local

Requisitos: Node.js 22+ y Python 3.12 con Playwright (Chromium y WebKit).

```bash
# Pruebas unitarias
node --test tests/*.test.mjs

# Pruebas E2E en Chromium y WebKit (móvil 375x667, 390x844 y escritorio 1280x800)
python3 tests/e2e_iphone.py

# Servidor local para probar en navegador
python3 -m http.server 8000
# Abrir http://localhost:8000/
```

La integración continua en `.github/workflows/ci.yml` ejecuta automáticamente ambos comandos en cada `push` y `pull_request`.

---

## Cómo publicar en GitHub Pages

Cada vez que subas cambios a `main`, incrementa `CACHE_VERSION` en `sw.js` (por ejemplo `'v6'` → `'v7'`) para que el iPhone detecte la nueva versión y muestre el botón **Actualizar**.

1. En GitHub, abre el repositorio y ve a **Settings → Pages**.
2. En **Build and deployment → Source**, elige **Deploy from a branch**.
3. Selecciona la rama **`main`** y la carpeta **`/ (root)`**, luego haz clic en **Save**.
4. Espera 1–2 minutos y abre **`https://rayitan.github.io/mi-control-financiero/`** desde **Safari** en tu iPhone → **Compartir → Agregar a pantalla de inicio**.

---

## Limitaciones conocidas

- **Notificaciones push fuera de la app**: Sin servidor backend no es posible enviar notificaciones push con la app cerrada; todos los avisos funcionan dentro de la app al abrirla.
- **Dictado directo en iOS PWA**: En algunos iPhone/iOS, Web Speech API falla dentro de web apps instaladas; la app cae automáticamente al dictado nativo del teclado de iOS.
- **Persistencia controlada por Safari/iOS**: Safari decide la persistencia según uso del sitio; exportar **Respaldo JSON** periódicamente sigue siendo la mejor protección.
- **PIN local visual**: El bloqueo con PIN protege contra miradas casuales en el dispositivo; no cifra IndexedDB ni reemplaza el código de bloqueo del iPhone.
- **Sin sincronización entre dispositivos**: Los datos viven únicamente en IndexedDB de cada navegador/dispositivo.