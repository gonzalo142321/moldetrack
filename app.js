/* =========================================================
   MOLDETRACK - app.js
   Plataforma de mantenimiento preventivo de moldes industriales
   HTML + CSS + JS puro + localStorage + PWA
   ========================================================= */

'use strict';

/* =========================
   ESTADO GLOBAL
========================= */

const APP_NOMBRE = 'Moldetrack';

const STATE = {
  moldes: [],
  registros: [],
  cronograma: [],
  inspecciones: [],
  evidencias: [],
  pruebas: []
};

const PREFIJO = 'mtk_';
const PREFIJO_ANTIGUO = 'mut_';

const STORAGE_KEYS = {
  usuarios: `${PREFIJO}usuarios`,
  sesion: `${PREFIJO}sesion_activa`
};

const DATA_KEYS = [
  'moldes',
  'registros',
  'cronograma',
  'inspecciones',
  'evidencias',
  'pruebas'
];

let usuarioActivo = null;
let flujoPendiente = null;      // { tipo, moldeUid, cronUid } para prellenar el registro
let cronogramaEnCurso = null;   // uid de actividad del cronograma que se completará al guardar
let confirmCallback = null;

/* =========================
   INICIO
========================= */

document.addEventListener('DOMContentLoaded', () => {
  capturarDeepLink();
  migrarDatosAntiguos();
  revisarSesion();
  registrarServiceWorker();
  vigilarConexion();

  // Enter para iniciar sesión
  ['login-usuario', 'login-password'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter') iniciarSesion();
      });
    }
  });

  // Escape cierra cualquier modal abierto y el menú lateral
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(m => m.classList.add('hidden'));
      cerrarMenu();
    }
  });
});

/* =========================
   UTILIDADES
========================= */

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
}

function normalizarUsuario(valor) {
  return String(valor || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fechaHora(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fechaActualInput(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function fechaRelativa(diasAtras, hora = '09:00') {
  const d = new Date();
  d.setDate(d.getDate() - diasAtras);
  return `${fechaActualInput(d)} ${hora}`;
}

function soloFechaRelativa(diasAtras) {
  const d = new Date();
  d.setDate(d.getDate() - diasAtras);
  return fechaActualInput(d);
}

function diasDesde(fechaISO) {
  if (!fechaISO) return null;
  const f = new Date(String(fechaISO).replace(' ', 'T'));
  if (isNaN(f.getTime())) return null;
  return Math.floor((Date.now() - f.getTime()) / (1000 * 60 * 60 * 24));
}

function escHtml(valor) {
  return String(valor || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function numero(valor) {
  return Number(valor) || 0;
}

function toast(mensaje, tipo = 'success') {
  const el = document.getElementById('toast');

  if (!el) return;

  el.textContent = mensaje;
  el.className = `toast ${tipo === 'error' ? 'toast-error' : 'toast-success'}`;
  el.classList.remove('hidden');

  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3000);
}

function setText(id, valor) {
  const el = document.getElementById(id);
  if (el) el.textContent = valor;
}

function cerrarModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('hidden');
}

function abrirModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('hidden');
}

function cerrarModalOverlay(evento, id) {
  if (evento.target === evento.currentTarget) {
    cerrarModal(id);
  }
}

/* Confirmación con la identidad visual de la app (sustituye a confirm()) */
function confirmar(titulo, mensaje, onOk, textoOk = 'Confirmar') {
  setText('confirm-titulo', titulo);
  setText('confirm-mensaje', mensaje);

  const boton = document.getElementById('confirm-ok');

  if (boton) {
    boton.textContent = textoOk;
    confirmCallback = onOk;
    boton.onclick = () => {
      cerrarModal('modal-confirm');
      if (typeof confirmCallback === 'function') confirmCallback();
      confirmCallback = null;
    };
  }

  abrirModal('modal-confirm');
}

function descargarArchivo(nombre, contenido, tipo = 'text/plain;charset=utf-8') {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = nombre;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/* =========================
   SEGURIDAD: HASH DE CONTRASEÑAS
========================= */

async function hashPassword(password) {
  const texto = `mtk::${password}`;

  try {
    if (window.crypto && crypto.subtle) {
      const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
      return Array.from(new Uint8Array(buffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch (error) {
    // Contexto no seguro: usar respaldo determinista
  }

  // Respaldo FNV-1a para contextos sin crypto.subtle (http en red local)
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `f${h.toString(16)}`;
}

/* =========================
   MIGRACIÓN DESDE VERSIONES ANTERIORES (Moldes UT)
========================= */

function migrarDatosAntiguos() {
  try {
    Object.keys(localStorage).forEach(clave => {
      if (clave.startsWith(PREFIJO_ANTIGUO)) {
        const nueva = PREFIJO + clave.slice(PREFIJO_ANTIGUO.length);
        if (localStorage.getItem(nueva) === null) {
          localStorage.setItem(nueva, localStorage.getItem(clave));
        }
      }
    });
  } catch (error) {
    // localStorage no disponible: la app seguirá funcionando en memoria
  }
}

/* =========================
   USUARIOS Y SESIÓN
========================= */

function obtenerUsuarios() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.usuarios)) || [];
  } catch (error) {
    return [];
  }
}

function guardarUsuarios(usuarios) {
  localStorage.setItem(STORAGE_KEYS.usuarios, JSON.stringify(usuarios));
}

async function crearCuenta() {
  const usuario = normalizarUsuario(document.getElementById('login-usuario').value);
  const password = document.getElementById('login-password').value.trim();

  if (!usuario || !password) {
    toast('Ingresa usuario y contraseña para crear la cuenta.', 'error');
    return;
  }

  if (usuario.length < 3) {
    toast('El usuario debe tener mínimo 3 caracteres.', 'error');
    return;
  }

  if (password.length < 4) {
    toast('La contraseña debe tener mínimo 4 caracteres.', 'error');
    return;
  }

  const usuarios = obtenerUsuarios();

  if (usuarios.some(u => u.usuario === usuario)) {
    toast('Ese usuario ya existe. Inicia sesión.', 'error');
    return;
  }

  usuarios.push({
    usuario,
    passwordHash: await hashPassword(password),
    fechaCreacion: fechaHora()
  });

  guardarUsuarios(usuarios);
  localStorage.setItem(STORAGE_KEYS.sesion, usuario);

  abrirApp(usuario);
  toast('Cuenta creada correctamente.');
}

async function iniciarSesion() {
  const usuario = normalizarUsuario(document.getElementById('login-usuario').value);
  const password = document.getElementById('login-password').value.trim();

  if (!usuario || !password) {
    toast('Ingresa usuario y contraseña.', 'error');
    return;
  }

  const usuarios = obtenerUsuarios();
  const cuenta = usuarios.find(u => u.usuario === usuario);

  if (!cuenta) {
    toast('Usuario o contraseña incorrectos.', 'error');
    return;
  }

  const hash = await hashPassword(password);
  let valido = cuenta.passwordHash === hash;

  // Compatibilidad con cuentas antiguas (contraseña sin hash): validar y actualizar
  if (!valido && cuenta.password && cuenta.password === password) {
    valido = true;
    cuenta.passwordHash = hash;
    delete cuenta.password;
    guardarUsuarios(usuarios);
  }

  if (!valido) {
    toast('Usuario o contraseña incorrectos.', 'error');
    return;
  }

  // Si es la cuenta demo y aún no tiene datos, precargar la demostración
  localStorage.setItem(STORAGE_KEYS.sesion, usuario);

  if (usuario === 'demo') {
    usuarioActivo = 'demo';
    cargarDatosUsuario();
    if (STATE.moldes.length === 0) sembrarDatosDemo();
  }

  abrirApp(usuario);
  toast('Sesión iniciada.');
}

/* Acceso demo de un toque: crea la cuenta demo y precarga datos de ejemplo */
async function entrarDemo() {
  const usuarios = obtenerUsuarios();

  if (!usuarios.some(u => u.usuario === 'demo')) {
    usuarios.push({
      usuario: 'demo',
      passwordHash: await hashPassword('1234'),
      fechaCreacion: fechaHora()
    });
    guardarUsuarios(usuarios);
  }

  localStorage.setItem(STORAGE_KEYS.sesion, 'demo');
  usuarioActivo = 'demo';

  cargarDatosUsuario();

  if (STATE.moldes.length === 0) {
    sembrarDatosDemo();
  }

  abrirApp('demo');
  toast('Bienvenido a la demostración de Moldetrack.');
}

function revisarSesion() {
  const sesion = localStorage.getItem(STORAGE_KEYS.sesion);

  if (sesion) {
    abrirApp(sesion);
  } else {
    mostrarLogin();
  }
}

function abrirApp(usuario) {
  usuarioActivo = usuario;

  const login = document.getElementById('login-screen');
  const app = document.getElementById('app');

  if (login) login.classList.add('hidden');
  if (app) app.classList.remove('hidden');

  setText('usuario-activo', `Usuario: ${usuario}`);
  setText('sidebar-usuario', usuario);

  cargarDatosUsuario();
  navigate('inicio');
  consumirDeepLink();
}

function mostrarLogin() {
  const login = document.getElementById('login-screen');
  const app = document.getElementById('app');

  if (login) login.classList.remove('hidden');
  if (app) app.classList.add('hidden');
}

function cerrarSesion() {
  localStorage.removeItem(STORAGE_KEYS.sesion);
  usuarioActivo = null;
  flujoPendiente = null;
  cronogramaEnCurso = null;

  DATA_KEYS.forEach(k => {
    STATE[k] = [];
  });

  const usuarioInput = document.getElementById('login-usuario');
  const passInput = document.getElementById('login-password');

  if (usuarioInput) usuarioInput.value = '';
  if (passInput) passInput.value = '';

  mostrarLogin();
  toast('Sesión cerrada.');
}

/* =========================
   LOCALSTORAGE POR USUARIO
========================= */

function storageKey(tipo) {
  return `${PREFIJO}${usuarioActivo}_${tipo}`;
}

function cargarDatosUsuario() {
  DATA_KEYS.forEach(tipo => {
    try {
      const raw = localStorage.getItem(storageKey(tipo));
      STATE[tipo] = raw ? JSON.parse(raw) : [];
    } catch (error) {
      STATE[tipo] = [];
    }
  });

  normalizarDatos();
  cargarConfig();
}

/* Compatibilidad con estructuras de versiones anteriores */
function normalizarDatos() {
  STATE.registros.forEach(r => {
    if (!r.fechaHora && r.fecha) {
      r.fechaHora = r.fecha;
    }
    if (r.fechaHora && String(r.fechaHora).includes(' ')) {
      const partes = String(r.fechaHora).split(' ');
      if (!r.fecha || String(r.fecha).includes(' ')) r.fecha = partes[0];
      if (!r.hora) r.hora = partes[1];
    }
  });

  STATE.cronograma.forEach(c => {
    if (!c.estado) c.estado = 'Pendiente';
    if (!c.moldeUid && c.moldeId) {
      const molde = STATE.moldes.find(m => m.id === c.moldeId);
      if (molde) c.moldeUid = molde.uid;
    }
  });
}

function guardarDatos(tipo) {
  try {
    localStorage.setItem(storageKey(tipo), JSON.stringify(STATE[tipo]));
  } catch (error) {
    toast('No se pudo guardar en este navegador.', 'error');
  }
}

function guardarTodo() {
  DATA_KEYS.forEach(tipo => guardarDatos(tipo));
}

/* =========================
   DATOS DE DEMOSTRACIÓN (EXPO)
========================= */

function sembrarDatosDemo() {
  STATE.moldes = [
    {
      uid: uid(), id: 'MOL-001', nombre: 'Molde tapa contenedor 5L', area: 'Inyectora 01',
      ciclos: 12450, limite: 15000, fechaMant: soloFechaRelativa(4), tipoMant: 'Limpieza',
      observaciones: 'Molde principal de la línea de contenedores.', fechaAlta: fechaRelativa(60, '08:00')
    },
    {
      uid: uid(), id: 'MOL-002', nombre: 'Molde carcasa ventilador', area: 'Inyectora 02',
      ciclos: 8900, limite: 10000, fechaMant: soloFechaRelativa(9), tipoMant: 'Lubricación',
      observaciones: 'Vigilar guías de expulsión.', fechaAlta: fechaRelativa(58, '08:00')
    },
    {
      uid: uid(), id: 'MOL-003', nombre: 'Molde engrane reductor', area: 'Prensa hidráulica A',
      ciclos: 15600, limite: 15000, fechaMant: soloFechaRelativa(21), tipoMant: 'Inspección',
      observaciones: 'Presenta acumulación de residuo en cavidad 3.', fechaAlta: fechaRelativa(55, '08:00')
    },
    {
      uid: uid(), id: 'MOL-004', nombre: 'Molde conector eléctrico', area: 'Inyectora 03',
      ciclos: 3200, limite: 12000, fechaMant: soloFechaRelativa(2), tipoMant: 'Limpieza',
      observaciones: '', fechaAlta: fechaRelativa(40, '08:00')
    },
    {
      uid: uid(), id: 'MOL-005', nombre: 'Molde base soporte motor', area: 'Prensa hidráulica B',
      ciclos: 7040, limite: 8000, fechaMant: soloFechaRelativa(35), tipoMant: 'Lubricación',
      observaciones: 'Sin mantenimiento reciente por carga de producción.', fechaAlta: fechaRelativa(52, '08:00')
    },
    {
      uid: uid(), id: 'MOL-006', nombre: 'Molde clip sujeción', area: 'Inyectora 01',
      ciclos: 1500, limite: 9000, fechaMant: soloFechaRelativa(6), tipoMant: 'Inspección',
      observaciones: '', fechaAlta: fechaRelativa(30, '08:00')
    }
  ];

  const registroDemo = (molde, dias, hora, tipo, usuario, ciclos, tiempoMuerto, estadoFinal, obs) => ({
    uid: uid(),
    moldeUid: molde.uid,
    moldeId: molde.id,
    moldeNombre: molde.nombre,
    fecha: soloFechaRelativa(dias),
    hora,
    fechaHora: fechaRelativa(dias, hora),
    tipo,
    usuario,
    ciclos,
    tiempoMuerto,
    checklist: {
      residuos: tipo === 'Limpieza',
      lubricacion: tipo === 'Lubricación',
      desgaste: tipo === 'Inspección',
      funcionamiento: true
    },
    estadoFinal,
    observaciones: obs
  });

  const m1 = STATE.moldes[0];
  const m2 = STATE.moldes[1];
  const m3 = STATE.moldes[2];
  const m4 = STATE.moldes[3];
  const m5 = STATE.moldes[4];
  const m6 = STATE.moldes[5];

  STATE.registros = [
    registroDemo(m1, 25, '07:40', 'Limpieza', 'C. Ramírez', 4800, 1.5, 'Operativo', 'Limpieza profunda de cavidades.'),
    registroDemo(m2, 23, '10:15', 'Lubricación', 'J. Torres', 3100, 0.5, 'Operativo', ''),
    registroDemo(m3, 21, '09:05', 'Inspección', 'A. Mendoza', 5200, 0, 'Próximo mantenimiento', 'Se detectó residuo en cavidad 3.'),
    registroDemo(m1, 18, '08:20', 'Lubricación', 'J. Torres', 4100, 0.5, 'Operativo', ''),
    registroDemo(m4, 16, '13:45', 'Limpieza', 'C. Ramírez', 1500, 1, 'Operativo', ''),
    registroDemo(m2, 12, '07:55', 'Limpieza', 'C. Ramírez', 2900, 1, 'Operativo', ''),
    registroDemo(m5, 35, '11:30', 'Lubricación', 'J. Torres', 2600, 0.5, 'Operativo', 'Última intervención registrada.'),
    registroDemo(m1, 11, '09:10', 'Inspección', 'A. Mendoza', 3550, 0, 'Operativo', ''),
    registroDemo(m3, 8, '15:20', 'Reparación menor', 'R. Salas', 2100, 3.5, 'Mantenimiento requerido', 'Ajuste de expulsores; requiere limpieza mayor.'),
    registroDemo(m6, 6, '08:00', 'Inspección', 'A. Mendoza', 900, 0, 'Operativo', ''),
    registroDemo(m1, 4, '07:35', 'Limpieza', 'C. Ramírez', 3900, 1, 'Operativo', ''),
    registroDemo(m4, 2, '12:10', 'Limpieza', 'C. Ramírez', 1700, 0.5, 'Operativo', '')
  ];

  STATE.cronograma = [
    {
      uid: uid(), moldeUid: m3.uid, moldeId: m3.id, tipo: 'Limpieza',
      fecha: soloFechaRelativa(1), responsable: 'C. Ramírez', prioridad: 'Alta',
      observaciones: 'Limpieza mayor tras reparación de expulsores.',
      estado: 'Pendiente', fechaCreacion: fechaRelativa(8, '16:00')
    },
    {
      uid: uid(), moldeUid: m2.uid, moldeId: m2.id, tipo: 'Lubricación',
      fecha: soloFechaRelativa(0), responsable: 'J. Torres', prioridad: 'Media',
      observaciones: '', estado: 'Pendiente', fechaCreacion: fechaRelativa(5, '16:00')
    },
    {
      uid: uid(), moldeUid: m1.uid, moldeId: m1.id, tipo: 'Inspección',
      fecha: soloFechaRelativa(-3), responsable: 'A. Mendoza', prioridad: 'Media',
      observaciones: 'Inspección de rutina semanal.', estado: 'Pendiente', fechaCreacion: fechaRelativa(4, '16:00')
    },
    {
      uid: uid(), moldeUid: m5.uid, moldeId: m5.id, tipo: 'Limpieza',
      fecha: soloFechaRelativa(-6), responsable: 'C. Ramírez', prioridad: 'Alta',
      observaciones: '', estado: 'Pendiente', fechaCreacion: fechaRelativa(3, '16:00')
    },
    {
      uid: uid(), moldeUid: m4.uid, moldeId: m4.id, tipo: 'Limpieza',
      fecha: soloFechaRelativa(14), responsable: 'C. Ramírez', prioridad: 'Baja',
      observaciones: 'Completada dentro del plan.', estado: 'Completada',
      fechaCompletado: fechaRelativa(14, '13:00'), fechaCreacion: fechaRelativa(20, '16:00')
    }
  ];

  STATE.inspecciones = [
    {
      uid: uid(), moldeUid: m3.uid, moldeId: m3.id, responsable: 'A. Mendoza',
      checklist: { limpieza: false, lubricacion: true, residuos: false, desgaste: false, tornilleria: true, funcionamiento: true, seguimiento: true },
      observaciones: 'Residuo visible en cavidad 3; programar limpieza mayor.',
      fecha: fechaRelativa(8, '15:40')
    },
    {
      uid: uid(), moldeUid: m1.uid, moldeId: m1.id, responsable: 'A. Mendoza',
      checklist: { limpieza: true, lubricacion: true, residuos: true, desgaste: true, tornilleria: true, funcionamiento: true, seguimiento: false },
      observaciones: 'Molde en condiciones óptimas.',
      fecha: fechaRelativa(11, '09:25')
    }
  ];

  STATE.evidencias = [
    { uid: uid(), tipo: 'Fotografía', descripcion: 'Cavidad 3 del MOL-003 antes y después de la limpieza.', fecha: fechaRelativa(8, '16:05') },
    { uid: uid(), tipo: 'Bitácora', descripcion: 'Bitácora semanal de limpieza y lubricación de la Inyectora 01.', fecha: fechaRelativa(4, '14:00') },
    { uid: uid(), tipo: 'Prueba de funcionamiento', descripcion: 'Ciclo de prueba del MOL-001 tras limpieza: sin atascamientos.', fecha: fechaRelativa(4, '10:30') }
  ];

  STATE.config = { costoHora: 850, horasEvitadas: 2 };
  guardarConfig();

  // Evidencia fotográfica de muestra (generada localmente)
  const fotoA = generarFotoDemo('ANTES', '#7a4a2b');
  const fotoD = generarFotoDemo('DESPUÉS', '#0f7a3b');
  if (fotoA && fotoD) {
    STATE.registros[STATE.registros.length - 1].fotoAntes = fotoA;
    STATE.registros[STATE.registros.length - 1].fotoDespues = fotoD;
    STATE.registros[8].fotoAntes = fotoA;
    STATE.registros[8].fotoDespues = fotoD;
    STATE.evidencias[0].foto = fotoD;
  }

  STATE.pruebas = [
    { uid: uid(), flujo: 'Registro de limpieza', resultado: 'Correcto', observaciones: 'Flujo completo en menos de 1 minuto.', fecha: fechaRelativa(9, '12:00') },
    { uid: uid(), flujo: 'Alerta por ciclos', resultado: 'Correcto', observaciones: 'La alerta crítica del MOL-003 se generó al superar el límite.', fecha: fechaRelativa(7, '12:30') },
    { uid: uid(), flujo: 'Cronograma preventivo', resultado: 'Correcto', observaciones: 'Actividad completada genera registro en historial.', fecha: fechaRelativa(5, '17:10') },
    { uid: uid(), flujo: 'PWA', resultado: 'Correcto', observaciones: 'Instalación desde QR verificada en Android y iOS.', fecha: fechaRelativa(2, '18:00') },
    { uid: uid(), flujo: 'Reporte final', resultado: 'Correcto', observaciones: 'PDF ejecutivo generado y verificado en 3 visores.', fecha: fechaRelativa(1, '10:20') },
    { uid: uid(), flujo: 'Alerta por ciclos', resultado: 'Correcto', observaciones: 'QR individual del MOL-001 abre su hoja de vida al escanear.', fecha: fechaRelativa(1, '17:45') }
  ];

  guardarTodo();
}

function cargarDatosDemoManual() {
  confirmar(
    'Cargar datos de demostración',
    'Se agregarán moldes, registros y actividades de ejemplo a la cuenta actual. Los datos existentes se reemplazarán. ¿Continuar?',
    () => {
      sembrarDatosDemo();
      navigate('inicio');
      toast('Datos de demostración cargados.');
    },
    'Cargar datos'
  );
}

function confirmarBorrarDatosUsuario() {
  confirmar(
    'Borrar mis datos',
    'Se eliminarán todos los moldes, registros, cronograma, inspecciones, evidencias y pruebas del usuario actual. Esta acción no se puede deshacer.',
    () => {
      DATA_KEYS.forEach(tipo => {
        STATE[tipo] = [];
        try {
          localStorage.removeItem(storageKey(tipo));
        } catch (error) { /* sin acceso a storage */ }
      });

      STATE.config = { costoHora: 0, horasEvitadas: 2 };
      try {
        localStorage.removeItem(storageKey('config'));
      } catch (error) { /* sin acceso a storage */ }

      navigate('inicio');
      toast('Datos eliminados.');
    },
    'Borrar todo'
  );
}

/* =========================
   MENÚ LATERAL (UI)
========================= */

function abrirMenu() {
  const menu = document.getElementById('sidebar');
  const scrim = document.getElementById('menu-scrim');

  if (menu) menu.classList.add('open');
  if (scrim) scrim.classList.add('show');
  if (document.body && document.body.classList) document.body.classList.add('menu-open');
}

function cerrarMenu() {
  const menu = document.getElementById('sidebar');
  const scrim = document.getElementById('menu-scrim');

  if (menu) menu.classList.remove('open');
  if (scrim) scrim.classList.remove('show');
  if (document.body && document.body.classList) document.body.classList.remove('menu-open');
}

function toggleMenu() {
  const menu = document.getElementById('sidebar');

  if (menu && menu.classList.contains('open')) {
    cerrarMenu();
  } else {
    abrirMenu();
  }
}

/* =========================
   NAVEGACIÓN
========================= */

function navigate(pantalla) {
  cerrarMenu();

  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.remove('active');
  });

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('active');
  });

  document.querySelectorAll('.side-link').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.screen === pantalla);
  });

  const screen = document.getElementById(`screen-${pantalla}`);
  const nav = document.getElementById(`nav-${pantalla}`);

  if (screen) screen.classList.add('active');
  if (nav) nav.classList.add('active');

  renderPantalla(pantalla);

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderPantalla(pantalla) {
  switch (pantalla) {
    case 'inicio': renderInicio(); break;
    case 'moldes': renderMoldes(); break;
    case 'registro': prepararRegistro(); break;
    case 'historial': renderHistorial(); break;
    case 'alertas': renderAlertas(); break;
    case 'cronograma': renderCronograma(); break;
    case 'inspeccion': renderInspecciones(); break;
    case 'evidencias': renderEvidencias(); break;
    case 'pruebas': renderPruebas(); break;
    case 'dashboard': renderDashboard(); break;
    case 'reporte': generarVistaPrevia(); break;
    case 'ficha': renderFicha(); break;
    case 'ajustes': llenarConfigUI(); break;
    default: break;
  }

  actualizarContadorAlertas();
}

