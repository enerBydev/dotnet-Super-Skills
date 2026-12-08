---
title: EF Core migrations
skill: dotnet-efcore
tech:
  - efcore
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/ef/core/managing-schemas/migrations/
  - https://learn.microsoft.com/ef/core/managing-schemas/migrations/applying
  - https://learn.microsoft.com/ef/core/cli/dotnet
license: CC-BY-4.0
---

# Migrations

## Setup

```bash
dotnet tool install --global dotnet-ef
dotnet tool update --global dotnet-ef   # keep it in sync with EF Core
```

The project (or the startup project) needs
`Microsoft.EntityFrameworkCore.Design` as a `PrivateAssets="all"` package
reference. The tool lives at https://www.nuget.org/packages/dotnet-ef.

## Daily commands

```bash
dotnet ef migrations add AddOrderIndex          # create a migration
dotnet ef migrations remove                    # only if NOT applied anywhere
dotnet ef database update                      # dev local database
dotnet ef migrations list                     # applied vs pending
dotnet ef dbcontext info                     # provider, server, database
dotnet ef dbcontext optimize                 # compiled model for faster startup
```

- `--project` is where the DbContext/migrations live, `--startup-project` is
  what builds the service provider (usually the web app).
- If the startup project cannot build the context (missing config at design
  time), implement `IDesignTimeDbContextFactory<TContext>`.
- Keep one migrations assembly per context.

## Production

Never call `Database.Migrate()` on startup in production: concurrent instances
race, the app may lack DDL permissions, and a failed migration leaves a half
deployed app. Instead generate a reviewed artifact:

```bash
# Idempotent SQL script (safe to run repeatedly)
dotnet ef migrations script --idempotent --output artifacts/migrate.sql

# Or a self-contained bundle
dotnet ef migrations bundle --self-contained -r linux-x64 -o artifacts/efbundle
./artifacts/efbundle --connection "Server=...;Database=...;"
```

Apply it in the CD pipeline before deploying the app, with a backup and a
rollback plan. `__EFMigrationsHistory` records what was applied.

## Team conflicts

- Never edit a migration that has been applied outside your machine (the model
  snapshot no longer matches reality).
- If two branches add migrations, regenerate yours on top of the merged model:
  remove yours, merge, re-add.
- Review generated migrations: renames are often detected as drop+create and
  lose data. Fix them by hand in the new migration when needed.

## Provider caveats

- SQL Server/PostgreSQL apply DDL transactionally in most cases; SQLite
  rebuilds tables and has limited `ALTER`, so data migrations need care.
- Always test migrations against a copy of a real database, not only a fresh one.

## Sources

- Microsoft Learn: [Migrations overview](https://learn.microsoft.com/ef/core/managing-schemas/migrations/)
- Microsoft Learn: [Applying migrations in production](https://learn.microsoft.com/ef/core/managing-schemas/migrations/applying)
- Microsoft Learn: [EF Core tools reference (.NET CLI)](https://learn.microsoft.com/ef/core/cli/dotnet)
