---
title: Generics, constraints, variance and generic math
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/generics/constraints-on-type-parameters
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/generics/generic-methods
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/concepts/covariance-contravariance/
  - https://learn.microsoft.com/dotnet/csharp/programming-guide/concepts/covariance-contravariance/variance-in-generic-interfaces
  - https://learn.microsoft.com/dotnet/standard/generics/
  - https://learn.microsoft.com/dotnet/standard/generics/math
  - https://learn.microsoft.com/dotnet/csharp/language-reference/keywords/interface
  - https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-13
license: CC-BY-4.0
---

# Generics

> Distilled from the official documentation with attribution (CC BY 4.0).

Generics move type checks to compile time and avoid boxing value types. The
hard parts are constraint interactions, variance direction and inference.

## Constraints

```csharp
public sealed class Repository<T> where T : class, IEntity, new()
{
    private readonly List<T> _items = [];
    public T Create() => new();
    public void Add(T item) => _items.Add(item);
}
```

| Constraint | Type argument must be | Implies |
| --- | --- | --- |
| `struct` | non-nullable value type | `new()` |
| `class` | non-nullable reference type (nullable context) | |
| `class?` | any reference type, nullable or not | |
| `notnull` | non-nullable value or reference type | warning, not error, when violated |
| `unmanaged` | non-nullable unmanaged type | `struct` |
| `new()` | has a public parameterless constructor | must be last |
| `Base`, `Base?` | is or derives from the base type | |
| `IFace`, `IFace?` | implements the interface (any number) | |
| `U` | is or derives from the type argument `U` | |
| `default` | unconstrained override / explicit implementation | |
| `allows ref struct` | may be a `ref struct` (C# 13) | anti-constraint, must be last |

Ordering rules that the compiler enforces:

- At most one of `struct`, `class`, `class?`, `notnull`, `unmanaged`, first.
- A base-class constraint cannot be combined with any of those.
- `new()` cannot follow `struct` or `unmanaged`.
- `allows ref struct` follows every other constraint and cannot combine with
  `class`/`class?`.

Notes:

- `struct` already guarantees a parameterless constructor, so `struct, new()`
  does not compile.
- A type with `required` members cannot be used for a `new()` parameter,
  because generic code cannot set those members.
- Under `where T : class`, `==` is reference equality even if `T` is `string`
  and overloads `==`. Use `IEquatable<T>` when value equality is needed.
- `allows ref struct` is not inherited: `where S : T` does not let `S` be a
  `ref struct` unless `S` declares the anti-constraint itself.

## Variance

Variance controls whether a constructed generic type converts to another
construction of the same generic type:

| Declaration | Annotation | Conversion allowed |
| --- | --- | --- |
| `IEnumerable<out T>` | covariant | `IEnumerable<string>` to `IEnumerable<object>` |
| `IComparer<in T>` | contravariant | `IComparer<object>` to `IComparer<string>` |
| `List<T>` | invariant | neither |

- `out` may only appear in output positions (return values, read-only
  properties); `in` only in input positions (parameters).
- Variance works for reference types only: `IEnumerable<int>` does not
  convert to `IEnumerable<object>`.
- A class that implements a variant interface is still invariant: `List<string>`
  cannot convert to `List<object>` even though it implements
  `IEnumerable<T>`.
- Array covariance (`string[]` to `object[]`) exists but is not type safe:
  writing an `int` into the `object[]` view throws `ArrayTypeMismatchException`
  at run time.

## Generic math (C# 11 + .NET 7)

`System.Numerics` defines interfaces such as `INumber<TSelf>`, and C# 11
allows interfaces to declare `static abstract` members, so operators can be
part of the contract.

```csharp
static T Sum<T>(IEnumerable<T> values) where T : INumber<T>
{
    T total = T.Zero;
    foreach (T value in values) total += value;
    return total;
}

static T Parse<T>(string text) where T : IParsable<T>
    => T.Parse(text, CultureInfo.InvariantCulture);
```

- `INumber<TSelf>` is the "real number" interface; `INumberBase<TSelf>`
  covers the broader domain.
- `IParsable<T>`/`ISpanParsable<T>` and `IFormattable`/`ISpanFormattable`
  are the parsing/formatting contracts.
- Dispatch for static abstract members is resolved from the compile-time type
  of the expression, not the runtime type.
- Library authors use this to delete overloads per numeric type; app code
  mostly benefits indirectly.

## Inference

The compiler infers type arguments from the method arguments only:

```csharp
static T Max<T>(T a, T b) where T : IComparable<T> => a.CompareTo(b) >= 0 ? a : b;

int m = Max(3, 5);          // inferred int
var w = Max<int>(3, 5.0);   // explicit: second argument must convert to int
```

- It cannot infer from a constraint or from the return type alone: a generic
  method with no parameters needs explicit type arguments.
- Inference runs before overload resolution; only methods whose inference
  succeeded participate.
- Lambdas and collection expressions are target-typed: the parameter type
  often drives the inference, and `[with(...)]`-style arguments do not
  contribute element types.
- Prefer explicit type arguments when the call is ambiguous or when the
  compiler would pick a less specific type (for example `double` over
  `decimal`).

## Sources

- Microsoft Learn: [Constraints on type parameters](https://learn.microsoft.com/dotnet/csharp/programming-guide/generics/constraints-on-type-parameters)
- Microsoft Learn: [Generic methods](https://learn.microsoft.com/dotnet/csharp/programming-guide/generics/generic-methods)
- Microsoft Learn: [Covariance and contravariance](https://learn.microsoft.com/dotnet/csharp/programming-guide/concepts/covariance-contravariance/)
- Microsoft Learn: [Variance in generic interfaces](https://learn.microsoft.com/dotnet/csharp/programming-guide/concepts/covariance-contravariance/variance-in-generic-interfaces)
- Microsoft Learn: [Generics in .NET](https://learn.microsoft.com/dotnet/standard/generics/)
- Microsoft Learn: [Generic math](https://learn.microsoft.com/dotnet/standard/generics/math)
- Microsoft Learn: [interface keyword](https://learn.microsoft.com/dotnet/csharp/language-reference/keywords/interface)
- Microsoft Learn: [What's new in C# 13](https://learn.microsoft.com/dotnet/csharp/whats-new/csharp-13)
