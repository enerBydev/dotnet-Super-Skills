---
title: Transactions and connection pooling
skill: dotnet-data
tech:
  - ado-net
  - dapper
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/framework/data/adonet/local-transactions
  - https://learn.microsoft.com/dotnet/framework/data/adonet/distributed-transactions
  - https://learn.microsoft.com/dotnet/framework/data/adonet/transactions-and-concurrency
  - https://learn.microsoft.com/dotnet/api/system.transactions.transactionscope
  - https://learn.microsoft.com/dotnet/api/system.transactions.transactionscopeasyncflowoption
  - https://learn.microsoft.com/dotnet/api/system.data.common.dbtransaction
  - https://learn.microsoft.com/dotnet/framework/data/adonet/sql-server-connection-pooling
  - https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-retries-exponential-backoff
  - https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/
  - https://learn.microsoft.com/dotnet/framework/data/adonet/asynchronous-programming
  - https://learn.microsoft.com/dotnet/standard/data/sqlite/connection-strings
  - https://learn.microsoft.com/dotnet/standard/data/sqlite/in-memory-databases
  - https://learn.microsoft.com/dotnet/standard/data/sqlite/async
license: CC-BY-4.0
---

# Transactions and connection pooling

> Distilled from the official documentation with attribution (CC BY 4.0).

## DbTransaction

A local transaction belongs to one connection:

```csharp
await using var connection = new SqliteConnection(connectionString);
await connection.OpenAsync(ct);

await using var transaction = await connection.BeginTransactionAsync(ct);

var command = connection.CreateCommand();
command.Transaction = transaction;
command.CommandText = "UPDATE Inventory SET Qty = Qty - 1 WHERE Sku = $sku";
command.Parameters.AddWithValue("$sku", sku);
await command.ExecuteNonQueryAsync(ct);

await transaction.CommitAsync(ct);
```

- `BeginTransaction` (or `BeginTransaction(IsolationLevel)` /
  `BeginTransactionAsync`) starts it; `Commit`/`Rollback` end it; the async
  variants are `CommitAsync`/`RollbackAsync`.
- **Assign the transaction to every command.** If a command runs on a
  connection with an active transaction and its `Transaction` property is not
  set, the provider throws.
- If the connection is closed or disposed before commit/rollback, the
  transaction is rolled back. Always commit explicitly; never rely on cleanup.
- Savepoints (`Save`, `Release`, `Rollback(name)`) are available where the
  provider reports `SupportsSavepoints`; they are for partial rollback inside
  one transaction, not a substitute for a new transaction.
- Keep transactions short: locks held by an open transaction reduce
  concurrency for everyone. Do validation, HTTP calls and file I/O outside the
  transaction.
- The transaction is tied to its connection: never use either from parallel
  tasks.

## TransactionScope (implicit transactions)

`TransactionScope` creates an ambient transaction that connections join
automatically when they are opened:

```csharp
using var scope = new TransactionScope(TransactionScopeAsyncFlowOption.Enabled);

await using var connection = new SqliteConnection(connectionString);
await connection.OpenAsync(ct);   // enlists in the ambient transaction

// commands run without an explicit DbTransaction

scope.Complete();                 // must be called before Dispose
```

Caveats:

- `Complete()` must be called once for the transaction to commit; forgetting it
  aborts. `Dispose` ends the scope; exceptions after `Dispose` may not affect
  the transaction.
- Enlistment happens when the **connection is opened**, not when a command
  runs. `Enlist=false` in the connection string disables auto-enlistment.
- A second connection/resource can promote the transaction to a distributed
  one. On modern .NET distributed transactions require Windows and .NET 7+,
  MSDTC configured, and `TransactionManager.ImplicitDistributedTransactions =
  true` before any transaction is created; otherwise promotion throws
  `NotSupportedException`. Do not assume `TransactionScope` across two
  databases works on Linux.
- Async flow is **off by default**: without
  `TransactionScopeAsyncFlowOption.Enabled`, the ambient transaction does not
  flow across `await` continuations.
- `EnlistTransaction` can manually enlist an open connection, but a connection
  already enlisted cannot join another transaction until the first finishes,
  and enlisting throws if it already began a local transaction.
- Do not commit or roll back while a `DbDataReader` is active on the
  transaction: it throws.
- Prefer a plain `DbTransaction` for a single database: less machinery, no
  distributed promotion, explicit boundaries. Use `TransactionScope` when
  multiple resources or an ambient unit of work genuinely require it.

## Unit of Work

The pattern that keeps transactions honest:

- One unit of work = one connection + one transaction, created at the start of
  a logical operation (a request, a message handler) and disposed at the end.
- Repositories/DAOs receive the same connection and transaction; none of them
  opens or commits their own.
- Commit once, at the end, after all writes succeeded; roll back on any error.
- Release the connection back to the pool immediately after commit/rollback.
- Do not hold the unit of work open across network calls or user think time.

```csharp
public sealed class OrderUnitOfWork : IAsyncDisposable
{
    private readonly SqliteConnection _connection;
    private readonly DbTransaction _transaction;

    public OrderUnitOfWork(string connectionString)
    {
        _connection = new SqliteConnection(connectionString);
        _connection.Open();
        _transaction = _connection.BeginTransaction();
        // Every repository shares the same connection and transaction.
        Orders = new OrderRepository(_connection, _transaction);
    }

    public OrderRepository Orders { get; }

    public void Commit() => _transaction.Commit();

    public async ValueTask DisposeAsync()
    {
        await _transaction.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
```

