# Mis Finanzas

Aplicación web progresiva (PWA) de finanzas personales diseñada para **iPhone** y uso con una sola mano: privada, en español de Colombia (`es-CO`), pesos colombianos sin decimales (`COP`), hora de Colombia (`America/Bogota`, UTC-5), **sin servidor**, **sin cuentas**, **sin CDN** y funcional **sin internet**.

Todos los datos viven únicamente en el navegador del dispositivo mediante **IndexedDB**. Este repositorio no contiene datos personales ni movimientos precargados.

---

## Decisiones técnicas y de diseño

1. **Cero CDN y cero compilación**: HTML5, CSS Vanilla y JavaScript modular nativo (`type="module"`), con íconos SVG integrados, gráficas SVG interactivas propias y tipografía del sistema (`-apple-system`, SF Pro en iPhone) con `tabular-nums`. Ningún archivo de ejecución realiza peticiones a dominios externos.
2. **Rutas estrictamente relativas (`./`)**: Preparada para publicarse en una subruta de GitHub Pages (por ejemplo, `https://<usuario>.github.io/mi-control-financiero/`), tanto en `index.html` como en `manifest.webmanifest`, `sw.js` e imports ES.
3. **Almacenamiento local (IndexedDB)**: Base de datos `mis_finanzas_db` (versión 1) con almacenes para movimientos, cuentas, categorías, presupuestos, metas, pagos fijos, reglas aprendidas y ajustes. Al abrirse por primera vez solo crea las cuentas (`Efectivo`, `Nequi`, `Banco`), categorías colombianas y preferencias por defecto.
4. **Hora de Colombia y moneda COP entera**: Todas las fechas, meses y expresiones relativas (`hoy`, `ayer`, `antier`, `hace 3 días`, `el lunes`) se calculan en `America/Bogota` (`UTC-5`), evitando errores cuando UTC ya cambió de día (después de las 7:00 p. m. hora Colombia). Los montos son enteros en COP con separador de miles por punto (`$15.000`).
5. **Transferencias neutras**: Las transferencias restan de la cuenta origen y suman en la cuenta destino, pero **no alteran** el saldo total, los totales mensuales de ingresos/gastos, las gráficas por categoría ni los presupuestos.
6. **Presupuestos mensuales continuos**: El límite mensual configurado por categoría aplica mes tras mes sin necesidad de recrearlo y se puede editar en cualquier momento. Dispara avisos visuales dentro de la app al **80 %** y al **100 %**.
7. **Registro manual en máximo 3 toques**: Al abrir `Agregar`, el formulario inicia en *Gasto*, fecha de hoy y última cuenta/categoría usada preseleccionada:
   - Toque 1: botón `+ Agregar`
   - Toque 2: monto rápido (ej. `$15.000`) o escribir monto (y cambiar categoría si hace falta)
   - Toque 3: `Guardar movimiento`
   Incluye bloqueo contra guardados dobles (token por sesión de formulario + bloqueo de botón) y alerta de posible duplicado en ventana de 60 segundos.
8. **Registro rápido por voz / frase y aprendizaje**:
   - Reconoce frases en español colombiano (`"gasté 15 mil en almuerzo con Nequi"`, `"ayer pagué 8 lucas de bus"`, `"me entraron 2 millones"`, `"transferí 300 mil del banco a Nequi"`), jerga (`lucas`, `palos`, `millón y medio`, `15k`, `$18.500`), números compuestos (`treinta y cinco mil`) y varios movimientos en una sola frase.
   - Protege fechas relativas antes de extraer montos para no confundir `"hace 3 días"` con `$3`.
   - Siempre muestra una vista previa editable antes de guardar.
   - Cuando corriges la categoría de un gasto o ingreso antes de confirmar, la app guarda una regla local (frase + palabras clave relevantes, omitiendo honoríficos sueltos como `"don"`) y la prioriza en futuros dictados.
   - Si el navegador no soporta Web Speech API o falla el micrófono (habitual en PWAs instaladas en iOS), enfoca automáticamente el cuadro de texto con instrucciones para usar el **dictado del micrófono del teclado del iPhone**.
9. **Confirmaciones sin diálogos nativos**: En lugar de `window.confirm`, usa modales/hojas inferiores propias, compatibles con el modo standalone de iOS, y muestra un aviso flotante con botón **Deshacer** tras borrar movimientos.
10. **Prevención de zoom en iOS y zonas seguras**: Todos los campos (`input`, `select`, `textarea`) usan `font-size: 16px` y la interfaz respeta `viewport-fit=cover` y `env(safe-area-inset-*)`.

---

## Estructura del proyecto

