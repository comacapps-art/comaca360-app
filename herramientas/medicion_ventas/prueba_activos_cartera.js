'use strict';
// Prueba de "quién cuenta como activo" en la pestaña de cartera del vendedor (BIT-015). Reporte de la dueña: en la cartera hay
// clientes con el MISMO NOMBRE y DISTINTO CÓDIGO (sucursales, rutas distintas); cuando uno compraba, el otro también salía "Activo
// este mes" porque se cruzaba por nombre. Ahora se cruza por código normalizado ("000501" = "501"); el nombre solo sirve si ni
// la venta ni el cliente de la cartera traen código. Corre en Node, sin navegador ni red, con datos inventados, y termina
// comprobando que la propia prueba detecta errores introducidos a propósito (mutantes).
//
//   node herramientas/medicion_ventas/prueba_activos_cartera.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SALIDA = path.join(__dirname, 'activos_cartera_extraido.js');
execFileSync(process.execPath, [path.join(__dirname, 'extraer.js'), '--extra', 'normalizeName,claveActivacionCliente,clavesClientesConCompra,clienteCarteraActivo,clienteCoincide,filtrarCarteraPorVendedor,clavesActivosDelMes,clasificarCarteraVendedor,codigoClienteParaMostrar,filtrarCarteraPorTexto', '--salida', SALIDA], { stdio: 'inherit' });
const TEXTO = fs.readFileSync(SALIDA, 'utf8');
let contador = 0;
const cargar = (codigo) => {
  const ruta = path.join(__dirname, `activos_mod_${process.pid}_${contador++}.js`);
  fs.writeFileSync(ruta, codigo);
  try { return require(ruta); } finally { fs.unlinkSync(ruta); }
};

// Venta neta por cliente como la arma la pantalla (clientsMap por el código tal como viene en la venta).
const mapa = (...filas) => {
  const m = {};
  filas.forEach(([id, nombre, monto]) => { if (!m[id]) m[id] = { nombre, monto: 0 }; m[id].monto += monto; });
  return m;
};
const cli = (idCliente, cliente) => ({ idCliente, cliente });
const estado = (M, cartera, clientsMap) => { const a = M.clavesClientesConCompra(clientsMap); return cartera.map(c => M.clienteCarteraActivo(c, a)); };