## Pooling

ADO.NET pools connections by default. `Open` takes a connection from the pool
and `Close`/`Dispose` returns it - the physical connection is not closed. The
details below come from the SQL Server (`Microsoft.Data.SqlClient`) pooling
docs; other providers follow the same pattern but their defaults may differ:

- One pool per **exact** connection string. Same keywords in a different order
  = a different pool. `Min Pool Size == 0` lets idle pools drain; idle
  connections are removed after roughly 4-8 minutes.
- With integrated security, one pool per Windows identity as well. Per-user
  identities fragment a web app's pool; many databases do the same.
- In Microsoft.Data.SqlClient, `Max Pool Size` defaults to 100 and the connect
  timeout to 15 seconds. When the pool is exhausted, requests queue; if no
  connection frees up in time, the attempt throws. Azure SQL service tiers also
  cap connections server-side.
- After a login failure, Microsoft.Data.SqlClient enters a blocking period
  (5 seconds, doubling up to 1 minute) where repeated attempts fail fast. This
  is why an outage plus retry hammering makes things worse.
- Long-running readers, leaked connections and `Open` calls inside loops are
  the usual causes of pool exhaustion.
- `ClearPool` resets the pool of a specific connection and `ClearAllPools`
  every pool of the provider; useful when a database is moved or credentials
  change.

Rule of thumb: open late, close early, never hold a connection while awaiting
something that is not the database.

## Retries and timeouts

Three different timeouts exist - keep them straight:

| Timeout | Where | What it bounds |
| --- | --- | --- |
| Connect timeout | Connection string / `DbConnection.ConnectionTimeout` | Establishing the connection (and waiting for a pooled one) |
| Command timeout | `DbCommand.CommandTimeout` | Executing one command |
| Cancellation | `CancellationToken` | The whole operation, cooperatively |

Retry only what can succeed on a second attempt:

- Transient failures (connection dropped, failover, throttling, deadlock) are
  candidates; syntax errors, constraint violations and bad parameters are not.
- Use exponential backoff with a cap and jitter; the official guidance for
  cloud resources is retries with exponentially increasing waits.
- Retry the **whole unit of work** - open connection, transaction, statements,
  commit - not one statement inside an aborted transaction.
- Make the operation idempotent or deduplicate by a business key; a retry after
  an unknown commit outcome can duplicate writes.
- Respect the pool blocking period: immediate retries during it just rethrow.
- Prefer provider-supported transient detection when it exists, and keep a
  test that forces the transient path.
- Set a command timeout for long queries instead of leaving the default; pass
  the cancellation token from the request so abandoned work stops.

## Testing with real providers

- **Microsoft.Data.Sqlite in-memory** is fast and has no external dependency:
  `Data Source=:memory:` creates one database per connection (it disappears on
  close), while `Data Source=name;Mode=Memory;Cache=Shared` shares it across
  connections as long as at least one stays open. Keep a connection open for
  the test's lifetime, or the schema vanishes.
- SQLite's async ADO.NET methods execute synchronously (SQLite has no async
  I/O), so tests do not prove async behavior. Use a real provider for that.
- Pooling is on by default in Microsoft.Data.Sqlite 6.0+ and keeps file handles
  open; call `ClearPool`/`ClearAllPools` or set `Pooling=False` when a test must
  delete or move the database file.
- SQLite is not SQL Server/PostgreSQL: locking, types and SQL dialect differ.
  For provider-specific behavior use the real engine in a container - see the
  `dotnet-testing` skill for Testcontainers and xUnit fixtures.
- Test the transaction boundary, not just the happy path: force an exception
  after the first write and assert nothing was committed.

## Sources

- Microsoft Learn: [Local Transactions](https://learn.microsoft.com/dotnet/framework/data/adonet/local-transactions), [Distributed Transactions](https://learn.microsoft.com/dotnet/framework/data/adonet/distributed-transactions), [Transactions and Concurrency](https://learn.microsoft.com/dotnet/framework/data/adonet/transactions-and-concurrency)
- Microsoft Learn: [TransactionScope](https://learn.microsoft.com/dotnet/api/system.transactions.transactionscope), [TransactionScopeAsyncFlowOption](https://learn.microsoft.com/dotnet/api/system.transactions.transactionscopeasyncflowoption), [DbTransaction](https://learn.microsoft.com/dotnet/api/system.data.common.dbtransaction)
- Microsoft Learn: [SQL Server Connection Pooling](https://learn.microsoft.com/dotnet/framework/data/adonet/sql-server-connection-pooling)
- Microsoft Learn: [Implement retries with exponential backoff](https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-retries-exponential-backoff), [Implement resilient applications](https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/)
- Microsoft Learn: [Asynchronous Programming (ADO.NET)](https://learn.microsoft.com/dotnet/framework/data/adonet/asynchronous-programming)
- Microsoft Learn: [Microsoft.Data.Sqlite connection strings](https://learn.microsoft.com/dotnet/standard/data/sqlite/connection-strings), [In-memory databases](https://learn.microsoft.com/dotnet/standard/data/sqlite/in-memory-databases), [Async limitations](https://learn.microsoft.com/dotnet/standard/data/sqlite/async)
