---
title: ADO.NET fundamentals
skill: dotnet-data
tech:
  - ado-net
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/framework/data/adonet/ado-net-overview
  - https://learn.microsoft.com/dotnet/api/system.data.common.dbconnection
  - https://learn.microsoft.com/dotnet/api/system.data.common.dbcommand
  - https://learn.microsoft.com/dotnet/api/system.data.common.dbdatareader
  - https://learn.microsoft.com/dotnet/api/system.data.commandbehavior
  - https://learn.microsoft.com/dotnet/framework/data/adonet/configuring-parameters-and-parameter-data-types
  - https://learn.microsoft.com/dotnet/framework/data/adonet/connection-strings
  - https://learn.microsoft.com/dotnet/framework/data/adonet/connection-string-builders
  - https://learn.microsoft.com/dotnet/framework/data/adonet/commands-and-parameters
  - https://learn.microsoft.com/dotnet/framework/data/adonet/executing-a-command
  - https://learn.microsoft.com/dotnet/framework/data/adonet/retrieving-data-using-a-datareader
  - https://learn.microsoft.com/dotnet/framework/data/adonet/sql-server-connection-pooling
  - https://learn.microsoft.com/dotnet/framework/data/adonet/asynchronous-programming
  - https://learn.microsoft.com/dotnet/standard/data/sqlite/async
license: CC-BY-4.0
---

# ADO.NET fundamentals

> Distilled from the official documentation with attribution (CC BY 4.0).

ADO.NET is the provider model under every .NET data library: a connection, a
command and a reader. Dapper and EF Core are built on the same primitives, so
understanding them pays off everywhere.

## Provider model

`DbConnection`, `DbCommand`, `DbParameter`, `DbDataReader` and `DbTransaction`
live in `System.Data.Common` and are the provider-independent base types. A
provider supplies the concrete classes:

| Provider | Package/namespace | Typical use |
| --- | --- | --- |
| SQL Server | `Microsoft.Data.SqlClient` | SQL Server, Azure SQL |
| SQLite | `Microsoft.Data.Sqlite` | Embedded and tests |
| Others | Their own provider packages | PostgreSQL, MySQL, Oracle... |

Program against the base types when the code must be provider-agnostic, or
against the provider types when you need provider-specific features (bulk
copy, `SqlDbType`, table-valued parameters). On modern .NET, register a
factory with `DbProviderFactories.RegisterFactory` if you resolve providers by
name at runtime.

## Connections

```csharp
await using var connection = new SqliteConnection(connectionString);
await connection.OpenAsync(cancellationToken);
// ...
```

- `Open`/`OpenAsync` establishes the connection; `Close`/`Dispose` returns it
  to the pool. `DisposeAsync` exists on modern .NET (`IAsyncDisposable`).
- `ConnectionTimeout` is the time in seconds to wait while establishing a
  connection; `ConnectionString` carries the provider-specific settings.
- Open late, close early: with pooling enabled, open/close is cheap and keeps
  the pool healthy. Connections that are not explicitly closed might not be
  returned to the pool.
- A connection is not thread-safe. One connection = one logical operation.
- `ConnectionString` can be read after open; parse or rebuild it with the
  provider's connection string builder rather than string surgery.
- Keep credentials out of source: configuration, environment or a secret
  store, never a literal in the repository.

## Commands

```csharp
// Microsoft.Data.Sqlite: the placeholder prefix is provider syntax
await using var command = connection.CreateCommand();
command.CommandText = "UPDATE Orders SET Status = $status WHERE Id = $id";
command.CommandType = CommandType.Text;        // or StoredProcedure
command.Parameters.AddWithValue("$status", status);
command.Parameters.AddWithValue("$id", id);
int affected = await command.ExecuteNonQueryAsync(cancellationToken);
```

Properties that matter: `CommandText`, `CommandType`, `Parameters`,
`Transaction`, `CommandTimeout` (seconds before the command is terminated).