const bateria = (codigo) => {
  const M = cargar(codigo);
  const fallas = [];
  const prueba = (nombre, fn) => { try { fn(); } catch (e) { fallas.push(nombre + ': ' + String(e.message).split('\n')[0]); } };

  prueba('mismo nombre y distinto código (rutas 60 y 65): solo el que compró sale activo', () => {
    const cartera = [cli('000501', 'FARMACIA CENTRO'), cli('000902', 'FARMACIA CENTRO'), cli('000777', 'OTRA')];
    assert.deepStrictEqual(estado(M, cartera, mapa(['000501', 'FARMACIA CENTRO', 40])), [true, false, false]);
    assert.deepStrictEqual(estado(M, cartera, mapa(['000902', 'FARMACIA CENTRO', 40])), [false, true, false]);
    assert.deepStrictEqual(estado(M, cartera, mapa(['000501', 'FARMACIA CENTRO', 40], ['000902', 'FARMACIA CENTRO', 5])), [true, true, false]);
  });

  prueba('el código se cruza sin importar los ceros ("501" = "000501") y el nombre no pesa', () => {
    assert.deepStrictEqual(estado(M, [cli('000501', 'NOMBRE A')], mapa(['501', 'NOMBRE DISTINTO', 10])), [true]);
    assert.deepStrictEqual(estado(M, [cli('501', 'NOMBRE A')], mapa(['000501', 'NOMBRE A', 10])), [true]);
    assert.deepStrictEqual(estado(M, [cli('501', 'NOMBRE A')], mapa(['000502', 'NOMBRE A', 10])), [false]);
  });

  prueba('compra NETA: las devoluciones restan y el mismo cliente con y sin ceros suma junto', () => {
    assert.deepStrictEqual(estado(M, [cli('501', 'A')], mapa(['501', 'A', 10], ['501', 'A', -10])), [false], 'devolvió todo');
    assert.deepStrictEqual(estado(M, [cli('501', 'A')], mapa(['501', 'A', 10], ['501', 'A', -4])), [true]);
    assert.deepStrictEqual(estado(M, [cli('501', 'A')], mapa(['000501', 'A', 10], ['501', 'A', -10])), [false], 'dos formas del mismo código se suman');
    assert.deepStrictEqual(estado(M, [cli('501', 'A')], mapa(['000501', 'A', 10], ['501', 'A', -4])), [true]);
  });

  prueba('venta sin código (S/N): solo activa a clientes de la cartera SIN código y del mismo nombre', () => {
    const m = mapa(['S/N', 'Bodega  la Esquina', 20]);
    assert.deepStrictEqual(estado(M, [cli('', 'BODEGA LA ESQUINA'), cli('000501', 'BODEGA LA ESQUINA'), cli('000502', 'OTRA')], m), [true, false, false]);
  });

  prueba('cartera sin código frente a venta con código: no se supone que sean el mismo cliente', () => {
    assert.deepStrictEqual(estado(M, [cli('', 'BODEGA A')], mapa(['000501', 'BODEGA A', 20])), [false]);
  });

  prueba('datos raros no tumban nada', () => {
    assert.deepStrictEqual(estado(M, [cli(undefined, undefined), null, cli('', '')], mapa(['S/N', '', 5], ['x', undefined, NaN])), [false, false, false]);
    assert.strictEqual(M.clavesClientesConCompra(undefined).size, 0);
    assert.deepStrictEqual(estado(M, [], {}), []);
  });

  // ---- BIT-016: Mi Cartera busca por nombre o código y los conteos no dependen del buscador
  const carteraDe = () => ([
    { idCliente: '000501', cliente: 'FARMACIA CENTRO', idVendedor: '60' },
    { idCliente: '000902', cliente: 'FARMACIA CENTRO', idVendedor: '60' },
    { idCliente: '777', cliente: 'BODEGA SIN CEROS', idVendedor: '060' },
    { idCliente: 'S/N', cliente: 'CLIENTE SIN CODIGO', idVendedor: '60' },
    { idCliente: '000111', cliente: 'AJENO', idVendedor: '99' }
  ]);
  const activosDe = (...ids) => M.clavesClientesConCompra(mapa(...ids.map(i => [i, 'X', 10])));
  const ids = (r) => r.list.map(c => c.idCliente);

  prueba('Mi Cartera: busca por código con y sin ceros, por parte del código y por nombre', () => {
    const cartera = carteraDe(); const act = activosDe('000501');
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '501', '')), ['000501']);
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '000501', '')), ['000501']);
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '0501', '')), ['000501']);
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '000777', '')), ['777'], 'el código guardado sin ceros se encuentra escribiéndolo con ceros');
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '777', '')), ['777']);
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, '90', '')), ['000902'], 'una parte del código');
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, 'farmacia', '')).sort(), ['000501', '000902'], 'por nombre sigue funcionando');
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, 'nadie', '')), []);
    assert.ok(!ids(M.clasificarCarteraVendedor(cartera, '60', act, '111', '')).includes('000111'), 'solo la cartera de ese vendedor');
  });

  prueba('Mi Cartera: los conteos y el estado de cada cliente NO cambian con lo que se escriba', () => {
    const cartera = carteraDe(); const act = activosDe('000501');
    const sin = M.clasificarCarteraVendedor(cartera, '60', act, '', '');
    assert.deepStrictEqual(sin.conteos, { total: 4, activos: 1, inactivos: 3 });
    ['501', 'farmacia', 'zzzz', '902', '0000'].forEach(texto => {
      const r = M.clasificarCarteraVendedor(cartera, '60', act, texto, '');
      assert.deepStrictEqual(r.conteos, sin.conteos, 'conteos con "' + texto + '"');
    });
    const r902 = M.clasificarCarteraVendedor(cartera, '60', act, '902', '');
    assert.strictEqual(r902.list[0].activo, false);
    assert.strictEqual(M.clasificarCarteraVendedor(cartera, '60', act, '501', '').list[0].activo, true);
    // el filtro de estado sí recorta la lista, no los conteos
    const soloAct = M.clasificarCarteraVendedor(cartera, '60', act, 'farmacia', 'activos');
    assert.deepStrictEqual(ids(soloAct), ['000501']);
    assert.deepStrictEqual(soloAct.conteos, sin.conteos);
    assert.deepStrictEqual(ids(M.clasificarCarteraVendedor(cartera, '60', act, 'farmacia', 'inactivos')), ['000902']);
  });

  prueba('clientes activos del mes: solo ese vendedor y ese mes, y no dependen de ningún buscador', () => {
    const v = (idVendedor, idCliente, monto, extra = {}) => ({ idVendedor, vendedor: 'X', idCliente, cliente: 'C' + idCliente, monto, source: 'currMonth', ...extra });
    const ventas = [v('60', '000501', 10), v('60', '000902', 10), v('060', '000902', -10), v('99', '000111', 50), v('60', '000777', 5, { source: 'prevMonth' }),
      v('61', '000888', 9, { source: undefined, fecha: '2026-12-02' }), v('60', '000999', 7, { source: undefined, fecha: '2026-12-03' })];
    const a = M.clavesActivosDelMes(ventas, '60', '60', '2026-12');
    const sn = (id) => M.clienteCarteraActivo({ idCliente: id, cliente: 'C' + id }, a);
    assert.strictEqual(sn('000501'), true);
    assert.strictEqual(sn('501'), true, 'con o sin ceros');
    assert.strictEqual(sn('000902'), false, 'devolvió todo');
    assert.strictEqual(sn('000111'), false, 'otro vendedor');
    assert.strictEqual(sn('000777'), false, 'otro mes');
    assert.strictEqual(sn('000999'), true, 'sin fuente, fecha del mes');
    assert.strictEqual(sn('000888'), false, 'sin fuente, otro vendedor');
    assert.strictEqual(M.clavesActivosDelMes(undefined, '60', '60', '2026-12').size, 0);
  });


  prueba('cartera de administración y gerencia: el buscador acepta nombre o código con y sin ceros, y sin texto muestra todo', () => {
    const lista = [{ idCliente: '000501', cliente: 'FARMACIA CENTRO' }, { idCliente: '777', cliente: 'BODEGA' }, { idCliente: 'S/N', cliente: 'SIN CODIGO' }, { cliente: 'SIN CAMPO' }];
    const f = (texto) => M.filtrarCarteraPorTexto(lista, texto).map(c => c.cliente);
    assert.deepStrictEqual(f('501'), ['FARMACIA CENTRO']);
    assert.deepStrictEqual(f('000501'), ['FARMACIA CENTRO']);
    assert.deepStrictEqual(f('0501'), ['FARMACIA CENTRO']);
    assert.deepStrictEqual(f('000777'), ['BODEGA'], 'código guardado sin ceros, buscado con ceros');
    assert.deepStrictEqual(f('777'), ['BODEGA']);
    assert.deepStrictEqual(f('bodega'), ['BODEGA']);
    assert.deepStrictEqual(f('nadie'), []);
    assert.strictEqual(f('').length, 4);
    assert.strictEqual(f(undefined).length, 4);
    assert.deepStrictEqual(M.filtrarCarteraPorTexto(undefined, 'x'), []);
  });

  prueba('el código se muestra junto al nombre; nada si no hay o es S/N', () => {
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: '000501' }), '000501');
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: ' 777 ' }), '777');
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: 'S/N' }), '');
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: 's/n' }), '');
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: '' }), '');
    assert.strictEqual(M.codigoClienteParaMostrar({ idCliente: null }), '');
    assert.strictEqual(M.codigoClienteParaMostrar({}), '');
    assert.strictEqual(M.codigoClienteParaMostrar(null), '');
  });
  return fallas;
};

