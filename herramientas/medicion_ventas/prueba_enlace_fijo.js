'use strict';
// Prueba del enlace fijo de "Publicar ventas" (BIT-017). Problema: raw.githubusercontent.com guarda cada archivo ~5 minutos e IGNORA
// la cadena de consulta (?t=), así que tras subir el Excel y pulsar "Publicar ventas" los equipos podían bajar la versión anterior.
// Solución: al publicar, el administrador resuelve con la API de GitHub el sha del commit de cada rama de los enlaces y lo guarda en
// la configuración (ventasRefs); los equipos que bajan esa versión sustituyen la rama por el sha en el enlace (una ruta distinta
// para cada versión: no hay copia vieja que servir). Antes de publicar se comprueba que la conversión XLS -> CSV terminó.
// Corre en Node, sin red ni navegador, con respuestas de GitHub inventadas, y termina comprobando que la propia prueba detecta
// errores introducidos a propósito (mutantes).
//
//   node herramientas/medicion_ventas/prueba_enlace_fijo.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SALIDA = path.join(__dirname, 'enlace_fijo_extraido.js');
execFileSync(process.execPath, [path.join(__dirname, 'extraer.js'), '--extra', '_normalizarUrlVentas,esShaGit,partesEnlaceGithub,reescribirEnlaceConSha,enlaceDeVersion,shaCortoDeMensajeCSV,rutasXlsDeCsv,resolverVersionVentas,leerJsonGithub,ESPERA_MAX_CONVERSION_MS,decidirTrasEsperar', '--salida', SALIDA], { stdio: 'inherit' });
const TEXTO = fs.readFileSync(SALIDA, 'utf8');
let contador = 0;
const cargar = (codigo) => {
  const ruta = path.join(__dirname, `enlace_mod_${process.pid}_${contador++}.js`);
  fs.writeFileSync(ruta, codigo);
  try { return require(ruta); } finally { fs.unlinkSync(ruta); }
};

const sha = (c) => String(c).repeat(40).slice(0, 40);
const SHA_MAIN = sha('a');
const SHA_CSV = sha('c');
const SHA_XLS = SHA_MAIN.slice(0, 7) + sha('b').slice(7);
const MES = 'https://raw.githubusercontent.com/comacapps-art/COMACAPP2/datos-csv/VENTAS%20MES%20EN%20CURSO.csv';
const ANIO = 'https://media.githubusercontent.com/media/comacapps-art/COMACAPP2/main/VENTAS%202026%20(1).csv';

// GitHub inventado: devuelve lo que se le configure por cada dirección de la API y cuenta las consultas.
const hacerApi = (resp) => {
  const llamadas = [];
  const buscarJson = async (url) => {
    llamadas.push(url);
    for (const [patron, valor] of resp) {
      if (url.includes(patron)) { if (valor instanceof Error) throw valor; return typeof valor === 'function' ? valor(url) : valor; }
    }
    throw new Error('sin respuesta inventada para ' + url);
  };
  return { buscarJson, llamadas };
};
const respuestasNormales = (extra = []) => ([
  ...extra,
  ['/commits/datos-csv', { sha: SHA_CSV, commit: { message: 'CSV generado desde ' + SHA_XLS.slice(0, 7) } }],
  ['/commits/main', { sha: SHA_MAIN, commit: { message: 'Update VENTAS 2026 (1).csv' } }],
  ['/commits?path=VENTAS%20MES%20EN%20CURSO.XLS', [{ sha: SHA_XLS }]],
  ['/compare/', { status: 'identical' }]
]);

