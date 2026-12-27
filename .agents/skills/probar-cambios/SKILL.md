---
name: probar-cambios
description: Usar después de modificar código, antes de dar la tarea por terminada o subir cambios.
---
1. `node --test tests/*.test.mjs`
2. Solo si cambió la interfaz o sw.js: `python tests/e2e_iphone.py`
3. Si cambió algo de la app, sube la versión de CACHE_NAME en sw.js.
4. Todo error corregido lleva su prueba.
