---
name: mapa-proyecto
description: Usar antes de modificar el código para saber qué archivo tocar sin explorar todo el repositorio.
---
| Tema | Archivo |
|---|---|
| Voz y frases | src/core/voice-parser.js, src/services/speech.js, src/ui/quick-add.js |
| Aprendizaje de categorías | src/core/learning.js |
| Cuentas y categorías | src/core/constants.js |
| Cálculos y saldos | src/core/calculations.js |
| Validación | src/core/validation.js |
| Moneda, fechas, CSV | src/core/currency.js, colombia-time.js, csv.js |
| Campos numéricos | src/ui/numeric-input.js |
| Base de datos | src/db/indexeddb.js, src/db/repository.js |
| Estado y arranque | src/services/state.js, src/app.js |
| Pantallas | src/ui/view-*.js |
| Gráficas | src/ui/charts.js |
| Estilos | styles/ |
| Sin internet | sw.js |

Si creas o mueves un archivo, actualiza esta tabla y la lista PRECACHE_ASSETS de sw.js.