const bateria = async (codigo) => {
  const M = cargar(codigo);
  const fallas = [];
  const prueba = async (nombre, fn) => { try { await fn(); } catch (e) { fallas.push(nombre + ': ' + String(e.message).split('\n')[0]); } };

  await prueba('reescribir enlaces: la rama pasa a sha en raw y media, conservando dueño, repo, ruta y consulta', () => {
    assert.strictEqual(M.reescribirEnlaceConSha(MES, SHA_CSV), 'https://raw.githubusercontent.com/comacapps-art/COMACAPP2/' + SHA_CSV + '/VENTAS%20MES%20EN%20CURSO.csv');
    assert.strictEqual(M.reescribirEnlaceConSha(ANIO, SHA_MAIN), 'https://media.githubusercontent.com/media/comacapps-art/COMACAPP2/' + SHA_MAIN + '/VENTAS%202026%20(1).csv');
    assert.strictEqual(M.reescribirEnlaceConSha(MES + '?t=5', SHA_CSV), 'https://raw.githubusercontent.com/comacapps-art/COMACAPP2/' + SHA_CSV + '/VENTAS%20MES%20EN%20CURSO.csv?t=5');
    assert.strictEqual(M.reescribirEnlaceConSha(' ' + MES + ' ', SHA_CSV).includes(SHA_CSV), true, 'con espacios alrededor');
    // un enlace de github.com/blob se normaliza a raw y se fija
    assert.strictEqual(M.reescribirEnlaceConSha('https://github.com/comacapps-art/COMACAPP2/blob/datos-csv/ventas.csv', SHA_CSV), 'https://raw.githubusercontent.com/comacapps-art/COMACAPP2/' + SHA_CSV + '/ventas.csv');
    // ruta con carpetas
    assert.strictEqual(M.reescribirEnlaceConSha('https://raw.githubusercontent.com/o/r/main/datos/2026/ventas.csv', SHA_MAIN), 'https://raw.githubusercontent.com/o/r/' + SHA_MAIN + '/datos/2026/ventas.csv');
  });

  await prueba('reescribir enlaces: formas raras o sha inválido dejan el enlace igual', () => {
    const iguales = [
      'https://raw.githubusercontent.com/o/r',                       // sin rama ni ruta
      'https://raw.githubusercontent.com/o/r/main',                   // sin ruta
      'https://raw.githubusercontent.com/o/r/refs/heads/main/x.csv',  // forma refs/heads
      'https://raw.githubusercontent.com/o/r/main/x.csv?token=ABC',   // enlace privado
      'https://ejemplo.com/o/r/main/x.csv',                           // otro sitio
      'http://raw.githubusercontent.com/o/r/main/x.csv',              // sin https
      '', '   ', undefined, null, 42
    ];
    iguales.forEach(u => assert.strictEqual(M.reescribirEnlaceConSha(u, SHA_MAIN), u, 'debe quedar igual: ' + u));
    ['', 'abc', sha('g'), SHA_MAIN.slice(0, 39), SHA_MAIN + 'a', undefined, null, 5].forEach(s => assert.strictEqual(M.reescribirEnlaceConSha(MES, s), MES, 'sha inválido: ' + s));
    // ya con sha: no se vuelve a fijar
    const conSha = 'https://raw.githubusercontent.com/o/r/' + SHA_MAIN + '/x.csv';
    assert.strictEqual(M.enlaceDeVersion(conSha, { currMonth: { ref: SHA_MAIN, sha: SHA_CSV } }, 'currMonth'), conSha);
  });

  await prueba('enlace de una versión publicada: solo si hay sha válido de la misma rama; si no, el de siempre', () => {
    const refs = { currMonth: { ref: 'datos-csv', sha: SHA_CSV }, currYear: { ref: 'main', sha: SHA_MAIN } };
    assert.strictEqual(M.enlaceDeVersion(MES, refs, 'currMonth'), M.reescribirEnlaceConSha(MES, SHA_CSV));
    assert.strictEqual(M.enlaceDeVersion(ANIO, refs, 'currYear'), M.reescribirEnlaceConSha(ANIO, SHA_MAIN));
    assert.strictEqual(M.enlaceDeVersion(MES, undefined, 'currMonth'), MES, 'sin refs');
    assert.strictEqual(M.enlaceDeVersion(MES, null, 'currMonth'), MES);
    assert.strictEqual(M.enlaceDeVersion(MES, {}, 'currMonth'), MES, 'sin ese tipo');
    assert.strictEqual(M.enlaceDeVersion(MES, refs, 'prevYear'), MES, 'tipo sin sha');
    assert.strictEqual(M.enlaceDeVersion(MES.replace('datos-csv', 'otra-rama'), refs, 'currMonth'), MES.replace('datos-csv', 'otra-rama'), 'el administrador cambió la rama del enlace: el sha de otra rama no vale');
    assert.strictEqual(M.enlaceDeVersion(MES, { currMonth: { ref: 'datos-csv', sha: 'zzz' } }, 'currMonth'), MES, 'sha inválido');
    assert.strictEqual(M.enlaceDeVersion('https://ejemplo.com/x.csv', refs, 'currMonth'), 'https://ejemplo.com/x.csv');
  });

  await prueba('mensaje de conversión y ruta del Excel de origen', () => {
    assert.strictEqual(M.shaCortoDeMensajeCSV('CSV generado desde 1a2b3c4'), '1a2b3c4');
    assert.strictEqual(M.shaCortoDeMensajeCSV('csv generado desde ABCDEF1234 (auto)'), 'ABCDEF1234');
    assert.strictEqual(M.shaCortoDeMensajeCSV('Update VENTAS'), '');
    assert.strictEqual(M.shaCortoDeMensajeCSV('CSV generado desde xyz'), '');
    assert.strictEqual(M.shaCortoDeMensajeCSV(undefined), '');
    assert.deepStrictEqual(M.rutasXlsDeCsv('VENTAS%20MES%20EN%20CURSO.csv'), ['VENTAS MES EN CURSO.XLS', 'VENTAS MES EN CURSO.xls', 'VENTAS MES EN CURSO.xlsx']);
    assert.deepStrictEqual(M.rutasXlsDeCsv('ventas.json'), []);
    assert.deepStrictEqual(M.rutasXlsDeCsv('%E0%A4%A.csv'), [], 'texto mal codificado no rompe');
    assert.deepStrictEqual(M.rutasXlsDeCsv(undefined), []);
  });

  await prueba('publicar con la conversión terminada: sha de cada rama y solo las consultas necesarias', async () => {
    const api = hacerApi(respuestasNormales());
    const r = await M.resolverVersionVentas({ prevYear: '', currYear: ANIO, currMonth: MES }, api.buscarJson);
    assert.strictEqual(r.estado, 'ok');
    assert.deepStrictEqual(r.refs, { currYear: { ref: 'main', sha: SHA_MAIN }, currMonth: { ref: 'datos-csv', sha: SHA_CSV } });
    assert.ok(api.llamadas.length <= 5, 'pocas consultas (límite de 60 por hora): ' + api.llamadas.length);
    assert.ok(api.llamadas.every(u => u.startsWith('https://api.github.com/repos/comacapps-art/COMACAPP2/')));
  });

  await prueba('publicar con la conversión pendiente: espera (no publica) si el CSV es de un Excel anterior', async () => {
    for (const estado of ['behind', 'diverged']) {
      const api = hacerApi(respuestasNormales([['/compare/', { status: estado }]]));
      const r = await M.resolverVersionVentas({ currYear: ANIO, currMonth: MES }, api.buscarJson);
      assert.strictEqual(r.estado, 'esperar', 'estado ' + estado);
      assert.strictEqual(r.refs, null);
    }
  });

  await prueba('publicar: el Excel de origen puede ser .xlsx (se prueban las tres extensiones) y la conversión pendiente también espera', async () => {
    const api = hacerApi(respuestasNormales([['CURSO.XLS&', []], ['CURSO.xls&', []], ['CURSO.xlsx&', [{ sha: SHA_XLS }]], ['/compare/', { status: 'behind' }]]));
    const r = await M.resolverVersionVentas({ currMonth: MES }, api.buscarJson);
    assert.strictEqual(r.estado, 'esperar');
    assert.ok(api.llamadas.some(u => u.includes('CURSO.xlsx')));
  });

  await prueba('consulta a la API de GitHub: sin caché del navegador (la API responde max-age=60), con Accept y errores claros', async () => {
    const original = globalThis.fetch;
    try {
      let init = null;
      globalThis.fetch = async (url, opciones) => { init = opciones; return { ok: true, status: 200, json: async () => ({ sha: SHA_MAIN }) }; };
      assert.deepStrictEqual(await M.leerJsonGithub('https://api.github.com/repos/o/r/commits/main'), { sha: SHA_MAIN });
      assert.strictEqual(init.cache, 'no-store', 'la respuesta guardada por el navegador publicaría un sha viejo');
      assert.strictEqual(init.headers.Accept, 'application/vnd.github+json');
      globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({}) });
      await assert.rejects(M.leerJsonGithub('https://api.github.com/x'), /403/);
      globalThis.fetch = async () => { throw new Error('sin red'); };
      await assert.rejects(M.leerJsonGithub('https://api.github.com/x'), /sin red/);
    } finally { globalThis.fetch = original; }
  });

  await prueba('conversión que nunca termina: el primer aviso espera, a los 5 minutos se publica de todos modos, y un aviso viejo no cuenta', () => {
    const D = M.decidirTrasEsperar;
    const T = 1700000000000, MIN = 60000;
    assert.strictEqual(M.ESPERA_MAX_CONVERSION_MS, 5 * MIN);
    assert.deepStrictEqual(D(0, T), { accion: 'esperar', desde: T }, 'primera vez: avisa y empieza a contar');
    assert.deepStrictEqual(D(undefined, T), { accion: 'esperar', desde: T });
    assert.deepStrictEqual(D(T, T + 1 * MIN), { accion: 'esperar', desde: T }, 'al minuto sigue esperando y conserva el inicio');
    assert.deepStrictEqual(D(T, T + 4 * MIN + 59000), { accion: 'esperar', desde: T });
    assert.deepStrictEqual(D(T, T + 5 * MIN), { accion: 'publicarSinSha', desde: T }, 'a los 5 minutos exactos publica');
    assert.deepStrictEqual(D(T, T + 20 * MIN), { accion: 'publicarSinSha', desde: T });
    assert.deepStrictEqual(D(T, T + 30 * MIN), { accion: 'publicarSinSha', desde: T }, 'justo en el límite de 30 minutos');
    assert.deepStrictEqual(D(T, T + 31 * MIN), { accion: 'esperar', desde: T + 31 * MIN }, 'un aviso de hace más de 30 minutos ya no cuenta: vuelve a empezar');
    assert.deepStrictEqual(D(T, T - 1000), { accion: 'esperar', desde: T - 1000 }, 'reloj que retrocede: vuelve a empezar');
  });

  await prueba('publicar: si main avanzó pero no tocó el Excel (conversión "ahead") se publica sin esperar', async () => {
    const api = hacerApi(respuestasNormales([['/compare/', { status: 'ahead' }]]));
    const r = await M.resolverVersionVentas({ currYear: ANIO, currMonth: MES }, api.buscarJson);
    assert.strictEqual(r.estado, 'ok');
  });

  await prueba('publicar con la API caída o respuestas raras: estado sinApi, sin sha (se publica como hoy)', async () => {
    let api = hacerApi([['/commits/', new Error('API rate limit exceeded')]]);
    assert.deepStrictEqual(await M.resolverVersionVentas({ currYear: ANIO, currMonth: MES }, api.buscarJson), { estado: 'sinApi', refs: null });
    api = hacerApi([['/commits/', { mensaje: 'sin sha' }]]);
    assert.strictEqual((await M.resolverVersionVentas({ currMonth: MES }, api.buscarJson)).estado, 'sinApi');
    api = hacerApi([['/commits/', null]]);
    assert.strictEqual((await M.resolverVersionVentas({ currMonth: MES }, api.buscarJson)).estado, 'sinApi');
    // falla solo la comparación
    api = hacerApi(respuestasNormales([['/compare/', new Error('sin red')]]));
    assert.strictEqual((await M.resolverVersionVentas({ currMonth: MES }, api.buscarJson)).estado, 'sinApi');
  });

  await prueba('publicar: enlaces sin la forma esperada, ya con sha o vacíos no consultan nada', async () => {
    const api = hacerApi([]);
    const conSha = 'https://raw.githubusercontent.com/o/r/' + SHA_MAIN + '/x.csv';
    const r = await M.resolverVersionVentas({ prevYear: 'https://ejemplo.com/x.csv', currYear: conSha, currMonth: '' }, api.buscarJson);
    assert.deepStrictEqual(r, { estado: 'sinRefs', refs: null });
    assert.strictEqual(api.llamadas.length, 0);
    assert.strictEqual((await M.resolverVersionVentas(undefined, api.buscarJson)).estado, 'sinRefs');
    assert.strictEqual(api.llamadas.length, 0);
  });

  await prueba('publicar: un mes en main (sin conversión) y un Excel de origen que no se encuentra no bloquean', async () => {
    // el mes apunta a main: el commit no es de conversión -> sin comparación
    let api = hacerApi([['/commits/main', { sha: SHA_MAIN, commit: { message: 'Update x.csv' } }]]);
    let r = await M.resolverVersionVentas({ currMonth: 'https://raw.githubusercontent.com/o/r/main/x.csv' }, api.buscarJson);
    assert.strictEqual(r.estado, 'ok');
    assert.ok(!api.llamadas.some(u => u.includes('/compare/')));
    // mensaje de conversión pero ningún Excel con ese nombre: no se puede comprobar, se publica
    api = hacerApi(respuestasNormales([['/commits?path=', []]]));
    r = await M.resolverVersionVentas({ currMonth: MES }, api.buscarJson);
    assert.strictEqual(r.estado, 'ok');
    assert.ok(!api.llamadas.some(u => u.includes('/compare/')));
  });

  await prueba('flujo completo con un CDN que guarda la copia vieja de la rama: tras publicar, el equipo recibe la versión nueva', async () => {
    // Mundo: el CDN entrega la versión anterior del CSV para el enlace de RAMA (5 min de caché), y la correcta para el enlace con sha.
    const CSV_VIEJO = 'ventas hasta 2026-12-08', CSV_NUEVO = 'ventas hasta 2026-12-09';
    const cdn = (url) => url.includes('/' + SHA_CSV + '/') ? CSV_NUEVO : (url.includes('/datos-csv/') ? CSV_VIEJO : '???');
    const api = hacerApi(respuestasNormales());
    // 1) el administrador publica
    const publicado = await M.resolverVersionVentas({ currYear: ANIO, currMonth: MES }, api.buscarJson);
    assert.strictEqual(publicado.estado, 'ok');
    const config = { githubSalesUrlCurrMonth: MES, githubSalesUrlCurrYear: ANIO, ventasVersion: 2, ventasRefs: publicado.refs };
    // 2) un equipo con versión anterior baja con el enlace fijo
    const enlaceNuevo = M.enlaceDeVersion(config.githubSalesUrlCurrMonth, config.ventasRefs, 'currMonth');
    assert.strictEqual(cdn(enlaceNuevo + '?t=' + Date.now()), CSV_NUEVO);
    // 3) con el enlace de siempre habría recibido la copia vieja (el problema original)
    assert.strictEqual(cdn(MES + '?t=' + Date.now()), CSV_VIEJO);
    // 4) la firma del año (url configurada) no cambia con el sha: sigue sirviendo para no volver a bajar el archivo pesado
    assert.strictEqual(M.enlaceDeVersion(ANIO, config.ventasRefs, 'currYear').includes(SHA_MAIN), true);
    assert.strictEqual(config.githubSalesUrlCurrYear, ANIO);
  });
  return fallas;
};

