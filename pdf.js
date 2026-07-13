/* =========================================================
   MOLDETRACK - Generador de PDF autocontenido
   Escribe PDF 1.4 directamente (sin librerías): A4,
   Helvetica con codificación WinAnsi (acentos correctos),
   multipágina, tablas y gráficas vectoriales.
   ========================================================= */

const PDFMT = (() => {

  const ANCHO = 595.28;   // A4 en puntos
  const ALTO = 841.89;
  const MARGEN = 46;

  // Colores de la identidad Moldetrack
  const C = {
    carbon: [0.05, 0.08, 0.07],
    verde: [0.02, 0.47, 0.34],
    verdeClaro: [0.06, 0.72, 0.51],
    ambar: [0.96, 0.62, 0.04],
    rojo: [0.86, 0.15, 0.15],
    azul: [0.15, 0.39, 0.92],
    texto: [0.07, 0.09, 0.15],
    gris: [0.42, 0.45, 0.50],
    grisClaro: [0.90, 0.92, 0.91],
    fondoSuave: [0.955, 0.97, 0.965],
    blanco: [1, 1, 1]
  };

  // Caracteres fuera de Latin-1 que sí queremos representar
  const REEMPLAZOS = {
    '\u2013': '-', '\u2014': '-', '\u2018': "'", '\u2019': "'",
    '\u201C': '"', '\u201D': '"', '\u2026': '...', '\u2022': '\u00B7',
    '\u2192': '->', '\u00A0': ' '
  };

  function winAnsi(texto) {
    let salida = '';
    for (const ch of String(texto)) {
      const mapeado = REEMPLAZOS[ch] || ch;
      for (const c of mapeado) {
        const cod = c.charCodeAt(0);
        salida += cod <= 255 ? c : '?';
      }
    }
    return salida.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  function anchoTexto(texto, tam) {
    // Aproximación de anchos Helvetica por clase de carácter
    let w = 0;
    for (const ch of String(texto)) {
      if ('iIl.,;:!|\'"() '.includes(ch)) w += 0.30;
      else if ('mMwW'.includes(ch)) w += 0.86;
      else if (ch >= 'A' && ch <= 'Z') w += 0.66;
      else if (ch >= '0' && ch <= '9') w += 0.556;
      else w += 0.52;
    }
    return w * tam;
  }

  function ajustarLineas(texto, tam, anchoMax) {
    const palabras = String(texto).split(/\s+/);
    const lineas = [];
    let actual = '';

    palabras.forEach(p => {
      const prueba = actual ? `${actual} ${p}` : p;
      if (anchoTexto(prueba, tam) <= anchoMax || !actual) {
        actual = prueba;
      } else {
        lineas.push(actual);
        actual = p;
      }
    });

    if (actual) lineas.push(actual);
    return lineas;
  }

  function num(v) {
    return (Math.round(v * 100) / 100).toString();
  }

  /* ---------- Escritor de bajo nivel ---------- */

  function crearEscritor() {
    const paginas = []; // cada una: array de comandos (string)
    let pagina = null;

    function nuevaPagina() {
      pagina = [];
      paginas.push(pagina);
    }

    function color(rgb, relleno) {
      pagina.push(`${num(rgb[0])} ${num(rgb[1])} ${num(rgb[2])} ${relleno ? 'rg' : 'RG'}`);
    }

    // y en coordenadas desde arriba
    function texto(x, y, tam, cadena, opciones = {}) {
      const { negrita = false, rgb = C.texto, alinear = 'izq', anchoMax = 0 } = opciones;
      let xf = x;

      if (alinear === 'der') xf = x - anchoTexto(cadena, tam);
      if (alinear === 'centro') xf = x - anchoTexto(cadena, tam) / 2;

      color(rgb, true);
      pagina.push(
        `BT /${negrita ? 'F2' : 'F1'} ${num(tam)} Tf ` +
        `${num(xf)} ${num(ALTO - y)} Td (${winAnsi(cadena)}) Tj ET`
      );
      return anchoMax; // reservado
    }

    function rect(x, y, w, h, rgb, opciones = {}) {
      const { radio = 0, borde = null } = opciones;
      color(rgb, true);
      if (borde) color(borde, false);

      const yb = ALTO - y - h;

      if (radio > 0) {
        const r = Math.min(radio, w / 2, h / 2);
        const k = 0.5523 * r;
        const x2 = x + w, y2 = yb + h;
        pagina.push(
          `${num(x + r)} ${num(yb)} m ` +
          `${num(x2 - r)} ${num(yb)} l ${num(x2 - r + k)} ${num(yb)} ${num(x2)} ${num(yb + r - k)} ${num(x2)} ${num(yb + r)} c ` +
          `${num(x2)} ${num(y2 - r)} l ${num(x2)} ${num(y2 - r + k)} ${num(x2 - r + k)} ${num(y2)} ${num(x2 - r)} ${num(y2)} c ` +
          `${num(x + r)} ${num(y2)} l ${num(x + r - k)} ${num(y2)} ${num(x)} ${num(y2 - r + k)} ${num(x)} ${num(y2 - r)} c ` +
          `${num(x)} ${num(yb + r)} l ${num(x)} ${num(yb + r - k)} ${num(x + r - k)} ${num(yb)} ${num(x + r)} ${num(yb)} c ` +
          (borde ? 'b' : 'f')
        );
      } else {
        pagina.push(`${num(x)} ${num(yb)} ${num(w)} ${num(h)} re ${borde ? 'B' : 'f'}`);
      }
    }

    function linea(x1, y1, x2, y2, rgb, grosor = 1) {
      color(rgb, false);
      pagina.push(`${num(grosor)} w ${num(x1)} ${num(ALTO - y1)} m ${num(x2)} ${num(ALTO - y2)} l S`);
    }

    function terminar() {
      const objetos = [];

      objetos.push('<< /Type /Catalog /Pages 2 0 R >>'); // 1
      const refsPaginas = paginas.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
      objetos.push(`<< /Type /Pages /Kids [${refsPaginas}] /Count ${paginas.length} >>`); // 2
      objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // 3
      objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // 4
      objetos.push('<< /F1 3 0 R /F2 4 0 R >>'); // 5: recursos de fuente

      paginas.forEach(cmds => {
        const contenido = cmds.join('\n');
        objetos.push(`<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
        const refContenido = `${objetos.length} 0 R`;
        objetos.push(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(ANCHO)} ${num(ALTO)}] ` +
          `/Resources << /Font 5 0 R >> /Contents ${refContenido} >>`
        );
      });

      let cuerpo = '%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n';
      const posiciones = [];

      objetos.forEach((obj, i) => {
        posiciones.push(cuerpo.length);
        cuerpo += `${i + 1} 0 obj\n${obj}\nendobj\n`;
      });

      const inicioXref = cuerpo.length;
      cuerpo += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
      posiciones.forEach(p => {
        cuerpo += `${String(p).padStart(10, '0')} 00000 n \n`;
      });
      cuerpo += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF`;

      return cuerpo;
    }

    return { nuevaPagina, texto, rect, linea, terminar, paginas };
  }

  /* ---------- Constructor del reporte ejecutivo ---------- */

  // datos: objeto plano preparado por la app (sin dependencias del DOM)
  function construirReporte(datos) {
    const pdf = crearEscritor();
    let y = 0;

    const anchoUtil = ANCHO - MARGEN * 2;

    function encabezado() {
      pdf.rect(0, 0, ANCHO, 78, C.carbon);
      pdf.rect(MARGEN, 20, 34, 34, C.verdeClaro, { radio: 9 });
      pdf.texto(MARGEN + 17, 44, 20, 'M', { negrita: true, rgb: C.blanco, alinear: 'centro' });
      pdf.texto(MARGEN + 46, 38, 19, 'MOLDETRACK', { negrita: true, rgb: C.blanco });
      pdf.texto(MARGEN + 46, 54, 8.5, 'REPORTE EJECUTIVO DE MANTENIMIENTO PREVENTIVO', { rgb: [0.72, 0.78, 0.75] });
      pdf.texto(ANCHO - MARGEN, 34, 9, `Generado: ${datos.generado}`, { rgb: [0.72, 0.78, 0.75], alinear: 'der' });
      pdf.texto(ANCHO - MARGEN, 48, 9, `Usuario: ${datos.usuario}`, { rgb: [0.72, 0.78, 0.75], alinear: 'der' });
      y = 102;
    }

    function paginaNueva() {
      pdf.nuevaPagina();
      encabezado();
    }

    function asegurarEspacio(alto) {
      if (y + alto > ALTO - 54) paginaNueva();
    }

    function tituloSeccion(numero, titulo) {
      asegurarEspacio(44);
      pdf.rect(MARGEN, y, 22, 22, C.verde, { radio: 6 });
      pdf.texto(MARGEN + 11, y + 15.5, 11, String(numero), { negrita: true, rgb: C.blanco, alinear: 'centro' });
      pdf.texto(MARGEN + 32, y + 15.5, 13, titulo.toUpperCase(), { negrita: true, rgb: C.carbon });
      pdf.linea(MARGEN, y + 30, ANCHO - MARGEN, y + 30, C.grisClaro, 1);
      y += 42;
    }

    function parrafo(texto, opciones = {}) {
      const tam = opciones.tam || 9.5;
      const lineas = ajustarLineas(texto, tam, anchoUtil - (opciones.sangria || 0));
      lineas.forEach(l => {
        asegurarEspacio(tam + 5);
        pdf.texto(MARGEN + (opciones.sangria || 0), y + tam, tam, l, opciones);
        y += tam + 4;
      });
    }

    function tarjetasKPI(items) {
      const porFila = 4;
      const gap = 10;
      const w = (anchoUtil - gap * (porFila - 1)) / porFila;
      const h = 52;

      for (let i = 0; i < items.length; i += porFila) {
        asegurarEspacio(h + 10);
        items.slice(i, i + porFila).forEach((it, j) => {
          const x = MARGEN + j * (w + gap);
          pdf.rect(x, y, w, h, C.fondoSuave, { radio: 8, borde: C.grisClaro });
          pdf.rect(x, y, 4, h, it.color || C.verde, { radio: 0 });
          pdf.texto(x + 12, y + 16, 6.8, it.etiqueta.toUpperCase(), { rgb: C.gris, negrita: true });
          pdf.texto(x + 12, y + 38, 15, String(it.valor), { negrita: true, rgb: C.carbon });
        });
        y += h + 10;
      }
    }

    function barraApilada(segmentos, etiquetas) {
      asegurarEspacio(64);
      const total = Math.max(1, segmentos.reduce((a, s) => a + s.valor, 0));
      let x = MARGEN;
      const h = 18;

      segmentos.forEach(s => {
        const w = (s.valor / total) * anchoUtil;
        if (w > 0) pdf.rect(x, y, w, h, s.color);
        x += w;
      });
      y += h + 12;

      let lx = MARGEN;
      etiquetas.forEach(e => {
        pdf.rect(lx, y - 7, 8, 8, e.color, { radio: 2 });
        pdf.texto(lx + 12, y, 8.5, `${e.nombre}: ${e.valor}`, { rgb: C.gris });
        lx += anchoTexto(`${e.nombre}: ${e.valor}`, 8.5) + 30;
      });
      y += 16;
    }

    function barrasHorizontales(filas, maximo) {
      const etiquetaW = 120;
      filas.forEach(f => {
        asegurarEspacio(20);
        pdf.texto(MARGEN, y + 9, 8.5, f.nombre, { rgb: C.gris });
        const w = Math.max(2, (f.valor / Math.max(1, maximo)) * (anchoUtil - etiquetaW - 40));
        pdf.rect(MARGEN + etiquetaW, y, w, 11, f.color, { radio: 3 });
        pdf.texto(MARGEN + etiquetaW + w + 8, y + 9, 8.5, String(f.valor), { negrita: true });
        y += 18;
      });
      y += 6;
    }

    function tabla(columnas, filas, anchos) {
      const altoFila = 17;
      const dibujarEncabezado = () => {
        asegurarEspacio(altoFila + 4);
        pdf.rect(MARGEN, y, anchoUtil, altoFila, C.carbon, { radio: 4 });
        let x = MARGEN + 8;
        columnas.forEach((c, i) => {
          pdf.texto(x, y + 12, 7.5, c.toUpperCase(), { negrita: true, rgb: C.blanco });
          x += anchos[i];
        });
        y += altoFila;
      };

      dibujarEncabezado();

      filas.forEach((fila, idx) => {
        if (y + altoFila > ALTO - 54) {
          paginaNueva();
          dibujarEncabezado();
        }
        if (idx % 2 === 1) pdf.rect(MARGEN, y, anchoUtil, altoFila, C.fondoSuave);
        let x = MARGEN + 8;
        fila.forEach((celda, i) => {
          let txt = String(celda == null ? '' : celda);
          const maxW = anchos[i] - 10;
          while (anchoTexto(txt, 8) > maxW && txt.length > 2) txt = txt.slice(0, -2);
          pdf.texto(x, y + 12, 8, txt, { rgb: C.texto });
          x += anchos[i];
        });
        y += altoFila;
      });
      y += 10;
    }

    /* ----- Composición ----- */

    paginaNueva();

    const k = datos.kpis;

    tituloSeccion(1, 'Resumen ejecutivo');
    tarjetasKPI([
      { etiqueta: 'Salud del sistema', valor: `${k.salud}%`, color: C.verde },
      { etiqueta: 'Moldes totales', valor: k.total, color: C.verde },
      { etiqueta: 'Moldes con alerta', valor: k.conAlerta, color: k.conAlerta > 0 ? C.rojo : C.verde },
      { etiqueta: 'Alertas activas', valor: datos.alertas.length, color: datos.alertas.length > 0 ? C.ambar : C.verde },
      { etiqueta: 'Mantenimientos', valor: k.totalRegistros, color: C.azul },
      { etiqueta: 'Tiempo muerto total', valor: `${k.tiempoMuertoTotal.toFixed(1)} h`, color: C.ambar },
      { etiqueta: 'Frecuencia mant.', valor: k.tiempoEntre.texto, color: C.azul },
      { etiqueta: 'Cumplimiento prev.', valor: `${k.cumplimientoPreventivo}%`, color: C.verde }
    ]);

    tituloSeccion(2, 'Estado de la flota de moldes');
    barraApilada(
      [
        { valor: k.operativos, color: C.verdeClaro },
        { valor: k.proximos, color: C.ambar },
        { valor: k.requeridos, color: C.rojo }
      ],
      [
        { nombre: 'Operativos', valor: k.operativos, color: C.verdeClaro },
        { nombre: 'Próximo mantenimiento', valor: k.proximos, color: C.ambar },
        { nombre: 'Mantenimiento requerido', valor: k.requeridos, color: C.rojo }
      ]
    );

    pdf.texto(MARGEN, y + 8, 9, 'Intervenciones por tipo:', { negrita: true });
    y += 16;
    barrasHorizontales([
      { nombre: 'Limpieza', valor: k.limpiezas, color: C.verdeClaro },
      { nombre: 'Lubricación', valor: k.lubricaciones, color: C.azul },
      { nombre: 'Inspección', valor: k.inspecciones, color: C.ambar },
      { nombre: 'Reparación menor', valor: k.reparaciones, color: C.rojo }
    ], Math.max(k.limpiezas, k.lubricaciones, k.inspecciones, k.reparaciones, 1));

    if (datos.economico) {
      const e = datos.economico;
      tituloSeccion(3, 'Análisis económico (estimación)');
      tarjetasKPI([
        { etiqueta: 'Costo hora de paro', valor: `$${e.costoHora.toLocaleString('es-MX')}`, color: C.azul },
        { etiqueta: 'Costo TM registrado', valor: `$${Math.round(e.costoTiempoMuerto).toLocaleString('es-MX')}`, color: C.rojo },
        { etiqueta: 'Horas evitadas (est.)', valor: `${e.horasEvitadas.toFixed(1)} h`, color: C.verde },
        { etiqueta: 'Ahorro proyectado', valor: `$${Math.round(e.ahorroProyectado).toLocaleString('es-MX')}`, color: C.verde }
      ]);
      parrafo('Proyección calculada con los parámetros configurados por el usuario (costo por hora de paro y horas evitadas por intervención preventiva). Es una estimación de impacto, no un dato contable auditado.', { rgb: C.gris, tam: 8 });
      y += 6;
    }

    if (datos.predicciones && datos.predicciones.length) {
      tituloSeccion(datos.economico ? 4 : 3, 'Estimación predictiva');
      tabla(
        ['Molde', 'Ritmo (ciclos/día)', 'Días estimados', 'Fecha estimada'],
        datos.predicciones.map(p => [p.molde, p.ritmo, p.dias, p.fecha]),
        [190, 110, 90, 113]
      );
      parrafo('Estimación estadística basada en el comportamiento histórico de ciclos de cada molde. No constituye una predicción garantizada.', { rgb: C.gris, tam: 8 });
      y += 6;
    }

    let n = 3 + (datos.economico ? 1 : 0) + (datos.predicciones && datos.predicciones.length ? 1 : 0);

    tituloSeccion(n++, 'Estado de moldes');
    tabla(
      ['ID', 'Molde', 'Área', 'Ciclos', 'Uso', 'Estado'],
      datos.moldes.map(m => [m.id, m.nombre, m.area, m.ciclos, m.uso, m.estado]),
      [58, 150, 92, 68, 45, 90]
    );

    tituloSeccion(n++, 'Alertas activas');
    if (datos.alertas.length === 0) {
      parrafo('Sin alertas activas. El plan preventivo está al día.', { rgb: C.gris });
      y += 6;
    } else {
      tabla(
        ['Prioridad', 'Molde / actividad', 'Recomendación'],
        datos.alertas.map(a => [a.prioridad, a.titulo, a.accion]),
        [62, 175, 266]
      );
    }

    tituloSeccion(n++, `Historial de mantenimiento (${datos.totalRegistros} registros)`);
    tabla(
      ['Fecha', 'Molde', 'Tipo', 'Responsable', 'TM (h)', 'Estado final'],
      datos.historial.map(r => [r.fecha, r.molde, r.tipo, r.usuario, r.tm, r.estado]),
      [92, 72, 92, 100, 45, 102]
    );
    if (datos.historialRecortado) {
      parrafo(`Se muestran los ${datos.historial.length} registros más recientes. El historial completo está disponible en la aplicación y en la exportación CSV.`, { rgb: C.gris, tam: 8 });
      y += 4;
    }

    tituloSeccion(n++, 'Cronograma preventivo');
    if (datos.cronograma.length === 0) {
      parrafo('Sin actividades programadas.', { rgb: C.gris });
    } else {
      tabla(
        ['Fecha', 'Molde', 'Actividad', 'Responsable', 'Prioridad', 'Estado'],
        datos.cronograma.map(c => [c.fecha, c.molde, c.tipo, c.responsable, c.prioridad, c.estado]),
        [78, 72, 96, 100, 70, 87]
      );
    }

    tituloSeccion(n++, 'Ciclo PDCA');
    parrafo(`P (Planificar): ${datos.pdca.p}`, { tam: 9 });
    parrafo(`D (Hacer): ${datos.pdca.d}`, { tam: 9 });
    parrafo(`C (Verificar): ${datos.pdca.c}`, { tam: 9 });
    parrafo(`A (Actuar): ${datos.pdca.a}`, { tam: 9 });

    // Pie de página en todas las páginas
    const totalPaginas = pdf.paginas.length;
    pdf.paginas.forEach((cmds, i) => {
      const anterior = pdf.paginas;
      // escribir directamente comandos de pie en cada página
      const pieY = ALTO - (ALTO - (ALTO - 30)); // 30 desde abajo
      cmds.push(`0.42 0.45 0.5 rg BT /F1 7.5 Tf ${num(MARGEN)} 26 Td (${winAnsi('Moldetrack · Plataforma de gestión preventiva de moldes industriales')}) Tj ET`);
      const etiqueta = `Página ${i + 1} de ${totalPaginas}`;
      cmds.push(`0.42 0.45 0.5 rg BT /F1 7.5 Tf ${num(ANCHO - MARGEN - anchoTexto(etiqueta, 7.5))} 26 Td (${winAnsi(etiqueta)}) Tj ET`);
    });

    return pdf.terminar();
  }

  return { construirReporte };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PDFMT;
}