```text
.
├── index.html                  # Entrada PWA con meta tags de iOS y rutas relativas
├── manifest.webmanifest        # Manifiesto instalable (es-CO, standalone)
├── sw.js                       # Service Worker offline-first (precache relativo)
├── assets/icons/               # Ícono SVG y PNGs (192, 512, maskable, apple-touch-icon)
├── styles/
│   ├── tokens.css              # Variables de tema claro/oscuro y zonas seguras
│   ├── base.css                # Reset, tipografía del sistema, [hidden], inputs 16px
│   ├── layout.css              # Shell móvil, header, nav inferior, sheets, toast
│   └── components.css          # Tarjetas, alertas, gráficas SVG, formularios y barras
├── src/
│   ├── app.js                  # Arranque, enrutamiento por pestañas, tema y SW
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
│   │   └── repository.js       # CRUD, semillas por defecto, respaldo/restauración JSON
│   ├── services/
│   │   ├── state.js            # Estado reactivo, bloqueo doble-guardado y pila Deshacer
│   │   └── speech.js           # Controlador Web Speech API (es-CO) con fallback
│   └── ui/
│       ├── icons.js            # Íconos SVG integrados + escapeHtml()
│       ├── toast.js            # Avisos flotantes y barra Deshacer
│       ├── sheet.js            # Hojas inferiores y diálogo de confirmación
│       ├── charts.js           # Dona de categorías y evolución de 6 meses (SVG)
│       ├── file-utils.js       # Descarga y lectura local de JSON / CSV
│       ├── tx-row.js           # Fila de movimiento y hoja de acciones
│       ├── quick-add.js        # Flujo manual (≤3 toques) + voz/frase + aprendizaje
│       ├── view-dashboard.js   # Inicio
│       ├── view-history.js     # Historial, búsqueda y filtros
│       ├── view-budget.js      # Presupuesto, Metas y Pagos fijos
│       └── view-settings.js    # Ajustes, saldos iniciales, JSON/CSV, reglas y reset
└── tests/
    ├── calculations.test.mjs   # Pruebas unitarias de cálculos, alertas y filtros
    ├── voice-parser.test.mjs   # Pruebas del analizador de frases en español CO
    ├── validation-csv.test.mjs # Pruebas de fechas CO, COP, validación, CSV e integridad offline
    └── e2e_iphone.py           # Pruebas E2E en Chromium (390×844, subruta y modo offline)
```

---

## Ejecutar pruebas y servidor local

Requisitos locales para pruebas: Node.js 22+ y Python 3 con Playwright (Chromium).

```bash
# Pruebas unitarias (cálculos, voz, validación, CSV, integridad de SW y cero CDN)
node --test tests/*.test.mjs

# Pruebas E2E en viewport de iPhone (390x844, UTC-5, subruta GitHub Pages y recarga sin internet)
python3 tests/e2e_iphone.py

# Servidor local para probar en navegador
python3 -m http.server 8000
# Abrir http://localhost:8000/
```

---

## Cómo publicar en GitHub Pages

1. Sube los cambios de esta carpeta a la rama `main` de tu repositorio en GitHub:
   ```bash
   git add .
   git commit -m "Implementar Mis Finanzas PWA offline"
   git push origin main
   ```
   *(Asegúrate de no incluir archivos de respaldo personal `.json` ni `.csv`; ya están bloqueados en `.gitignore`.)*
2. En GitHub, abre el repositorio y ve a **Settings → Pages**.
3. En **Build and deployment → Source**, elige **Deploy from a branch**.
4. Selecciona la rama **`main`** y la carpeta **`/ (root)`**, luego haz clic en **Save**.
5. Espera 1–2 minutos a que GitHub publique la URL (normalmente `https://rayitan.github.io/mi-control-financiero/`).
6. **Instalar en tu iPhone**:
   - Abre esa URL en **Safari**.
   - Toca el botón **Compartir** y elige **Agregar a pantalla de inicio**.
   - Abre **Mis Finanzas** desde el ícono nuevo: así se ejecuta a pantalla completa, respeta las zonas seguras y conserva mejor el almacenamiento local de IndexedDB.

---

## Qué no quedó listo / limitaciones conocidas

- **Publicación remota (`git push` / GitHub Pages)**: El código quedó listo y probado localmente en este entorno, pero no se ha ejecutado `git push` ni activado GitHub Pages en la cuenta remota.
- **Notificaciones push fuera de la app**: Sin servidor backend no es posible enviar notificaciones push en segundo plano cuando la app está cerrada; todos los avisos (respaldo, presupuesto al 80 %/100 % y pagos fijos) funcionan dentro de la app al abrirla.
- **Dictado directo en iOS PWA**: En algunos iPhone/versiones de iOS, Web Speech API falla o requiere conexión/permiso extra dentro de web apps agregadas a la pantalla de inicio. La app lo detecta y cae automáticamente al campo de texto con el dictado nativo del teclado de iOS.
- **Análisis de voz offline/sin IA externa**: Al no usar servidores ni CDN, el analizador de frases usa reglas deterministas para español de Colombia; puede fallar con frases muy ambiguas o jerga no listada, por lo que siempre permite editar antes de guardar y aprende tus correcciones.
- **Sin sincronización entre dispositivos**: Los datos viven exclusivamente en el dispositivo (IndexedDB). En Safari existe además política de limpieza para sitios web sin uso que no se hayan agregado a la pantalla de inicio, por eso se recomienda **agregarla a la pantalla de inicio** y usar periódicamente **Respaldo JSON** desde *Ajustes*.
- **Validación en Safari/iPhone físico**: Las pruebas automatizadas se ejecutaron en Chromium con emulación móvil de iPhone (`390×844`, DPR 3, `America/Bogota`, `es-CO`), pero no en un iPhone físico con Safari/WebKit (conviene probar el selector nativo de fechas, descarga de archivos JSON/CSV en Archivos y el teclado de dictado en el teléfono real).
- **Gestión de cuentas/categorías personalizadas**: Las cuentas por defecto son `Efectivo`, `Nequi` y `Banco` (con saldos iniciales editables) y las categorías están predefinidas; no se incluyó pantalla para crear o renombrar cuentas o categorías personalizadas.