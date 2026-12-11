---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-data`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Acceso a datos (ADO.NET + Dapper)

## Cuándo usarla

- SQL crudo sobre `DbConnection`, `DbCommand` y `DbDataReader`, o tipos del proveedor
  como `Microsoft.Data.SqlClient` y `Microsoft.Data.Sqlite`.
- Dapper (u otro micro-ORM): `Query<T>`, `Execute`, multi-mapping,
  `QueryMultiple`, type handlers, parámetros dinámicos.
- Ciclo de vida de la conexión, agotamiento del pool, timeouts de comando,
  límites de transacción y política de reintentos alrededor de una unidad de
  trabajo.
- Mapear filas a objetos sin un ORM completo.

No es esta skill: DbContext, LINQ a base de datos y migraciones pertenecen a
`dotnet-efcore`; ciclos de vida de DI y mecánica de async/await pertenecen a
`dotnet-core`; la configuración del proyecto de test y Testcontainers pertenecen
a `dotnet-testing`.

## Checklist

1. **Ciclo de vida de la conexión**: una conexión de vida corta por unidad de
   trabajo, abierta tarde y liberada (el pooling lo hace barato). Nunca
   compartas una conexión entre tareas concurrentes.
2. **Parámetros**: todo valor pasa por `DbParameter` (o un objeto anónimo de
   Dapper). Nunca concatenes entrada de usuario en SQL ni en una cadena de
   conexión.
3. **Async**: usa `OpenAsync`, `ExecuteReaderAsync`, `ReadAsync` y `QueryAsync`
   con un `CancellationToken`; nunca bloquees con `.Result`/`.Wait()`.
4. **Reader**: libera el reader antes de ejecutar otro comando en la misma
   conexión; `CommandBehavior.SequentialAccess` para blobs grandes.
5. **Transacción**: un `DbTransaction` explícito por unidad de trabajo, `Transaction`
   asignada al comando, corta y con un único commit.
6. **Mide**: registra el SQL y los tiempos antes de optimizar; revisa el plan de
   consulta del proveedor.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/ado-net.md](references/ado-net.md) | DbConnection/DbCommand/DbDataReader, parámetros, formas de ejecución, nociones de pooling |
| [references/dapper.md](references/dapper.md) | APIs de Dapper, multi-mapping, QueryMultiple, type handlers, Dapper frente a EF Core |
| [references/transactions-and-pooling.md](references/transactions-and-pooling.md) | DbTransaction, TransactionScope, Unit of Work, límites del pool, reintentos, timeouts, testing |

## Reglas de oro

- Trata el texto SQL como código y los valores como datos: parámetros siempre,
  concatenación nunca.
- `Close`/`Dispose` en toda conexión y reader; una conexión que no se cierra
  explícitamente puede no volver nunca al pool.
- La transacción vive en la conexión, no en el repositorio: comparte una conexión
  y una transacción por unidad de trabajo.
- Reintenta fallos transitorios con backoff exponencial, y reintenta la
  transacción entera, no una sentencia suelta.
- Si el trabajo es sobre todo CRUD sobre un modelo de entidades, EF Core es el
  default más razonable; recurre a Dapper cuando el SQL es tuyo.
