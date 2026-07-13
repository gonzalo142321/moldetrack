/* =========================================================
   MOLDETRACK - Generador de códigos QR autocontenido
   Modo byte, corrección de errores nivel M, versiones 1-12,
   selección automática de máscara. Sin librerías externas
   (funciona offline como el resto de la PWA).
   Basado en el algoritmo de referencia "qrcodegen"
   (Project Nayuki, licencia MIT).
   ========================================================= */

const QR = (() => {

  // Codewords de corrección por bloque, nivel M, índice = versión (0 sin uso)
  const ECC_POR_BLOQUE_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22];
  // Número de bloques de corrección, nivel M
  const NUM_BLOQUES_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8];
  const VERSION_MAX = 12;
  const FORMATO_ECC_M = 0; // bits de nivel M en la información de formato

  /* ---------- Galois GF(256), polinomio 0x11D ---------- */

  function gfMultiplicar(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  }

  function rsDivisor(grado) {
    const resultado = [];
    for (let i = 0; i < grado - 1; i++) resultado.push(0);
    resultado.push(1);

    let raiz = 1;
    for (let i = 0; i < grado; i++) {
      for (let j = 0; j < resultado.length; j++) {
        resultado[j] = gfMultiplicar(resultado[j], raiz);
        if (j + 1 < resultado.length) resultado[j] ^= resultado[j + 1];
      }
      raiz = gfMultiplicar(raiz, 0x02);
    }
    return resultado;
  }

  function rsResiduo(datos, divisor) {
    const resultado = divisor.map(() => 0);
    for (const b of datos) {
      const factor = b ^ resultado.shift();
      resultado.push(0);
      divisor.forEach((coef, i) => {
        resultado[i] ^= gfMultiplicar(coef, factor);
      });
    }
    return resultado;
  }

  /* ---------- Capacidad ---------- */

  function modulosDatosCrudos(version) {
    let resultado = (16 * version + 128) * version + 64;
    if (version >= 2) {
      const numAlin = Math.floor(version / 7) + 2;
      resultado -= (25 * numAlin - 10) * numAlin - 55;
      if (version >= 7) resultado -= 36;
    }
    return resultado;
  }

  function codewordsDatos(version) {
    return Math.floor(modulosDatosCrudos(version) / 8) -
      ECC_POR_BLOQUE_M[version] * NUM_BLOQUES_M[version];
  }

  /* ---------- Construcción de la matriz ---------- */

  function posicionesAlineacion(version) {
    if (version === 1) return [];
    const numAlin = Math.floor(version / 7) + 2;
    const tam = version * 4 + 17;
    const paso = (version === 32) ? 26 :
      Math.ceil((tam - 13) / (numAlin * 2 - 2)) * 2;
    const resultado = [6];
    for (let pos = tam - 7; resultado.length < numAlin; pos -= paso) {
      resultado.splice(1, 0, pos);
    }
    return resultado;
  }

  function generar(texto) {
    // Bytes UTF-8 del texto
    const bytes = [];
    const utf8 = unescape(encodeURIComponent(String(texto)));
    for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));

    // Versión mínima que aloja los datos (modo byte)
    let version = -1;
    for (let v = 1; v <= VERSION_MAX; v++) {
      const bitsContador = v <= 9 ? 8 : 16;
      const bitsNecesarios = 4 + bitsContador + bytes.length * 8;
      if (bitsNecesarios <= codewordsDatos(v) * 8) {
        version = v;
        break;
      }
    }
    if (version === -1) return null; // texto demasiado largo

    // Flujo de bits: modo (0100) + contador + datos
    const bits = [];
    const agregarBits = (valor, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
    };

    agregarBits(4, 4);
    agregarBits(bytes.length, version <= 9 ? 8 : 16);
    bytes.forEach(b => agregarBits(b, 8));

    const capacidadBits = codewordsDatos(version) * 8;

    // Terminador y relleno a byte
    agregarBits(0, Math.min(4, capacidadBits - bits.length));
    agregarBits(0, (8 - bits.length % 8) % 8);

    // Bytes de relleno alternados
    for (let relleno = 0xEC; bits.length < capacidadBits; relleno ^= 0xEC ^ 0x11) {
      agregarBits(relleno, 8);
    }

    const datos = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      datos.push(b);
    }

    // Dividir en bloques + Reed-Solomon e intercalar
    const numBloques = NUM_BLOQUES_M[version];
    const eccPorBloque = ECC_POR_BLOQUE_M[version];
    const crudos = Math.floor(modulosDatosCrudos(version) / 8);
    const bloquesCortos = numBloques - crudos % numBloques;
    const lenBloqueCorto = Math.floor(crudos / numBloques);

    const bloques = [];
    const divisor = rsDivisor(eccPorBloque);

    for (let i = 0, k = 0; i < numBloques; i++) {
      const lenDatos = lenBloqueCorto - eccPorBloque + (i < bloquesCortos ? 0 : 1);
      const dat = datos.slice(k, k + lenDatos);
      k += lenDatos;
      const ecc = rsResiduo(dat, divisor);
      if (i < bloquesCortos) dat.push(0); // marcador de hueco
      bloques.push(dat.concat(ecc));
    }

    const codewords = [];
    for (let i = 0; i < bloques[0].length; i++) {
      bloques.forEach((bloque, j) => {
        if (i !== lenBloqueCorto - eccPorBloque || j >= bloquesCortos) {
          codewords.push(bloque[i]);
        }
      });
    }

    // Matriz
    const tam = version * 4 + 17;
    const modulos = [];
    const esFuncion = [];
    for (let y = 0; y < tam; y++) {
      modulos.push(new Array(tam).fill(false));
      esFuncion.push(new Array(tam).fill(false));
    }

    const ponerFuncion = (x, y, oscuro) => {
      modulos[y][x] = oscuro;
      esFuncion[y][x] = true;
    };

    // Patrones de temporización
    for (let i = 0; i < tam; i++) {
      ponerFuncion(6, i, i % 2 === 0);
      ponerFuncion(i, 6, i % 2 === 0);
    }

    // Buscadores (3 esquinas) con separador
    const dibujarBuscador = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && x < tam && y >= 0 && y < tam) {
            ponerFuncion(x, y, dist !== 2 && dist !== 4);
          }
        }
      }
    };

    dibujarBuscador(3, 3);
    dibujarBuscador(tam - 4, 3);
    dibujarBuscador(3, tam - 4);

    // Patrones de alineación
    const alin = posicionesAlineacion(version);
    for (let i = 0; i < alin.length; i++) {
      for (let j = 0; j < alin.length; j++) {
        if ((i === 0 && j === 0) ||
            (i === 0 && j === alin.length - 1) ||
            (i === alin.length - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            ponerFuncion(alin[i] + dx, alin[j] + dy,
              Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }
    }

    // Información de formato (se reescribe con la máscara final)
    const dibujarFormato = mascara => {
      const dato = (FORMATO_ECC_M << 3) | mascara;
      let resto = dato;
      for (let i = 0; i < 10; i++) {
        resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
      }
      const bitsF = ((dato << 10) | resto) ^ 0x5412;

      for (let i = 0; i <= 5; i++) ponerFuncion(8, i, ((bitsF >>> i) & 1) !== 0);
      ponerFuncion(8, 7, ((bitsF >>> 6) & 1) !== 0);
      ponerFuncion(8, 8, ((bitsF >>> 7) & 1) !== 0);
      ponerFuncion(7, 8, ((bitsF >>> 8) & 1) !== 0);
      for (let i = 9; i < 15; i++) ponerFuncion(14 - i, 8, ((bitsF >>> i) & 1) !== 0);

      for (let i = 0; i < 8; i++) ponerFuncion(tam - 1 - i, 8, ((bitsF >>> i) & 1) !== 0);
      for (let i = 8; i < 15; i++) ponerFuncion(8, tam - 15 + i, ((bitsF >>> i) & 1) !== 0);
      ponerFuncion(8, tam - 8, true); // módulo oscuro fijo
    };

    dibujarFormato(0);

    // Información de versión (v7+)
    if (version >= 7) {
      let resto = version;
      for (let i = 0; i < 12; i++) {
        resto = (resto << 1) ^ ((resto >>> 11) * 0x1F25);
      }
      const bitsV = (version << 12) | resto;
      for (let i = 0; i < 18; i++) {
        const bit = ((bitsV >>> i) & 1) !== 0;
        const a = tam - 11 + i % 3;
        const b = Math.floor(i / 3);
        ponerFuncion(a, b, bit);
        ponerFuncion(b, a, bit);
      }
    }

    // Colocación en zigzag de los codewords
    let indiceBit = 0;
    for (let derecha = tam - 1; derecha >= 1; derecha -= 2) {
      if (derecha === 6) derecha = 5;
      for (let vert = 0; vert < tam; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = derecha - j;
          const arriba = ((derecha + 1) & 2) === 0;
          const y = arriba ? tam - 1 - vert : vert;
          if (!esFuncion[y][x] && indiceBit < codewords.length * 8) {
            modulos[y][x] = ((codewords[indiceBit >>> 3] >>> (7 - (indiceBit & 7))) & 1) !== 0;
            indiceBit++;
          }
        }
      }
    }

    // Aplicar máscara (XOR sobre módulos de datos)
    const aplicarMascara = mascara => {
      for (let y = 0; y < tam; y++) {
        for (let x = 0; x < tam; x++) {
          let invertir;
          switch (mascara) {
            case 0: invertir = (x + y) % 2 === 0; break;
            case 1: invertir = y % 2 === 0; break;
            case 2: invertir = x % 3 === 0; break;
            case 3: invertir = (x + y) % 3 === 0; break;
            case 4: invertir = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: invertir = (x * y) % 2 + (x * y) % 3 === 0; break;
            case 6: invertir = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
            default: invertir = ((x + y) % 2 + (x * y) % 3) % 2 === 0; break;
          }
          if (!esFuncion[y][x] && invertir) modulos[y][x] = !modulos[y][x];
        }
      }
    };

    // Penalización para elegir la mejor máscara
    const penalizacion = () => {
      let total = 0;

      // Regla 1: rachas del mismo color
      for (let y = 0; y < tam; y++) {
        let colorFila = false, rachaFila = 0;
        let colorCol = false, rachaCol = 0;
        for (let x = 0; x < tam; x++) {
          if (modulos[y][x] === colorFila) {
            rachaFila++;
            if (rachaFila === 5) total += 3;
            else if (rachaFila > 5) total++;
          } else {
            colorFila = modulos[y][x];
            rachaFila = 1;
          }
          if (modulos[x][y] === colorCol) {
            rachaCol++;
            if (rachaCol === 5) total += 3;
            else if (rachaCol > 5) total++;
          } else {
            colorCol = modulos[x][y];
            rachaCol = 1;
          }
        }
      }

      // Regla 2: bloques 2x2
      for (let y = 0; y < tam - 1; y++) {
        for (let x = 0; x < tam - 1; x++) {
          const c = modulos[y][x];
          if (c === modulos[y][x + 1] && c === modulos[y + 1][x] && c === modulos[y + 1][x + 1]) {
            total += 3;
          }
        }
      }

      // Regla 3: patrones parecidos al buscador
      const p1 = [true, false, true, true, true, false, true, false, false, false, false];
      const p2 = [false, false, false, false, true, false, true, true, true, false, true];
      const coincide = (arr, i, patron) => patron.every((v, k) => arr[i + k] === v);

      for (let y = 0; y < tam; y++) {
        const fila = modulos[y];
        const col = modulos.map(f => f[y]);
        for (let x = 0; x + 11 <= tam; x++) {
          if (coincide(fila, x, p1) || coincide(fila, x, p2)) total += 40;
          if (coincide(col, x, p1) || coincide(col, x, p2)) total += 40;
        }
      }

      // Regla 4: proporción de módulos oscuros
      let oscuros = 0;
      modulos.forEach(f => f.forEach(m => { if (m) oscuros++; }));
      const totalMod = tam * tam;
      const k = Math.ceil(Math.abs(oscuros * 20 - totalMod * 10) / totalMod) - 1;
      total += k * 10;

      return total;
    };

    let mejorMascara = 0;
    let mejorPenalizacion = Infinity;

    for (let m = 0; m < 8; m++) {
      aplicarMascara(m);
      dibujarFormato(m);
      const p = penalizacion();
      if (p < mejorPenalizacion) {
        mejorPenalizacion = p;
        mejorMascara = m;
      }
      aplicarMascara(m); // deshacer (XOR)
    }

    aplicarMascara(mejorMascara);
    dibujarFormato(mejorMascara);

    return { tam, modulos, version, mascara: mejorMascara };
  }

  /* ---------- Render a SVG (nítido en pantalla y al imprimir) ---------- */

  function comoSVG(texto, tamPx, margen = 4) {
    const qr = generar(texto);
    if (!qr) return null;

    const total = qr.tam + margen * 2;
    let camino = '';

    for (let y = 0; y < qr.tam; y++) {
      for (let x = 0; x < qr.tam; x++) {
        if (qr.modulos[y][x]) {
          camino += `M${x + margen} ${y + margen}h1v1h-1z`;
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${tamPx}" height="${tamPx}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${camino}" fill="#0d1512"/></svg>`;
  }

  return { generar, comoSVG };
})();

// Exponer en Node para pruebas
if (typeof module !== 'undefined' && module.exports) {
  module.exports = QR;
}
