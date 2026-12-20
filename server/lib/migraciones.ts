import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { prisma } from "../db";

// El programa solo copia la plantilla de base de datos la primerísima vez
// que se abre (ver electron/main.js). Si alguien actualiza a una versión
// más nueva del programa que agregó tablas nuevas (ej. Configuración de IA,
// Balanza), esas tablas nunca se crean en su base de datos existente — y
// cualquier consulta a esa tabla se queda esperando una respuesta que
// nunca llega. Esta función revisa qué migraciones ya están aplicadas
// (tabla _prisma_migrations, que Prisma ya mantiene) y aplica las que
// falten, sin tocar los datos existentes.
function limpiarComentarios(sql: string): string {
  return sql
    .split("\n")
    .filter((linea) => !linea.trim().startsWith("--"))
    .join("\n")
    .trim();
}

// Carpeta donde vive datos.db — mismo criterio que usa server/lib/respaldos.ts
// para encontrar la base de datos real a partir de DATABASE_URL.
function carpetaBaseDeDatos(): string {
  const url = process.env.DATABASE_URL ?? "";
  const ruta = url.startsWith("file:") ? url.slice("file:".length) : "";
  return ruta ? path.dirname(path.resolve(ruta)) : ".";
}

// Registro de cada arranque (no solo errores) — qué carpeta de migraciones
// se usó, qué había en ella, qué ya estaba aplicado y qué se intentó. Vive
// al lado de datos.db. Pensado para poder diagnosticar una instalación real
// a distancia (que alguien mande este archivo) sin depender de que las
// herramientas de desarrollador estén abiertas justo en el momento en que
// pasó algo.
function registrarArranque(lineas: string[]): void {
  try {
    const ruta = path.join(carpetaBaseDeDatos(), "arranque.log");
    const encabezado = `\n===== ${new Date().toISOString()} =====\n`;
    fs.appendFileSync(ruta, encabezado + lineas.join("\n") + "\n");
  } catch {
    // si ni siquiera se puede escribir el log, seguir igual — no bloquear
    // el arranque del programa por esto.
  }
}

// Si una migración falla a mitad de camino, esto queda escrito al lado de
// datos.db — así hay algo que revisar sin depender de que alguien tenga
// abiertas las herramientas de desarrollador en el momento exacto en que
// pasó (que solo están disponibles con la ventana abierta, no después).
function registrarErrorMigracion(nombre: string, error: Error): void {
  try {
    const ruta = path.join(carpetaBaseDeDatos(), "error-migraciones.log");
    const linea = `[${new Date().toISOString()}] Falló la migración "${nombre}": ${error.message}\n${error.stack ?? ""}\n\n`;
    fs.appendFileSync(ruta, linea);
  } catch {
    // Si ni siquiera se puede escribir el log, no hay mucho más que hacer acá
    // — el error original ya se relanza de todas formas.
  }
}

