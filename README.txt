====================================================================
MOLDETRACK - PLATAFORMA DE MANTENIMIENTO PREVENTIVO DE MOLDES
====================================================================

DESCRIPCIÓN GENERAL

Moldetrack es una aplicación web progresiva (PWA) desarrollada con
HTML, CSS y JavaScript puro. Permite registrar y controlar el
mantenimiento preventivo de moldes industriales: limpieza,
lubricación, inspección, alertas inteligentes, cronograma preventivo,
evidencias, pruebas piloto, dashboard de KPIs y reporte ejecutivo.

Objetivo: reducir atascamientos, tiempos muertos y fallas causadas
por falta de limpieza, lubricación o inspección, permitiendo
intervenir ANTES de que ocurra una falla.


ARCHIVOS DEL PROYECTO

Moldetrack/
├── index.html            Interfaz completa de la aplicación
├── app.js                Lógica de la aplicación
├── qr.js                 Generador de códigos QR (autocontenido)
├── pdf.js                Generador de reportes PDF (autocontenido)
├── estilos.css           Estilos e identidad visual
├── manifest.json         Configuración PWA (instalable)
├── service-worker.js     Funcionamiento offline
├── README.txt            Este documento
└── icons/                Iconos PWA (obligatorios para instalar)
    ├── icon-192.png
    ├── icon-512.png
    ├── icon-maskable-512.png
    └── apple-touch-icon.png

IMPORTANTE: la carpeta icons/ debe conservarse junto a los demás
archivos. Sin ella la app funciona, pero no se puede instalar como
aplicación desde el navegador.


CÓMO ABRIR LA APP (DESARROLLO LOCAL)

1. Abrir Visual Studio Code.
2. Abrir la carpeta del proyecto.
3. Instalar la extensión "Live Server" si no está instalada.
4. Clic derecho sobre index.html → "Open with Live Server".
5. La app se abre en el navegador.


CÓMO PUBLICARLA Y ABRIRLA DESDE UN CÓDIGO QR (EXPO)

Para que cualquier persona la abra desde su celular:

1. Publicar la carpeta completa en un hosting gratuito con HTTPS.
   Opciones sencillas:
   - GitHub Pages: subir el proyecto a un repositorio y activar
     Pages en Settings → Pages.
   - Netlify: arrastrar la carpeta del proyecto a app.netlify.com/drop.
