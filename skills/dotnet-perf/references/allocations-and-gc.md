---
title: Allocations and garbage collection
skill: dotnet-perf
tech:
  - performance
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/advanced-topics/performance/
  - https://learn.microsoft.com/dotnet/standard/memory-and-spans/
  - https://learn.microsoft.com/dotnet/standard/memory-and-spans/memory-t-usage-guidelines
  - https://learn.microsoft.com/dotnet/api/system.buffers.arraypool-1
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.objectpool.objectpool-1
  - https://learn.microsoft.com/dotnet/standard/collections/thread-safe/how-to-create-an-object-pool
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/types/boxing-and-unboxing
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/fundamentals
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/workstation-server-gc
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/background-gc
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/large-object-heap
  - https://learn.microsoft.com/dotnet/core/runtime-config/garbage-collector
  - https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime
license: CC-BY-4.0
---

# Allocations and garbage collection

> Destilado de la documentación oficial con atribución (CC BY 4.0).

Performance work in .NET often means removing allocations: every block of
memory you allocate must eventually be freed, and fewer allocations reduce
time in garbage collection and make execution time more predictable.

## Measure, then reduce

1. Measure the baseline: allocation rate, GC counts, pause time, LOH size.
2. Find the allocating code path: trace with GC events or a heap dump.
3. Change one pattern, re-measure, keep the change only if it helps.

Do this only for hot paths. Applying allocation tricks to code that runs once
has minimal impact and makes the code harder to read.

## Where allocations hide

| Pattern | Why it allocates | Alternative |
| --- | --- | --- |
| `s1 + s2`, `Substring`, `Split` in a loop | New string per call | `Span<char>` slices, `string.Create`, `StringBuilder` |
| `foreach` over a non-generic collection | Enumerator boxed | Generic collections |
| Passing a struct as `object` or a non-generic interface | Boxing | Generic API (`IEquatable<T>`), constrained generics |
| Lambda capturing a local | Closure object | Static lambda, pass state explicitly |
| LINQ chain per item | Iterators, delegates, closures | Single pass loop in the hottest path |
| Exceptions for control flow | Exception object + stack trace | `Try*` pattern |
| `Task` from an already-completed async method | Task object | `ValueTask`, cache the completed task |
| Growing a collection | Array copies on resize | Pre-size (`capacity`, `EnsureCapacity`) |
| Big temporary arrays | LOH allocations | `ArrayPool<T>`, `MemoryPool<T>`, reuse buffers |

## Span and Memory

`Span<T>`/`ReadOnlySpan<T>` are lightweight views over a contiguous region of
memory (array, `stackalloc` or unmanaged pointer). Creating a slice updates
only a reference and offset: no copy and no heap allocation. `Memory<T>` and
`ReadOnlyMemory<T>` are heap-storable equivalents for async code, because
`Span<T>` is a `ref struct` that cannot cross an `await` or live in a class
field.

```csharp
ReadOnlySpan<char> line = "key=value";
var eq = line.IndexOf('=');
var key = line[..eq];          // slice: no allocation
var value = line[(eq + 1)..];
```

Usage rules from the guidelines: prefer `Span<T>` parameters for synchronous
APIs, `ReadOnlySpan<T>`/`ReadOnlyMemory<T>` when the buffer is read-only,
`Memory<T>` for async APIs, and dispose or transfer `IMemoryOwner<T>` exactly
once.

## Pooling

### ArrayPool<T>

`ArrayPool<T>.Shared` reuses arrays and is the standard fix for frequent
temporary buffers. It helps when arrays are created and destroyed often,
putting pressure on the GC.

```csharp
byte[] buffer = ArrayPool<byte>.Shared.Rent(minimumLength: 4096);
try
{
    // buffer.Length can be larger than 4096: only use the requested range.
}
finally
{
    ArrayPool<byte>.Shared.Return(buffer);        // clearArray: true if it held secrets
}
```

The returned array may be bigger than requested, and pooled arrays are not
zeroed on return unless you ask for it. Never use an array after returning it.