| Method | Returns | Use for |
| --- | --- | --- |
| `ExecuteNonQuery` | Rows affected | INSERT/UPDATE/DELETE, DDL, stored procs without rows |
| `ExecuteScalar` | First column of first row of first result set | `COUNT(*)`, `INSERT ... RETURNING Id`, existence checks |
| `ExecuteReader` | `DbDataReader` | SELECT result sets (one or many) |

`ExecuteScalar` ignores every other column, row and result set. `ExecuteNonQuery`
is not a query API: it does not return rows.

With `CommandType.StoredProcedure`, output parameters and return values are
**not available until the reader is closed** if you used `ExecuteReader`.

## Reading data

`DbDataReader` is a forward-only, unbuffered stream. That makes it the right
choice for large results, but it holds the connection exclusively until it is
closed:

```csharp
await using var reader = await command.ExecuteReaderAsync(cancellationToken);
while (await reader.ReadAsync(cancellationToken))
{
    int id = reader.GetInt32(reader.GetOrdinal("Id"));
    string? name = await reader.IsDBNullAsync(1, cancellationToken)
        ? null
        : reader.GetString(1);
    // ...
}
```

- `Read`/`ReadAsync` advance one row; `NextResult`/`NextResultAsync` advance to
  the next result set of a batch.
- Prefer typed accessors (`GetInt32`, `GetString`, `GetFieldValue<T>`) over
  the object indexer: they avoid boxing and extra conversions.
- Use `GetOrdinal("Column")` outside the loop, not on every row.
- Check `IsDBNull`/`IsDBNullAsync` before reading nullable columns.
- `HasRows` tells whether the result it is positioned on has any row.
- Dispose the reader before executing another command on the same connection;
  while it is open, the connection is in use by that reader.
- For very large binary/text values, `GetStream`/`GetTextReader` and
  `SequentialAccess` avoid materializing the whole row.

## CommandBehavior

`ExecuteReader` accepts a `CommandBehavior` flags value:

| Value | Effect |
| --- | --- |
| `Default` | No flags; same as `ExecuteReader()` |
| `SingleResult` | Expect one result set |
| `SingleRow` | Expect a single row; the provider may optimize |
| `SequentialAccess` | Stream columns in order for large binary values |
| `CloseConnection` | Close the connection when the reader is closed |
| `SchemaOnly` | Return column information without executing rows |
| `KeyInfo` | Return column and primary key information |

`SequentialAccess` requires reading columns in the order returned; once you
read past a column it cannot be read again. Without it, a huge binary value can
cause `OutOfMemoryException` and the connection is closed. `CloseConnection`
is a tidy way to tie the reader's lifetime to the connection's. Use
`CommandBehavior.SequentialAccess` together with `GetStream`/`GetBytes` for
large values.

## Parameters: never concatenate SQL

```csharp
// WRONG - injection and plan cache pollution
command.CommandText = $"SELECT * FROM Users WHERE Name = '{name}'";

// RIGHT - the value is data, never code (Microsoft.Data.Sqlite uses $)
command.CommandText = "SELECT * FROM Users WHERE Name = $name";
command.Parameters.AddWithValue("$name", name);
```

The official docs are explicit: unlike command text, parameter input is treated
as a literal value, not executable code, which guards against SQL injection.
Parameterized commands also let the server match the statement to a cached
query plan (`sp_executesql` on SQL Server).

Rules and provider differences:

- The placeholder syntax is provider-specific: named `@name` for
  `Microsoft.Data.SqlClient`, positional `?` for OLE DB and ODBC, `:name` for
  Oracle. Microsoft.Data.Sqlite examples use `$id`; the prefix is provider
  syntax, so follow the provider docs.
- Parameters must be added in the same order as `?` placeholders for
  positional providers.
- A database null is `DBNull.Value`, not `null` (`Nothing` in VB).
- The parameter type is inferred from the CLR value. A `string` becomes
  `NVarChar` and fails above 4000 characters; a `byte[]` becomes `VarBinary` and
  fails above 8000 bytes. Set the provider type and size explicitly for large
  values.
- Specify `DbType`/provider type when the inferred type is wrong (dates,
  decimals, GUIDs, enums stored as text).