export async function aplicarMigracionesPendientes(carpetaMigraciones: string): Promise<void> {
  const registro: string[] = [];
  registro.push(`Carpeta de migraciones: ${carpetaMigraciones}`);
  const carpetaExiste = fs.existsSync(carpetaMigraciones);
  registro.push(`¿Existe esa carpeta?: ${carpetaExiste}`);

  if (!carpetaExiste) {
    registrarArranque(registro);
    return;
  }

  const aplicadas = await prisma.$queryRawUnsafe<{ migration_name: string }[]>(
    `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL`
  );
  const nombresAplicados = new Set(aplicadas.map((m) => m.migration_name));
  registro.push(`Migraciones ya registradas como aplicadas (${nombresAplicados.size}): ${[...nombresAplicados].join(", ")}`);

  const carpetas = fs
    .readdirSync(carpetaMigraciones, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory())
    .map((entrada) => entrada.name)
    .sort();
  registro.push(`Carpetas de migración encontradas (${carpetas.length}): ${carpetas.join(", ")}`);

  const pendientes = carpetas.filter((nombre) => !nombresAplicados.has(nombre));
  registro.push(`Pendientes por aplicar (${pendientes.length}): ${pendientes.join(", ") || "(ninguna)"}`);

  try {
    for (const nombre of carpetas) {
      if (nombresAplicados.has(nombre)) continue;

      const rutaSql = path.join(carpetaMigraciones, nombre, "migration.sql");
      if (!fs.existsSync(rutaSql)) {
        registro.push(`"${nombre}": se salta, no tiene migration.sql`);
        continue;
      }
      const contenido = fs.readFileSync(rutaSql, "utf-8");

      const sentencias = contenido
        .split(";")
        .map(limpiarComentarios)
        .filter((s) => s.length > 0);

      // Todo en una sola transacción interactiva (no llamadas sueltas a
      // prisma.$executeRawUnsafe): eso garantiza que las sentencias de una
      // misma migración corran sobre la MISMA conexión — importante para
      // las migraciones que hacen "RedefineTables" (recrear una tabla para
      // agregar/quitar columnas, que es como SQLite obliga a hacerlo), que
      // empiezan con PRAGMA foreign_keys=OFF y dependen de que siga activo
      // hasta el PRAGMA foreign_keys=ON del final. Si algo falla a mitad de
      // camino, se revierte todo (nunca queda una tabla a medio reconstruir)
      // y la migración no se marca como aplicada, así se reintenta sola en
      // el próximo arranque.
      try {
        await prisma.$transaction(
          async (tx) => {
            for (const sentencia of sentencias) {
              await tx.$executeRawUnsafe(sentencia);
            }
            const checksum = crypto.createHash("sha256").update(contenido).digest("hex");
            await tx.$executeRawUnsafe(
              `INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES (?, ?, ?, datetime('now'), datetime('now'), 1)`,
              crypto.randomUUID(),
              checksum,
              nombre
            );
          },
          { timeout: 60000 }
        );
      } catch (e) {
        registro.push(`"${nombre}": FALLÓ — ${(e as Error).message}`);
        registrarErrorMigracion(nombre, e as Error);
        throw new Error(`No se pudo aplicar la migración "${nombre}": ${(e as Error).message}`);
      }

      registro.push(`"${nombre}": aplicada OK`);
      console.log(`Migración aplicada: ${nombre}`);
    }
  } finally {
    registrarArranque(registro);
  }
}

