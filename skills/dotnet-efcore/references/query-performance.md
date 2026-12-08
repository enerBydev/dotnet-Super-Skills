---
title: EF Core query performance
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
  - https://learn.microsoft.com/ef/core/performance/efficient-querying
  - https://learn.microsoft.com/ef/core/querying/tracking
license: CC-BY-4.0
---

# Query performance

## Measure before changing

```csharp
var sql = query.ToQueryString();                 // inspect generated SQL
optionsBuilder.LogTo(Console.WriteLine, LogLevel.Information);
optionsBuilder.EnableSensitiveDataLogging();      // Development only
```

Or capture EF Core activities with OpenTelemetry. Optimize the query that is
actually slow, with its real parameters.

## The first three wins

1. **Projection**: return only the columns you need.
   `context.Orders.Select(o => new OrderDto(o.Id, o.Total))`.
2. **No tracking** for read-only queries: `AsNoTracking()`. If the same entity
   appears several times in the result, `AsNoTrackingWithIdentityResolution()`.
3. **Pagination** on the server: always bounded results.

## N+1 and cartesian explosion

```csharp
// N+1: one query per order when navigating
foreach (var order in orders) Console.WriteLine(order.Items.Count);

// Eager load
var orders = await context.Orders.Include(o => o.Items).ToListAsync(ct);

// Filtered include
context.Orders.Include(o => o.Items.Where(i => i.Active));

// Several collections: split to avoid row explosion
context.Orders.Include(o => o.Items).Include(o => o.Payments).AsSplitQuery();
```

`AsSplitQuery` trades a consistent snapshot for fewer duplicated rows; use it
when collections multiply. `AsSingleQuery` is the default.

## Change tracker

- Tracking is the default: every materialized entity is snapshotted.
- Bulk read: `AsNoTracking`.
- Long loops: `context.ChangeTracker.Clear()` per batch.
- Bulk insert: `AddRange` + `SaveChanges` in batches; disable
  `AutoDetectChangesEnabled` around huge batches.
- `ExecuteUpdate`/`ExecuteDelete` (EF 7+) run one SQL statement and bypass the
  tracker - re-read entities afterwards.

## Contexts and pooling

```csharp
builder.Services.AddDbContextPool<AppDbContext>(o => o.UseNpgsql(cs));
```

`DbContext` is scoped and not thread-safe. Never share one across parallel
tasks; create one per unit of work.

## Indexes

Add indexes for real predicates/joins/orderings, not by intuition:

- composite index order matters (equality columns first, then range/sort);
- covering index for a hot projection;
- verify with the provider's query plan (`EXPLAIN ANALYZE` in PostgreSQL,
  execution plan in SQL Server).

## Other useful knobs

- Keyset pagination (`WHERE Id > @last ORDER BY Id LIMIT n`) beats `Skip/Take`
  for deep pages.
- `Any()` instead of `Count() > 0`.
- `Find` checks the tracker before querying.
- `EF.CompileAsyncQuery` for hot, repeated query shapes.
- `AsAsyncEnumerable()` streams results instead of buffering.
- Raw SQL: `FromSql`/`FromSqlInterpolated` parameterize interpolated values;
  never concatenate user input into `FromSqlRaw`.
- Retrying execution strategy for transient failures
  (`EnableRetryOnFailure`), and wrap user transactions accordingly.

## Testing note

The InMemory provider hides relational behavior (no SQL, no constraints). Prefer
SQLite in-memory for unit tests of simple logic and Testcontainers with the real
provider for integration tests.

## Sources

- Microsoft Learn: [Efficient Querying](https://learn.microsoft.com/ef/core/performance/efficient-querying)
- Microsoft Learn: [Tracking vs. No-Tracking Queries](https://learn.microsoft.com/ef/core/querying/tracking)