2. Copiar la URL pública que se genera (https://...).
3. Generar el código QR de esa URL (cualquier generador de QR).
4. Imprimir el QR para el stand de la Expo.

Al escanear el QR:
- La app abre directamente en el navegador del visitante.
- Con el botón "Ver demostración" entra con datos de ejemplo
  sin necesidad de crear cuenta.
- El navegador ofrece "Instalar app" / "Agregar a pantalla de
  inicio" gracias a la configuración PWA.
- Una vez cargada, funciona incluso sin conexión.


ACCESO AL SISTEMA

Opción 1 - Demostración (recomendada para la Expo):
   Presionar "Ver demostración con datos de ejemplo".
   Entra de inmediato con 6 moldes, historial, cronograma y
   alertas activas para presentar la app completa.

Opción 2 - Cuenta demo manual:
   Usuario: demo
   Contraseña: 1234

Opción 3 - Cuenta propia:
   Escribir usuario y contraseña y presionar "Crear cuenta local".

NOTA SOBRE EL LOGIN
El acceso funciona de forma local usando localStorage: los datos se
guardan en el navegador del dispositivo. Las contraseñas se almacenan
cifradas con hash SHA-256, nunca en texto plano. Para un sistema
multiusuario real entre distintos dispositivos se necesitaría un
backend (Firebase, Supabase, MySQL o similar).


FUNCIONES PRINCIPALES

1.  Gestión de moldes
    Alta, edición y eliminación con ID, nombre, área, ciclos
    actuales, límite de ciclos, último mantenimiento y observaciones.

2.  Registro de mantenimiento con trazabilidad completa
    Cada intervención guarda: molde, usuario responsable, fecha,
    hora, tipo de actividad, checklist, ciclos, tiempo muerto,
    estado final y observaciones.

3.  Checklist de mantenimiento
    Retiro de residuos, lubricación, revisión de desgaste y
    verificación de funcionamiento.

4.  Sistema de alertas inteligente
    Detecta automáticamente:
    - Moldes próximos a mantenimiento (≥ 80% de ciclos).
    - Moldes que superaron su límite de ciclos (≥ 100%).
    - Moldes con mantenimiento atrasado (más de 30 días).
    - Actividades del cronograma vencidas o programadas para hoy.
    Cada alerta muestra molde, estado, prioridad (Crítica / Alta /
    Media) y acción recomendada, con acceso directo al registro.

5.  Cronograma preventivo con cierre de ciclo
    Programación de actividades con fecha, responsable y prioridad.
    Cada actividad puede completarse:
    - "Completar y registrar": genera el registro de mantenimiento
      y marca la actividad como completada (cierra el ciclo PDCA).
    - "Marcar realizada": la completa sin registro.

6.  Inspecciones técnicas con checklist de 7 puntos.

7.  Evidencias documentales (capturas, bitácoras, fotografías,
    pruebas de funcionamiento).

8.  Pruebas piloto para validar los flujos de la aplicación.

9.  Dashboard de KPIs
    Salud del sistema, moldes operativos, moldes con alerta,
    mantenimientos realizados, limpiezas, lubricaciones, tiempo
    muerto total y promedio, frecuencia de mantenimiento, gráfica
    de estado de la flota, tipos de intervención, cumplimiento
    preventivo y cumplimiento del ciclo PDCA.

10. Reporte ejecutivo
    Reporte empresarial con resumen ejecutivo, KPIs, estado de
    moldes, alertas activas, historial, cronograma y ciclo PDCA.
    Se puede descargar en TXT o imprimir / guardar como PDF.

11. Exportación del historial a CSV compatible con Excel
    (incluye codificación UTF-8 con BOM para acentos correctos).

12. PWA instalable y funcional sin conexión.


MÓDULOS INDUSTRIA 4.0

13. QR individual por molde
    Cada molde tiene un código QR único e imprimible (botón "QR" en
    la tarjeta del molde, o "Imprimir etiquetas QR" en Configuración
    para generar la hoja completa). Al escanearlo desde un celular,
    la app abre directamente la hoja de vida de ese molde.
    Nota: los datos viven en cada dispositivo (localStorage); el QR
    abre la ficha en el dispositivo que escanea si ese molde existe
    ahí (en la demo, los moldes MOL-001 a MOL-006 ya vienen cargados).

14. Hoja de vida del molde (expediente industrial)
    Ficha completa por molde: identificación con QR, ciclos, número
    de mantenimientos, fallas, tiempo muerto acumulado, próxima
    acción, estimación predictiva, evidencia fotográfica, actividades
    programadas e historial completo.

15. Evidencia fotográfica
    En cada registro de mantenimiento se pueden adjuntar fotos
    "antes" y "después" (cámara o galería del celular). Las imágenes
    se comprimen en el dispositivo y aparecen como miniaturas en el
    historial y en la hoja de vida, con visor a pantalla completa.
    Las evidencias documentales también admiten fotografía.

16. Reporte PDF ejecutivo
    Generación de un PDF empresarial multipágina (sin librerías
    externas, funciona offline): portada con identidad Moldetrack,
    resumen ejecutivo, gráficas de flota e intervenciones, análisis
    económico, estimación predictiva, tablas de moldes, alertas,
    historial, cronograma y ciclo PDCA, con numeración de páginas.

17. Análisis económico del impacto (ESTIMACIÓN)
    En Configuración se definen el costo por hora de paro y las
    horas evitadas por intervención preventiva. Con eso, el panel
    de KPIs y los reportes muestran: costo del tiempo muerto
    registrado, horas evitadas y ahorro proyectado. Siempre se
    presenta como estimación configurable, no como dato contable.

18. Estimación predictiva de mantenimiento
    Con el historial de ciclos de cada molde se calcula su ritmo
    (ciclos/día) y se estima en cuántos días alcanzará su límite,
    con mensajes como: "El molde MOL-002 podría requerir
    mantenimiento aproximadamente en 7 días según su comportamiento
    histórico." Es un cálculo estadístico, no inteligencia
    artificial, y así se declara en la interfaz.


CICLO PDCA APLICADO

P - Planificar: cronograma preventivo de actividades.
D - Hacer: registro de limpiezas, lubricaciones, inspecciones
    y reparaciones.
C - Verificar: KPIs, alertas, inspecciones e historial.
A - Actuar: atención de alertas y cierre de actividades
    programadas.


GUION SUGERIDO PARA LA DEMOSTRACIÓN (2-3 MINUTOS)

1. Escanear el QR y presionar "Ver demostración".
2. Panel general: mostrar la salud del sistema y las alertas.
3. Alertas: "El sistema permite intervenir antes de que ocurra
   una falla" — mostrar la alerta crítica del MOL-003 con su
   prioridad y acción recomendada.
4. Presionar "Registrar mantenimiento" desde la alerta: el
   formulario llega prellenado; guardar la intervención.
5. Historial: mostrar la trazabilidad completa (quién, cuándo,
   qué, cuánto tiempo muerto).
6. Cronograma: completar una actividad vencida con "Completar
   y registrar" para demostrar el cierre del ciclo PDCA.
7. Dashboard KPIs: gráfica de la flota, tiempo muerto y
   frecuencia de mantenimiento.
8. Escanear la etiqueta QR de un molde: la hoja de vida abre al
   instante ("cada molde tiene su expediente en el bolsillo").
9. KPIs: mostrar el impacto económico estimado y la estimación
   predictiva ("sabemos cuánto cuesta cada paro y cuándo tocará
   el siguiente mantenimiento").
10. Reporte: descargar el PDF ejecutivo y mostrarlo.
11. Cerrar mostrando la instalación como app desde el navegador.


EVIDENCIAS RECOMENDADAS PARA LA ENTREGA

1. Pantalla de inicio de sesión con acceso demo.
2. Panel general con salud del sistema.
3. Gestión de moldes.
4. Registro de mantenimiento prellenado desde una alerta.
5. Historial con trazabilidad.
6. Alertas con prioridad y acción recomendada.
7. Cronograma con actividad completada.
8. Dashboard de KPIs con gráfica de flota.
9. Reporte ejecutivo descargado.
10. App instalada desde el QR en un celular.


CONCLUSIÓN

Moldetrack convierte el mantenimiento preventivo de moldes en un
proceso medible y trazable: cada alerta indica qué hacer, cada
intervención queda documentada y cada actividad programada se
cierra dentro del ciclo PDCA. Esto reduce los paros no planeados
y facilita la toma de decisiones con datos.

====================================================================
Moldetrack · Prototipo de mantenimiento preventivo industrial
====================================================================
