---
title: Semantic Kernel
skill: dotnet-ai
tech:
  - semantic-kernel
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/semantic-kernel/overview/
  - https://learn.microsoft.com/semantic-kernel/concepts/kernel
  - https://learn.microsoft.com/semantic-kernel/concepts/plugins/index
  - https://learn.microsoft.com/semantic-kernel/concepts/plugins/adding-native-plugins
  - https://learn.microsoft.com/semantic-kernel/concepts/ai-services/chat-completion/index
  - https://learn.microsoft.com/semantic-kernel/concepts/ai-services/chat-completion/function-calling/index
  - https://learn.microsoft.com/semantic-kernel/concepts/enterprise-readiness/filters
  - https://learn.microsoft.com/semantic-kernel/concepts/vector-store-connectors/index
  - https://learn.microsoft.com/semantic-kernel/frameworks/agent/
  - https://learn.microsoft.com/dotnet/ai/dotnet-ai-ecosystem
license: CC-BY-4.0
---

# Semantic Kernel (SK)

> Distilled from the official documentation with attribution (CC BY 4.0).

## What it is

SK is a lightweight, open-source SDK (C#, Python, Java) for building AI agents
and integrating models into your code: "efficient middleware" between models
and your application. Version 1.0+ is available across C#, Python and Java, and
the docs describe it as enterprise-ready, with filters, telemetry and
connectors for many providers. In 2026 the .NET AI docs recommend MEAI for
app-level model access and Microsoft Agent Framework for agentic orchestration;
SK remains a documented, supported option for plugins, function calling and
vector memory.

## The Kernel

The kernel is the central object: a dependency-injection container for
**services** (chat completion, logging, HTTP) and **plugins** (functions the AI
can call). Almost every SK component retrieves services and plugins from it.

```csharp
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.SemanticKernel;
using Microsoft.SemanticKernel.Plugins.Core;

IKernelBuilder builder = Kernel.CreateBuilder();
builder.AddAzureOpenAIChatCompletion(
    deploymentName: "NAME_OF_YOUR_DEPLOYMENT",
    endpoint: endpoint,
    apiKey: apiKey);
builder.Services.AddLogging(c => c.AddDebug().SetMinimumLevel(LogLevel.Trace));
builder.Plugins.AddFromType<TimePlugin>();
Kernel kernel = builder.Build();
```

Prefer the DI path in apps:

```csharp
HostApplicationBuilder hostBuilder = Host.CreateApplicationBuilder(args);
IConfiguration config = hostBuilder.Configuration;

hostBuilder.Services.AddOpenAIChatCompletion(
    modelId: "gpt-4",
    apiKey: config["OpenAIKey"],
    serviceId: "default");

hostBuilder.Services.AddTransient(serviceProvider => new Kernel(serviceProvider));

var host = hostBuilder.Build();
Kernel kernel = host.Services.GetRequiredService<Kernel>();
```

The docs recommend registering the kernel as **transient**: it is extremely
lightweight, and the plugin collection is mutable, so a kernel per use is cheap
and safe. Configure services once (singleton) and create kernels around them.

## Chat completion connectors

`IChatCompletionService` is the chat abstraction:

```csharp
var chat = kernel.GetRequiredService<IChatCompletionService>();

ChatHistory history = [];
history.AddUserMessage("Hello, how are you?");
ChatMessageContent response = await chat.GetChatMessageContentAsync(history, kernel: kernel);

// Streaming
await foreach (var chunk in chat.GetStreamingChatMessageContentsAsync(history, kernel: kernel))
{
    Console.Write(chunk);
}
```

Connector packages: `Microsoft.SemanticKernel.Connectors.OpenAI`,
`.AzureOpenAI`, and others (Mistral, Google, Hugging Face, Azure AI Inference,
Ollama, ONNX, Amazon). Non-core connectors are experimental: the docs require
`#pragma warning disable SKEXP0070` (or the matching `SKEXP` id) and the
`--prerelease` flag. Keep experimental connectors behind an interface so you
can replace them.

Retrieving the service is optional - you can use a chat service directly
without adding it to a kernel, but you lose filters and function calling that
depend on the kernel.

## Plugins and functions

A plugin is a group of functions exposed to the AI. Three import paths:
native code, an OpenAPI specification, or an MCP server.

```csharp
using System.ComponentModel;
using Microsoft.SemanticKernel;

// LightModel is a plain model type (Id, Name, IsOn, Brightness, Hex).
public class LightsPlugin
{
    private readonly List<LightModel> _lights;

    public LightsPlugin(List<LightModel> lights) => _lights = lights;

    [KernelFunction("get_lights")]
    [Description("Gets a list of lights and their current state")]
    public Task<List<LightModel>> GetLightsAsync() => Task.FromResult(_lights);

    [KernelFunction("change_state")]
    [Description("Changes the state of the light")]
    public Task<LightModel?> ChangeStateAsync(LightModel changeState)
    {
        var light = _lights.FirstOrDefault(l => l.Id == changeState.Id);
        if (light is null) return Task.FromResult<LightModel?>(null);
        light.IsOn = changeState.IsOn;
        return Task.FromResult<LightModel?>(light);
    }
}
```

Register it:

```csharp
kernel.Plugins.AddFromType<LightsPlugin>("Lights");   // DI creates the instance
kernel.Plugins.AddFromObject(new LightsPlugin(lights)); // you control construction
```

- `KernelFunctionFactory.CreateFromMethod` builds functions dynamically;
  `KernelPluginFactory` builds whole plugins.
- Prompt functions (a template as a function) live alongside native functions
  in the same plugin collection.
- The docs recommend **snake_case** function and parameter names even in C#,
  because models are trained mostly on Python code.
- Descriptions are optional but drive selection quality: describe non-obvious
  functions and parameters, keep the schema small, and use enums/complex types
  instead of `string` where possible.

### KernelArguments and reserved parameters

Function parameters named `Kernel`, `KernelArguments`, `ILoggerFactory`,
`ILogger`, `IAIServiceSelector`, `CultureInfo`, `IFormatProvider` or
`CancellationToken` are **not advertised to the model**; SK fills them
automatically. If your function relies on `KernelArguments` instead of typed
parameters, your code owns the type conversions.

## Function calling

```csharp
using Microsoft.SemanticKernel.Connectors.OpenAI;

OpenAIPromptExecutionSettings settings = new()
{
    FunctionChoiceBehavior = FunctionChoiceBehavior.Auto()
};

ChatHistory history = [];
history.AddUserMessage("Please turn on the lamp");

ChatMessageContent result = await chat.GetChatMessageContentAsync(
    history, executionSettings: settings, kernel: kernel);
```

Auto function calling is the default behavior. The loop: SK serializes all
`[KernelFunction]` functions to JSON schema, sends them with the history, the
model answers with a message or tool calls, SK invokes the functions, returns
results to the model, and repeats until a message or the iteration limit is
reached. **The kernel must be passed** to `GetChatMessageContentAsync` for
function calling and filters to work.

Cost control: every function schema and every result is tokens. Expose only
the plugins the scenario needs (the docs cite a practical ceiling of ~10-20
tools), keep parameters primitive and few, and return only what the model needs.

## Filters

Three filter types, each with a context object and a `next` delegate:

| Filter | Interface | Runs |
| --- | --- | --- |
| Function invocation | `IFunctionInvocationFilter` | On every `KernelFunction` call - logging, retries, caching, overriding the result |
| Prompt render | `IPromptRenderFilter` | Before a prompt is rendered - inspect/modify the prompt, PII redaction, short-circuit |
| Auto function invocation | `IAutoFunctionInvocationFilter` | Inside automatic function calling - inspect results, terminate the loop |

```csharp
public sealed class LoggingFilter(ILogger logger) : IFunctionInvocationFilter
{
    public async Task OnFunctionInvocationAsync(
        FunctionInvocationContext context, Func<FunctionInvocationContext, Task> next)
    {
        logger.LogInformation("Invoking {Plugin}.{Function}",
            context.Function.PluginName, context.Function.Name);
        await next(context);   // required: without it the operation never runs
        logger.LogInformation("Invoked {Plugin}.{Function}",
            context.Function.PluginName, context.Function.Name);
    }
}

// Register via DI...
builder.Services.AddSingleton<IFunctionInvocationFilter, LoggingFilter>();
// ...or directly on the kernel
kernel.FunctionInvocationFilters.Add(new LoggingFilter(logger));
```

DI order is not guaranteed; add filters to the kernel properties when order
matters. `context.IsStreaming` tells you whether the result must be an
`IAsyncEnumerable<T>`.

## Vector stores and memory

The current abstraction is `Microsoft.Extensions.VectorData.Abstractions`
(from the .NET Foundation), shared with the rest of the .NET AI stack:

```csharp
public class Hotel
{
    [VectorStoreKey] public ulong HotelId { get; set; }
    [VectorStoreData(IsIndexed = true)] public string HotelName { get; set; }
    [VectorStoreData(IsFullTextIndexed = true)] public string Description { get; set; }
    [VectorStoreVector(Dimensions: 4, DistanceFunction = DistanceFunction.CosineSimilarity,
        IndexKind = IndexKind.Hnsw)] public ReadOnlyMemory<float>? DescriptionEmbedding { get; set; }
}

// e.g. CommunityToolkit.VectorData.Qdrant
var vectorStore = new QdrantVectorStore(new QdrantClient("localhost"), ownsClient: true);

var collection = vectorStore.GetCollection<ulong, Hotel>("skhotels");
await collection.EnsureCollectionExistsAsync();
await collection.UpsertAsync(hotel);

// searchVector: generated with an embedding model
await foreach (var hit in collection.SearchAsync(searchVector, top: 3))
{
    Console.WriteLine($"{hit.Record.HotelName}: {hit.Score}");
}
```

`VectorStore` manages collections; `VectorStoreCollection<TKey, TRecord>`
exposes upsert/get/delete/search (`IVectorSearchable<TRecord>`). Implementations
ship in separate packages (providers and the CommunityToolkit MEVD). The older
Memory Store connectors are labeled **legacy** by the docs; new RAG code should
use vector stores plus text search.

## Agents

SK's Agent Framework (`Microsoft.SemanticKernel.Agents.Core`,
`.Agents.OpenAI`, `.Agents.Orchestration`) provides `ChatCompletionAgent`,
assistant agents and orchestration. For new agentic systems, the .NET AI
ecosystem guide now points to Microsoft Agent Framework: use it when one-step
prompts become multi-step workflows with routing or handoffs. Choose
SK when you want its plugin/function-calling model and vector-store
integration; choose MAF when orchestration complexity is the core problem.
MEAI remains the model-access layer under either.