// En una instalación real aparecieron, en más de una columna de Producto,
// filas con el NOMBRE de la columna guardado como si fuera el dato
// (costoReferencia = "costoReferencia", después aplicaIvaCarne =
// "aplicaIvaCarne") — no fue una sola columna suelta, es un patrón que se
// repitió en columnas distintas, así que probablemente viene de un script
// de reparación manual anterior que armó mal un UPDATE dinámico (algo como
// poner el nombre de la columna también como el valor, en vez del dato
// real). Como no hay garantía de que ese script haya tocado solo Producto,
// esto recorre TODAS las tablas de la base (vía sqlite_master +
// pragma_table_info, nunca una lista a mano) y limpia, en cada una,
// cualquier columna de tipo INTEGER/REAL/BOOLEAN que tenga guardado un
// valor de tipo texto — eso es imposible que pase con un dato real en esas
// columnas, y Prisma no puede convertirlo al leerlo. Una sola fila así tira
// abajo CUALQUIER pantalla que toque esa tabla (no solo la que usa esa
// columna puntual), así que conviene barrer todo de una.
//
// OJO: no alcanza con "cualquier columna que no sea TEXT" — DATETIME
// también usa almacenamiento de texto en SQLite (así guarda Prisma una
// fecha real, ej. "2026-08-28 18:02:27"), así que se deja afuera a
// propósito: tratarla igual habría borrado fechas reales (creadoEn,
// actualizadoEn, etc.), no corruptas.
//
// Las columnas NOT NULL (ej. aplicaIvaCarne, activo) no pueden limpiarse a
// NULL — se reponen a su propio valor por defecto (el mismo que tomaría
// una fila nueva) en vez de eso. Si una columna es NOT NULL y ni siquiera
// tiene un valor por defecto declarado, se deja sin tocar (no hay ningún
// valor seguro para poner) y queda un aviso en la consola. Cada columna se
// repara en su propio try/catch: si una fallara por algo imprevisto, no
// debe impedir que el servidor termine de arrancar ni que se reparen las
// demás. Segura de repetir: una fila con un valor legítimo no se toca.
export async function repararColumnasCorruptas(): Promise<void> {
  const tablas = await prisma.$queryRawUnsafe<{ name: string }[]>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations'`
  );

  for (const tabla of tablas) {
    // pragma_table_info, igual que un COUNT(*) crudo, le devuelve a Prisma
    // las columnas enteras (acá "notnull") como BigInt, no como number —
    // hay que convertirlas antes de comparar, si no cualquier "=== 1" da
    // siempre false (1n !== 1 en JS) y el chequeo de NOT NULL queda inútil.
    const columnasCrudas = await prisma.$queryRawUnsafe<
      { name: string; type: string; notnull: bigint; dflt_value: string | null }[]
    >(`SELECT name, type, "notnull", dflt_value FROM pragma_table_info('${tabla.name}')`);
    const columnas = columnasCrudas.map((c) => ({ ...c, notnull: Number(c.notnull) }));

    for (const columna of columnas) {
      const esColumnaNumericaOBooleana = /^(INTEGER|REAL|BOOLEAN)$/i.test(columna.type);
      if (!esColumnaNumericaOBooleana) continue;

      const esNotNullSinDefault = columna.notnull === 1 && columna.dflt_value == null;
      if (esNotNullSinDefault) {
        const filasAfectadas = await prisma.$queryRawUnsafe<{ c: bigint }[]>(
          `SELECT COUNT(*) as c FROM "${tabla.name}" WHERE typeof("${columna.name}") = 'text'`
        );
        if (Number(filasAfectadas[0]?.c ?? 0) > 0) {
          console.error(
            `${tabla.name}.${columna.name}: hay valores corruptos (texto) pero es NOT NULL sin default — necesita revisión manual, no se tocó.`
          );
        }
        continue;
      }

      const valorDeReemplazo = columna.notnull === 1 ? columna.dflt_value : "NULL";
      try {
        const filas = await prisma.$executeRawUnsafe(
          `UPDATE "${tabla.name}" SET "${columna.name}" = ${valorDeReemplazo} WHERE typeof("${columna.name}") = 'text'`
        );
        if (filas > 0) {
          console.log(
            `${tabla.name}.${columna.name}: se limpiaron ${filas} valor(es) corrupto(s) (texto guardado en vez de ${columna.type}).`
          );
        }
      } catch (e) {
        console.error(`No se pudo reparar ${tabla.name}.${columna.name}:`, (e as Error).message);
      }
    }
  }
}

// Separa por comas de "nivel superior" (fuera de cualquier paréntesis) —
// necesario para no partir una columna en medio de algo como
// FOREIGN KEY ("categoriaId") REFERENCES "Categoria" ("id").
function dividirPorComaNivelSuperior(texto: string): string[] {
  const partes: string[] = [];
  let profundidad = 0;
  let actual = "";
  for (const caracter of texto) {
    if (caracter === "(") profundidad++;
    if (caracter === ")") profundidad--;
    if (caracter === "," && profundidad === 0) {
      partes.push(actual);
      actual = "";
    } else {
      actual += caracter;
    }
  }
  if (actual.trim().length > 0) partes.push(actual);
  return partes;
}

// A partir del texto completo de un CREATE TABLE (real o "new_X" de un
// RedefineTables), saca el nombre y la definición completa de cada columna
// — ignorando las líneas que son CONSTRAINT/PRIMARY KEY/FOREIGN KEY (esas
// no son columnas).
function extraerColumnasDeCreateTable(sentencia: string): Record<string, string> {
  const inicio = sentencia.indexOf("(");
  const fin = sentencia.lastIndexOf(")");
  if (inicio === -1 || fin === -1 || fin <= inicio) return {};
  const cuerpo = sentencia.slice(inicio + 1, fin);

  const columnas: Record<string, string> = {};
  for (const parteCruda of dividirPorComaNivelSuperior(cuerpo)) {
    const parte = parteCruda.trim();
    if (!parte) continue;
    const mayus = parte.toUpperCase();
    if (mayus.startsWith("CONSTRAINT") || mayus.startsWith("PRIMARY KEY") || mayus.startsWith("FOREIGN KEY")) {
      continue;
    }
    const m = parte.match(/^"([^"]+)"\s+([\s\S]+)$/);
    if (m) columnas[m[1]] = m[2].trim();
  }
  return columnas;
}

