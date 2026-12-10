---
name: dotnet-data
description: >
  Data access below an ORM: ADO.NET (DbConnection, DbCommand, DbDataReader,
  ExecuteReader/ExecuteScalar/ExecuteNonQuery, CommandBehavior), Dapper
  micro-ORM queries and multi-mapping, parameterized SQL, connection pooling,
  transactions and retries. Úsala para SQL crudo, Dapper, micro-ORMs,
  conexiones y pooling, transacciones ADO.NET y mapear filas a objetos.
metadata:
  tech:
    - data
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Data access (ADO.NET + Dapper)

## When to use

- Raw SQL over `DbConnection`, `DbCommand` and `DbDataReader`, or provider
  types such as `Microsoft.Data.SqlClient` and `Microsoft.Data.Sqlite`.
- Dapper (or another micro-ORM): `Query<T>`, `Execute`, multi-mapping,
  `QueryMultiple`, type handlers, dynamic parameters.
- Connection lifetime, pooling exhaustion, command timeouts, transaction
  boundaries and retry policy around a unit of work.
- Mapping rows to objects without a full ORM.

Not this skill: DbContext, LINQ to database and migrations belong to
`dotnet-efcore`; DI lifetimes and async/await mechanics belong to
`dotnet-core`; test project setup and Testcontainers belong to
`dotnet-testing`.

## Checklist

1. **Connection lifetime**: one short-lived connection per unit of work,
   opened late and disposed (pooling makes this cheap). Never share a
   connection across concurrent tasks.
2. **Parameters**: every value goes through `DbParameter` (or a Dapper
   anonymous object). Never concatenate user input into SQL or a connection
   string.
3. **Async**: use `OpenAsync`, `ExecuteReaderAsync`, `ReadAsync` and
   `QueryAsync` with a `CancellationToken`; never block on `.Result`/`.Wait()`.
4. **Reader**: dispose the reader before running another command on the same
   connection; `CommandBehavior.SequentialAccess` for large blobs.
5. **Transaction**: one explicit `DbTransaction` per unit of work, command
   `Transaction` assigned, kept short, committed once.
6. **Measure**: log SQL and timing before tuning; check the provider query plan.

## References

| File | Load when |
| --- | --- |
| [references/ado-net.md](references/ado-net.md) | DbConnection/DbCommand/DbDataReader, parameters, execute shapes, pooling basics |
| [references/dapper.md](references/dapper.md) | Dapper APIs, multi-mapping, QueryMultiple, type handlers, Dapper vs EF Core |
| [references/transactions-and-pooling.md](references/transactions-and-pooling.md) | DbTransaction, TransactionScope, Unit of Work, pool limits, retries, timeouts, testing |

## Golden rules

- Treat SQL text as code and values as data: parameters always, concatenation
  never.
- `Close`/`Dispose` every connection and reader; a connection that is not
  explicitly closed may never return to the pool.
- The transaction lives on the connection, not on the repository: share one
  connection and one transaction per unit of work.
- Retry transient failures with exponential backoff, and retry the whole
  transaction, not a single statement.
- If the work is mostly CRUD over an entity model, EF Core is the better
  default; reach for Dapper when you own the SQL.
