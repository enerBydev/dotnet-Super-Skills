---
title: Source generators and analyzers
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/roslyn-sdk/
  - https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.iincrementalgenerator
  - https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.isourcegenerator
  - https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.incrementalgeneratorinitializationcontext
  - https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.syntaxvalueprovider.forattributewithmetadataname
  - https://learn.microsoft.com/dotnet/core/project-sdk/msbuild-props
  - https://learn.microsoft.com/dotnet/core/extensions/logging/source-generation
  - https://learn.microsoft.com/dotnet/standard/serialization/system-text-json/source-generation
  - https://learn.microsoft.com/dotnet/standard/base-types/regular-expression-source-generators
  - https://learn.microsoft.com/dotnet/csharp/language-reference/compiler-messages/source-generator-errors
license: CC-BY-4.0
---

# Source generators and analyzers

> Distilled from the official documentation with attribution (CC BY 4.0).

## Generator vs analyzer

| | Analyzer | Source generator |
| --- | --- | --- |
| Runs | during compilation | during compilation |
| Reads | syntax + semantic model | compilation, syntax, additional files |
| Produces | diagnostics, code fixes, refactorings | new C# source added to the compilation |
| Typical use | enforce style, flag misuse | generate boilerplate, fast-path serializers, regex implementations |

Both are Roslyn extensions packaged as analyzer assemblies; a generator cannot
change existing source, only add to the compilation (interceptors are the
experimental exception).

## ISourceGenerator vs IIncrementalGenerator

`ISourceGenerator` has `Initialize(GeneratorInitializationContext)` and
`Execute(GeneratorExecutionContext)`. It runs over the full compilation on
every generation pass.

`IIncrementalGenerator` (available since Roslyn 4.0, i.e.
`Microsoft.CodeAnalysis.Common` 4.0.1) exposes a single
`Initialize(IncrementalGeneratorInitializationContext)` and models generation
as a pipeline of value providers. The driver caches each node: when a file
changes, only the pipeline nodes whose inputs changed re-execute. New
generators should implement `IIncrementalGenerator`; `ISourceGenerator` can
be adapted with `AsIncrementalGenerator()` when needed.

```csharp
[Generator]
public sealed class MarkerGenerator : IIncrementalGenerator
{
    public void Initialize(IncrementalGeneratorInitializationContext context)
    {
        // 1. Run once, before everything else: emit attribute definitions.
        context.RegisterPostInitializationOutput(static ctx =>
            ctx.AddSource("MarkerAttribute.g.cs",
                SourceText.From("namespace MyLib; [System.AttributeUsage(...)] internal sealed class MarkerAttribute : System.Attribute { }", Encoding.UTF8)));

        // 2. Incremental pipeline: attribute target -> model.
        IncrementalValuesProvider<string> names = context.SyntaxProvider
            .ForAttributeWithMetadataName(
                "MyLib.MarkerAttribute",
                static (node, _) => node is ClassDeclarationSyntax,
                static (ctx, _) => ((INamedTypeSymbol)ctx.TargetSymbol).Name)
            .Where(static name => name is not null);

        // 3. Emit only when a model value changes.
        context.RegisterSourceOutput(names, static (spc, name) =>
            spc.AddSource($"{name}.g.cs",
                SourceText.From($"partial class {name} {{ public static string Name => \"{name}\"; }}", Encoding.UTF8)));
    }
}
```

Pipeline pieces:

- `RegisterPostInitializationOutput`: invoked once, before any other source
  generation; use it for attributes the rest of the pipeline (or user code)
  needs. `AddEmbeddedAttributeDefinition()` marks generated types internal.
- `ForAttributeWithMetadataName`: filters syntax nodes by a fully-qualified
  attribute metadata name (including the `Attribute` suffix) and gives the
  transform a `GeneratorAttributeSyntaxContext` (Roslyn 4.3+). Much cheaper
  than matching every node yourself with `CreateSyntaxProvider`.
- `Combine`/`Collect`: join providers (for example compilation + all
  discovered models) before `RegisterSourceOutput`.
- Keep pipeline models small, immutable and equatable: records with value
  equality let the driver skip unchanged outputs. Do not store
  `Compilation` or symbols in a model.

## Project setup

- Reference the generator project as an analyzer:
  `<ProjectReference Include="..\Gen\Gen.csproj" OutputItemType="Analyzer" ReferenceOutputAssembly="false" />`.
  Source generators load as analyzer assemblies, so the consuming project
  must not reference the generator at run time.
- Reference `Microsoft.CodeAnalysis.CSharp` (and `Common`) with
  `PrivateAssets="all"` so the compiler assemblies do not flow to consumers.
- Target `netstandard2.0` for broad host compatibility (Visual Studio and the
  .NET SDK).
- `[Generator]` attribute on the type is what the driver discovers.

## Inspecting generated source

