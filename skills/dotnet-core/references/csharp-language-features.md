---
title: Advanced C# language features
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/nullable-references
  - https://learn.microsoft.com/dotnet/csharp/language-reference/attributes/nullable-analysis
  - https://learn.microsoft.com/dotnet/csharp/language-reference/builtin-types/record
  - https://learn.microsoft.com/dotnet/csharp/language-reference/operators/patterns
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/instance-constructors
  - https://learn.microsoft.com/dotnet/csharp/language-reference/operators/collection-expressions
  - https://learn.microsoft.com/dotnet/csharp/language-reference/keywords/required
  - https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-version-history
  - https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-14
license: CC-BY-4.0
---

# Advanced C# language features

> Distilled from the official documentation with attribution (CC BY 4.0).

C# 8 to C# 14 features that change how everyday code is written. Async
semantics live in [async-await.md](async-await.md); spans in
[spans-and-memory.md](spans-and-memory.md).

## Nullable reference types (C# 8)

`string` and `string?` are both `System.String` at run time: the annotation is
a compile-time contract, and the compiler's null-state analysis is what
produces warnings.

- Two states per expression: **not-null** and **maybe-null**.
- Assignments set the state from the right-hand side; `if (x is not null)`
  narrows it inside the branch; early `return`/`throw` also narrows.
- The analysis does not look inside method bodies. When a method proves
  something about its arguments or return value, say it in the signature with
  the nullable analysis attributes.
- `<Nullable>enable</Nullable>` in the project file turns the context on;
  annotate public APIs and treat warnings as errors in new code.

```csharp
public static bool TryGet(string key, [NotNullWhen(true)] out string? value)
{
    value = _map.GetValueOrDefault(key);
    return value is not null;
}

// Caller: no warning inside the if, no '!' needed.
if (TryGet("k", out var v))
{
    Console.WriteLine(v.Length);
}
```

| Attribute | Contract |
| --- | --- |
| `NotNullWhen(true)` | argument is not null when the method returns `true` |
| `MaybeNullWhen(false)` | non-nullable argument may be null when the method returns `false` |
| `NotNullIfNotNull(nameof(x))` | return value is not null when `x` is not null |
| `MemberNotNull(nameof(_field))` | helper initializes the field before returning |
| `DoesNotReturn` / `DoesNotReturnIf(true)` | control never continues past the call |

`!` (null-forgiving operator) only silences the warning; it emits no runtime
check and can hide a real bug:

```csharp
string? maybeName = LookUpName(id);
int length = maybeName!.Length; // if LookUpName returned null: NullReferenceException
```

Pitfalls the analysis cannot catch: `default` structs and `new T[n]` arrays
leave non-nullable reference fields holding `null`.

## Records (C# 9+, record structs C# 10)

`record class` is a reference type, `record struct` a value type. Both get
compiler-synthesized value equality, `ToString`, and `with` support.

```csharp
public record Person(string FirstName, string LastName)
{
    public required string Email { get; init; }
}

var a = new Person("Ada", "Lovelace") { Email = "ada@example.com" };
var b = a with { LastName = "Byron" }; // a is unchanged
```

- **Positional properties**: parameters of a record's primary constructor
  become public `init` properties (`record struct`: read-write unless
  `readonly record struct`).
- **Value equality**: same run-time type and same member values. The
  synthesized `EqualityContract` compares run-time types, so a `Teacher`
  never equals a `Student` with identical data, even when both are held as a
  base `Person`.
- **`with`**: shallow copy plus initializer changes. Change a reference member
  and both copies see it.
- **Computed properties**: compute them on access (`=> ...`), never cache them
  during initialization, or a `with` expression copies a stale value.