const estatico = () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const f = [];
  const chequear = (n, c) => { console.log((c ? '  ok    ' : '  FALLA ') + n); if (!c) f.push(n); };
  chequear('la descarga y el tamaño usan el enlace fijo (urlDescarga) si lo hay',
    html.includes('_normalizarUrlVentas(fileObj.urlDescarga || fileObj.url)') && html.includes('_longitudRemota(fileObj.urlDescarga || fileObj.url)'));
  chequear('la firma del archivo pesado sigue usando el enlace CONFIGURADO (no el del sha), para no bajar 166 MB en cada publicación',
    (html.match(/url: fileObj\.url\.trim\(\)/g) || []).length >= 2 && !/url: fileObj\.urlDescarga/.test(html));
  chequear('los enlaces fijos solo se usan para una versión publicada que este equipo todavía no bajó (no en la renovación de las 5 p. m. ni al sincronizar)',
    html.includes('const usarRefsPublicados = !!appConfig.ventasRefs && (Number(meta && meta.version) || 0) !== versionPublicada;') &&
    html.includes('enlaceDeVersion(f.url.trim(), appConfig.ventasRefs, f.type)'));
  chequear('Publicar ventas resuelve los sha, espera si la conversión no terminó, y sin sha limpia ventasRefs',
    html.includes('await resolverVersionVentas({') && html.includes("if (version.estado === 'esperar') {") && html.includes('Espere un minuto y vuelva a pulsar') &&
    html.includes('ventasRefs: version.refs ? version.refs : deleteField()') && html.includes("if (version.estado === 'sinApi') resultado[1] +="));
  chequear('la consulta a la API no usa la caché del navegador (cache: no-store)', html.includes("await fetch(url, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' }"));
  chequear('si la conversión no termina, tras 5 minutos publicar sin sha (sinConversion) y se reinicia la cuenta al publicar',
    html.includes('const decision = decidirTrasEsperar(esperaConversionRef.current, Date.now());') && html.includes("version = { estado: 'sinConversion', refs: null };") &&
    html.includes("if (version.estado === 'sinConversion') resultado[1] +=") && html.includes('esperaConversionRef.current = 0;') && html.includes('pulse "Publicar ventas" una vez más'));
  chequear('al cambiar los enlaces se borran los sha anteriores', html.includes('{ ventasVersion: Date.now(), ventasRefs: deleteField() }'));
  chequear('la API de GitHub solo se llama desde Publicar ventas', html.split('https://api.github.com').length === 2 && html.includes('}, leerJsonGithub);'));
  return f;
};