## Golden rules

- Keep secrets out of `Kernel.CreateBuilder()` calls: configuration,
  user-secrets or managed identity.
- Pass `CancellationToken` to every kernel, chat and function call.
- Make the kernel transient in DI; services and plugins can be singletons.
- Describe functions for the model, and keep the tool surface small.
- Treat experimental connectors (`SKEXP*`) as replaceable.

## Sources

- Microsoft Learn: [Introduction to Semantic Kernel](https://learn.microsoft.com/semantic-kernel/overview/)
- Microsoft Learn: [Understanding the kernel](https://learn.microsoft.com/semantic-kernel/concepts/kernel)
- Microsoft Learn: [Plugins in Semantic Kernel](https://learn.microsoft.com/semantic-kernel/concepts/plugins/index)
- Microsoft Learn: [Provide native code to your agents](https://learn.microsoft.com/semantic-kernel/concepts/plugins/adding-native-plugins)
- Microsoft Learn: [Add chat completion services](https://learn.microsoft.com/semantic-kernel/concepts/ai-services/chat-completion/index)
- Microsoft Learn: [Function calling with chat completion](https://learn.microsoft.com/semantic-kernel/concepts/ai-services/chat-completion/function-calling/index)
- Microsoft Learn: [Semantic Kernel filters](https://learn.microsoft.com/semantic-kernel/concepts/enterprise-readiness/filters)
- Microsoft Learn: [Semantic Kernel vector stores](https://learn.microsoft.com/semantic-kernel/concepts/vector-store-connectors/index)
- Microsoft Learn: [Semantic Kernel Agent Framework](https://learn.microsoft.com/semantic-kernel/frameworks/agent/)
- Microsoft Learn: [.NET + AI ecosystem tools and SDKs](https://learn.microsoft.com/dotnet/ai/dotnet-ai-ecosystem)
