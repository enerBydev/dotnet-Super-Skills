---
name: dotnet-efcore
description: >
  Entity Framework Core: DbContext modeling, LINQ queries, migrations, change
  tracker, query performance, relational providers (SQL Server, PostgreSQL, SQLite)
  and testing strategies. Úsala para migraciones, consultas lentas, N+1,
  AsNoTracking, dotnet ef, relaciones entre entidades y errores del proveedor.
metadata:
  tech:
    - efcore
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# EF Core

## When to use

- Model/DbContext design, relationships, configurations.
- Migrations, schema changes and production application.
- Slow queries, N+1, tracking overhead, pagination, bulk operations.
- Provider-specific errors.

For DI lifetime wiring of `DbContext` load `dotnet-core`; for test projects
`dotnet-testing`.

## Checklist

1. Which provider and EF Core version? The provider package must match the
   EF major version.
2. Is the query read-only? `AsNoTracking()` + projection first.
3. Inspect the SQL (`ToQueryString()` or logging) before optimizing.
4. Never edit a migration that was already applied outside your machine: add
   a new one.
5. `DbContext` is scoped and not thread-safe: never reuse it in parallel tasks.

## References

| File | Load when |
| --- | --- |
| [references/migrations.md](references/migrations.md) | Creating/applying migrations, production deploys, team conflicts |
| [references/query-performance.md](references/query-performance.md) | Slow queries, N+1, tracking, split queries, bulk operations |
| [references/transactions-and-concurrency.md](references/transactions-and-concurrency.md) | Transactions, execution strategies, savepoints, isolation, concurrency tokens |

## Golden rules

- Production schema changes go through reviewed scripts or bundles, not
  `Database.Migrate()` at startup.
- Measure with real SQL before changing indexes or query shape.
- InMemory provider is not a relational database: don't test relational
  behavior with it.