```xml
<PropertyGroup>
  <EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>
  <CompilerGeneratedFilesOutputPath>Generated</CompilerGeneratedFilesOutputPath>
</PropertyGroup>
<ItemGroup>
  <Compile Remove="$(CompilerGeneratedFilesOutputPath)\**\*.cs" />
</ItemGroup>
```

By default generated output lives only in memory. `EmitCompilerGeneratedFiles`
writes it under `obj/<Configuration>/<tfm>/generated` (or the configured
path), which makes it inspectable, debuggable and diffable. Exclude the
directory from `Compile` when you put it inside the source tree, or the next
build compiles the files twice.

In the IDE, "Go To Definition" on a partial method or property jumps into the
generated code, and the file also appears under Dependencies > Analyzers.

## Real generators you already use

### [GeneratedRegex] (System.Text.RegularExpressions)

.NET 7 introduced the `RegexGenerator` source generator. Write a partial
method (or, since .NET 9 and C# 13 partial properties, a partial property):

```csharp
[GeneratedRegex("abc|def", RegexOptions.IgnoreCase, "en-US")]
private static partial Regex AbcOrDef();

private static bool Match(string text) => AbcOrDef().IsMatch(text);
```

The generator emits a `Regex`-derived implementation specialized for the
pattern, with all the throughput benefits of `RegexOptions.Compiled` and none
of its startup cost. `RegexOptions.Compiled` is ignored in the generated
version. Prefer it whenever the pattern is known at compile time.

### JsonSerializerContext (System.Text.Json)

```csharp
[JsonSourceGenerationOptions(WriteIndented = true)]
[JsonSerializable(typeof(WeatherForecast))]
internal partial class WeatherContext : JsonSerializerContext { }

string json = JsonSerializer.Serialize(forecast, WeatherContext.Default.WeatherForecast);
```

The context class is partial and derives from `JsonSerializerContext`; the
generator emits `JsonTypeInfo<T>` metadata and (optionally) fast-path
serializers. This is the trim- and Native-AOT-safe way to use System.Text.Json:
reflection-based serialization can break under trimming, while the
source-generated resolver cannot. `GenerationMode` selects metadata-based,
serialization-optimization or both.

### [LoggerMessage] (Microsoft.Extensions.Logging)

```csharp
public static partial class Log
{
    [LoggerMessage(EventId = 0, Level = LogLevel.Critical,
        Message = "Could not open socket to `{HostName}`")]
    public static partial void CouldNotOpenSocket(ILogger logger, string hostName);
}
```

The generator implements the partial logging method without boxing or
temporary allocations. Constraints: the method must be `partial` and return
`void`; parameter names cannot start with `_`; no `params`, `scoped`, `out`
or `ref struct` parameters; a static method needs an `ILogger` parameter,
an instance method takes it from an `ILogger` field (or, since .NET 9, a
primary constructor parameter). The containing type and method must be
partial, and the compiler must be C# 9 or later.

## Debugging

| Symptom | Meaning / fix |
| --- | --- |
| CS8784 | generator threw in `Initialize`; exception details are in the build output |
| CS8785 | generator threw while producing source |
| CS9057 | generator references a newer Roslyn than the host compiler; align versions |
| CS8032 | analyzer instance can't be created (missing dependency, bad constructor) |
| generator seems not to run | check the analyzer reference, `[Generator]`, and `EmitCompilerGeneratedFiles` output |

Set breakpoints in generator code and build the consuming project, or unit
test the generator by running the driver over sample source. Generated files
written with `EmitCompilerGeneratedFiles` can be stepped through like normal
C#.

## Sources

- Microsoft Learn: [.NET Compiler Platform SDK (Roslyn APIs)](https://learn.microsoft.com/dotnet/csharp/roslyn-sdk/)
- Microsoft Learn: [IIncrementalGenerator](https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.iincrementalgenerator)
- Microsoft Learn: [ISourceGenerator](https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.isourcegenerator)
- Microsoft Learn: [IncrementalGeneratorInitializationContext](https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.incrementalgeneratorinitializationcontext)
- Microsoft Learn: [SyntaxValueProvider.ForAttributeWithMetadataName](https://learn.microsoft.com/dotnet/api/microsoft.codeanalysis.syntaxvalueprovider.forattributewithmetadataname)
- Microsoft Learn: [MSBuild properties for Microsoft.NET.Sdk](https://learn.microsoft.com/dotnet/core/project-sdk/msbuild-props)
- Microsoft Learn: [Compile-time logging source generation](https://learn.microsoft.com/dotnet/core/extensions/logging/source-generation)
- Microsoft Learn: [System.Text.Json source generation](https://learn.microsoft.com/dotnet/standard/serialization/system-text-json/source-generation)
- Microsoft Learn: [.NET regular expression source generators](https://learn.microsoft.com/dotnet/standard/base-types/regular-expression-source-generators)
- Microsoft Learn: [Errors and warnings associated with source generators](https://learn.microsoft.com/dotnet/csharp/language-reference/compiler-messages/source-generator-errors)