function actualizarContadorAlertas() {
  const total = generarAlertas().length;
  const badge = document.getElementById('side-alert-count');

  if (badge) {
    badge.textContent = total;
    badge.classList.toggle('hidden', total === 0);
  }
}

/* =========================
   ESTADOS DE MOLDE
========================= */

function estadoMolde(ciclos, limite) {
  ciclos = numero(ciclos);
  limite = numero(limite);

  if (limite <= 0) return 'Operativo';

  const porcentaje = ciclos / limite;

  if (porcentaje >= 1) return 'Mantenimiento requerido';
  if (porcentaje >= 0.8) return 'Próximo mantenimiento';

  return 'Operativo';
}

function claseBadgeEstado(estado) {
  if (estado === 'Mantenimiento requerido') return 'badge badge-danger';
  if (estado === 'Próximo mantenimiento') return 'badge badge-warning';
  return 'badge badge-success';
}

function claseDotEstado(estado) {
  if (estado === 'Mantenimiento requerido') return 'dot-red';
  if (estado === 'Próximo mantenimiento') return 'dot-yellow';
  return 'dot-green';
}

function claseBarraPorcentaje(porcentaje) {
  if (porcentaje >= 100) return 'fill-danger';
  if (porcentaje >= 80) return 'fill-warning';
  return 'fill-success';
}

function porcentajeCiclos(molde) {
  const limite = numero(molde.limite);
  const ciclos = numero(molde.ciclos);

  if (limite <= 0) return 0;

  return Math.min(100, Math.round((ciclos / limite) * 100));
}

/* =========================
   KPIs
========================= */

function calcularTiempoEntreMantenimientos() {
  const grupos = {};

  STATE.registros.forEach(registro => {
    const key = registro.moldeUid || registro.moldeId;
    if (!key) return;

    const fecha = new Date(String(registro.fechaHora || registro.fecha).replace(' ', 'T'));
    if (isNaN(fecha.getTime())) return;

    if (!grupos[key]) grupos[key] = [];
    grupos[key].push(fecha);
  });

  let totalHoras = 0;
  let comparaciones = 0;

  Object.values(grupos).forEach(fechas => {
    fechas.sort((a, b) => a - b);

    for (let i = 1; i < fechas.length; i++) {
      const horas = (fechas[i] - fechas[i - 1]) / (1000 * 60 * 60);
      if (horas >= 0) {
        totalHoras += horas;
        comparaciones++;
      }
    }
  });

  if (comparaciones === 0) {
    return { horas: 0, dias: 0, texto: 'Sin datos' };
  }

  const horas = totalHoras / comparaciones;
  const dias = horas / 24;

  return { horas, dias, texto: `${dias.toFixed(1)} días` };
}

function calcularKPIs() {
  const total = STATE.moldes.length;

  let operativos = 0;
  let proximos = 0;
  let requeridos = 0;

  STATE.moldes.forEach(molde => {
    const estado = estadoMolde(molde.ciclos, molde.limite);

    if (estado === 'Operativo') operativos++;
    if (estado === 'Próximo mantenimiento') proximos++;
    if (estado === 'Mantenimiento requerido') requeridos++;
  });

  const totalRegistros = STATE.registros.length;
  const limpiezas = STATE.registros.filter(r => r.tipo === 'Limpieza').length;
  const lubricaciones = STATE.registros.filter(r => r.tipo === 'Lubricación').length;
  const inspecciones = STATE.registros.filter(r => r.tipo === 'Inspección').length;
  const reparaciones = STATE.registros.filter(r => r.tipo === 'Reparación menor').length;

  const tiempoMuertoTotal = STATE.registros.reduce((acc, r) => acc + numero(r.tiempoMuerto), 0);

  const promedioTiempoMuerto = totalRegistros > 0
    ? tiempoMuertoTotal / totalRegistros
    : 0;

  const salud = total > 0
    ? Math.round(((operativos + proximos * 0.5) / total) * 100)
    : 0;

  const cumplimientoPreventivo = total > 0
    ? Math.round(((operativos + proximos) / total) * 100)
    : 0;

  const tiempoEntre = calcularTiempoEntreMantenimientos();

  // Estimación del modelo: proyección de reducción de tiempos muertos
  const baseIntervenciones = Math.min(25, totalRegistros * 4);
  const basePreventivo = totalRegistros > 0
    ? Math.round(((limpiezas + lubricaciones + inspecciones) / totalRegistros) * 20)
    : 0;
  const penalizacionAlertas = requeridos * 3;
  const reduccionProyectada = Math.max(0, Math.min(45, baseIntervenciones + basePreventivo - penalizacionAlertas));

  return {
    total,
    operativos,
    proximos,
    requeridos,
    conAlerta: proximos + requeridos,
    totalRegistros,
    limpiezas,
    lubricaciones,
    inspecciones,
    reparaciones,
    tiempoMuertoTotal,
    promedioTiempoMuerto,
    salud,
    cumplimientoPreventivo,
    tiempoEntre,
    reduccionProyectada
  };
}