const fallas = bateria(TEXTO);
console.log(fallas.length === 0 ? '  ok    11 pruebas de la cartera activa' : fallas.map(f => '  FALLA ' + f).join('\n'));

const estatico = () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const f = [];
  const chequear = (n, c) => { console.log((c ? '  ok    ' : '  FALLA ') + n); if (!c) f.push(n); };
  chequear('Mi Cartera: el buscador dice "por nombre o código" y la tarjeta muestra el código',
    html.includes('placeholder="Buscar cliente por nombre o código..."') && html.includes("{codigoClienteParaMostrar(c) && <span className=\"text-blue-600\">[{codigoClienteParaMostrar(c)}] </span>}{c.cliente}"));
  chequear('Mi Cartera: la lista sale de clasificarCarteraVendedor y los activos de clavesActivosDelMes (sin filtros de pantalla)',
    html.includes('const clavesActivosCartera = useMemo(() => clavesActivosDelMes(sales, normUserId, userId, currentMonthStr), [sales, normUserId, userId, currentMonthStr]);') &&
    html.includes('() => clasificarCarteraVendedor(cartera, userId, clavesActivosCartera, searchCliente, filtroEstadoCliente)') && !html.includes('clavesClientesActivos'));
  chequear('cartera de administración: el buscador usa filtrarCarteraPorTexto (nombre o código) y su placeholder lo dice',
    html.includes('filteredCartera = filtrarCarteraPorTexto(filteredCartera, searchCliente);') && html.includes('placeholder="Buscar cliente por nombre o código..."') &&
    !html.includes('c.idCliente.toLowerCase().includes(searchLower)'));
  return f;
};
const fallasEst = estatico();

