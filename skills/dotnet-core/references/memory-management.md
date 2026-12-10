---
title: Managed memory and garbage collection
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/fundamentals
  - https://learn.microsoft.com/dotnet/standard/garbage-collection/implementing-dispose
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/finalizers
  - https://learn.microsoft.com/dotnet/api/system.weakreference-1
  - https://learn.microsoft.com/dotnet/api/system.gc.keepalive
license: CC-BY-4.0
---

# Managed memory and garbage collection

> Distilled from the official documentation with attribution (CC BY 4.0).

## Allocation and the heap

- The runtime reserves a contiguous virtual address range per process: the
  managed heap. A pointer marks the next free address, so allocating a
  reference type is a pointer bump, roughly as cheap as a stack allocation.
- Consecutive objects are contiguous, which is why allocation is cheap and
  cache-friendly.
- The GC acquires and releases segments from the OS as needed. Never depend
  on segment sizes.
- Objects of 85,000 bytes or more go to the large object heap (LOH), which is
  usually not compacted because copying large objects is expensive.

## When a collection happens

- The OS signals low physical memory.
- Allocations exceed a threshold that the GC keeps adjusting.
- Code calls `GC.Collect()` - almost always a mistake in application code.

Before collecting, the runtime suspends managed threads (except the one that
triggered the collection).

## Generations

| Generation | Contents | Collected |
| --- | --- | --- |
| 0 | new, short-lived objects | most often |
| 1 | survivors of gen 0, buffer | with gen 0 |
| 2 | long-lived objects, LOH | full collection |

Collecting a generation also collects all younger generations. Survivors are
promoted (0 -> 1 -> 2), and the GC raises thresholds when survival is high.
Generations 0 and 1 form the ephemeral segment.

## Roots and reachability

The GC builds a graph from the application roots:

- stack variables and CPU registers of live threads (JIT-reported),
- static fields,
- GC handles (including ones from interop and `GCHandle`),
- the finalization queue.

Anything not reachable from a root is garbage. A collection marks live
objects, updates references after relocation, and compacts them. Compaction
moves survivors together and reclaims the holes left by dead objects. An
object is not collected because it is "unused"; it is collected because it
is unreachable.

Practical consequence: a long-lived collection, static event handler or
captured closure keeps its whole object graph alive. Unsubscribe events,
avoid static caches of large objects, and release references you no longer
need.

## Finalizers vs IDisposable

| | Finalizer (`~T()`) | `IDisposable` |
| --- | --- | --- |
| Runs | at an unspecified time, on the finalizer thread | deterministically, when you call it |
| Guarantees | memory eventually reclaimed; finalizer may not run at all | resource released before the next statement |
| Order | nondeterministic across objects | explicit, nesting controlled by `using` |
| Cost | object survives an extra collection + queue | none |

Rules:

- Only write a finalizer when you directly own an **unmanaged** resource.
  Prefer wrapping it in a `SafeHandle`, which provides its own finalizer.
- Never touch managed members from a finalizer: they may already be
  disposed.
- `Dispose()` should release everything and then call
  `GC.SuppressFinalize(this)` so the finalizer does not run.
- `Dispose(bool disposing)`: `true` from `Dispose()` (release managed and
  unmanaged), `false` from the finalizer (only unmanaged).
- Finalizers do not run when a .NET 5+ application terminates. Use
  `ProcessExit` or explicit disposal for cleanup at exit.

```csharp
public sealed class Buffer : IDisposable
{
    private IntPtr _ptr = Marshal.AllocHGlobal(1024);
    private readonly MemoryStream _stream = new();

    ~Buffer() => Dispose(false);          // only because of the unmanaged pointer

    public void Dispose()
    {
        Dispose(true);
        GC.SuppressFinalize(this);
    }

    private void Dispose(bool disposing)
    {
        if (_disposed) return;
        if (disposing) _stream.Dispose();
        Marshal.FreeHGlobal(_ptr);
        _ptr = IntPtr.Zero;
        _disposed = true;
    }
    private bool _disposed;
}
```

`using`/`await using` call `Dispose`/`DisposeAsync` at the end of scope; the
finalizer is only the safety net.

## WeakReference<T>

A weak reference does not keep its target alive:

```csharp
private readonly WeakReference<Bitmap> _cached = new(bitmap);

if (_cached.TryGetTarget(out Bitmap? bmp))
{
    return bmp;              // strong reference for the duration of this scope
}
_cached.SetTarget(bitmap = Load());
return bitmap;
```

- Use it for caches or for objects that must not be rooted (an event
  subscriber stored in a long-lived list).
- `TryGetTarget` can fail at any time after it returns: the object may be
  collected before you use it, so hold the returned strong reference.
- `WeakReference<T>` requires `T : class`; the non-generic `WeakReference`
  exists for older scenarios.

## GC.KeepAlive

The JIT may report an object as dead as soon as its last managed use, even
though unmanaged code still holds a pointer to it:

```csharp
[DllImport("Kernel32")]
static extern bool SetConsoleCtrlHandler(HandlerRoutine handler, bool add);

var handler = new HandlerRoutine(...);
SetConsoleCtrlHandler(handler, true);
// ... long work ...
GC.KeepAlive(handler);   // extends lifetime to this point
```

`GC.KeepAlive` does nothing at run time; it only extends the object's
lifetime up to that call. Put it at the **end** of the region where the object
must stay alive, never at the beginning.

## Where to go next

This file covers how memory is reclaimed. For measuring allocations,
benchmarking, pooling, GC modes (workstation/server, background GC), LOH
compaction and diagnostics load `dotnet-perf`:
[allocations-and-gc.md](../../dotnet-perf/references/allocations-and-gc.md),
[benchmarking.md](../../dotnet-perf/references/benchmarking.md) and
[profiling-diagnostics.md](../../dotnet-perf/references/profiling-diagnostics.md).
For testing disposal and finalization code load `dotnet-testing`
([SKILL.md](../../dotnet-testing/SKILL.md)).

## Sources

- Microsoft Learn: [Fundamentals of garbage collection](https://learn.microsoft.com/dotnet/standard/garbage-collection/fundamentals)
- Microsoft Learn: [Implement a Dispose method](https://learn.microsoft.com/dotnet/standard/garbage-collection/implementing-dispose)
- Microsoft Learn: [Finalizers](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/finalizers)
- Microsoft Learn: [WeakReference<T>](https://learn.microsoft.com/dotnet/api/system.weakreference-1)
- Microsoft Learn: [GC.KeepAlive](https://learn.microsoft.com/dotnet/api/system.gc.keepalive)
