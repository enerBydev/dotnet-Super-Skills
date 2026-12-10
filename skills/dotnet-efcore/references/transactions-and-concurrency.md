---
title: EF Core transactions and concurrency
skill: dotnet-efcore
tech:
  - efcore
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/ef/core/saving/transactions
  - https://learn.microsoft.com/ef/core/saving/concurrency
  - https://learn.microsoft.com/ef/core/miscellaneous/connection-resiliency
  - https://learn.microsoft.com/ef/core/saving/execute-insert-update-delete
license: CC-BY-4.0
---

# Transactions and concurrency

> Distilled from the official documentation with attribution (CC BY 4.0).

## Implicit vs explicit transactions

- `SaveChanges` is atomic by itself: when the provider supports transactions,
  all changes of one call are applied in a transaction and rolled back
  together on failure. Do not add an explicit transaction "just in case".
- `Database.AutoTransactionBehavior` controls the implicit transaction:
  `WhenNeeded` (default; a transaction only when several commands need it),
  `Always` (extra roundtrips, useful when interceptors must observe the
  transaction) and `Never` (a later failure can leave partial changes - use it
  with care).
- Use an explicit transaction when one unit of work spans several
  `SaveChanges` calls or queries that must see and write a consistent state.
- All relational providers support transactions; other provider types may
  throw or no-op when the transaction APIs are called.

## BeginTransactionAsync + SaveChanges

```csharp
await using var transaction = await context.Database.BeginTransactionAsync(ct);
try
{
    context.Blogs.Add(new Blog { Url = "https://devblogs.microsoft.com/dotnet/" });
    await context.SaveChangesAsync(ct);

    context.Blogs.Add(new Blog { Url = "https://devblogs.microsoft.com/visualstudio/" });
    await context.SaveChangesAsync(ct);

    await transaction.CommitAsync(ct);
}
catch
{
    await transaction.RollbackAsync(ct);
    throw;
}
```

- `SaveChanges` inside a user transaction joins it instead of opening a new
  one. Disposing the transaction without committing (for example after an
  exception) rolls it back.
- The overload accepts a `System.Data.IsolationLevel`
  (`BeginTransactionAsync(IsolationLevel.Snapshot)`).
- Several contexts can share one transaction with
  `context2.Database.UseTransactionAsync(transaction.GetDbTransaction())`, as
  long as they share the same connection (relational providers only).
- For raw ADO.NET commands, `TransactionScope` and unit-of-work patterns, see
  [transactions and pooling](../../dotnet-data/references/transactions-and-pooling.md)
  in dotnet-data instead of duplicating them here.

## Execution strategy and retries

- `EnableRetryOnFailure()` (provider-specific strategy) retries transient
  failures. With retries enabled, each query and each `SaveChanges` is its own
  retriable unit.
- A user-initiated transaction cannot be retried implicitly: EF throws
  `InvalidOperationException: The configured execution strategy
  'SqlServerRetryingExecutionStrategy' does not support user-initiated
  transactions.`
- Wrap the whole transaction in `Database.CreateExecutionStrategy()` so a
  retry replays the entire unit:

```csharp
using var db = new BloggingContext();
var strategy = db.Database.CreateExecutionStrategy();

await strategy.ExecuteAsync(async () =>
{
    // A fresh context per attempt: the retry replays the whole unit.
    using var context = new BloggingContext();
    await using var transaction = await context.Database.BeginTransactionAsync(ct);

    context.Blogs.Add(new Blog { Url = "https://devblogs.microsoft.com/dotnet/" });
    await context.SaveChangesAsync(ct);

    await transaction.CommitAsync(ct);
});
```

- Enabling retries makes EF buffer result sets, which costs memory on large
  queries.
- A commit can fail after the database already committed: the outcome is
  unknown. Accept the failure, rebuild state by re-querying, verify with
  `ExecuteInTransactionAsync(..., verifySucceeded: ...)`, or track transaction
  IDs in a table. Blindly retrying can duplicate rows when keys are
  database-generated.

