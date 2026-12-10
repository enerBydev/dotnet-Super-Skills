---
title: Dapper micro-ORM
skill: dotnet-data
tech:
  - dapper
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://github.com/DapperLib/Dapper
  - https://github.com/DapperLib/Dapper/tree/main/docs
  - https://github.com/DapperLib/Dapper/tree/main/Dapper
license: CC-BY-4.0
---

# Dapper

> Distilled from the official Dapper README, docs and public API with
> attribution (CC BY 4.0).

Dapper is a micro-ORM: a set of extension methods over ADO.NET connections that
maps rows to objects and objects to parameters. It is for people who like SQL
but dislike the ADO.NET boilerplate around it. It does not do change tracking,
migrations or LINQ translation.

```bash
dotnet add package Dapper
```

## Core API

All methods are extensions on `IDbConnection` (the async ones are in
`SqlMapper.Async`):

| Method | Returns | Use for |
| --- | --- | --- |
| `Execute(sql, args)` | Rows affected | INSERT/UPDATE/DELETE, DDL, stored procs |
| `Query<T>(sql, args)` | `IEnumerable<T>` | SELECT mapped to a type |
| `Query(sql, args)` | `IEnumerable<dynamic>` | Ad-hoc rows (`DapperRow`) |
| `QuerySingle<T>` / `QuerySingleOrDefault<T>` | One row | Exactly one row expected |
| `QueryFirst<T>` / `QueryFirstOrDefault<T>` | One row | First row expected |
| `ExecuteScalar<T>` | One value | `COUNT(*)`, identity value |
| `QueryMultiple(sql, args)` | `GridReader` | Several result grids in one round trip |

Async counterparts exist for all of them: `ExecuteAsync`, `QueryAsync<T>`,
`QuerySingleAsync<T>`, `QueryFirstAsync<T>`, `ExecuteScalarAsync<T>`,
`QueryMultipleAsync`, plus `QueryUnbufferedAsync<T>` for streaming.

```csharp
var orders = await connection.QueryAsync<Order>(
    "SELECT Id, Total, Status FROM Orders WHERE CustomerId = @customerId",
    new { customerId });
```

The same `Execute` overload also accepts an `IEnumerable` of parameter objects
and runs the command once per item - handy for batch loads:

```csharp
int inserted = connection.Execute(
    "INSERT INTO Tags(Name) VALUES(@Name)",
    new[] { new { Name = "a" }, new { Name = "b" } });
```

## Parameters

`args` can be:

- a POCO or anonymous object: property names map to parameter names;
- a `Dictionary<string, object>`;
- a `DynamicParameters` instance.

```csharp
var p = new DynamicParameters();
p.Add("@id", id, DbType.Int32);
p.Add("@newTotal", dbType: DbType.Decimal, direction: ParameterDirection.Output);

await connection.ExecuteAsync(
    "UpdateOrderTotal", p,
    commandType: CommandType.StoredProcedure);

decimal total = p.Get<decimal>("@newTotal");
```

- **Always parameterize.** Dapper builds `DbParameter`s from the object; it does
  not sanitize SQL that you concatenate yourself.
- Lists expand automatically: `WHERE Id IN @Ids` with `new { Ids = ids }`
  becomes one parameter per item.
- `DynamicParameters` is the tool for dynamic predicates and for output/return
  parameters: keep building the SQL predicate and the matching parameter
  together.
- Literal replacement (`{=Admin}`) is supported for bool/numeric values and can
  give better plans for fixed values, but the README says to use it sparingly
  and after testing. Never put live user input there.
- `DbString` with `IsAnsi`/`IsFixedLength`/`Length` matches varchar vs nvarchar
  parameters on SQL Server.
- Use the provider's parameter prefix in raw SQL (`@` for SQL Server, `$` for
  Microsoft.Data.Sqlite, `:` for Oracle...). Dapper matches the properties of
  your argument object to the placeholders; the placeholder syntax itself is
  the provider's.

## Multi-mapping

One row can be split into several objects. Pass the types and a map function;
`splitOn` names the column where the next object starts (default `Id`):

```csharp
const string sql = """
    SELECT p.Id, p.Title, u.Id, u.Name
    FROM Posts p JOIN Users u ON u.Id = p.OwnerId
    """;

var posts = await connection.QueryAsync<Post, User, Post>(
    sql,
    (post, user) => { post.Owner = user; return post; },
    splitOn: "Id");
```