### MemoryPool / IMemoryOwner<T>

For `Memory<T>` pipelines, rent from `MemoryPool<T>.Shared` and dispose the
`IMemoryOwner<T>` when done: ownership is the responsibility of the component
that holds the owner reference.

### ObjectPool<T>

`Microsoft.Extensions.ObjectPool.ObjectPool<T>` keeps reusable objects:

```csharp
var pool = new DefaultObjectPool<StringBuilder>(
    new StringBuilderPooledObjectPolicy());

StringBuilder sb = pool.Get();
try { /* use */ }
finally { pool.Return(sb); }
```

Pooling is not automatically faster: unless initialization is expensive it is
usually slower than allocating, and pooled objects are not deallocated until
the pool is. Use it only after measuring with realistic scenarios.

## Structs and boxing

Changing a hot type from `class` to `struct` removes a heap allocation, but
changes semantics: arguments and returns are copied by value. The copy is
cheap for small types (about three words or fewer) and measurable for larger
ones; pass larger structs with `ref`, `in` or `ref readonly`. Use
`readonly struct` and readonly members to avoid defensive copies.

Boxing is the conversion of a value type to `object` or to an interface it
implements: the runtime allocates an object on the heap and copies the value
into it. Unboxing copies it back. Both are computationally expensive relative
to a plain assignment, so avoid them in hot paths.

## GC modes

### Workstation vs server

| | Workstation | Server |
| --- | --- | --- |
| Intended for | Client apps, responsiveness | High throughput and scalability |
| Collection threads | The user thread that triggered the GC | Dedicated threads, one heap per logical CPU |
| Cost | Lower memory footprint | Faster on the same heap size, more memory and threads |
| Default | Standalone apps | Host decides (ASP.NET Core hosts usually enable it) |

Server GC is resource-intensive: with many processes on one machine, GC
threads compete for CPUs. If you run hundreds of instances, consider
workstation GC with background GC disabled to reduce context switching.

Enable it with `System.GC.Server` in runtimeconfig, the
`ServerGarbageCollection` MSBuild property or `DOTNET_gcServer=1`.

### Background GC

Background (concurrent) GC is enabled by default and collects generation 2 on
dedicated background threads while the application keeps running. Gen0/gen1
collections during it are *foreground* collections and suspend managed
threads. It applies to generation 2 only and is available for workstation and
server GC.

Config: `System.GC.Concurrent`, `ConcurrentGarbageCollection`,
`DOTNET_gcConcurrent`.

### DATAS

Since .NET 9, dynamic adaptation to application sizes (DATAS) is enabled by
default. It adapts the heap count and the gen0 budget to the application's
memory needs (it starts with one heap and increases it as the workload
demands), targeting a 2% throughput cost by default. It is controlled by
`DOTNET_GCDynamicAdaptationMode` / `System.GC.DynamicAdaptationMode` and
`DOTNET_GCDTargetTCP` / `System.GC.DTargetTCP`.

## Large object heap (LOH)

- Objects of 85,000 bytes or more go to the LOH (a separate heap, logically
  part of generation 2). Arrays are the usual case.
- The LOH is collected only during gen2 (full) collections, so LOH churn
  triggers expensive full GCs.
- It is swept, not compacted, by default; it is compacted on demand
  (`GCSettings.LargeObjectHeapCompactionMode`) or automatically when a heap
  hard limit is set (container limit, `GCHeapHardLimit`).
- Allocation cost is dominated by memory clearing; a 16 MB object costs
  roughly 16 ms on a 2 GHz machine just to clear.
- Pool and reuse large buffers; check LOH size and survival rate before and
  after.

## Configuration knobs

| Setting | runtimeconfig.json | MSBuild | Environment (hex for numbers) |
| --- | --- | --- | --- |
| Server GC | `System.GC.Server` | `ServerGarbageCollection` | `DOTNET_gcServer=1` |
| Background GC | `System.GC.Concurrent` | `ConcurrentGarbageCollection` | `DOTNET_gcConcurrent=0` |
| Heap hard limit | `System.GC.HeapHardLimit` | - | `DOTNET_GCHeapHardLimit=0xC800000` |
| LOH threshold | `System.GC.LOHThreshold` | - | `DOTNET_GCLOHThreshold` |
| High memory percent | `System.GC.HighMemoryPercent` | - | `DOTNET_GCHighMemPercent` |

