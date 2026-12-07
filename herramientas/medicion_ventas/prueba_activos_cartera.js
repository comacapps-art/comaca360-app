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
execFileSync(process.execPath, [path.join(__dirname, 'extraer.js'), '--extra', 'normalizeName,claveActivacionCliente,clavesClientesConCompra,clienteCarteraActivo', '--salida', SALIDA], { stdio: 'inherit' });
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
  return fallas;
};

const fallas = bateria(TEXTO);
console.log(fallas.length === 0 ? '  ok    6 pruebas de la cartera activa' : fallas.map(f => '  FALLA ' + f).join('\n'));

const cambiar = (de, a) => () => { if (!TEXTO.includes(de)) throw new Error('no encontré: ' + de.slice(0, 70)); return TEXTO.replace(de, a); };
const mutantes = [
  ['se cruza por nombre otra vez', cambiar("if (cod && cod !== 'SN') return 'i:' + cod;", "if (false) return 'i:' + cod;")],
  ['el código no se normaliza', cambiar('const cod = normalizeId(id);', 'const cod = String(id === undefined || id === null ? "" : id);')],
  ['las devoluciones no restan', cambiar('(Number(c && c.monto) || 0)', '(Math.abs(Number(c && c.monto) || 0))')],
  ['cada forma del código por separado', cambiar('const clave = claveActivacionCliente(id, c && c.nombre);', "const clave = id + '|' + (c && c.nombre);")],
  ['"S/N" cuenta como un código', cambiar("if (cod && cod !== 'SN') return 'i:' + cod;", "if (cod) return 'i:' + cod;")],
  ['activo con compra en cero', cambiar('if (m > 0) activos.add(clave);', 'if (m >= 0) activos.add(clave);')],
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
const total = fallas.length + (mutantes.length - detectados);
console.log(`\n${total === 0 ? 'Todo bien' : 'HAY FALLAS'}: ${fallas.length} fallas, ${detectados}/${mutantes.length} mutantes detectados`);
try { fs.unlinkSync(SALIDA); } catch (e) {}
process.exit(total === 0 ? 0 : 1);