(async () => {
  const fallas = await bateria(TEXTO);
  console.log(fallas.length === 0 ? '  ok    14 pruebas del enlace fijo' : fallas.map(x => '  FALLA ' + x).join('\n'));
  const fallasEst = estatico();

  const cambiar = (de, a) => () => { if (!TEXTO.includes(de)) throw new Error('no encontré: ' + de.slice(0, 70)); return TEXTO.replace(de, a); };
  const mutantes = [
    ['no se cambia la rama por el sha', cambiar("return base + '/' + p.owner + '/' + p.repo + '/' + sha + '/' + p.ruta + p.consulta;", "return base + '/' + p.owner + '/' + p.repo + '/' + p.ref + '/' + p.ruta + p.consulta;")],
    ['se pierde la consulta del enlace', cambiar("p.ruta + p.consulta;", "p.ruta;")],
    ['el enlace de media se reescribe como raw', cambiar("p.host === 'raw' ? 'https://raw.githubusercontent.com' : 'https://media.githubusercontent.com/media'", "'https://raw.githubusercontent.com'")],
    ['un enlace privado con token se reescribe', cambiar("if (m[3] === 'refs' || /token=/i.test(m[5] || '')) return null;", "if (m[3] === 'refs') return null;")],
    ['la forma refs/heads se reescribe', cambiar("if (m[3] === 'refs' || /token=/i.test(m[5] || '')) return null;", "if (/token=/i.test(m[5] || '')) return null;")],
    ['un sha inválido se acepta', cambiar("if (!p || !esShaGit(sha)) return url;", "if (!p) return url;")],
    ['el sha de otra rama se aplica al enlace', cambiar("p.ref !== r.ref || ", "")],
    ['un enlace ya fijado se vuelve a reescribir', cambiar(" || esShaGit(p.ref)) return url;", ") return url;")],
    ['la conversión pendiente (behind) se da por buena', cambiar("estado !== 'identical' && estado !== 'ahead'", "estado !== 'identical' && estado !== 'ahead' && estado !== 'behind'")],
    ['la conversión divergente se da por buena', cambiar("estado !== 'identical' && estado !== 'ahead'", "estado !== 'identical' && estado !== 'ahead' && estado !== 'diverged'")],
    ['"ahead" (main avanzó sin tocar el Excel) bloquea la publicación', cambiar("estado !== 'identical' && estado !== 'ahead'", "estado !== 'identical'")],
    ['la consulta a la API usa la caché del navegador', cambiar("fetch(url, { cache: 'no-store', headers", "fetch(url, { headers")],
    ['el primer aviso ya publica de todos modos', cambiar("if (!desde || ahora < desde || ahora - desde > 30 * 60000) return { accion: 'esperar', desde: ahora };", "if (!desde || ahora < desde || ahora - desde > 30 * 60000) return { accion: 'publicarSinSha', desde: ahora };")],
    ['nunca se publica de todos modos', cambiar('const ESPERA_MAX_CONVERSION_MS = 5 * 60000;', 'const ESPERA_MAX_CONVERSION_MS = 5 * 60000000;')],
    ['se publica de todos modos sin esperar los 5 minutos', cambiar('const ESPERA_MAX_CONVERSION_MS = 5 * 60000;', 'const ESPERA_MAX_CONVERSION_MS = 1000;')],
    ['un aviso de hace horas cuenta', cambiar(' || ahora - desde > 30 * 60000) return', ') return')],
    ['nunca se comprueba la conversión', cambiar("if (estado !== 'identical' && estado !== 'ahead') return { estado: 'esperar', refs: null };", "")],
    ['si la API falla se bloquea con "esperar"', cambiar("} catch (e) { return { estado: 'sinApi', refs: null }; }", "} catch (e) { return { estado: 'esperar', refs: null }; }")],
    ['si la API falla se publica un sha a medias', cambiar("} catch (e) { return { estado: 'sinApi', refs: null }; }", "} catch (e) { return { estado: 'ok', refs }; }")],
    ['una respuesta sin sha se acepta', cambiar("if (!c || !esShaGit(c.sha)) throw new Error('respuesta inesperada de GitHub');", "")],
    ['se consulta aunque el enlace ya traiga sha', cambiar("if (!p || esShaGit(p.ref)) continue;", "if (!p) continue;")],
    ['la rama se guarda sin su nombre', cambiar("refs[tipo] = { ref: p.ref, sha: c.sha };", "refs[tipo] = { sha: c.sha };")],
    ['sin enlaces válidos se dice "ok"', cambiar("return Object.keys(refs).length > 0 ? { estado: 'ok', refs } : { estado: 'sinRefs', refs: null };", "return { estado: 'ok', refs };")],
    ['se busca solo la extensión .XLS en mayúsculas pero con otro nombre', cambiar("return [sin + '.XLS', sin + '.xls', sin + '.xlsx'];", "return [sin + '.XLS'];")]
  ];
  let detectados = 0, noAplicables = 0;
  for (const [nombre, hacer] of mutantes) {
    let codigo;
    try { codigo = hacer(); } catch (e) { noAplicables++; console.log(`  FALLA mutante "${nombre}" NO SE PUDO APLICAR: ${e.message}`); continue; }
    let f;
    try { f = await bateria(codigo); } catch (e) { f = ['la batería falló: ' + e.message]; }
    const ok = f.length > 0;
    if (ok) detectados++;
    console.log(`  ${ok ? 'ok   ' : 'FALLA'} mutante "${nombre}" ${ok ? 'detectado' : 'NO detectado'}`);
  }
  const total = fallas.length + fallasEst.length + (mutantes.length - detectados);
  console.log(`\n${total === 0 ? 'Todo bien' : 'HAY FALLAS'}: ${fallas.length} fallas, ${fallasEst.length} del index.html, ${detectados}/${mutantes.length} mutantes detectados`);
  try { fs.unlinkSync(SALIDA); } catch (e) {}
  process.exit(total === 0 ? 0 : 1);
})();