- Output and return-value parameters need `ParameterDirection.Output` or
  `ReturnValue` and are read after execution (after closing a reader).

## Connection strings

A connection string is a semicolon-separated list of `keyword=value` pairs.
Keywords are case-insensitive; values may be case-sensitive. Values containing
semicolons or leading/trailing spaces must be quoted.

Never build a connection string by concatenating user input: "last one wins"
parsing lets an attacker append a key/value and override a legitimate value.
Use the strongly typed builder (`SqlConnectionStringBuilder`,
`SqliteConnectionStringBuilder`, or `DbConnectionStringBuilder`) which validates
keys and safely quotes injected values:

```csharp
var builder = new SqliteConnectionStringBuilder(baseConnectionString)
{
    Mode = SqliteOpenMode.ReadWriteCreate,
    Password = password,
};
string safe = builder.ConnectionString;
```

## Async

The Task-based APIs exist on connections, commands and readers:
`OpenAsync`, `ExecuteNonQueryAsync`, `ExecuteScalarAsync`, `ExecuteReaderAsync`,
`ReadAsync`, `NextResultAsync`, `GetFieldValueAsync`, `IsDBNullAsync`.

- Pass the `CancellationToken` all the way down.
- Do not touch the command/connection while the returned task is incomplete.
- The base `DbCommand`/`DbConnection` implementations fall back to the
  synchronous method and block a thread. A provider must override them for
  real async I/O.
- `Microsoft.Data.Sqlite` is the counterexample: SQLite has no asynchronous
  I/O, so its async ADO.NET methods execute synchronously. Avoid them there;
  use write-ahead logging for concurrency instead.
- Never mix sync and async with `.Result`/`.Wait()` on the same operation.

## Providers in practice

- `Microsoft.Data.SqlClient` is the SQL Server provider the ADO.NET docs
  recommend for new applications.
- `Microsoft.Data.Sqlite` is a lightweight ADO.NET provider for SQLite and
  the base of the EF Core SQLite provider; it can be used standalone or with
  micro-ORMs.
- Pooling is enabled by default in ADO.NET. See
  [transactions-and-pooling.md](transactions-and-pooling.md) for pool limits,
  fragmentation, retries and testing.

## Sources

- Microsoft Learn: [ADO.NET Overview](https://learn.microsoft.com/dotnet/framework/data/adonet/ado-net-overview)
- Microsoft Learn: [DbConnection](https://learn.microsoft.com/dotnet/api/system.data.common.dbconnection), [DbCommand](https://learn.microsoft.com/dotnet/api/system.data.common.dbcommand), [DbDataReader](https://learn.microsoft.com/dotnet/api/system.data.common.dbdatareader), [CommandBehavior](https://learn.microsoft.com/dotnet/api/system.data.commandbehavior)
- Microsoft Learn: [Configuring Parameters and Parameter Data Types](https://learn.microsoft.com/dotnet/framework/data/adonet/configuring-parameters-and-parameter-data-types)
- Microsoft Learn: [Connection Strings](https://learn.microsoft.com/dotnet/framework/data/adonet/connection-strings) and [Connection String Builders](https://learn.microsoft.com/dotnet/framework/data/adonet/connection-string-builders)
- Microsoft Learn: [Commands and Parameters](https://learn.microsoft.com/dotnet/framework/data/adonet/commands-and-parameters), [Executing a Command](https://learn.microsoft.com/dotnet/framework/data/adonet/executing-a-command), [Retrieving Data Using a DataReader](https://learn.microsoft.com/dotnet/framework/data/adonet/retrieving-data-using-a-datareader)
- Microsoft Learn: [SQL Server Connection Pooling](https://learn.microsoft.com/dotnet/framework/data/adonet/sql-server-connection-pooling)
- Microsoft Learn: [Asynchronous Programming](https://learn.microsoft.com/dotnet/framework/data/adonet/asynchronous-programming) and [Microsoft.Data.Sqlite async limitations](https://learn.microsoft.com/dotnet/standard/data/sqlite/async)