The column list must be such that the split column appears once per object, in
order. Duplicate column names are the usual failure: alias them
(`u.Id AS OwnerId`) and use `splitOn: "OwnerId"`, or split on an unambiguous
column.

## QueryMultiple

For a batch of statements (count + page, parent + children), read grid by grid:

```csharp
using var multi = await connection.QueryMultipleAsync(sql, new { id });

var customer = await multi.ReadSingleAsync<Customer>();
var orders = (await multi.ReadAsync<Order>()).AsList();
var returns = (await multi.ReadAsync<Return>()).AsList();
```

The `GridReader` wraps one reader: read the grids in order and dispose it (it
disposes the underlying reader).

## Type handlers

When the database type and the CLR type do not map directly (a `DateOnly` in a
string column, a `Uri`, a strongly typed id), implement a handler:

```csharp
public sealed class UriHandler : SqlMapper.TypeHandler<Uri>
{
    public override void SetValue(IDbDataParameter parameter, Uri? value)
        => parameter.Value = value?.ToString() ?? (object)DBNull.Value;

    public override Uri? Parse(object value)
        => value is DBNull or null ? null : new Uri((string)value);
}

SqlMapper.AddTypeHandler(new UriHandler());
```

- `TypeHandler<T>` has two members: `SetValue(parameter, value)` for writes and
  `Parse(object value)` for reads.
- Register once at startup: `AddTypeHandler<T>(handler)` or
  `AddTypeHandler(Type, ITypeHandler)`.
- `StringTypeHandler<T>` is a shortcut when the storage format is a string.
- Handlers are global per process; a handler for a common type affects every
  query in the app.

## Commands, transactions, timeouts and cancellation

The optional arguments of every Dapper method (`transaction`, `commandTimeout`,
`commandType`) also exist as `CommandDefinition`, which additionally carries a
`CancellationToken`:

```csharp
var cmd = new CommandDefinition(
    sql, parameters, transaction,
    commandTimeout: 30,
    cancellationToken: ct);

var rows = await connection.QueryAsync<Order>(cmd);
```

- Pass the same `IDbTransaction` to every call in a unit of work.
- Dapper can open a closed connection for the duration of a call and closes it
  afterward; pass an open connection when several calls share a transaction.
- Set `commandTimeout` for long queries; the default comes from the provider.

## Buffered vs unbuffered

- Buffered is the default: the whole reader is materialized, which minimizes
  lock time and network round trips but holds all rows in memory.
- `buffered: false` (or `QueryUnbufferedAsync<T>`) streams objects as you
  enumerate; use it for huge result sets and enumerate promptly so the reader
  and connection are released.
- `AsList()` materializes an unbuffered sequence into a list.

## Dapper vs EF Core

| Choose Dapper when... | Choose EF Core when... |
| --- | --- |
| You own the SQL and want the exact query | You model entities and relationships |
| You need a hand-tuned report or bulk operation | You need LINQ composition and change tracking |
| You want minimal magic and a small dependency | You need migrations and schema management |
| You map to DTOs/projections | You want provider abstraction and tracking |

Dapper's README is explicit that it targets the common 95% and does not try to
solve every ORM problem; it has no migrations, no tracker and no LINQ. For
DbContext, migrations and query translation load `dotnet-efcore`. Dapper and EF
Core coexist happily: EF Core for writes and aggregates, Dapper for read
models, reports and hot paths on the same connection.

## Pitfalls

- Dapper caches query metadata per SQL statement. Generating SQL strings
  dynamically without parameters can grow the cache and cause memory issues;
  `SqlMapper.PurgeQueryCache()` exists for diagnostics, not as a fix. Fix the
  query generation.
- Concatenated SQL is still injection: Dapper parameterizes *values*, not text.
- Unbuffered queries hold an open reader; nested queries on the same
  connection fail until it is consumed.
- Multi-mapping relies on the column order and `splitOn`; verify the SQL with a
  test against a real provider.
- Dapper works across ADO.NET providers, but parameter prefixes, types and
  schema behavior are the provider's.

## Sources

- GitHub: [Dapper repository and README](https://github.com/DapperLib/Dapper)
- GitHub: [Dapper docs](https://github.com/DapperLib/Dapper/tree/main/docs)
- GitHub: [Dapper source and public API](https://github.com/DapperLib/Dapper/tree/main/Dapper)
