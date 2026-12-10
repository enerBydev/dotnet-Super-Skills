---
title: Spans and memory in .NET
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/standard/memory-and-spans/
  - https://learn.microsoft.com/dotnet/standard/memory-and-spans/memory-t-usage-guidelines
  - https://learn.microsoft.com/dotnet/csharp/language-reference/builtin-types/ref-struct
  - https://learn.microsoft.com/dotnet/csharp/language-reference/operators/stackalloc
  - https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-13
  - https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-14
license: CC-BY-4.0
---

# Spans and memory

> Distilled from the official documentation with attribution (CC BY 4.0).

`Span<T>` and `Memory<T>` are views over a contiguous region: creating,
slicing or passing one copies only a reference and a length, never the data.

## Which type to use

| Type | Can live on the heap? | Can cross `await`? | Use for |
| --- | --- | --- | --- |
| `Span<T>` | no (`ref struct`) | no | synchronous hot paths, parsers, buffers |
| `ReadOnlySpan<T>` | no (`ref struct`) | no | read-only input (`string.AsSpan()`, arrays) |
| `Memory<T>` | yes | yes | async APIs, fields, queued work |
| `ReadOnlyMemory<T>` | yes | yes | async read-only input |
| `IMemoryOwner<T>` | yes | yes | owner of a pooled buffer |

`Span<T>` is a `ref struct`, so it can wrap an array, `stackalloc` memory or
unmanaged pointers, but it cannot be stored on the heap. `Memory<T>` is a
regular struct backed by an array or a `MemoryManager<T>`; call `.Span` to get
a `Span<T>` for the actual work. There is no implicit conversion from
`Span<T>` to `Memory<T>`.

## ref struct rules

The compiler keeps a `ref struct` from escaping to the heap:

- not an array element type;
- not a field of a class or of a non-`ref struct`;
- not boxable to `object`/`ValueType` (so no interface conversion, no
  `object` parameter);
- not capturable by a lambda or local function;
- not usable across an `await` or `yield return` boundary. Since C# 13 you can
  declare one in an async method or iterator, but only in the segment that
  does not contain `await`/`yield`;
- not a type argument unless the parameter declares `where T : allows
  ref struct` (C# 13 anti-constraint).

`ref struct` types may implement interfaces since C# 13, but converting one
to the interface is a boxing conversion and is rejected.

## stackalloc

```csharp
const int MaxStack = 1024;
Span<byte> buffer = length is >= 0 and <= MaxStack
    ? stackalloc byte[length]
    : new byte[length];
```

- The element type must be unmanaged and the length non-negative.
- The stack is limited: cap the length, never `stackalloc` inside a loop,
  and validate user-provided lengths for both negatives and the maximum.
- Contents are **undefined** (`new T[]` is zeroed). Initialize with
  `stackalloc int[3] { 1, 2, 3 }`, `[1, 2, 3]` or `span.Clear()`.
- Assigning to `Span<T>` does not require `unsafe`.
- `[SkipLocalsInit]` removes the runtime's zeroing and requires
  `AllowUnsafeBlocks`; only use it when you overwrite the buffer anyway.

## Slicing without copying

```csharp
ReadOnlySpan<char> line = "key=value".AsSpan();
int sep = line.IndexOf('=');
ReadOnlySpan<char> key = line[..sep];       // range syntax, no allocation
ReadOnlySpan<char> value = line[(sep + 1)..];
```

`Slice(start, length)` and ranges share the same rules: a negative or
out-of-range index throws `ArgumentOutOfRangeException`. A slice keeps the
original buffer alive, so do not hold a small slice of a huge array forever
if that would pin the array.

## Parsing with ReadOnlySpan<char>

- Prefer span overloads: `int.Parse(span)`, `int.TryParse(span, out n)`,
  `span.StartsWith("GET ", StringComparison.OrdinalIgnoreCase)`.
- Numeric types implement `ISpanParsable<T>`; pass `CultureInfo` explicitly
  when input is culture-sensitive.
- `ReadOnlySpan<char>` can be matched against a constant string in patterns
  (C# 11), so a `switch` over a span does not allocate.
- Split with `IndexOf`/`Slice` instead of `string.Split` in a loop; convert
  to `string` only at the boundary that needs one.

## Async boundaries

`Span<T>` cannot be used across `await`. The pattern is: accept `Memory<T>`
in the async method, and convert to a span inside a synchronous helper.

```csharp
static async Task<int> ReadAsync(
    Stream stream, Memory<byte> buffer, CancellationToken ct)
{
    int read = await stream.ReadAsync(buffer, ct); // Memory<byte> crosses await
    return CountNonZero(buffer.Span[..read]);      // Span only in sync code
}

static int CountNonZero(ReadOnlySpan<byte> data) => data.IndexOfAnyExcept((byte)0);
```

If a method accepts `Memory<T>` and returns `void`, it must not keep the
memory after returning; if it returns `Task`, it must not keep it after the
task completes. Copy to a `string`/array before queueing background work, or
return the task so the caller knows the lease.

## IMemoryOwner<T> and pooling

```csharp
using IMemoryOwner<char> owner = MemoryPool<char>.Shared.Rent(1024);
Memory<char> memory = owner.Memory;
// ... fill and consume memory ...
// Dispose returns the buffer to the pool; never touch memory afterwards.
```

- Rent returns `IMemoryOwner<T>`: the renter owns it and must either dispose
  it or transfer ownership, never both.
- A method taking `IMemoryOwner<T>` as a parameter takes ownership; a
  constructor taking one should make its type `IDisposable` and dispose it.
- Never capture `owner.Memory` in a task that outlives the owner.
- Leaking an owner can leak unmanaged memory, not just managed memory.

For allocation measurement, benchmarks, GC modes and pooling strategy load
`dotnet-perf` ([allocations-and-gc.md](../../dotnet-perf/references/allocations-and-gc.md));
this file only covers the API contract.

## Sources

- Microsoft Learn: [Memory-related and span types](https://learn.microsoft.com/dotnet/standard/memory-and-spans/)
- Microsoft Learn: [Memory<T> and Span<T> usage guidelines](https://learn.microsoft.com/dotnet/standard/memory-and-spans/memory-t-usage-guidelines)
- Microsoft Learn: [ref struct types](https://learn.microsoft.com/dotnet/csharp/language-reference/builtin-types/ref-struct)
- Microsoft Learn: [stackalloc expression](https://learn.microsoft.com/dotnet/csharp/language-reference/operators/stackalloc)
- Microsoft Learn: [What's new in C# 13](https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-13)
- Microsoft Learn: [What's new in C# 14](https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-14)