const cambiar = (de, a) => () => { if (!TEXTO.includes(de)) throw new Error('no encontré: ' + de.slice(0, 70)); return TEXTO.replace(de, a); };
const mutantes = [
  ['se cruza por nombre otra vez', cambiar("if (cod && cod !== 'SN') return 'i:' + cod;", "if (false) return 'i:' + cod;")],
  ['el código no se normaliza', cambiar('const cod = normalizeId(id);', 'const cod = String(id === undefined || id === null ? "" : id);')],
  ['las devoluciones no restan', cambiar('(Number(c && c.monto) || 0)', '(Math.abs(Number(c && c.monto) || 0))')],
  ['cada forma del código por separado', cambiar('const clave = claveActivacionCliente(id, c && c.nombre);', "const clave = id + '|' + (c && c.nombre);")],
  ['"S/N" cuenta como un código', cambiar("if (cod && cod !== 'SN') return 'i:' + cod;", "if (cod) return 'i:' + cod;")],
  ['activo con compra en cero', cambiar('if (m > 0) activos.add(clave);', 'if (m >= 0) activos.add(clave);')],
  ['el buscador solo mira el nombre', cambiar('todos.filter(c => clienteCoincide(c, texto))', "todos.filter(c => String(c.cliente || '').toLowerCase().includes(String(texto).toLowerCase()))")],
  ['los conteos dependen del buscador', cambiar('const conteos = { total: todos.length, activos: todos.filter(c => c.activo).length, inactivos: todos.filter(c => !c.activo).length };', 'const conteos = { total: visibles.length, activos: visibles.filter(c => c.activo).length, inactivos: visibles.filter(c => !c.activo).length };')],
  ['el filtro de estado se ignora', cambiar("if (filtroEstado === 'activos') list = list.filter(c => c.activo);", 'if (false) list = list.filter(c => c.activo);')],
  ['la cartera de otro vendedor aparece', cambiar('filtrarCarteraPorVendedor(cartera, userId).map', '(cartera || []).map')],
  ['los activos del mes incluyen otros vendedores', cambiar('(sId === normUserId || matchName) &&', 'true &&')],
  ['los activos del mes incluyen otros meses', cambiar("(s.source === 'currMonth' || (!s.source && s.fecha && String(s.fecha).startsWith(currentMonthStr)))", 'true')],
  ['se muestra S/N como código', cambiar("(!cod || normalizeId(cod).toUpperCase() === 'SN') ? '' : cod", "(!cod) ? '' : cod")],
  ['el código mostrado se normaliza (pierde los ceros)', cambiar("normalizeId(cod).toUpperCase() === 'SN') ? '' : cod;", "normalizeId(cod).toUpperCase() === 'SN') ? '' : normalizeId(cod);")],
  ['el buscador de administración solo mira el nombre', cambiar('(lista || []).filter(c => clienteCoincide(c, texto))', "(lista || []).filter(c => String(c.cliente || '').toLowerCase().includes(String(texto).toLowerCase()))")],
  ['el buscador de administración ignora el texto', cambiar('(texto ? (lista || []).filter', '(false ? (lista || []).filter')],
  ['el cliente sin clave cuenta como activo', cambiar('return !!clave && activos.has(clave);', 'return !clave || activos.has(clave);')]
];
let detectados = 0, noAplicables = 0;
for (const [nombre, hacer] of mutantes) {
  let codigo;
  try { codigo = hacer(); } catch (e) { noAplicables++; console.log(`  FALLA mutante "${nombre}" NO SE PUDO APLICAR: ${e.message}`); continue; }
  let f;
  try { f = bateria(codigo); } catch (e) { f = ['la batería falló: ' + e.message]; }
  const ok = f.length > 0;
  if (ok) detectados++;
  console.log(`  ${ok ? 'ok   ' : 'FALLA'} mutante "${nombre}" ${ok ? 'detectado' : 'NO detectado'}`);
}
const total = fallas.length + fallasEst.length + (mutantes.length - detectados);
console.log(`\n${total === 0 ? 'Todo bien' : 'HAY FALLAS'}: ${fallas.length} fallas, ${detectados}/${mutantes.length} mutantes detectados`);
try { fs.unlinkSync(SALIDA); } catch (e) {}
process.exit(total === 0 ? 0 : 1);