- **`required`** (C# 11): the member must be set by an object initializer;
  constructors can opt out with `[SetsRequiredMembers]`.
- **Don't use records as EF Core entities**: EF needs reference equality for
  identity tracking.

## Pattern matching

```csharp
static string Describe(object value) => value switch
{
    null => "null",
    int { } n when n < 0 => "negative",
    int n => $"int {n}",
    string { Length: >= 5 } s => $"long string {s[..3]}...",
    ICollection<char> { Count: 0 } => "empty chars",
    not (double or float) => "other",
    _ => "float or double",
};
```

| Pattern | Example | Notes |
| --- | --- | --- |
| declaration / type | `if (o is string s)` | matches non-null and compatible type |
| constant | `x is null`, `n is 3` | `is null` never calls `operator ==` |
| relational | `n is >= 0 and < 10` | constants of numeric, char, enum type |
| logical | `not`, `and`, `or` | `not` binds first, then `and`, then `or` |
| property | `p is { X: 0, Y: > 0 }` | `is { }` tests non-null |
| positional | `p is (0, var y)` | uses `Deconstruct` |
| list / slice | `xs is [1, .., > 0]` | at most one `..` per list pattern |
| `var` / discard | `xs is var all` / `_` | `var` matches everything, including null |

- Parenthesize mixed logical patterns: `c is not (>= 'a' and <= 'z')` is not
  the same as `c is not >= 'a' and <= 'z'`.
- `switch` expressions must be exhaustive; a missing arm throws at run time
  and warns at compile time. Add `_ =>` when the type is open.
- A `Span<char>`/`ReadOnlySpan<char>` can be matched against a constant
  string, so parsing code can switch on text without allocating.

## Primary constructors (C# 12)

```csharp
public class Widget(string name, int width) : NamedItem(name)
{
    public Widget() : this("N/A", 1) { }
    public int Width => width; // width is captured in a private field
    // name is only forwarded to base: not captured.
}
```

- Parameters are in scope across the whole type body.
- A parameter referenced only in initializers and constructor calls is not
  captured. Any other use captures it in a private field behind the scenes.
- **Record difference**: with the `record` modifier the compiler synthesizes
  a public property per parameter (a **positional property**); a non-record
  primary constructor only captures a field.
- A class with a primary constructor has no implicit parameterless
  constructor. Every explicit constructor must chain with `this(...)`.
- A `struct` always has a parameterless constructor (zero-bit pattern). An
  explicit parameterless constructor must invoke the primary constructor.

## Collection expressions (C# 12)

```csharp
int[] a = [1, 2, 3];
List<string> names = ["Ada", "Grace"];
Span<byte> buffer = [0, 1, 2];           // may use stack storage
int[] combined = [.. a, 4, .. other];    // spread elements
```

- Target-typed: array, `Span<T>`/`ReadOnlySpan<T>`, `List<T>`, the common
  collection interfaces, and types with a `Create(ReadOnlySpan<T>)` builder
  marked `[CollectionBuilder]`.
- Unlike LINQ, a collection expression always materializes every element; it
  cannot represent a lazy or infinite sequence.
- The compiler picks the cheapest realization: `[]` can become
  `Array.Empty<T>()`, and span targets can be stack allocated.
- Not allowed where a compile-time constant is required (constants, default
  parameter values).
- When overloads are ambiguous, cast the expression to the intended type.
- C# 14 adds implicit conversions between `Span<T>`, `ReadOnlySpan<T>` and
  `T[]`, which makes span-based APIs compose more naturally.

## Version anchors

| Feature | Version |
| --- | --- |
| nullable reference types, switch expressions, property/positional patterns | C# 8 |
| records, `init`, relational/logical patterns | C# 9 |
| record structs | C# 10 |
| `required`, list patterns, generic math | C# 11 |
| primary constructors, collection expressions | C# 12 |
| `params` collections, `allows ref struct`, partial properties | C# 13 |
| `field`-backed properties, implicit span conversions, null-conditional assignment | C# 14 |

## Sources

- Microsoft Learn: [Nullable reference types](https://learn.microsoft.com/dotnet/csharp/nullable-references)
- Microsoft Learn: [Nullable static analysis attributes](https://learn.microsoft.com/dotnet/csharp/language-reference/attributes/nullable-analysis)
- Microsoft Learn: [Records](https://learn.microsoft.com/dotnet/csharp/language-reference/builtin-types/record)
- Microsoft Learn: [Patterns](https://learn.microsoft.com/dotnet/csharp/language-reference/operators/patterns)
- Microsoft Learn: [Instance constructors](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/instance-constructors)
- Microsoft Learn: [Collection expressions](https://learn.microsoft.com/dotnet/csharp/language-reference/operators/collection-expressions)
- Microsoft Learn: [required modifier](https://learn.microsoft.com/dotnet/csharp/language-reference/keywords/required)
- Microsoft Learn: [The history of C#](https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-version-history)
- Microsoft Learn: [What's new in C# 14](https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-14)