/* =========================
   ALERTAS
========================= */

const DIAS_MANTENIMIENTO_ATRASADO = 30;

function generarAlertas() {
  const alertas = [];
  const hoy = fechaActualInput();

  STATE.moldes.forEach(molde => {
    const estado = estadoMolde(molde.ciclos, molde.limite);
    const pct = porcentajeCiclos(molde);

    if (estado === 'Mantenimiento requerido') {
      alertas.push({
        prioridad: 'Crítica',
        peso: 3,
        clase: 'danger',
        icono: '🚨',
        titulo: `${molde.id} · ${molde.nombre}`,
        estado: estado,
        mensaje: `Superó el límite de ciclos (${molde.ciclos}/${molde.limite}, ${pct}%). Riesgo de falla y paro no planeado.`,
        accion: 'Detener el molde y registrar limpieza o reparación de inmediato.',
        moldeUid: molde.uid,
        tipoSugerido: 'Limpieza'
      });
    } else if (estado === 'Próximo mantenimiento') {
      alertas.push({
        prioridad: 'Alta',
        peso: 2,
        clase: 'warning',
        icono: '⚠️',
        titulo: `${molde.id} · ${molde.nombre}`,
        estado: estado,
        mensaje: `Al ${pct}% de su límite de ciclos (${molde.ciclos}/${molde.limite}).`,
        accion: 'Programar limpieza y lubricación antes de alcanzar el límite.',
        moldeUid: molde.uid,
        tipoSugerido: 'Limpieza'
      });
    }

    // Estimación predictiva: anticipar antes de que el molde entre en alerta por ciclos
    if (estado === 'Operativo') {
      const pred = prediccionMolde(molde);
      if (pred && pred.dias > 0 && pred.dias <= 7) {
        alertas.push({
          prioridad: 'Media',
          peso: 1,
          clase: 'info',
          icono: '📈',
          titulo: `${molde.id} · ${molde.nombre}`,
          estado: 'Estimación predictiva',
          mensaje: `Podría requerir mantenimiento aproximadamente en ${pred.dias} día(s) (hacia el ${pred.fecha}) según su comportamiento histórico (~${pred.ritmo} ciclos/día).`,
          accion: 'Anticipar la limpieza y lubricación dentro del cronograma de esta semana.',
          moldeUid: molde.uid,
          tipoSugerido: 'Limpieza'
        });
      }
    }

    const dias = diasDesde(molde.fechaMant);

    if (estado === 'Operativo' && dias !== null && dias > DIAS_MANTENIMIENTO_ATRASADO) {
      alertas.push({
        prioridad: 'Media',
        peso: 1,
        clase: 'info',
        icono: '📆',
        titulo: `${molde.id} · ${molde.nombre}`,
        estado: 'Mantenimiento atrasado',
        mensaje: `Último mantenimiento hace ${dias} días (${molde.fechaMant}).`,
        accion: 'Realizar inspección y limpieza de rutina para mantener la trazabilidad.',
        moldeUid: molde.uid,
        tipoSugerido: 'Inspección'
      });
    }
  });

  STATE.cronograma.forEach(item => {
    if (!item.fecha || item.estado === 'Completada') return;

    if (item.fecha < hoy) {
      alertas.push({
        prioridad: 'Alta',
        peso: 2,
        clase: 'warning',
        icono: '📅',
        titulo: `${item.moldeId} · Actividad vencida`,
        estado: 'Programación vencida',
        mensaje: `${item.tipo} programada para ${item.fecha}. Responsable: ${item.responsable || 'Sin asignar'}.`,
        accion: 'Completar la actividad desde el cronograma para cerrar el ciclo.',
        cronUid: item.uid
      });
    } else if (item.fecha === hoy) {
      alertas.push({
        prioridad: 'Media',
        peso: 1,
        clase: 'info',
        icono: '🔔',
        titulo: `${item.moldeId} · Actividad de hoy`,
        estado: 'Programada para hoy',
        mensaje: `${item.tipo} programada para hoy. Responsable: ${item.responsable || 'Sin asignar'}.`,
        accion: 'Realizar la actividad y marcarla como completada.',
        cronUid: item.uid
      });
    }
  });

  return alertas.sort((a, b) => b.peso - a.peso);
}

function claseBadgePrioridad(prioridad) {
  if (prioridad === 'Crítica') return 'badge badge-danger';
  if (prioridad === 'Alta') return 'badge badge-warning';
  return 'badge badge-info';
}

/* Un toque desde la alerta al registro de mantenimiento */
function atenderAlerta(moldeUid, tipoSugerido) {
  flujoPendiente = { tipo: tipoSugerido || 'Limpieza', moldeUid: moldeUid };
  navigate('registro');
}

/* =========================
   PANTALLA DE INICIO
========================= */

function renderInicio() {
  const kpi = calcularKPIs();
  const alertas = generarAlertas();

  setText('stat-moldes', kpi.total);
  setText('stat-registros', kpi.totalRegistros);
  setText('stat-alertas', alertas.length);
  setText('stat-actividades', STATE.cronograma.filter(c => c.estado !== 'Completada').length);
  setText('home-salud', `${kpi.salud}%`);
  setText('home-salud-small', `${kpi.salud}%`);

  const ring = document.getElementById('home-salud-ring');
  if (ring) ring.style.setProperty('--pct', kpi.salud);

  renderHomeEstadoMoldes();
  renderHomeAlertas();
}

function renderHomeEstadoMoldes() {
  const cont = document.getElementById('home-estado-moldes');
  if (!cont) return;

  if (STATE.moldes.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>No hay moldes registrados</strong>
        Agrega tu primer molde para comenzar el control preventivo.
      </div>
    `;
    return;
  }

  const orden = { 'Mantenimiento requerido': 0, 'Próximo mantenimiento': 1, 'Operativo': 2 };
  const moldes = [...STATE.moldes]
    .sort((a, b) => orden[estadoMolde(a.ciclos, a.limite)] - orden[estadoMolde(b.ciclos, b.limite)])
    .slice(0, 5);

  cont.innerHTML = moldes.map(molde => {
    const estado = estadoMolde(molde.ciclos, molde.limite);
    const pct = porcentajeCiclos(molde);

    return `
      <div class="status-item">
        <div class="status-left">
          <span class="status-dot ${claseDotEstado(estado)}"></span>
          <div>
            <span class="status-title">${escHtml(molde.id)} · ${escHtml(molde.nombre)}</span>
            <span class="status-sub">${escHtml(estado)} · ${pct}% de ciclos</span>
          </div>
        </div>
        <span class="status-value">${numero(molde.ciclos)}/${numero(molde.limite)}</span>
      </div>
    `;
  }).join('');
}

function renderHomeAlertas() {
  const cont = document.getElementById('home-alertas');
  if (!cont) return;

  const alertas = generarAlertas().slice(0, 5);

  if (alertas.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin alertas activas</strong>
        Todo está bajo control.
      </div>
    `;
    return;
  }

  cont.innerHTML = alertas.map(alerta => `
    <div class="status-item">
      <div class="status-left">
        <span>${alerta.icono}</span>
        <div>
          <span class="status-title">${escHtml(alerta.titulo)}</span>
          <span class="status-sub">${escHtml(alerta.mensaje)}</span>
        </div>
      </div>
      <span class="${claseBadgePrioridad(alerta.prioridad)}">${escHtml(alerta.prioridad)}</span>
    </div>
  `).join('');
}

/* =========================
   FLUJOS RÁPIDOS
========================= */

function flujoRecordatorioLimpieza() {
  navigate('alertas');
}

function flujoRegistroLimpieza() {
  if (STATE.moldes.length === 0) {
    toast('Primero agrega un molde para registrar limpieza.', 'error');
    navigate('moldes');
    return;
  }

  flujoPendiente = { tipo: 'Limpieza' };
  navigate('registro');
}

function flujoRegistroLubricacion() {
  if (STATE.moldes.length === 0) {
    toast('Primero agrega un molde para registrar lubricación.', 'error');
    navigate('moldes');
    return;
  }

  flujoPendiente = { tipo: 'Lubricación' };
  navigate('registro');
}

/* =========================
   MOLDES
========================= */

function abrirModalMolde() {
  setText('modal-molde-title', 'Agregar molde');

  document.getElementById('molde-edit-id').value = '';
  document.getElementById('molde-id').value = '';
  document.getElementById('molde-nombre').value = '';
  document.getElementById('molde-area').value = '';
  document.getElementById('molde-ciclos').value = '';
  document.getElementById('molde-limite').value = '';
  document.getElementById('molde-fecha-mant').value = '';
  document.getElementById('molde-tipo-mant').value = '';
  document.getElementById('molde-observaciones').value = '';

  abrirModal('modal-molde');
}

function editarMolde(uidMolde) {
  const molde = STATE.moldes.find(m => m.uid === uidMolde);

  if (!molde) {
    toast('Molde no encontrado.', 'error');
    return;
  }

  setText('modal-molde-title', 'Editar molde');

  document.getElementById('molde-edit-id').value = molde.uid;
  document.getElementById('molde-id').value = molde.id;
  document.getElementById('molde-nombre').value = molde.nombre;
  document.getElementById('molde-area').value = molde.area || '';
  document.getElementById('molde-ciclos').value = molde.ciclos || 0;
  document.getElementById('molde-limite').value = molde.limite || '';
  document.getElementById('molde-fecha-mant').value = molde.fechaMant || '';
  document.getElementById('molde-tipo-mant').value = molde.tipoMant || '';
  document.getElementById('molde-observaciones').value = molde.observaciones || '';

  abrirModal('modal-molde');
}

function guardarMolde() {
  const editUid = document.getElementById('molde-edit-id').value;
  const id = document.getElementById('molde-id').value.trim().toUpperCase();
  const nombre = document.getElementById('molde-nombre').value.trim();
  const area = document.getElementById('molde-area').value.trim();
  const ciclos = parseInt(document.getElementById('molde-ciclos').value, 10) || 0;
  const limite = parseInt(document.getElementById('molde-limite').value, 10) || 0;
  const fechaMant = document.getElementById('molde-fecha-mant').value;
  const tipoMant = document.getElementById('molde-tipo-mant').value;
  const observaciones = document.getElementById('molde-observaciones').value.trim();

  if (!id || !nombre || limite <= 0) {
    toast('ID, nombre y límite de ciclos son obligatorios.', 'error');
    return;
  }

  const repetido = STATE.moldes.some(m => m.id === id && m.uid !== editUid);

  if (repetido) {
    toast('Ya existe un molde con ese ID.', 'error');
    return;
  }

  if (editUid) {
    const index = STATE.moldes.findIndex(m => m.uid === editUid);

    if (index !== -1) {
      STATE.moldes[index] = {
        ...STATE.moldes[index],
        id, nombre, area, ciclos, limite, fechaMant, tipoMant, observaciones
      };

      // Mantener sincronizado el ID visible en el cronograma
      STATE.cronograma.forEach(c => {
        if (c.moldeUid === editUid) c.moldeId = id;
      });
      guardarDatos('cronograma');
    }
  } else {
    STATE.moldes.push({
      uid: uid(),
      id, nombre, area, ciclos, limite, fechaMant, tipoMant, observaciones,
      fechaAlta: fechaHora()
    });
  }

  guardarDatos('moldes');
  cerrarModal('modal-molde');
  renderMoldes();
  renderInicio();
  actualizarContadorAlertas();

  toast('Molde guardado correctamente.');
}

function eliminarMolde(uidMolde) {
  const molde = STATE.moldes.find(m => m.uid === uidMolde);
  if (!molde) return;

  const pendientes = STATE.cronograma.filter(c => c.moldeUid === uidMolde && c.estado === 'Pendiente').length;

  confirmar(
    'Eliminar molde',
    `Se eliminará el molde ${molde.id} · ${molde.nombre}${pendientes > 0 ? ` y sus ${pendientes} actividad(es) pendiente(s) del cronograma` : ''}. Sus registros históricos se conservarán.`,
    () => {
      STATE.moldes = STATE.moldes.filter(m => m.uid !== uidMolde);
      guardarDatos('moldes');

      // Retirar actividades pendientes del molde (las completadas se conservan como historial)
      STATE.cronograma = STATE.cronograma.filter(c => !(c.moldeUid === uidMolde && c.estado === 'Pendiente'));
      guardarDatos('cronograma');

      renderMoldes();
      renderInicio();
      actualizarContadorAlertas();

      toast('Molde eliminado.');
    },
    'Eliminar'
  );
}

/* Texto de próxima acción derivado del estado del molde (solo presentación) */
function proximaAccion(molde) {
  const estado = estadoMolde(molde.ciclos, molde.limite);
  const pct = porcentajeCiclos(molde);

  if (estado === 'Mantenimiento requerido') {
    return { texto: 'Detener y realizar limpieza inmediata', urgente: true };
  }

  if (estado === 'Próximo mantenimiento') {
    return { texto: 'Programar limpieza y lubricación esta semana', urgente: false };
  }

  return { texto: `Operación normal · siguiente revisión al 80% de ciclos (actual ${pct}%)`, urgente: false };
}