## Savepoints

- When `SaveChanges` runs inside an existing transaction, EF creates a
  savepoint first. On error it rolls back to it, leaving the transaction usable
  (for example to resolve a concurrency conflict and retry the save).
- Savepoints are not created when SQL Server MARS is enabled: after an error
  the transaction may be in an unknown state.
- Manual control:
  `await transaction.CreateSavepointAsync("before-batch")` and
  `await transaction.RollbackToSavepointAsync("before-batch")`.

## Isolation levels

- The level comes from the database/provider default unless it is set on the
  transaction.
- A higher isolation level can replace concurrency tokens: repeatable read
  keeps rows stable (SQL Server takes shared locks, so writers block); snapshot
  isolation and PostgreSQL repeatable read detect the conflict as a
  serialization error instead of locking; serializable adds further
  guarantees on top of repeatable read.
- Trade-off: a long transaction holds locks or forces retries. Keep it short
  and never keep it open while waiting for user input.
- Prefer optimistic concurrency for interactive flows and high isolation for
  short server-side units.

## Optimistic concurrency ([ConcurrencyCheck], RowVersion)

- A concurrency token is a property whose original value is added to the
  `WHERE` clause of `UPDATE`/`DELETE`. If the row changed, zero rows are
  affected and `SaveChanges` throws `DbUpdateConcurrencyException`.
- `[ConcurrencyCheck]` marks an application-managed token (assign a new value
  on every change). Fluent: `.IsConcurrencyToken()`.
- `[Timestamp]` on a `byte[]` maps to SQL Server `rowversion`, which the
  database updates automatically. Fluent: `.IsRowVersion()`. Other databases
  differ; SQLite has no `rowversion`.
- Inserts do not throw concurrency exceptions; duplicate keys surface as
  provider exceptions.
- Without a token there is no check: the last write wins.

## Resolving DbUpdateConcurrencyException

Three value sets are available: current (what you tried to write), original
(what you read) and database (what is stored now).

```csharp
var saved = false;
while (!saved)
{
    try
    {
        await context.SaveChangesAsync(ct);
        saved = true;
    }
    catch (DbUpdateConcurrencyException ex)
    {
        foreach (var entry in ex.Entries)
        {
            var databaseValues = await entry.GetDatabaseValuesAsync(ct);
            if (databaseValues is null) continue; // row deleted by someone else

            // Merge current and database values per property
            // (application-specific: keep mine, take theirs, or combine).
            entry.OriginalValues.SetValues(databaseValues);
        }
    }
}
```

- Steps: catch, inspect `ex.Entries`, load database values, decide the merge,
  refresh the original values to bypass the next check, then retry.
- Inside a transaction with savepoints the retry can continue in the same
  transaction.

## Bulk operations bypass the tracker

- `ExecuteUpdate` and `ExecuteDelete` run one SQL statement immediately,
  without the change tracker and without `SaveChanges`.
- They do not start an implicit transaction: each call commits on its own, like
  any other command. Wrap several calls in `Database.BeginTransaction()` when
  they must be atomic.
- They apply no automatic concurrency control. Filter by the concurrency token
  in the `Where` clause and check the returned affected-row count if you need
  it.
- Tracked entities are not refreshed. Mixing tracked changes with
  `ExecuteUpdate`/`ExecuteDelete` can silently overwrite the bulk change with
  stale values from a later `SaveChanges`; re-query or clear the tracker.
- Update and delete only (insert via `Add` + `SaveChanges`), and relational
  providers only.

## Sources

- Microsoft Learn: [Transactions](https://learn.microsoft.com/ef/core/saving/transactions)
- Microsoft Learn: [Handling Concurrency Conflicts](https://learn.microsoft.com/ef/core/saving/concurrency)
- Microsoft Learn: [Connection Resiliency](https://learn.microsoft.com/ef/core/miscellaneous/connection-resiliency)
- Microsoft Learn: [ExecuteUpdate and ExecuteDelete](https://learn.microsoft.com/ef/core/saving/execute-insert-update-delete)
