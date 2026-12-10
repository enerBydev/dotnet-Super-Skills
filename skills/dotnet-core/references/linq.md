---
title: LINQ: deferred execution, IQueryable and query shape
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/linq/
  - https://learn.microsoft.com/dotnet/csharp/linq/get-started/introduction-to-linq-queries
  - https://learn.microsoft.com/dotnet/csharp/linq/get-started/write-linq-queries
  - https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/
  - https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/grouping-data
  - https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/projection-operations
  - https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/sorting-data
  - https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/ca1851
  - https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/ca1827
  - https://learn.microsoft.com/dotnet/api/system.linq.enumerable.asenumerable
  - https://learn.microsoft.com/dotnet/api/system.linq.enumerable.any
  - https://learn.microsoft.com/dotnet/api/system.linq.enumerable.count
  - https://learn.microsoft.com/dotnet/api/system.linq.lookup-2
license: CC-BY-4.0
---

# LINQ

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## Deferred execution and multiple enumeration

A query variable stores the query, not its results. Deferred execution means
the operation runs only when the query is enumerated - a `foreach`, a
`Count()`, a `First()` - and it re-runs on every enumeration. If the source
changed in between, the results differ.

```csharp
IEnumerable<Order> query = orders.Where(o => o.Total > 100);

int count = query.Count();        // enumerates the filter once
foreach (Order o in query) { }    // enumerates it again

List<Order> snapshot = query.ToList(); // ToList materializes once
```

- `ToList()`/`ToArray()` force immediate execution and cache the results: later
  reuse reads the list, not the query.
- Multiple enumeration is a correctness risk when the source has side effects
  and a performance risk when enumeration is expensive (a database query, a
  file read). Analyzer CA1851 flags it.
- Materialize at the boundary where the sequence stops being a query: before
  returning it from a repository, before measuring it twice, before handing it
  to code that may enumerate it more than once.

## IEnumerable vs IQueryable and the AsEnumerable boundary

The same operators exist twice: `Enumerable` for `IEnumerable<T>` and
`Queryable` for `IQueryable<T>`.

- For `IEnumerable<T>`, the returned object captures the arguments; the operator
  logic runs in memory when you enumerate.
- For `IQueryable<T>`, the query is built as an expression tree. A provider may
  translate it into the data source's native query - EF Core translates LINQ to
  SQL. Translation limits, unsupported methods and client evaluation belong to
  `dotnet-efcore`.

`AsEnumerable()` changes only the compile-time type to `IEnumerable<T>`: it
hides provider-specific methods, so the operators after it run as LINQ to
Objects, in memory. That is the intended way to force local evaluation for one
step (for example a predicate that calls a local method).

```csharp
IQueryable<Order> remote = db.Orders.Where(o => o.Total > 100); // provider
IEnumerable<Order> local = remote
    .AsEnumerable()
    .Where(o => IsPriority(o)); // runs in memory
```

Query syntax and method syntax compile to the same calls; for `IEnumerable`
sources the compiler emits delegates, for `IQueryable` sources expression trees.

## Operators that force evaluation

| Kind | Examples | Behavior |
| --- | --- | --- |
| Immediate, scalar | `Count()`, `Max()`, `Average()`, `First()`, `Any()`, `All()`, `Contains()`, `Sum()`, `Aggregate()` | Executes now and returns one value |
| Immediate, conversion | `ToList()`, `ToArray()`, `ToDictionary()`, `ToLookup()` | Executes now and caches |
| Deferred, streaming | `Where()`, `Select()`, `Take()`, `Skip()`, `SelectMany()` | Yields elements as it reads; stops early where possible |
| Deferred, nonstreaming | `OrderBy()`, `ThenBy()`, `GroupBy()`, `Reverse()` | Buffers the whole source before the first result |

Sorting and grouping are the expensive ones: they read everything even if the
caller only wanted the first element. `foreach` is an enumeration too, so the
query runs when the loop starts.

## Any vs Count

`Count()` enumerates the whole sequence (unless the source implements
`ICollection<T>`, in which case the count property is used). `Any()` stops at
the first element that settles the answer. To test emptiness, use `Any()`:

```csharp
if (items.Count() > 0) { } // walks every element
if (items.Any()) { }      // stops at the first
```

Analyzer CA1827 flags `Count() != 0` and `LongCount() > 0` where `Any()` would
do. The related CA1860 covers the other direction: on a type that already has a
`Count`/`Length` property, the property is cheaper than `Any()`.

## GroupBy and Lookups

`GroupBy()` is deferred and nonstreaming: it reads the whole sequence and
produces `IGrouping<TKey, TElement>` per key, re-running on each enumeration.
`ToLookup()` executes immediately and returns an immutable
`Lookup<TKey, TElement>` - a one-to-many dictionary with an indexer, so a key
lookup is O(1) instead of a scan.