function renderMoldes() {
  const cont = document.getElementById('lista-moldes');
  if (!cont) return;

  if (STATE.moldes.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>No tienes moldes registrados</strong>
        Presiona "+ Agregar" para crear el primer molde.
      </div>
    `;
    return;
  }

  cont.innerHTML = STATE.moldes.map(molde => {
    const estado = estadoMolde(molde.ciclos, molde.limite);
    const pct = porcentajeCiclos(molde);
    const accion = proximaAccion(molde);

    return `
      <article class="item-card">
        <div class="item-top">
          <div>
            <span class="item-id">${escHtml(molde.id)}</span>
            <h3 class="item-title">${escHtml(molde.nombre)}</h3>
            <p class="item-sub">${escHtml(molde.area || 'Sin área asignada')}</p>
          </div>
          <span class="${claseBadgeEstado(estado)}">${escHtml(estado)}</span>
        </div>

        <div>
          <div class="progress-row">
            <span>Ciclos acumulados</span>
            <strong>${numero(molde.ciclos)}/${numero(molde.limite)} · ${pct}%</strong>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill ${claseBarraPorcentaje(pct)}" style="width:${pct}%"></div>
          </div>
        </div>

        <div class="checklist-mini">
          <span>Último mant: ${escHtml(molde.fechaMant || 'Sin registro')}</span>
          <span>Tipo: ${escHtml(molde.tipoMant || 'Sin registro')}</span>
        </div>

        <div class="next-action${accion.urgente ? ' urgente' : ''}">
          <span>Próxima acción</span>
          <strong>${escHtml(accion.texto)}</strong>
        </div>

        ${molde.observaciones ? `<p class="item-sub">${escHtml(molde.observaciones)}</p>` : ''}

        <div class="item-actions">
          <button class="btn btn-primary btn-sm" onclick="abrirFicha('${molde.uid}')">Ficha</button>
          <button class="btn btn-outline btn-sm" onclick="mostrarQRMolde('${molde.uid}')">QR</button>
          <button class="btn btn-outline btn-sm" onclick="atenderAlerta('${molde.uid}', 'Limpieza')">Registrar</button>
          <button class="btn btn-outline btn-sm" onclick="editarMolde('${molde.uid}')">Editar</button>
          <button class="btn btn-danger btn-sm" onclick="eliminarMolde('${molde.uid}')">Eliminar</button>
        </div>
      </article>
    `;
  }).join('');
}

/* =========================
   REGISTRO DE MANTENIMIENTO
========================= */

function prepararRegistro() {
  const select = document.getElementById('reg-molde');
  if (!select) return;

  select.innerHTML = '<option value="">Selecciona un molde</option>';

  STATE.moldes.forEach(molde => {
    const option = document.createElement('option');
    option.value = molde.uid;
    option.textContent = `${molde.id} - ${molde.nombre}`;
    select.appendChild(option);
  });

  limpiarFormularioRegistro(false);
  cronogramaEnCurso = null;

  if (flujoPendiente) {
    if (flujoPendiente.tipo) {
      document.getElementById('reg-tipo').value = flujoPendiente.tipo;
      toggleReiniciarCiclos();
    }

    if (flujoPendiente.moldeUid) {
      select.value = flujoPendiente.moldeUid;
      actualizarInfoMolde();

      // Si el molde está en alerta por ciclos, premarcar el reinicio para que
      // guardar la intervención resuelva la alerta (el operador puede desmarcarlo)
      const moldeSel = STATE.moldes.find(m => m.uid === flujoPendiente.moldeUid);
      const chkReinicio = document.getElementById('chk-reiniciar-ciclos');

      if (moldeSel && chkReinicio && estadoMolde(moldeSel.ciclos, moldeSel.limite) !== 'Operativo') {
        chkReinicio.checked = true;
      }
    }

    if (flujoPendiente.cronUid) {
      cronogramaEnCurso = flujoPendiente.cronUid;
      toast(`Al guardar se completará la actividad programada de ${flujoPendiente.tipo}.`);
    } else if (flujoPendiente.tipo) {
      toast(`Flujo iniciado: ${flujoPendiente.tipo}.`);
    }

    flujoPendiente = null;
  }
}

function limpiarFormularioRegistro(mostrarMensaje = true) {
  const campos = {
    'reg-molde': '',
    'reg-usuario': '',
    'reg-tipo': '',
    'reg-ciclos': '',
    'reg-tiempo-muerto': '',
    'reg-observaciones': '',
    'reg-estado-final': 'Operativo'
  };

  Object.entries(campos).forEach(([id, valor]) => {
    const el = document.getElementById(id);
    if (el) el.value = valor;
  });

  const fecha = document.getElementById('reg-fecha');
  if (fecha) fecha.value = fechaHora();

  [
    'chk-residuos',
    'chk-lubricacion',
    'chk-desgaste',
    'chk-funcionamiento',
    'chk-reiniciar-ciclos'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.checked = false;
  });

  const wrapper = document.getElementById('reiniciar-ciclos-wrapper');
  const info = document.getElementById('info-molde-seleccionado');

  if (wrapper) wrapper.classList.add('hidden');
  if (info) info.classList.add('hidden');

  cronogramaEnCurso = null;
  reiniciarFotosRegistro();

  if (mostrarMensaje) {
    toast('Formulario limpio.');
  }
}

function actualizarInfoMolde() {
  const uidMolde = document.getElementById('reg-molde').value;
  const banner = document.getElementById('info-molde-seleccionado');

  if (!banner) return;

  if (!uidMolde) {
    banner.classList.add('hidden');
    return;
  }

  const molde = STATE.moldes.find(m => m.uid === uidMolde);

  if (!molde) {
    banner.classList.add('hidden');
    return;
  }

  const estado = estadoMolde(molde.ciclos, molde.limite);
  const pct = porcentajeCiclos(molde);

  banner.className = 'info-banner';

  if (estado === 'Mantenimiento requerido') {
    banner.classList.add('banner-danger');
  } else if (estado === 'Próximo mantenimiento') {
    banner.classList.add('banner-warning');
  } else {
    banner.classList.add('banner-success');
  }

  banner.innerHTML = `
    <strong>${escHtml(molde.id)} - ${escHtml(molde.nombre)}</strong><br>
    Estado: ${escHtml(estado)} · Ciclos: ${numero(molde.ciclos)}/${numero(molde.limite)} · ${pct}%
  `;

  banner.classList.remove('hidden');
}

function toggleReiniciarCiclos() {
  const tipo = document.getElementById('reg-tipo').value;
  const wrapper = document.getElementById('reiniciar-ciclos-wrapper');
  const checkLub = document.getElementById('chk-lubricacion');
  const checkRes = document.getElementById('chk-residuos');

  if (wrapper) {
    if (['Limpieza', 'Lubricación', 'Inspección', 'Reparación menor'].includes(tipo)) {
      wrapper.classList.remove('hidden');
    } else {
      wrapper.classList.add('hidden');
    }
  }

  if (tipo === 'Lubricación' && checkLub) checkLub.checked = true;
  if (tipo === 'Limpieza' && checkRes) checkRes.checked = true;
}

function guardarRegistro() {
  const moldeUid = document.getElementById('reg-molde').value;
  const usuario = document.getElementById('reg-usuario').value.trim();
  const tipo = document.getElementById('reg-tipo').value;
  const ciclos = parseInt(document.getElementById('reg-ciclos').value, 10) || 0;
  const tiempoMuerto = parseFloat(document.getElementById('reg-tiempo-muerto').value) || 0;
  const observaciones = document.getElementById('reg-observaciones').value.trim();
  const estadoFinal = document.getElementById('reg-estado-final').value;
  const reiniciar = document.getElementById('chk-reiniciar-ciclos').checked;

  if (!moldeUid) {
    toast('Selecciona un molde.', 'error');
    return;
  }

  if (!usuario) {
    toast('Ingresa el usuario o responsable.', 'error');
    return;
  }

  if (!tipo) {
    toast('Selecciona el tipo de actividad.', 'error');
    return;
  }

  const molde = STATE.moldes.find(m => m.uid === moldeUid);

  if (!molde) {
    toast('Molde no encontrado.', 'error');
    return;
  }

  const checklist = {
    residuos: document.getElementById('chk-residuos').checked,
    lubricacion: document.getElementById('chk-lubricacion').checked,
    desgaste: document.getElementById('chk-desgaste').checked,
    funcionamiento: document.getElementById('chk-funcionamiento').checked
  };

  const ahora = new Date();

  // Sincronizar la fecha mostrada con la fecha real de guardado
  const campoFecha = document.getElementById('reg-fecha');
  if (campoFecha) campoFecha.value = fechaHora(ahora);

  const registro = {
    uid: uid(),
    moldeUid: moldeUid,
    moldeId: molde.id,
    moldeNombre: molde.nombre,
    fecha: fechaActualInput(ahora),
    hora: `${pad2(ahora.getHours())}:${pad2(ahora.getMinutes())}`,
    fechaHora: fechaHora(ahora),
    tipo,
    usuario,
    ciclos,
    tiempoMuerto,
    checklist,
    estadoFinal,
    observaciones,
    fotoAntes: fotosRegistro.antes || null,
    fotoDespues: fotosRegistro.despues || null
  };

  STATE.registros.push(registro);
  reiniciarFotosRegistro();
  guardarDatos('registros');

  const index = STATE.moldes.findIndex(m => m.uid === moldeUid);

  if (index !== -1) {
    STATE.moldes[index].fechaMant = registro.fecha;
    STATE.moldes[index].tipoMant = tipo;

    if (reiniciar) {
      STATE.moldes[index].ciclos = 0;
    } else {
      STATE.moldes[index].ciclos = numero(STATE.moldes[index].ciclos) + ciclos;
    }
  }

  guardarDatos('moldes');

  // Si el registro proviene de una actividad programada, completarla
  if (cronogramaEnCurso) {
    const item = STATE.cronograma.find(c => c.uid === cronogramaEnCurso);

    if (item) {
      item.estado = 'Completada';
      item.fechaCompletado = registro.fechaHora;
      guardarDatos('cronograma');
    }

    cronogramaEnCurso = null;
    toast('Intervención guardada y actividad del cronograma completada.');
  } else {
    toast('Intervención guardada correctamente.');
  }

  navigate('historial');
}

/* =========================
   HISTORIAL
========================= */

function renderHistorial() {
  const cont = document.getElementById('lista-historial');
  if (!cont) return;

  const inputBusqueda = document.getElementById('buscar-historial');
  const selectTipo = document.getElementById('filtro-historial-tipo');

  const busqueda = String(inputBusqueda ? inputBusqueda.value : '').toLowerCase();
  const filtroTipo = selectTipo ? selectTipo.value : '';

  let registros = [...STATE.registros];

  if (filtroTipo) {
    registros = registros.filter(r => r.tipo === filtroTipo);
  }

  if (busqueda) {
    registros = registros.filter(r => {
      const texto = `${r.moldeId} ${r.moldeNombre} ${r.usuario} ${r.tipo}`.toLowerCase();
      return texto.includes(busqueda);
    });
  }

  registros.sort((a, b) => String(b.fechaHora || b.fecha).localeCompare(String(a.fechaHora || a.fecha)));

  if (registros.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin registros</strong>
        Aún no hay historial de mantenimiento con esos criterios.
      </div>
    `;
    return;
  }

  cont.innerHTML = registros.map(r => {
    const chk = r.checklist || {};

    return `
      <article class="item-card">
        <div class="item-top">
          <div>
            <span class="item-id">${escHtml(r.moldeId)}</span>
            <h3 class="item-title">${escHtml(r.tipo)}</h3>
            <p class="item-sub">${escHtml(r.moldeNombre)} · ${escHtml(r.fechaHora || r.fecha)}</p>
          </div>
          <span class="${claseBadgeEstado(r.estadoFinal)}">${escHtml(r.estadoFinal)}</span>
        </div>

        <div class="checklist-mini">
          <span>Usuario: ${escHtml(r.usuario)}</span>
          <span>Ciclos: ${numero(r.ciclos)}</span>
          <span>Tiempo muerto: ${numero(r.tiempoMuerto)} h</span>
          <span>Hora: ${escHtml(r.hora || 'Sin hora')}</span>
        </div>

        <div class="checklist-mini">
          <span>${chk.residuos ? '✓' : '✕'} Retiro residuos</span>
          <span>${chk.lubricacion ? '✓' : '✕'} Lubricación</span>
          <span>${chk.desgaste ? '✓' : '✕'} Revisión desgaste</span>
          <span>${chk.funcionamiento ? '✓' : '✕'} Funcionamiento</span>
        </div>

        ${r.observaciones ? `<p class="item-sub">${escHtml(r.observaciones)}</p>` : ''}

        ${(r.fotoAntes || r.fotoDespues) ? `
          <div class="foto-thumbs">
            ${r.fotoAntes ? `<button class="foto-thumb" onclick="verFotoRegistro('${r.uid}', 'antes')"><img src="${r.fotoAntes}" alt="Antes" /><span>Antes</span></button>` : ''}
            ${r.fotoDespues ? `<button class="foto-thumb" onclick="verFotoRegistro('${r.uid}', 'despues')"><img src="${r.fotoDespues}" alt="Después" /><span>Después</span></button>` : ''}
          </div>` : ''}

        <div class="item-actions">
          <button class="btn btn-danger btn-sm" onclick="eliminarRegistro('${r.uid}')">Eliminar</button>
        </div>
      </article>
    `;
  }).join('');
}

function eliminarRegistro(uidRegistro) {
  confirmar(
    'Eliminar registro',
    'El registro se eliminará del historial de mantenimiento de forma permanente.',
    () => {
      STATE.registros = STATE.registros.filter(r => r.uid !== uidRegistro);
      guardarDatos('registros');

      renderHistorial();
      renderInicio();

      toast('Registro eliminado.');
    },
    'Eliminar'
  );
}

function exportarHistorialCSV() {
  if (STATE.registros.length === 0) {
    toast('No hay registros para exportar.', 'error');
    return;
  }

  const encabezados = [
    'ID Molde',
    'Nombre Molde',
    'Fecha',
    'Hora',
    'Tipo de Actividad',
    'Usuario',
    'Ciclos',
    'Tiempo Muerto (h)',
    'Estado Final',
    'Observaciones'
  ];

  const filas = STATE.registros.map(r => [
    r.moldeId,
    r.moldeNombre,
    r.fecha,
    r.hora || '',
    r.tipo,
    r.usuario,
    r.ciclos,
    r.tiempoMuerto,
    r.estadoFinal,
    r.observaciones
  ]);

  const escaparCelda = celda => `"${String(celda === undefined || celda === null ? '' : celda).replace(/"/g, '""')}"`;

  const csv = '\uFEFF' + [
    encabezados.join(','),
    ...filas.map(fila => fila.map(escaparCelda).join(','))
  ].join('\r\n');

  descargarArchivo(`moldetrack_historial_${usuarioActivo}.csv`, csv, 'text/csv;charset=utf-8');
  toast('Historial exportado.');
}