// Caso real encontrado en producción (20-dic-2026): un instalador armado
// ANTES de fusionar con la versión real del sistema (ver CLAUDE.md, "Fusión
// con la versión real del sistema") se instaló por error sobre una base de
// datos que ya venía actualizada por una versión más nueva. Ese instalador
// viejo trae su propia última migración (agregar un campo a Producto para
// "Packs", función ya descartada), que hace un "RedefineTables" de
// Producto usando el esquema VIEJO — sin columnas que la versión real ya
// le había agregado (businessUnitId, esCombo, creadoRapido, etc.). Al
// copiar los datos de la tabla vieja a la nueva dentro de esa migración,
// esas columnas no se copiaron — quedaron borradas del esquema físico de
// verdad, aunque _prisma_migrations siga diciendo que las migraciones que
// las habían agregado (que sí corrieron antes, de verdad) están aplicadas.
//
// Por eso esta función NO confía en _prisma_migrations: lee directamente
// el SQL real de CADA migración de la carpeta (todas, no solo las que
// figuran pendientes) y arma, por tabla, qué columnas/tablas/índices
// debería tener el esquema al final. Después compara contra lo que existe
// AHORA MISMO en la base de datos real (pragma_table_info/sqlite_master) y
// agrega únicamente lo que falta — nunca con DROP TABLE, nunca con RENAME,
// nunca reconstruyendo una tabla ni copiando datos: solo
// "CREATE TABLE IF NOT EXISTS", "ALTER TABLE ADD COLUMN" (columna por
// columna, verificada antes de agregarla) y "CREATE INDEX IF NOT EXISTS".
// Mismo espíritu que repararColumnasCorruptas: reparar hacia adelante sin
// arriesgar los datos que ya están ahí.
export async function repararColumnasFaltantes(carpetaMigraciones: string): Promise<void> {
  if (!fs.existsSync(carpetaMigraciones)) return;

  const carpetas = fs
    .readdirSync(carpetaMigraciones, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  const columnasDeseadas: Record<string, Record<string, string>> = {};
  const tablasNuevas: Record<string, string> = {};
  const semillas: Record<string, string[]> = {};
  const indices: string[] = [];

  for (const nombre of carpetas) {
    const rutaSql = path.join(carpetaMigraciones, nombre, "migration.sql");
    if (!fs.existsSync(rutaSql)) continue;
    const contenido = fs.readFileSync(rutaSql, "utf-8");
    const sentencias = contenido
      .split(";")
      .map(limpiarComentarios)
      .filter((s) => s.length > 0);

    for (const sentencia of sentencias) {
      const createTablaRedefinida = sentencia.match(/^CREATE TABLE\s+"new_(\w+)"\s*\(/i);
      if (createTablaRedefinida) {
        const tabla = createTablaRedefinida[1];
        // Un "new_X" de RedefineTables es la lista COMPLETA y definitiva de
        // columnas de la tabla hasta este punto de la historia — reemplaza
        // lo acumulado antes (no se suma), porque si una migración posterior
        // no incluye una columna acá es porque esa columna se eliminó a
        // propósito (el equivalente a un DROP COLUMN en SQLite). Sumarla en
        // vez de reemplazarla resucitaría columnas borradas a propósito
        // (encontrado real: "Producto.agotadoWeb", agregada por una
        // migración y eliminada por la siguiente al cambiar a
        // "disponibilidadWeb").
        columnasDeseadas[tabla] = extraerColumnasDeCreateTable(sentencia);
        continue;
      }

      const createNuevaTabla = sentencia.match(/^CREATE TABLE\s+"(\w+)"\s*\(/i);
      if (createNuevaTabla) {
        const tabla = createNuevaTabla[1];
        tablasNuevas[tabla] = sentencia.replace(/^CREATE TABLE/i, "CREATE TABLE IF NOT EXISTS");
        columnasDeseadas[tabla] = extraerColumnasDeCreateTable(sentencia);
        continue;
      }

      const alterAddColumn = sentencia.match(/^ALTER TABLE\s+"(\w+)"\s+ADD COLUMN\s+([\s\S]+)$/i);
      if (alterAddColumn && !alterAddColumn[1].startsWith("new_")) {
        const tabla = alterAddColumn[1];
        const m = alterAddColumn[2].trim().match(/^"([^"]+)"\s+([\s\S]+)$/);
        if (m) {
          columnasDeseadas[tabla] = columnasDeseadas[tabla] ?? {};
          columnasDeseadas[tabla][m[1]] = m[2].trim();
        }
        continue;
      }

      const insertLiteral = sentencia.match(/^INSERT INTO\s+"(\w+)"\s*\(/i);
      if (insertLiteral && !insertLiteral[1].startsWith("new_") && !/\bSELECT\b/i.test(sentencia)) {
        const tabla = insertLiteral[1];
        semillas[tabla] = semillas[tabla] ?? [];
        semillas[tabla].push(sentencia);
        continue;
      }

      const createIndice = sentencia.match(/^CREATE\s+(UNIQUE\s+)?INDEX\s+"([^"]+)"\s+ON\s+"(\w+)"/i);
      if (createIndice) {
        const convertida = sentencia
          .replace(/^CREATE UNIQUE INDEX/i, "CREATE UNIQUE INDEX IF NOT EXISTS")
          .replace(/^CREATE INDEX/i, "CREATE INDEX IF NOT EXISTS");
        indices.push(convertida);
        continue;
      }
      // Cualquier otra sentencia (DROP TABLE, RENAME TO, INSERT...SELECT,
      // PRAGMA) se ignora a propósito — nunca se ejecuta acá.
    }
  }

  const tablasReales = new Set(
    (
      await prisma.$queryRawUnsafe<{ name: string }[]>(
        `SELECT name FROM sqlite_master WHERE type = 'table'`
      )
    ).map((t) => t.name)
  );

  for (const [tabla, sentenciaCreate] of Object.entries(tablasNuevas)) {
    if (tablasReales.has(tabla)) continue;
    try {
      await prisma.$executeRawUnsafe(sentenciaCreate);
      tablasReales.add(tabla);
      console.log(`repararColumnasFaltantes: se creó la tabla "${tabla}" (faltaba por completo).`);
      for (const semilla of semillas[tabla] ?? []) {
        try {
          await prisma.$executeRawUnsafe(semilla);
        } catch (e) {
          console.error(
            `repararColumnasFaltantes: no se pudo insertar el dato inicial de "${tabla}":`,
            (e as Error).message
          );
        }
      }
    } catch (e) {
      console.error(`repararColumnasFaltantes: no se pudo crear la tabla "${tabla}":`, (e as Error).message);
    }
  }

  for (const [tabla, columnas] of Object.entries(columnasDeseadas)) {
    if (!tablasReales.has(tabla)) continue;
    let columnasReales: Set<string>;
    try {
      const filas = await prisma.$queryRawUnsafe<{ name: string }[]>(
        `SELECT name FROM pragma_table_info('${tabla}')`
      );
      columnasReales = new Set(filas.map((f) => f.name));
    } catch {
      continue;
    }
    for (const [columna, definicion] of Object.entries(columnas)) {
      if (columnasReales.has(columna)) continue;
      try {
        await prisma.$executeRawUnsafe(`ALTER TABLE "${tabla}" ADD COLUMN "${columna}" ${definicion}`);
        console.log(
          `repararColumnasFaltantes: se agregó la columna "${tabla}.${columna}" (faltaba en la base de datos real).`
        );
      } catch (e) {
        console.error(`repararColumnasFaltantes: no se pudo agregar "${tabla}.${columna}":`, (e as Error).message);
      }
    }
  }

  for (const sentenciaIndice of indices) {
    try {
      await prisma.$executeRawUnsafe(sentenciaIndice);
    } catch (e) {
      console.error("repararColumnasFaltantes: no se pudo crear un índice:", (e as Error).message);
    }
  }

  // Caso puntual ya confirmado: si recién se volvió a agregar
  // Producto.esCombo (porque el instalador viejo la había borrado sin
  // querer, ver más arriba), los productos que SÍ eran combos quedan con
  // el flag en false por defecto — pero sus componentes siguen intactos en
  // ComboComponente (esa tabla nunca se tocó). Se repone el flag solo para
  // esos productos específicos, sin inventar nada: se marca esCombo=true
  // donde ComboComponente diga que ese producto es el combo.
  if (tablasReales.has("Producto") && tablasReales.has("ComboComponente")) {
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "Producto" SET "esCombo" = true WHERE "id" IN (SELECT DISTINCT "comboProductoId" FROM "ComboComponente")`
      );
    } catch (e) {
      console.error("repararColumnasFaltantes: no se pudo reponer el flag esCombo:", (e as Error).message);
    }
  }
}

// Ventana de tiempo dentro de la cual se asume que un grupo de cajas se
// creó de una sola vez (mismo lote) — la entrada de un lote real crea sus
// cajas en un for-loop dentro de una transacción, así que quedan a pocos
// milisegundos una de otra, muy por debajo de este margen.
const VENTANA_MISMO_LOTE_MS = 5 * 60 * 1000;

// El campo CajaCamara.loteId se agregó después de que el módulo de cámara
// ya estaba en uso — esta función arma un LoteCamara para cada grupo de
// cajas que ya existían (agrupando por producto/familia/costo/usuario y
// cercanía en el tiempo de ingreso), sin tocar peso ni saldo de ninguna
// caja. Es seguro volver a llamarla: solo mira cajas con loteId todavía
// vacío, así que una vez que todas quedan agrupadas, no hace nada más en
// los arranques siguientes. Si la agrupación no calza perfecto en algún
// caso raro, el peor resultado posible es un lote de una sola caja —
// nunca se pierde ni se altera ningún dato real.
export async function reconstruirLotesCamaraFaltantes(): Promise<void> {
  const sinLote = await prisma.cajaCamara.findMany({
    where: { loteId: null },
    orderBy: { fechaIngreso: "asc" },
  });
  if (sinLote.length === 0) return;

  type Grupo = typeof sinLote;
  const grupos: Grupo[] = [];
  let actual: Grupo = [];
  for (const caja of sinLote) {
    const anterior = actual[actual.length - 1];
    const mismoGrupo =
      anterior &&
      anterior.productoId === caja.productoId &&
      anterior.familiaNombre === caja.familiaNombre &&
      anterior.procedencia === caja.procedencia &&
      anterior.costoNetoKg === caja.costoNetoKg &&
      anterior.creadoPorId === caja.creadoPorId &&
      caja.fechaIngreso.getTime() - anterior.fechaIngreso.getTime() <= VENTANA_MISMO_LOTE_MS;
    if (!mismoGrupo) {
      if (actual.length) grupos.push(actual);
      actual = [];
    }
    actual.push(caja);
  }
  if (actual.length) grupos.push(actual);

  await prisma.$transaction(async (tx) => {
    for (const grupo of grupos) {
      const primera = grupo[0];
      const pesoTotalKg = Math.round(grupo.reduce((s, c) => s + c.pesoInicialKg, 0) * 1000) / 1000;
      const lote = await tx.loteCamara.create({
        data: {
          productoId: primera.productoId,
          familiaNombre: primera.familiaNombre,
          procedencia: primera.procedencia,
          cantidadCajas: grupo.length,
          pesoTotalKg,
          costoNetoKg: primera.costoNetoKg,
          totalNeto: Math.round(pesoTotalKg * primera.costoNetoKg),
          fechaIngreso: primera.fechaIngreso,
          creadoPorId: primera.creadoPorId,
          reconstruido: true,
        },
      });
      await tx.cajaCamara.updateMany({
        where: { id: { in: grupo.map((c) => c.id) } },
        data: { loteId: lote.id },
      });
    }
  });

  console.log(
    `Cámara: se reconstruyeron ${grupos.length} lote(s) para ${sinLote.length} caja(s) que no tenían uno.`
  );
}