```csharp
var byCustomer = orders.ToLookup(o => o.CustomerId);
IEnumerable<Order> mine = byCustomer[customerId]; // O(1), no re-enumeration

foreach (IGrouping<int, Order> group in orders.GroupBy(o => o.CustomerId))
{
    Console.WriteLine($"{group.Key}: {group.Count()}");
}
```

Choose `ToLookup()` when you will probe the groups repeatedly or need them
after the source is gone; keep `GroupBy()` when you consume the groups once in
a single pass.

## Ordering before projection

`OrderBy()`/`ThenBy()` are nonstreaming: they buffer and sort the whole
sequence. Consequences:

- Filter (`Where`) before ordering so fewer elements are sorted.
- `Take(n)` after ordering gives the top n; `Take(n).OrderBy(...)` sorts an
  arbitrary subset.
- Use `ThenBy` for a secondary key - a second `OrderBy` restarts the sort and
  discards the first ordering.
- Project (`Select`) after ordering when the sort key lives on the source
  element; if you project first, keep the key in the projection or you lose
  the ability to sort by it.

For `IQueryable` the same shape matters: order before projecting when the sort
key would otherwise disappear, so the provider can translate the ordering
against columns it can sort on.

## Avoiding N+1 via projection

Every enumeration of an `IQueryable` is a round trip to the provider.
Enumerating inside a loop over parents multiplies round trips: the classic N+1.

```csharp
// N+1: one query for the orders, then one per order
foreach (Order order in db.Orders.ToList())
{
    List<OrderLine> lines = db.OrderLines
        .Where(l => l.OrderId == order.Id)
        .ToList();
}

// One query, shaped by projection
List<OrderSummary> summaries = db.Orders
    .Select(o => new OrderSummary(o.Id, o.Total, o.Lines.Count))
    .ToList();
```

- Shape the result once with `Select` (DTOs, joins, aggregates) and enumerate
  once.
- Projection also reduces the columns fetched - a full entity for a two-field
  screen is wasted I/O and allocation.
- For an in-memory list, replace the nested scan with a `ToLookup()` or
  `ToDictionary()` built once.
- EF Core specifics (Include, split queries, tracking, compiled queries) live in
  `dotnet-efcore`.

## When a loop beats LINQ

LINQ is a query tool; reach for a loop when the code is not a query:

- **Side effects**: mutating each element or calling a service per item is
  clearer in `foreach`.
- **Complex early exit**: a loop with `break`/`continue` and several conditions
  beats chained `TakeWhile`/`Any`.
- **Index-sensitive logic**: `for` exposes the index; `Select((x, i) => ...)`
  hides it.
- **Debugging**: iterators add frames and deferred state; a loop steps
  naturally.
- **Hot paths**: closures, delegates and iterators allocate. Measure before
  rewriting - allocation and profiling work belongs to `dotnet-perf`.

The LINQ advantage grows with the complexity of the operation; a one-line
`foreach` is often more readable than the equivalent query.

## Sources

- Microsoft Learn: [Language Integrated Query (LINQ)](https://learn.microsoft.com/dotnet/csharp/linq/)
- Microsoft Learn: [Introduction to LINQ Queries](https://learn.microsoft.com/dotnet/csharp/linq/get-started/introduction-to-linq-queries)
- Microsoft Learn: [Write LINQ queries](https://learn.microsoft.com/dotnet/csharp/linq/get-started/write-linq-queries)
- Microsoft Learn: [Standard query operators overview](https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/)
- Microsoft Learn: [Grouping data](https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/grouping-data)
- Microsoft Learn: [Projection operations](https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/projection-operations)
- Microsoft Learn: [Sorting data](https://learn.microsoft.com/dotnet/csharp/linq/standard-query-operators/sorting-data)
- Microsoft Learn: [CA1851: Possible multiple enumerations of 'IEnumerable' collection](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/ca1851)
- Microsoft Learn: [CA1827: Do not use Count/LongCount when Any can be used](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/ca1827)
- Microsoft Learn: [Enumerable.AsEnumerable](https://learn.microsoft.com/dotnet/api/system.linq.enumerable.asenumerable)
- Microsoft Learn: [Enumerable.Any](https://learn.microsoft.com/dotnet/api/system.linq.enumerable.any)
- Microsoft Learn: [Enumerable.Count](https://learn.microsoft.com/dotnet/api/system.linq.enumerable.count)
- Microsoft Learn: [Lookup<TKey,TElement>](https://learn.microsoft.com/dotnet/api/system.linq.lookup-2)