/* =========================
   ALERTAS (PANTALLA)
========================= */

function renderAlertas() {
  const cont = document.getElementById('lista-alertas');
  if (!cont) return;

  const alertas = generarAlertas();

  if (alertas.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin alertas activas</strong>
        No hay moldes en riesgo ni actividades pendientes. El plan preventivo está al día.
      </div>
    `;
    return;
  }

  cont.innerHTML = alertas.map(a => {
    const acciones = [];

    if (a.moldeUid) {
      acciones.push(`<button class="btn btn-primary btn-sm" onclick="atenderAlerta('${a.moldeUid}', '${escHtml(a.tipoSugerido || 'Limpieza')}')">Registrar mantenimiento</button>`);
    }

    if (a.cronUid) {
      acciones.push(`<button class="btn btn-outline btn-sm" onclick="navigate('cronograma')">Abrir cronograma</button>`);
    }

    const categoria = a.clase === 'danger'
      ? 'Atención inmediata'
      : a.clase === 'warning'
        ? 'Atención preventiva'
        : 'Recordatorio programado';

    return `
      <article class="alert-card ${escHtml(a.clase)}">
        <div class="alert-head">
          <div class="alert-icon">${a.icono}</div>
          <div class="alert-content">
            <span class="alert-kicker">${categoria}</span>
            <strong>${escHtml(a.titulo)}</strong>
            <div class="alert-meta">
              <span class="${claseBadgePrioridad(a.prioridad)}">Prioridad ${escHtml(a.prioridad)}</span>
              <span class="badge badge-neutral">${escHtml(a.estado)}</span>
            </div>
          </div>
        </div>

        <div class="alert-rows">
          <div class="alert-row">
            <span>Estado</span>
            <p>${escHtml(a.mensaje)}</p>
          </div>
          <div class="alert-row">
            <span>Recomendación</span>
            <p>${escHtml(a.accion)}</p>
          </div>
        </div>

        ${acciones.length ? `<div class="alert-actions">${acciones.join('')}</div>` : ''}
      </article>
    `;
  }).join('');
}

/* =========================
   CRONOGRAMA
========================= */

function abrirModalCronograma() {
  if (STATE.moldes.length === 0) {
    toast('Primero agrega un molde para programar mantenimiento.', 'error');
    navigate('moldes');
    return;
  }

  const select = document.getElementById('cron-molde');

  select.innerHTML = '<option value="">Selecciona molde</option>';

  STATE.moldes.forEach(molde => {
    const option = document.createElement('option');
    option.value = molde.uid;
    option.textContent = `${molde.id} - ${molde.nombre}`;
    select.appendChild(option);
  });

  document.getElementById('cron-tipo').value = 'Limpieza';
  document.getElementById('cron-fecha').value = '';
  document.getElementById('cron-responsable').value = '';
  document.getElementById('cron-prioridad').value = 'Media';
  document.getElementById('cron-observaciones').value = '';

  abrirModal('modal-cronograma');
}

function guardarCronograma() {
  const moldeUid = document.getElementById('cron-molde').value;
  const tipo = document.getElementById('cron-tipo').value;
  const fecha = document.getElementById('cron-fecha').value;
  const responsable = document.getElementById('cron-responsable').value.trim();
  const prioridad = document.getElementById('cron-prioridad').value;
  const observaciones = document.getElementById('cron-observaciones').value.trim();

  if (!moldeUid || !tipo || !fecha) {
    toast('Molde, tipo y fecha son obligatorios.', 'error');
    return;
  }

  const molde = STATE.moldes.find(m => m.uid === moldeUid);

  if (!molde) {
    toast('Molde no encontrado.', 'error');
    return;
  }

  STATE.cronograma.push({
    uid: uid(),
    moldeUid: moldeUid,
    moldeId: molde.id,
    tipo,
    fecha,
    responsable,
    prioridad,
    observaciones,
    estado: 'Pendiente',
    fechaCreacion: fechaHora()
  });

  guardarDatos('cronograma');

  cerrarModal('modal-cronograma');
  renderCronograma();
  renderInicio();
  actualizarContadorAlertas();

  toast('Actividad programada.');
}

function renderCronograma() {
  const cont = document.getElementById('lista-cronograma');
  if (!cont) return;

  if (STATE.cronograma.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin actividades programadas</strong>
        Agenda limpiezas, lubricaciones o inspecciones preventivas.
      </div>
    `;
    return;
  }

  const hoy = fechaActualInput();

  const lista = [...STATE.cronograma].sort((a, b) => {
    if (a.estado !== b.estado) return a.estado === 'Pendiente' ? -1 : 1;
    return String(a.fecha).localeCompare(String(b.fecha));
  });

  cont.innerHTML = lista.map(c => {
    const completada = c.estado === 'Completada';

    const estadoFecha = completada
      ? 'Completada'
      : c.fecha < hoy
        ? 'Vencida'
        : c.fecha === hoy
          ? 'Hoy'
          : 'Programada';

    const clase = completada
      ? 'badge badge-success'
      : estadoFecha === 'Vencida'
        ? 'badge badge-danger'
        : estadoFecha === 'Hoy'
          ? 'badge badge-warning'
          : 'badge badge-info';

    return `
      <article class="item-card">
        <div class="item-top">
          <div>
            <span class="item-id">${escHtml(c.moldeId)}</span>
            <h3 class="item-title">${escHtml(c.tipo)}</h3>
            <p class="item-sub">Fecha: ${escHtml(c.fecha)} · Responsable: ${escHtml(c.responsable || 'Sin asignar')}</p>
          </div>
          <span class="${clase}">${estadoFecha}</span>
        </div>

        <div class="checklist-mini">
          <span>Prioridad: ${escHtml(c.prioridad)}</span>
          <span>${completada ? `Completada: ${escHtml(c.fechaCompletado || '')}` : `Creada: ${escHtml(c.fechaCreacion || 'Sin fecha')}`}</span>
        </div>

        ${c.observaciones ? `<p class="item-sub">${escHtml(c.observaciones)}</p>` : ''}

        <div class="item-actions">
          ${completada ? '' : `
            <button class="btn btn-primary btn-sm" onclick="registrarDesdeCronograma('${c.uid}')">Completar y registrar</button>
            <button class="btn btn-outline btn-sm" onclick="marcarCronogramaRealizada('${c.uid}')">Marcar realizada</button>
          `}
          <button class="btn btn-danger btn-sm" onclick="eliminarCronograma('${c.uid}')">Eliminar</button>
        </div>
      </article>
    `;
  }).join('');
}

/* Completar actividad creando su registro de mantenimiento (cierra el PDCA) */
function registrarDesdeCronograma(uidCronograma) {
  const item = STATE.cronograma.find(c => c.uid === uidCronograma);
  if (!item) return;

  flujoPendiente = {
    tipo: item.tipo,
    moldeUid: item.moldeUid,
    cronUid: item.uid
  };

  navigate('registro');
}

function marcarCronogramaRealizada(uidCronograma) {
  const item = STATE.cronograma.find(c => c.uid === uidCronograma);
  if (!item) return;

  confirmar(
    'Marcar como realizada',
    `La actividad de ${item.tipo} para ${item.moldeId} se marcará como completada sin generar registro en el historial.`,
    () => {
      item.estado = 'Completada';
      item.fechaCompletado = fechaHora();
      guardarDatos('cronograma');

      renderCronograma();
      renderInicio();
      actualizarContadorAlertas();

      toast('Actividad completada.');
    },
    'Marcar realizada'
  );
}

function eliminarCronograma(uidCronograma) {
  confirmar(
    'Eliminar actividad',
    'La actividad programada se eliminará del cronograma preventivo.',
    () => {
      STATE.cronograma = STATE.cronograma.filter(c => c.uid !== uidCronograma);
      guardarDatos('cronograma');

      renderCronograma();
      renderInicio();
      actualizarContadorAlertas();

      toast('Actividad eliminada.');
    },
    'Eliminar'
  );
}

/* =========================
   INSPECCIONES
========================= */

function abrirModalInspeccion() {
  if (STATE.moldes.length === 0) {
    toast('Primero agrega un molde para inspeccionarlo.', 'error');
    navigate('moldes');
    return;
  }

  const select = document.getElementById('insp-molde');

  select.innerHTML = '<option value="">Selecciona molde</option>';

  STATE.moldes.forEach(molde => {
    const option = document.createElement('option');
    option.value = molde.uid;
    option.textContent = `${molde.id} - ${molde.nombre}`;
    select.appendChild(option);
  });

  document.getElementById('insp-responsable').value = '';
  document.getElementById('insp-observaciones').value = '';

  [
    'insp-limpieza',
    'insp-lubricacion',
    'insp-residuos',
    'insp-desgaste',
    'insp-tornilleria',
    'insp-funcionamiento',
    'insp-seguimiento'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.checked = false;
  });

  abrirModal('modal-inspeccion');
}

function guardarInspeccion() {
  const moldeUid = document.getElementById('insp-molde').value;
  const responsable = document.getElementById('insp-responsable').value.trim();
  const observaciones = document.getElementById('insp-observaciones').value.trim();

  if (!moldeUid) {
    toast('Selecciona un molde.', 'error');
    return;
  }

  const molde = STATE.moldes.find(m => m.uid === moldeUid);

  if (!molde) {
    toast('Molde no encontrado.', 'error');
    return;
  }

  const checklist = {
    limpieza: document.getElementById('insp-limpieza').checked,
    lubricacion: document.getElementById('insp-lubricacion').checked,
    residuos: document.getElementById('insp-residuos').checked,
    desgaste: document.getElementById('insp-desgaste').checked,
    tornilleria: document.getElementById('insp-tornilleria').checked,
    funcionamiento: document.getElementById('insp-funcionamiento').checked,
    seguimiento: document.getElementById('insp-seguimiento').checked
  };

  STATE.inspecciones.push({
    uid: uid(),
    moldeUid: moldeUid,
    moldeId: molde.id,
    responsable,
    checklist,
    observaciones,
    fecha: fechaHora()
  });

  guardarDatos('inspecciones');

  cerrarModal('modal-inspeccion');
  renderInspecciones();

  toast('Inspección guardada.');
}

function renderInspecciones() {
  const cont = document.getElementById('lista-inspecciones');
  if (!cont) return;

  if (STATE.inspecciones.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin inspecciones</strong>
        Registra una inspección técnica del molde.
      </div>
    `;
    return;
  }

  cont.innerHTML = [...STATE.inspecciones].reverse().map(i => {
    const c = i.checklist || {};

    return `
      <article class="item-card">
        <div class="item-top">
          <div>
            <span class="item-id">${escHtml(i.moldeId)}</span>
            <h3 class="item-title">Inspección técnica</h3>
            <p class="item-sub">${escHtml(i.fecha)} · Inspector: ${escHtml(i.responsable || 'Sin asignar')}</p>
          </div>
        </div>

        <div class="checklist-mini">
          <span>${c.limpieza ? '✓' : '✕'} Limpieza</span>
          <span>${c.lubricacion ? '✓' : '✕'} Lubricación</span>
          <span>${c.residuos ? '✓' : '✕'} Sin residuos</span>
          <span>${c.desgaste ? '✓' : '✕'} Sin desgaste</span>
          <span>${c.tornilleria ? '✓' : '✕'} Tornillería</span>
          <span>${c.funcionamiento ? '✓' : '✕'} Funcionamiento</span>
          <span>${c.seguimiento ? '✓' : '✕'} Seguimiento</span>
        </div>

        ${i.observaciones ? `<p class="item-sub">${escHtml(i.observaciones)}</p>` : ''}

        <div class="item-actions">
          <button class="btn btn-danger btn-sm" onclick="eliminarInspeccion('${i.uid}')">Eliminar</button>
        </div>
      </article>
    `;
  }).join('');
}

function eliminarInspeccion(uidInspeccion) {
  confirmar(
    'Eliminar inspección',
    'La inspección técnica se eliminará de forma permanente.',
    () => {
      STATE.inspecciones = STATE.inspecciones.filter(i => i.uid !== uidInspeccion);
      guardarDatos('inspecciones');

      renderInspecciones();

      toast('Inspección eliminada.');
    },
    'Eliminar'
  );
}

/* =========================
   EVIDENCIAS
========================= */

function abrirModalEvidencia() {
  document.getElementById('ev-tipo').value = 'Captura de pantalla';
  document.getElementById('ev-descripcion').value = '';

  abrirModal('modal-evidencia');
}

function guardarEvidencia() {
  const tipo = document.getElementById('ev-tipo').value;
  const descripcion = document.getElementById('ev-descripcion').value.trim();

  if (!descripcion) {
    toast('La descripción es obligatoria.', 'error');
    return;
  }

  STATE.evidencias.push({
    uid: uid(),
    tipo,
    descripcion,
    foto: evFotoTemp || null,
    fecha: fechaHora()
  });
  evFotoTemp = null;

  guardarDatos('evidencias');

  cerrarModal('modal-evidencia');
  renderEvidencias();

  toast('Evidencia guardada.');
}

function renderEvidencias() {
  const cont = document.getElementById('lista-evidencias');
  if (!cont) return;

  if (STATE.evidencias.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin evidencias</strong>
        Agrega capturas, bitácoras o pruebas del funcionamiento.
      </div>
    `;
    return;
  }

  cont.innerHTML = [...STATE.evidencias].reverse().map(e => `
    <article class="item-card">
      <div class="item-top">
        <div>
          <span class="item-id">${escHtml(e.tipo)}</span>
          <h3 class="item-title">Evidencia documental</h3>
          <p class="item-sub">${escHtml(e.fecha)}</p>
        </div>
      </div>

      <p class="item-sub">${escHtml(e.descripcion)}</p>

      ${e.foto ? `
        <div class="foto-thumbs">
          <button class="foto-thumb" onclick="verFotoEvidencia('${e.uid}')"><img src="${e.foto}" alt="Evidencia" /><span>Ver foto</span></button>
        </div>` : ''}

      <div class="item-actions">
        <button class="btn btn-danger btn-sm" onclick="eliminarEvidencia('${e.uid}')">Eliminar</button>
      </div>
    </article>
  `).join('');
}

function eliminarEvidencia(uidEvidencia) {
  confirmar(
    'Eliminar evidencia',
    'La evidencia documental se eliminará de forma permanente.',
    () => {
      STATE.evidencias = STATE.evidencias.filter(e => e.uid !== uidEvidencia);
      guardarDatos('evidencias');

      renderEvidencias();

      toast('Evidencia eliminada.');
    },
    'Eliminar'
  );
}