Environment variables take hexadecimal numbers for numeric values; JSON takes
decimal. In a container the GC treats the container limit as physical memory
and defaults the heap hard limit to 75% of it. GC settings are read at process
start: changing an environment variable in a running process does nothing.

## Verify with metrics

The `System.Runtime` Meter (`.NET 9+`) reports the numbers you need, viewable
with `dotnet-counters monitor --counters System.Runtime`:

- `dotnet.gc.heap.total_allocated`: bytes allocated since start (allocation
  rate when differenced).
- `dotnet.gc.collections`: count by generation (`gen0`, `gen1`, `gen2`).
- `dotnet.gc.pause.time`: total seconds paused in GC.
- `dotnet.gc.last_collection.heap.size`: size per generation (`gen0`, `gen1`,
  `gen2`, `loh`, `poh`).
- `dotnet.gc.last_collection.heap.fragmentation.size`: fragmentation after the
  last collection.
- `dotnet.gc.last_collection.memory.committed_size`: committed memory.
- `dotnet.process.cpu.time` and `dotnet.process.memory.working_set`: CPU and
  RSS for correlation.

Before/after verification: run the same workload, for the same duration, with
the same GC mode, and compare allocated bytes, gen0/gen2 counts, pause time and
LOH size. A time win that increases allocations can still be a regression under
load: judge both.

## Checklist

- [ ] Baseline allocation rate and GC pause time recorded.
- [ ] Hot path identified from a trace, not a guess.
- [ ] Buffer pooling used where arrays dominated, with `Return` in `finally`.
- [ ] Structs kept small; large ones passed by `ref`/`in`.
- [ ] Boxing removed from the hot path.
- [ ] GC mode chosen for the deployment, not to hide a leak.
- [ ] LOH churn checked (large temporary arrays).
- [ ] Metrics re-measured under the same workload.

## Sources

- Microsoft Learn: [Avoid memory allocations and data copies](https://learn.microsoft.com/dotnet/csharp/advanced-topics/performance/)
- Microsoft Learn: [Memory-related and span types](https://learn.microsoft.com/dotnet/standard/memory-and-spans/)
- Microsoft Learn: [Memory<T> and Span<T> usage guidelines](https://learn.microsoft.com/dotnet/standard/memory-and-spans/memory-t-usage-guidelines)
- Microsoft Learn: [ArrayPool<T>](https://learn.microsoft.com/dotnet/api/system.buffers.arraypool-1)
- Microsoft Learn: [ObjectPool<T>](https://learn.microsoft.com/dotnet/api/microsoft.extensions.objectpool.objectpool-1)
- Microsoft Learn: [Create an object pool by using a ConcurrentBag](https://learn.microsoft.com/dotnet/standard/collections/thread-safe/how-to-create-an-object-pool)
- Microsoft Learn: [Boxing and unboxing](https://learn.microsoft.com/dotnet/csharp/programming-guide/types/boxing-and-unboxing)
- Microsoft Learn: [Fundamentals of garbage collection](https://learn.microsoft.com/dotnet/standard/garbage-collection/fundamentals)
- Microsoft Learn: [Workstation vs. server garbage collection](https://learn.microsoft.com/dotnet/standard/garbage-collection/workstation-server-gc)
- Microsoft Learn: [Background garbage collection](https://learn.microsoft.com/dotnet/standard/garbage-collection/background-gc)
- Microsoft Learn: [Large object heap (LOH)](https://learn.microsoft.com/dotnet/standard/garbage-collection/large-object-heap)
- Microsoft Learn: [Garbage collector config settings](https://learn.microsoft.com/dotnet/core/runtime-config/garbage-collector)
- Microsoft Learn: [.NET runtime metrics](https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime)