/* =========================
   PRUEBAS PILOTO
========================= */

function abrirModalPrueba() {
  document.getElementById('pru-flujo').value = 'Registro de limpieza';
  document.getElementById('pru-resultado').value = 'Correcto';
  document.getElementById('pru-observaciones').value = '';

  abrirModal('modal-prueba');
}

function guardarPrueba() {
  const flujo = document.getElementById('pru-flujo').value;
  const resultado = document.getElementById('pru-resultado').value;
  const observaciones = document.getElementById('pru-observaciones').value.trim();

  STATE.pruebas.push({
    uid: uid(),
    flujo,
    resultado,
    observaciones,
    fecha: fechaHora()
  });

  guardarDatos('pruebas');

  cerrarModal('modal-prueba');
  renderPruebas();

  toast('Prueba piloto guardada.');
}

function renderPruebas() {
  const cont = document.getElementById('lista-pruebas');
  if (!cont) return;

  if (STATE.pruebas.length === 0) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Sin pruebas piloto</strong>
        Registra pruebas para validar la app.
      </div>
    `;
    return;
  }

  cont.innerHTML = [...STATE.pruebas].reverse().map(p => {
    const badge = p.resultado === 'Correcto'
      ? 'badge badge-success'
      : p.resultado === 'Pendiente'
        ? 'badge badge-warning'
        : 'badge badge-info';

    return `
      <article class="item-card">
        <div class="item-top">
          <div>
            <span class="item-id">${escHtml(p.flujo)}</span>
            <h3 class="item-title">Prueba piloto</h3>
            <p class="item-sub">${escHtml(p.fecha)}</p>
          </div>
          <span class="${badge}">${escHtml(p.resultado)}</span>
        </div>

        ${p.observaciones ? `<p class="item-sub">${escHtml(p.observaciones)}</p>` : ''}

        <div class="item-actions">
          <button class="btn btn-danger btn-sm" onclick="eliminarPrueba('${p.uid}')">Eliminar</button>
        </div>
      </article>
    `;
  }).join('');
}

function eliminarPrueba(uidPrueba) {
  confirmar(
    'Eliminar prueba',
    'La prueba piloto se eliminará de forma permanente.',
    () => {
      STATE.pruebas = STATE.pruebas.filter(p => p.uid !== uidPrueba);
      guardarDatos('pruebas');

      renderPruebas();

      toast('Prueba eliminada.');
    },
    'Eliminar'
  );
}

/* =========================
   DASHBOARD KPI
========================= */

function donutEstados(k) {
  const total = Math.max(k.total, 1);
  const r = 70;
  const circ = 2 * Math.PI * r;

  const segmentos = [
    { valor: k.operativos, color: '#10b981' },
    { valor: k.proximos, color: '#f59e0b' },
    { valor: k.requeridos, color: '#ef4444' }
  ];

  let offset = 0;

  const arcos = segmentos.map(s => {
    const largo = (s.valor / total) * circ;
    const arco = s.valor > 0
      ? `<circle cx="90" cy="90" r="${r}" fill="none" stroke="${s.color}" stroke-width="24"
          stroke-dasharray="${largo.toFixed(2)} ${(circ - largo).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 90 90)"></circle>`
      : '';
    offset += largo;
    return arco;
  }).join('');

  return `
    <svg viewBox="0 0 180 180" width="190" height="190" role="img" aria-label="Distribución de estados de moldes">
      <circle cx="90" cy="90" r="${r}" fill="none" stroke="#e5e7eb" stroke-width="24"></circle>
      ${arcos}
      <text x="90" y="86" text-anchor="middle" font-size="34" font-weight="800" fill="#052e16">${k.total}</text>
      <text x="90" y="108" text-anchor="middle" font-size="12" font-weight="700" fill="#6b7280">moldes</text>
    </svg>
  `;
}

function renderDashboard() {
  const cont = document.getElementById('dashboard-body');
  if (!cont) return;

  const k = calcularKPIs();
  const alertas = generarAlertas();

  const barra = (label, valor, maximo, clase) => {
    const pct = maximo > 0 ? Math.min(100, Math.round((valor / maximo) * 100)) : 0;

    return `
      <div class="bar-row">
        <span>${label}</span>
        <div class="progress-bar-bg">
          <div class="progress-bar-fill ${clase}" style="width:${pct}%"></div>
        </div>
        <strong>${valor}</strong>
      </div>
    `;
  };

  cont.innerHTML = `
    <div class="kpi-dashboard">
      <div class="kpi-cards-grid">
        <div class="kpi-card green">
          <span>Salud del sistema</span>
          <strong>${k.salud}%</strong>
        </div>

        <div class="kpi-card green">
          <span>Moldes operativos</span>
          <strong>${k.operativos} / ${k.total}</strong>
        </div>

        <div class="kpi-card red">
          <span>Moldes con alerta</span>
          <strong>${k.conAlerta}</strong>
        </div>

        <div class="kpi-card blue">
          <span>Mantenimientos realizados</span>
          <strong>${k.totalRegistros}</strong>
        </div>
      </div>

      <div class="kpi-cards-grid">
        <div class="kpi-card green">
          <span>Limpiezas</span>
          <strong>${k.limpiezas}</strong>
        </div>

        <div class="kpi-card blue">
          <span>Lubricaciones</span>
          <strong>${k.lubricaciones}</strong>
        </div>

        <div class="kpi-card orange">
          <span>Tiempo muerto total</span>
          <strong>${k.tiempoMuertoTotal.toFixed(1)} h</strong>
        </div>

        <div class="kpi-card orange">
          <span>Frecuencia de mantenimiento</span>
          <strong>${k.tiempoEntre.texto}</strong>
        </div>
      </div>

      <div class="chart-panel">
        <h3>Estado de la flota de moldes</h3>
        <div class="donut-panel">
          <div class="donut-wrap">${donutEstados(k)}</div>
          <div class="donut-legend">
            <div class="legend-row"><span class="status-dot dot-green"></span> Operativos <strong>${k.operativos}</strong></div>
            <div class="legend-row"><span class="status-dot dot-yellow"></span> Próximo mantenimiento <strong>${k.proximos}</strong></div>
            <div class="legend-row"><span class="status-dot dot-red"></span> Mantenimiento requerido <strong>${k.requeridos}</strong></div>
            <div class="legend-row">Cumplimiento preventivo <strong>${k.cumplimientoPreventivo}%</strong></div>
          </div>
        </div>
      </div>

      <div class="charts-duo">
        <div class="chart-panel">
          <h3>Tipos de intervenciones</h3>
          ${barra('Limpieza', k.limpiezas, Math.max(k.totalRegistros, 1), 'fill-success')}
          ${barra('Lubricación', k.lubricaciones, Math.max(k.totalRegistros, 1), 'fill-info')}
          ${barra('Inspección', k.inspecciones, Math.max(k.totalRegistros, 1), 'fill-warning')}
          ${barra('Reparación menor', k.reparaciones, Math.max(k.totalRegistros, 1), 'fill-danger')}
        </div>

        <div class="chart-panel">
          <h3>Indicadores de validación</h3>
          <div class="checklist-mini">
            <span>Promedio tiempo muerto: ${k.promedioTiempoMuerto.toFixed(1)} h</span>
            <span>Alertas activas: ${alertas.length}</span>
            <span>Inspecciones técnicas: ${STATE.inspecciones.length}</span>
            <span>Evidencias: ${STATE.evidencias.length}</span>
            <span>Pruebas piloto: ${STATE.pruebas.length}</span>
            <span>Actividades pendientes: ${STATE.cronograma.filter(c => c.estado !== 'Completada').length}</span>
          </div>
          <div class="bar-row mt-16">
            <span>Reducción proyectada de tiempos muertos (estimación del modelo)</span>
            <div class="progress-bar-bg">
              <div class="progress-bar-fill fill-success" style="width:${k.reduccionProyectada}%"></div>
            </div>
            <strong>${k.reduccionProyectada}%</strong>
          </div>
        </div>
      </div>

      ${panelEconomicoHTML(k)}

      ${panelPredictivoHTML()}

      <div class="pdca-panel">
        <h3>Cumplimiento del ciclo PDCA</h3>
        <div class="pdca-grid">
          <div><strong>P</strong><span>${STATE.cronograma.length} actividades planificadas en el cronograma.</span></div>
          <div><strong>D</strong><span>${k.totalRegistros} intervenciones ejecutadas y documentadas.</span></div>
          <div><strong>C</strong><span>${STATE.inspecciones.length} inspecciones técnicas y ${alertas.length} alertas verificadas.</span></div>
          <div><strong>A</strong><span>${STATE.cronograma.filter(c => c.estado === 'Completada').length} actividades completadas como acción correctiva.</span></div>
        </div>
      </div>
    </div>
  `;
}

/* =========================
   REPORTE FINAL
========================= */

function construirReporte() {
  const k = calcularKPIs();
  const alertas = generarAlertas();
  const linea = '='.repeat(64);
  const sub = '-'.repeat(64);

  let texto = '';

  texto += `${linea}\n`;
  texto += `  MOLDETRACK - REPORTE DE MANTENIMIENTO PREVENTIVO\n`;
  texto += `${linea}\n`;
  texto += `Generado: ${fechaHora()}\n`;
  texto += `Usuario: ${usuarioActivo}\n`;
  texto += `Sistema: Moldetrack (PWA local)\n\n`;

  texto += `1. RESUMEN EJECUTIVO\n${sub}\n`;
  texto += `Salud del sistema:            ${k.salud}%\n`;
  texto += `Cumplimiento preventivo:      ${k.cumplimientoPreventivo}%\n`;
  texto += `Total de moldes:              ${k.total}\n`;
  texto += `Moldes operativos:            ${k.operativos}\n`;
  texto += `Próximos a mantenimiento:     ${k.proximos}\n`;
  texto += `Mantenimiento requerido:      ${k.requeridos}\n`;
  texto += `Alertas activas:              ${alertas.length}\n\n`;

  texto += `2. INDICADORES (KPIs)\n${sub}\n`;
  texto += `Mantenimientos realizados:    ${k.totalRegistros}\n`;
  texto += `  - Limpiezas:                ${k.limpiezas}\n`;
  texto += `  - Lubricaciones:            ${k.lubricaciones}\n`;
  texto += `  - Inspecciones:             ${k.inspecciones}\n`;
  texto += `  - Reparaciones menores:     ${k.reparaciones}\n`;
  texto += `Tiempo muerto total:          ${k.tiempoMuertoTotal.toFixed(1)} h\n`;
  texto += `Tiempo muerto promedio:       ${k.promedioTiempoMuerto.toFixed(1)} h por intervención\n`;
  texto += `Frecuencia de mantenimiento:  ${k.tiempoEntre.texto}\n`;
  texto += `Reducción proyectada de\n`;
  texto += `tiempos muertos (estimación): ${k.reduccionProyectada}%\n\n`;

  texto += `3. ESTADO DE MOLDES\n${sub}\n`;

  if (STATE.moldes.length === 0) {
    texto += `Sin moldes registrados.\n`;
  } else {
    STATE.moldes.forEach(m => {
      const estado = estadoMolde(m.ciclos, m.limite);
      texto += `[${m.id}] ${m.nombre}\n`;
      texto += `   Área: ${m.area || 'Sin área'} | Ciclos: ${numero(m.ciclos)}/${numero(m.limite)} (${porcentajeCiclos(m)}%)\n`;
      texto += `   Estado: ${estado} | Último mant.: ${m.fechaMant || 'Sin registro'} (${m.tipoMant || 'N/A'})\n`;
    });
  }

  texto += `\n4. ALERTAS ACTIVAS\n${sub}\n`;

  if (alertas.length === 0) {
    texto += `Sin alertas activas. El plan preventivo está al día.\n`;
  } else {
    alertas.forEach(a => {
      texto += `[${a.prioridad.toUpperCase()}] ${a.titulo}\n`;
      texto += `   ${a.mensaje}\n`;
      texto += `   Acción recomendada: ${a.accion}\n`;
    });
  }

  texto += `\n5. HISTORIAL DE MANTENIMIENTO (${STATE.registros.length} registros)\n${sub}\n`;

  if (STATE.registros.length === 0) {
    texto += `Sin registros de mantenimiento.\n`;
  } else {
    [...STATE.registros]
      .sort((a, b) => String(b.fechaHora || b.fecha).localeCompare(String(a.fechaHora || a.fecha)))
      .forEach(r => {
        texto += `${r.fechaHora || r.fecha} | ${r.moldeId} | ${r.tipo} | ${r.usuario} | TM: ${numero(r.tiempoMuerto)} h | ${r.estadoFinal}\n`;
      });
  }

  texto += `\n6. CRONOGRAMA PREVENTIVO\n${sub}\n`;

  if (STATE.cronograma.length === 0) {
    texto += `Sin actividades programadas.\n`;
  } else {
    STATE.cronograma.forEach(c => {
      texto += `${c.fecha} | ${c.moldeId} | ${c.tipo} | ${c.responsable || 'Sin asignar'} | Prioridad ${c.prioridad} | ${c.estado}\n`;
    });
  }

  texto += `\n7. VALIDACIÓN DEL PROYECTO\n${sub}\n`;
  texto += `Inspecciones técnicas:        ${STATE.inspecciones.length}\n`;
  texto += `Evidencias documentales:      ${STATE.evidencias.length}\n`;
  texto += `Pruebas piloto:               ${STATE.pruebas.length}\n\n`;

  const eco = economiaCalculada(k);
  if (eco) {
    texto += `8. ANÁLISIS ECONÓMICO (ESTIMACIÓN CONFIGURABLE)\n${sub}\n`;
    texto += `Costo por hora de paro:       $${eco.costoHora.toLocaleString('es-MX')} MXN\n`;
    texto += `Costo del tiempo muerto:      $${Math.round(eco.costoTiempoMuerto).toLocaleString('es-MX')} MXN\n`;
    texto += `Horas evitadas (estimado):    ${eco.horasEvitadas.toFixed(1)} h\n`;
    texto += `Ahorro proyectado:            $${Math.round(eco.ahorroProyectado).toLocaleString('es-MX')} MXN\n`;
    texto += `Nota: proyección basada en parámetros del usuario, no dato contable.\n\n`;
  }

  const preds = prediccionesTop(6);
  if (preds.length) {
    texto += `9. ESTIMACIÓN PREDICTIVA (ESTADÍSTICA, NO GARANTIZADA)\n${sub}\n`;
    preds.forEach(p => {
      texto += `${p.moldeId} | ~${p.ritmo} ciclos/día | ~${p.dias} día(s) | hacia ${p.fecha}\n`;
    });
    texto += `\n`;
  }

  texto += `${eco || preds.length ? '10' : '8'}. CICLO PDCA\n${sub}\n`;
  texto += `P (Planificar): ${STATE.cronograma.length} actividades en el cronograma preventivo.\n`;
  texto += `D (Hacer):      ${k.totalRegistros} intervenciones registradas.\n`;
  texto += `C (Verificar):  ${STATE.inspecciones.length} inspecciones y ${alertas.length} alertas monitoreadas.\n`;
  texto += `A (Actuar):     ${STATE.cronograma.filter(c => c.estado === 'Completada').length} actividades completadas.\n\n`;

  texto += `${linea}\n`;
  texto += `Moldetrack · Prototipo de mantenimiento preventivo industrial\n`;
  texto += `${linea}\n`;

  return texto;
}

function generarVistaPrevia() {
  const pre = document.getElementById('reporte-preview');
  if (pre) pre.textContent = construirReporte();
}

function descargarReporte() {
  const texto = construirReporte();
  descargarArchivo(`moldetrack_reporte_${usuarioActivo}_${fechaActualInput()}.txt`, texto);
  toast('Reporte descargado.');
}

function imprimirReporte() {
  navigate('reporte');
  setTimeout(() => window.print(), 150);
}

/* =========================
   NOTIFICACIONES
========================= */

function activarNotificaciones() {
  if (!('Notification' in window)) {
    toast('Este navegador no soporta notificaciones.', 'error');
    return;
  }

  if (Notification.permission === 'granted') {
    lanzarNotificacionResumen();
    return;
  }

  Notification.requestPermission().then(permiso => {
    if (permiso === 'granted') {
      lanzarNotificacionResumen();
    } else {
      toast('Notificaciones no autorizadas.', 'error');
    }
  }).catch(() => {
    toast('No fue posible solicitar notificaciones.', 'error');
  });
}

function lanzarNotificacionResumen() {
  const alertas = generarAlertas();

  const cuerpo = alertas.length === 0
    ? 'Sin alertas activas. El mantenimiento preventivo está al día.'
    : `Tienes ${alertas.length} alerta(s) de mantenimiento. La más urgente: ${alertas[0].titulo}.`;

  try {
    new Notification('Moldetrack', {
      body: cuerpo,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png'
    });
    toast('Notificaciones activas.');
  } catch (error) {
    toast(cuerpo);
  }
}

/* =========================
   CONEXIÓN (ONLINE / OFFLINE)
========================= */

function vigilarConexion() {
  const pill = document.getElementById('offline-pill');
  if (!pill) return;

  const actualizar = () => {
    pill.classList.toggle('hidden', navigator.onLine);
  };

  window.addEventListener('online', () => {
    actualizar();
    toast('Conexión restablecida.');
  });

  window.addEventListener('offline', () => {
    actualizar();
    toast('Trabajando sin conexión. Tus datos siguen guardándose en el dispositivo.');
  });

  actualizar();
}

/* =========================
   SERVICE WORKER (PWA)
========================= */

function registrarServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('service-worker.js')
      .catch(() => {
        // Sin HTTPS/localhost no hay service worker; la app funciona igual
      });
  }
}

/* =========================================================
   MÓDULOS INDUSTRIA 4.0
   Configuración económica, estimación predictiva, hoja de
   vida del molde, QR por molde, evidencia fotográfica y
   reporte PDF ejecutivo.
   ========================================================= */

/* =========================
   CONFIGURACIÓN (PARÁMETROS ECONÓMICOS)
========================= */

STATE.config = { costoHora: 0, horasEvitadas: 2 };

function cargarConfig() {
  try {
    const raw = localStorage.getItem(storageKey('config'));
    const cfg = raw ? JSON.parse(raw) : {};
    STATE.config = {
      costoHora: numero(cfg.costoHora),
      horasEvitadas: cfg.horasEvitadas === undefined ? 2 : numero(cfg.horasEvitadas)
    };
  } catch (error) {
    STATE.config = { costoHora: 0, horasEvitadas: 2 };
  }
}

function guardarConfig() {
  try {
    localStorage.setItem(storageKey('config'), JSON.stringify(STATE.config));
  } catch (error) {
    toast('No se pudo guardar la configuración.', 'error');
  }
}

function llenarConfigUI() {
  const costo = document.getElementById('cfg-costo-hora');
  const horas = document.getElementById('cfg-horas-evitadas');

  if (costo) costo.value = STATE.config.costoHora || '';
  if (horas) horas.value = STATE.config.horasEvitadas || '';
}

function guardarConfigEconomica() {
  const costo = parseFloat(document.getElementById('cfg-costo-hora').value) || 0;
  const horas = parseFloat(document.getElementById('cfg-horas-evitadas').value) || 0;

  if (costo < 0 || horas < 0) {
    toast('Los parámetros no pueden ser negativos.', 'error');
    return;
  }

  STATE.config.costoHora = costo;
  STATE.config.horasEvitadas = horas;
  guardarConfig();

  toast('Parámetros económicos guardados.');
}

/* =========================
   ANÁLISIS ECONÓMICO (ESTIMACIÓN)
========================= */

function economiaCalculada(k) {
  const costoHora = numero(STATE.config.costoHora);
  if (costoHora <= 0) return null;

  const horasEvitadasPorIntervencion = numero(STATE.config.horasEvitadas);
  const intervencionesPreventivas = k.limpiezas + k.lubricaciones + k.inspecciones;
  const horasEvitadas = intervencionesPreventivas * horasEvitadasPorIntervencion;

  return {
    costoHora,
    costoTiempoMuerto: k.tiempoMuertoTotal * costoHora,
    horasEvitadas,
    ahorroProyectado: horasEvitadas * costoHora,
    intervencionesPreventivas
  };
}

function panelEconomicoHTML(k) {
  const eco = economiaCalculada(k);

  if (!eco) {
    return `
      <div class="chart-panel">
        <h3>Impacto económico (estimación)</h3>
        <div class="empty-state">
          <strong>Configura el costo por hora de paro</strong>
          Ve a Configuración y define los parámetros económicos para proyectar el impacto del mantenimiento preventivo.
        </div>
      </div>
    `;
  }

  const fmt = n => `$${Math.round(n).toLocaleString('es-MX')}`;

  return `
    <div class="chart-panel">
      <h3>Impacto económico (estimación configurable)</h3>
      <div class="kpi-cards-grid eco-grid">
        <div class="kpi-card blue">
          <span>Costo por hora de paro</span>
          <strong>${fmt(eco.costoHora)}</strong>
        </div>
        <div class="kpi-card red">
          <span>Costo del tiempo muerto registrado</span>
          <strong>${fmt(eco.costoTiempoMuerto)}</strong>
        </div>
        <div class="kpi-card green">
          <span>Horas de paro evitadas (est.)</span>
          <strong>${eco.horasEvitadas.toFixed(1)} h</strong>
        </div>
        <div class="kpi-card green">
          <span>Ahorro proyectado</span>
          <strong>${fmt(eco.ahorroProyectado)}</strong>
        </div>
      </div>
      <p class="nota-metodo">Proyección basada en ${eco.intervencionesPreventivas} intervenciones preventivas y los parámetros definidos en Configuración. Es una estimación de impacto, no un dato contable auditado.</p>
    </div>
  `;
}

/* =========================
   ESTIMACIÓN PREDICTIVA
========================= */

function prediccionMolde(molde) {
  const limite = numero(molde.limite);
  const ciclosActuales = numero(molde.ciclos);
  if (limite <= 0) return null;

  const registros = STATE.registros
    .filter(r => (r.moldeUid || r.moldeId) === (molde.uid || molde.id) || r.moldeUid === molde.uid)
    .filter(r => numero(r.ciclos) > 0)
    .map(r => ({
      fecha: new Date(String(r.fechaHora || r.fecha).replace(' ', 'T')),
      ciclos: numero(r.ciclos)
    }))
    .filter(r => !isNaN(r.fecha.getTime()))
    .sort((a, b) => a.fecha - b.fecha);

  if (registros.length < 2) return null;

  const totalCiclos = registros.reduce((acc, r) => acc + r.ciclos, 0);
  const dias = Math.max(1, (registros[registros.length - 1].fecha - registros[0].fecha) / (1000 * 60 * 60 * 24));
  const ritmo = totalCiclos / dias;

  if (ritmo <= 0) return null;

  const restantes = Math.max(0, limite - ciclosActuales);
  const diasEstimados = Math.ceil(restantes / ritmo);

  const f = new Date();
  f.setDate(f.getDate() + diasEstimados);

  return {
    ritmo: Math.round(ritmo),
    dias: diasEstimados,
    fecha: fechaActualInput(f),
    muestras: registros.length
  };
}

function prediccionesTop(maximo = 5) {
  return STATE.moldes
    .map(m => {
      const p = prediccionMolde(m);
      return p ? { moldeId: m.id, moldeNombre: m.nombre, uid: m.uid, ...p } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.dias - b.dias)
    .slice(0, maximo);
}

function panelPredictivoHTML() {
  const preds = prediccionesTop(5);

  if (preds.length === 0) {
    return `
      <div class="chart-panel">
        <h3>Estimación predictiva</h3>
        <div class="empty-state">
          <strong>Datos insuficientes</strong>
          Se necesitan al menos 2 registros con ciclos por molde para estimar su comportamiento.
        </div>
      </div>
    `;
  }

  const filas = preds.map(p => `
    <div class="pred-fila${p.dias <= 7 ? ' pronto' : ''}">
      <div>
        <strong>${escHtml(p.moldeId)}</strong>
        <span>${escHtml(p.moldeNombre)}</span>
      </div>
      <div class="pred-datos">
        <span>~${p.ritmo} ciclos/día</span>
        <strong>${p.dias === 0 ? 'Límite alcanzado' : `~${p.dias} día(s) · ${p.fecha}`}</strong>
      </div>
    </div>
  `).join('');

  return `
    <div class="chart-panel">
      <h3>Estimación predictiva de mantenimiento</h3>
      ${filas}
      <p class="nota-metodo">Estimación estadística basada en el ritmo histórico de ciclos de cada molde. No es una predicción garantizada.</p>
    </div>
  `;
}

/* =========================
   HOJA DE VIDA DEL MOLDE (FICHA)
========================= */

let fichaUid = null;

function abrirFicha(uidMolde) {
  fichaUid = uidMolde;
  navigate('ficha');
}

function renderFicha() {
  const cont = document.getElementById('ficha-body');
  if (!cont) return;

  const molde = STATE.moldes.find(m => m.uid === fichaUid);

  if (!molde) {
    cont.innerHTML = `
      <div class="empty-state">
        <strong>Molde no encontrado</strong>
        Es posible que haya sido eliminado. Vuelve a la lista de moldes.
      </div>
    `;
    return;
  }

  const estado = estadoMolde(molde.ciclos, molde.limite);
  const pct = porcentajeCiclos(molde);
  const accion = proximaAccion(molde);
  const pred = prediccionMolde(molde);

  const registrosMolde = STATE.registros
    .filter(r => r.moldeUid === molde.uid || r.moldeId === molde.id)
    .sort((a, b) => String(b.fechaHora || b.fecha).localeCompare(String(a.fechaHora || a.fecha)));

  const fallas = registrosMolde.filter(r => r.tipo === 'Reparación menor').length;
  const tmMolde = registrosMolde.reduce((acc, r) => acc + numero(r.tiempoMuerto), 0);
  const pendientes = STATE.cronograma.filter(c => c.moldeUid === molde.uid && c.estado === 'Pendiente');

  const fotos = [];
  registrosMolde.forEach(r => {
    if (r.fotoAntes) fotos.push({ src: r.fotoAntes, etiqueta: `Antes · ${r.fecha}`, uid: r.uid, tipo: 'antes' });
    if (r.fotoDespues) fotos.push({ src: r.fotoDespues, etiqueta: `Después · ${r.fecha}`, uid: r.uid, tipo: 'despues' });
  });

  const qrSVG = (typeof QR !== 'undefined') ? QR.comoSVG(urlDeMolde(molde), 128) : null;

  cont.innerHTML = `
    <div class="ficha-encabezado">
      <div class="ficha-identidad">
        <span class="item-id">${escHtml(molde.id)}</span>
        <h3>${escHtml(molde.nombre)}</h3>
        <p>${escHtml(molde.area || 'Sin área asignada')} · Alta: ${escHtml((molde.fechaAlta || '').split(' ')[0] || 'Sin fecha')}</p>
        <span class="${claseBadgeEstado(estado)}">${escHtml(estado)}</span>
      </div>
      <div class="ficha-qr">
        ${qrSVG || ''}
        <button class="link-btn" onclick="mostrarQRMolde('${molde.uid}')">Ver / imprimir QR</button>
      </div>
    </div>

    <div class="ficha-resumen">
      <div class="ficha-dato"><span>Ciclos acumulados</span><strong>${numero(molde.ciclos)}/${numero(molde.limite)} · ${pct}%</strong></div>
      <div class="ficha-dato"><span>Mantenimientos</span><strong>${registrosMolde.length}</strong></div>
      <div class="ficha-dato"><span>Fallas registradas</span><strong>${fallas}</strong></div>
      <div class="ficha-dato"><span>Tiempo muerto</span><strong>${tmMolde.toFixed(1)} h</strong></div>
      <div class="ficha-dato"><span>Último mantenimiento</span><strong>${escHtml(molde.fechaMant || 'Sin registro')}</strong></div>
      <div class="ficha-dato"><span>Actividades pendientes</span><strong>${pendientes.length}</strong></div>
    </div>

    <div class="progress-bar-bg mt-10">
      <div class="progress-bar-fill ${claseBarraPorcentaje(pct)}" style="width:${pct}%"></div>
    </div>

    <div class="next-action${accion.urgente ? ' urgente' : ''} mt-10">
      <span>Próxima acción</span>
      <strong>${escHtml(accion.texto)}</strong>
    </div>

    ${pred ? `
      <div class="next-action mt-10">
        <span>Estimación predictiva</span>
        <strong>${pred.dias === 0
          ? 'El molde ya alcanzó su límite estimado de ciclos.'
          : `Podría requerir mantenimiento aproximadamente en ${pred.dias} día(s) (hacia el ${pred.fecha}), a un ritmo de ~${pred.ritmo} ciclos/día.`}
        </strong>
      </div>` : ''}

    <div class="item-actions mt-16">
      <button class="btn btn-primary" onclick="atenderAlerta('${molde.uid}', 'Limpieza')">Registrar intervención</button>
      <button class="btn btn-outline" onclick="editarMolde('${molde.uid}')">Editar molde</button>
    </div>

    ${fotos.length ? `
      <div class="panel-card mt-16">
        <div class="panel-head"><h3>Evidencia fotográfica</h3></div>
        <div class="foto-thumbs">
          ${fotos.slice(0, 6).map(f => `
            <button class="foto-thumb" onclick="verFotoRegistro('${f.uid}', '${f.tipo}')">
              <img src="${f.src}" alt="${escHtml(f.etiqueta)}" />
              <span>${escHtml(f.etiqueta)}</span>
            </button>`).join('')}
        </div>
      </div>` : ''}

    ${pendientes.length ? `
      <div class="panel-card mt-16">
        <div class="panel-head"><h3>Actividades programadas</h3></div>
        <div class="status-list">
          ${pendientes.map(c => `
            <div class="status-item">
              <div class="status-left">
                <span>📅</span>
                <div>
                  <span class="status-title">${escHtml(c.tipo)} · ${escHtml(c.fecha)}</span>
                  <span class="status-sub">Responsable: ${escHtml(c.responsable || 'Sin asignar')} · Prioridad ${escHtml(c.prioridad)}</span>
                </div>
              </div>
            </div>`).join('')}
        </div>
      </div>` : ''}

    <div class="panel-card mt-16">
      <div class="panel-head"><h3>Historial del molde (${registrosMolde.length})</h3></div>
      ${registrosMolde.length === 0
        ? '<div class="empty-state"><strong>Sin intervenciones</strong>Registra el primer mantenimiento de este molde.</div>'
        : `<div class="status-list">
            ${registrosMolde.map(r => `
              <div class="status-item">
                <div class="status-left">
                  <span class="status-dot ${claseDotEstado(r.estadoFinal)}"></span>
                  <div>
                    <span class="status-title">${escHtml(r.tipo)} · ${escHtml(r.fechaHora || r.fecha)}</span>
                    <span class="status-sub">${escHtml(r.usuario)} · TM ${numero(r.tiempoMuerto)} h${r.observaciones ? ` · ${escHtml(r.observaciones)}` : ''}</span>
                  </div>
                </div>
                <span class="${claseBadgeEstado(r.estadoFinal)}">${escHtml(r.estadoFinal)}</span>
              </div>`).join('')}
          </div>`}
    </div>
  `;
}

/* =========================
   QR POR MOLDE
========================= */

function urlBaseApp() {
  try {
    return location.origin + location.pathname;
  } catch (error) {
    return './index.html';
  }
}

function urlDeMolde(molde) {
  return `${urlBaseApp()}#molde=${encodeURIComponent(molde.id)}`;
}

function mostrarQRMolde(uidMolde) {
  const molde = STATE.moldes.find(m => m.uid === uidMolde);
  if (!molde) return;

  if (typeof QR === 'undefined') {
    toast('El módulo QR no está disponible.', 'error');
    return;
  }

  const url = urlDeMolde(molde);
  const svg = QR.comoSVG(url, 224);

  const contenedor = document.getElementById('qr-contenedor');
  const urlEl = document.getElementById('qr-url');
  const nombreEl = document.getElementById('qr-molde-nombre');
  const btn = document.getElementById('qr-btn-imprimir');

  if (contenedor) contenedor.innerHTML = svg || '<p>No fue posible generar el QR.</p>';
  if (urlEl) urlEl.textContent = url;
  if (nombreEl) nombreEl.textContent = `${molde.id} · ${molde.nombre}`;
  setText('qr-titulo', 'Código QR del molde');
  if (btn) btn.onclick = () => imprimirEtiquetasQR([molde.uid]);

  abrirModal('modal-qr');
}

function etiquetaQRHTML(molde) {
  const svg = QR.comoSVG(urlDeMolde(molde), 150);
  return `
    <div class="qr-etiqueta">
      ${svg || ''}
      <strong>${escHtml(molde.id)}</strong>
      <span>${escHtml(molde.nombre)}</span>
      <small>Moldetrack · Escanea para ver la hoja de vida</small>
    </div>
  `;
}

function imprimirEtiquetasQR(uids) {
  if (typeof QR === 'undefined') {
    toast('El módulo QR no está disponible.', 'error');
    return;
  }

  const area = document.getElementById('qr-print-area');
  if (!area) return;

  const moldes = STATE.moldes.filter(m => uids.includes(m.uid));
  if (moldes.length === 0) return;

  area.innerHTML = moldes.map(etiquetaQRHTML).join('');

  cerrarModal('modal-qr');
  if (document.body && document.body.classList) document.body.classList.add('print-qr');

  const limpiar = () => {
    if (document.body && document.body.classList) document.body.classList.remove('print-qr');
    area.innerHTML = '';
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);

  setTimeout(() => {
    window.print();
    setTimeout(limpiar, 800);
  }, 120);
}

function imprimirTodasEtiquetas() {
  if (STATE.moldes.length === 0) {
    toast('No hay moldes para generar etiquetas.', 'error');
    return;
  }
  imprimirEtiquetasQR(STATE.moldes.map(m => m.uid));
}

/* ----- Deep link: abrir la ficha al escanear un QR ----- */

let deepLinkMoldeId = null;

function capturarDeepLink() {
  try {
    const coincidencia = String(location.hash || '').match(/#molde=([^&]+)/);
    if (coincidencia) {
      deepLinkMoldeId = decodeURIComponent(coincidencia[1]);
      if (window.history && history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    }
  } catch (error) {
    deepLinkMoldeId = null;
  }
}

function consumirDeepLink() {
  if (!deepLinkMoldeId) return;

  const id = deepLinkMoldeId;
  deepLinkMoldeId = null;

  const molde = STATE.moldes.find(m => m.id === id);

  if (molde) {
    abrirFicha(molde.uid);
    toast(`Ficha del molde ${molde.id} abierta desde el código QR.`);
  } else {
    toast(`El molde "${id}" no está registrado en este dispositivo.`, 'error');
  }
}

/* =========================
   EVIDENCIA FOTOGRÁFICA
========================= */

let fotosRegistro = { antes: null, despues: null };
let evFotoTemp = null;

function reiniciarFotosRegistro() {
  fotosRegistro = { antes: null, despues: null };
  ['antes', 'despues'].forEach(tipo => {
    const img = document.getElementById(`prev-foto-${tipo}`);
    const btn = document.getElementById(`quitar-foto-${tipo}`);
    const txt = document.getElementById(`txt-foto-${tipo}`);
    if (img) { img.src = ''; img.classList.add('hidden'); }
    if (btn) btn.classList.add('hidden');
    if (txt) txt.textContent = tipo === 'antes' ? 'Foto antes' : 'Foto después';
  });
}

function comprimirImagen(archivo, callback) {
  if (!archivo || typeof FileReader === 'undefined') {
    callback(null);
    return;
  }

  const lector = new FileReader();

  lector.onload = () => {
    const imagen = new Image();

    imagen.onload = () => {
      try {
        const MAX = 900;
        const escala = Math.min(1, MAX / Math.max(imagen.width, imagen.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(imagen.width * escala);
        canvas.height = Math.round(imagen.height * escala);
        canvas.getContext('2d').drawImage(imagen, 0, 0, canvas.width, canvas.height);
        callback(canvas.toDataURL('image/jpeg', 0.68));
      } catch (error) {
        callback(null);
      }
    };

    imagen.onerror = () => callback(null);
    imagen.src = lector.result;
  };

  lector.onerror = () => callback(null);
  lector.readAsDataURL(archivo);
}

function cargarFotoRegistro(evento, tipo) {
  const archivo = evento.target.files && evento.target.files[0];
  evento.target.value = '';

  comprimirImagen(archivo, dataURL => {
    if (!dataURL) {
      toast('No fue posible procesar la imagen.', 'error');
      return;
    }

    fotosRegistro[tipo] = dataURL;

    const img = document.getElementById(`prev-foto-${tipo}`);
    const btn = document.getElementById(`quitar-foto-${tipo}`);
    const txt = document.getElementById(`txt-foto-${tipo}`);

    if (img) { img.src = dataURL; img.classList.remove('hidden'); }
    if (btn) btn.classList.remove('hidden');
    if (txt) txt.textContent = 'Cambiar foto';

    toast(`Foto "${tipo === 'antes' ? 'antes' : 'después'}" agregada.`);
  });
}

function quitarFotoRegistro(tipo) {
  fotosRegistro[tipo] = null;

  const img = document.getElementById(`prev-foto-${tipo}`);
  const btn = document.getElementById(`quitar-foto-${tipo}`);
  const txt = document.getElementById(`txt-foto-${tipo}`);

  if (img) { img.src = ''; img.classList.add('hidden'); }
  if (btn) btn.classList.add('hidden');
  if (txt) txt.textContent = tipo === 'antes' ? 'Foto antes' : 'Foto después';
}

function cargarFotoEvidencia(evento) {
  const archivo = evento.target.files && evento.target.files[0];
  evento.target.value = '';

  comprimirImagen(archivo, dataURL => {
    if (!dataURL) {
      toast('No fue posible procesar la imagen.', 'error');
      return;
    }

    evFotoTemp = dataURL;

    const img = document.getElementById('prev-foto-ev');
    const btn = document.getElementById('quitar-foto-ev');

    if (img) { img.src = dataURL; img.classList.remove('hidden'); }
    if (btn) btn.classList.remove('hidden');
  });
}

function quitarFotoEvidencia() {
  evFotoTemp = null;

  const img = document.getElementById('prev-foto-ev');
  const btn = document.getElementById('quitar-foto-ev');

  if (img) { img.src = ''; img.classList.add('hidden'); }
  if (btn) btn.classList.add('hidden');
}

function verFotoRegistro(uidRegistro, tipo) {
  const registro = STATE.registros.find(r => r.uid === uidRegistro);
  if (!registro) return;

  const src = tipo === 'antes' ? registro.fotoAntes : registro.fotoDespues;
  if (src) abrirLightbox(src);
}

function verFotoEvidencia(uidEvidencia) {
  const evidencia = STATE.evidencias.find(e => e.uid === uidEvidencia);
  if (evidencia && evidencia.foto) abrirLightbox(evidencia.foto);
}

function abrirLightbox(src) {
  const caja = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');

  if (img) img.src = src;
  if (caja) caja.classList.remove('hidden');
}

function cerrarLightbox() {
  const caja = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');

  if (caja) caja.classList.add('hidden');
  if (img) img.src = '';
}

/* Foto de muestra para la demostración (generada en el dispositivo) */
function generarFotoDemo(texto, colorFondo) {
  try {
    const canvas = document.createElement('canvas');
    if (!canvas.getContext) return null;

    canvas.width = 560;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = colorFondo;
    ctx.fillRect(0, 0, 560, 400);

    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let i = 0; i < 560; i += 40) ctx.fillRect(i, 0, 1, 400);
    for (let j = 0; j < 400; j += 40) ctx.fillRect(0, j, 560, 1);

    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(120, 110, 320, 180);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(texto, 280, 215);
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('EVIDENCIA DE MUESTRA · MOLDETRACK', 280, 350);

    return canvas.toDataURL('image/jpeg', 0.7);
  } catch (error) {
    return null;
  }
}

/* =========================
   REPORTE PDF EJECUTIVO
========================= */

function descargarArchivoBinario(nombre, binario, tipo) {
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i) & 0xFF;

  const blob = new Blob([bytes], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = nombre;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

function datosParaPDF() {
  const k = calcularKPIs();
  const alertas = generarAlertas();
  const eco = economiaCalculada(k);
  const preds = prediccionesTop(6);

  const historialOrdenado = [...STATE.registros]
    .sort((a, b) => String(b.fechaHora || b.fecha).localeCompare(String(a.fechaHora || a.fecha)));
  const historial = historialOrdenado.slice(0, 60);

  return {
    generado: fechaHora(),
    usuario: usuarioActivo || 'usuario',
    kpis: k,
    economico: eco,
    predicciones: preds.map(p => ({
      molde: `${p.moldeId} · ${p.moldeNombre}`,
      ritmo: p.ritmo,
      dias: p.dias,
      fecha: p.fecha
    })),
    moldes: STATE.moldes.map(m => ({
      id: m.id,
      nombre: m.nombre,
      area: m.area || 'Sin área',
      ciclos: `${numero(m.ciclos)}/${numero(m.limite)}`,
      uso: `${porcentajeCiclos(m)}%`,
      estado: estadoMolde(m.ciclos, m.limite)
    })),
    alertas: alertas.map(a => ({ prioridad: a.prioridad, titulo: a.titulo, accion: a.accion })),
    totalRegistros: STATE.registros.length,
    historialRecortado: STATE.registros.length > historial.length,
    historial: historial.map(r => ({
      fecha: r.fechaHora || r.fecha,
      molde: r.moldeId,
      tipo: r.tipo,
      usuario: r.usuario,
      tm: numero(r.tiempoMuerto).toString(),
      estado: r.estadoFinal
    })),
    cronograma: STATE.cronograma.map(c => ({
      fecha: c.fecha,
      molde: c.moldeId,
      tipo: c.tipo,
      responsable: c.responsable || 'Sin asignar',
      prioridad: c.prioridad,
      estado: c.estado
    })),
    pdca: {
      p: `${STATE.cronograma.length} actividades planificadas en el cronograma preventivo.`,
      d: `${k.totalRegistros} intervenciones ejecutadas y documentadas.`,
      c: `${STATE.inspecciones.length} inspecciones técnicas y ${alertas.length} alertas monitoreadas.`,
      a: `${STATE.cronograma.filter(c => c.estado === 'Completada').length} actividades completadas como acción correctiva.`
    }
  };
}

function descargarReportePDF() {
  if (typeof PDFMT === 'undefined') {
    toast('El módulo PDF no está disponible.', 'error');
    return;
  }

  try {
    const bytes = PDFMT.construirReporte(datosParaPDF());
    descargarArchivoBinario(
      `moldetrack_reporte_${usuarioActivo}_${fechaActualInput()}.pdf`,
      bytes,
      'application/pdf'
    );
    toast('Reporte PDF descargado.');
  } catch (error) {
    toast('No fue posible generar el PDF.', 'error');
  }
}
