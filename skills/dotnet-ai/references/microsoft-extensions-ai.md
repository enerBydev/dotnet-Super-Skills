---
title: Microsoft.Extensions.AI
skill: dotnet-ai
tech:
  - meai
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/ai/microsoft-extensions-ai
  - https://learn.microsoft.com/dotnet/ai/ichatclient
  - https://learn.microsoft.com/dotnet/ai/iembeddinggenerator
  - https://learn.microsoft.com/dotnet/ai/quickstarts/prompt-model
  - https://learn.microsoft.com/dotnet/ai/conceptual/embeddings
  - https://learn.microsoft.com/dotnet/ai/dotnet-ai-ecosystem
  - https://learn.microsoft.com/dotnet/ai/overview
license: CC-BY-4.0
---

# Microsoft.Extensions.AI (MEAI)

> Distilled from the official documentation with attribution (CC BY 4.0).

## What it is

MEAI is the provider-neutral abstraction layer for AI services in .NET:
`IChatClient` for chat, `IEmbeddingGenerator<TInput,TEmbedding>` for
embeddings, `IImageGenerator` (experimental) for images, plus middleware and
DI helpers. The low-level APIs were extracted from Semantic Kernel, so SK and
MEAI interoperate. MEAI is **not** an agent framework: it is the usual first
layer of an AI-enabled app.

## Packages

| Package | Contains |
| --- | --- |
| `Microsoft.Extensions.AI.Abstractions` | `IChatClient`, `IEmbeddingGenerator<,>`, `ChatMessage`, `ChatOptions`, ... |
| `Microsoft.Extensions.AI` | Depends on Abstractions; middleware, builders, DI extensions, caching, telemetry |
| Provider packages (e.g. `Microsoft.Extensions.AI.OpenAI`) | Concrete clients over a vendor SDK (`OpenAI`, `Azure.AI.OpenAI`, ...) |

Reference `Microsoft.Extensions.AI` in applications and
`Microsoft.Extensions.AI.Abstractions` in libraries that implement a client.
Chat clients are often obtained from a vendor client with `AsIChatClient()`
or registered directly.

## IChatClient

```csharp
using Microsoft.Extensions.AI;

IChatClient client = /* provider client */;

// Simple text prompt
ChatResponse response = await client.GetResponseAsync("What is AI?");

// Full conversation: system + user
Console.WriteLine(await client.GetResponseAsync(
[
    new ChatMessage(ChatRole.System, "You are a helpful AI assistant"),
    new ChatMessage(ChatRole.User, "What is AI?"),
]));
```

- `ChatMessage(ChatRole role, string content)` - roles: `System`, `User`,
  `Assistant`, `Tool`. Messages can carry multi-modal content (text, images,
  audio) and several content items.
- `GetResponseAsync` returns `ChatResponse` with `Messages`, a list of
  `ChatMessage` (usually one; the last message is the final one).
- The overloads accept a single string, a `ChatMessage`, or an
  `IEnumerable<ChatMessage>` plus optional `ChatOptions` and
  `CancellationToken`.

### Streaming

```csharp
await foreach (ChatResponseUpdate update in client.GetStreamingResponseAsync("What is AI?"))
{
    Console.Write(update);
}
```

`GetStreamingResponseAsync` returns `IAsyncEnumerable<ChatResponseUpdate>`;
`updates.ToChatResponse()` composes them back into one `ChatResponse`.

### Conversation state

For stateless services you own the history:

```csharp
List<ChatMessage> history = [];
while (true)
{
    history.Add(new ChatMessage(ChatRole.User, Console.ReadLine()));
    ChatResponse response = await client.GetResponseAsync(history);
    history.AddMessages(response);
}
```

For stateful services set `ChatOptions.ConversationId`; copy
`ChatResponse.ConversationId` into the options for the next turn and drop the
local history. Check whether the response carries an id to decide which mode
to use.

## ChatOptions

Per-call settings: `Temperature`, `MaxOutputTokens`, `ModelId`, `Tools`,
`ConversationId`, `AdditionalProperties` (weakly typed provider parameters) and
`RawRepresentationFactory` (provider-specific options object). Defaults can be
configured once in the pipeline:

```csharp
client = client.AsBuilder()
    .ConfigureOptions(options => options.ModelId ??= "phi3")
    .Build();
```

## Tool calling

```csharp
string GetCurrentWeather() => Random.Shared.NextDouble() > 0.5 ? "It's sunny" : "It's raining";

client = client.AsBuilder()
    .UseFunctionInvocation()
    .Build();

ChatOptions options = new() { Tools = [AIFunctionFactory.Create(GetCurrentWeather)] };

await foreach (var update in client.GetStreamingResponseAsync("Should I wear a rain coat?", options))
{
    Console.Write(update);
}
```

- `AIFunctionFactory.Create(method)` wraps a .NET method as an `AIFunction`
  and generates its schema from the method signature.
- `FunctionInvokingChatClient` (added by `UseFunctionInvocation`) executes the
  functions the model requests and sends results back, looping until the model
  answers.
- The model must support tool calling; the tool definitions consume tokens on
  every request.

## Middleware pipeline

```csharp
// providerClient: any IChatClient from a provider package
// loggerFactory: ILoggerFactory from DI
IChatClient client = new ChatClientBuilder(providerClient)
    .UseDistributedCache(new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions())))
    .UseFunctionInvocation()
    .UseOpenTelemetry(sourceName: "MyApp", configure: c => c.EnableSensitiveData = false)
    .UseLogging(loggerFactory)
    .Build();
```

- `ChatClientBuilder` composes `IChatClient` layers; order matters (what is
  cached, what is traced, what sees tool calls).
- Built-in layers: `UseDistributedCache`, `UseFunctionInvocation`,
  `UseOpenTelemetry`, `UseLogging`, plus options configuration.
- `OpenTelemetryChatClient` follows the OpenTelemetry semantic conventions for
  generative AI. `EnableSensitiveData` should stay off in production (it logs
  prompt/response content).
- Custom middleware: derive from `DelegatingChatClient` and override only what
  you need, or use the delegate-based `Use` overloads. Expose a `Use*`
  extension method so it composes like the built-ins.

## Dependency injection

```csharp
var builder = Host.CreateApplicationBuilder();

builder.Services.AddDistributedMemoryCache();
// OllamaApiClient comes from the OllamaSharp package (as in the official docs)
builder.Services.AddChatClient(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache()
    .UseFunctionInvocation()
    .UseOpenTelemetry();

var host = builder.Build();
IChatClient chatClient = host.Services.GetRequiredService<IChatClient>();
```

Keyed registrations allow several differently configured pipelines in one app.
In ASP.NET Core the same `builder.Services` is the web builder's services.

## IEmbeddingGenerator

```csharp
IEmbeddingGenerator<string, Embedding<float>> generator = /* provider */;

GeneratedEmbeddings<Embedding<float>> embeddings =
    await generator.GenerateAsync(["What is AI?", "What is .NET?"]);

foreach (Embedding<float> embedding in embeddings)
{
    ReadOnlyMemory<float> vector = embedding.Vector;
}

// Single input accelerator
ReadOnlyMemory<float> one = await generator.GenerateVectorAsync("What is AI?");
```

- `TInput` is the input type (usually `string`) and `TEmbedding` derives from
  `Embedding`; `Embedding<float>` exposes `Vector` as
  `ReadOnlyMemory<float>`.
- `EmbeddingGeneratorBuilder<string, Embedding<float>>` adds
  `UseDistributedCache()` and `UseOpenTelemetry()` like the chat builder.
- Custom middleware derives from `DelegatingEmbeddingGenerator<TInput,TEmbedding>`.
- Embeddings are used for semantic search, RAG, classification and clustering;
  store vectors in a vector database (see `Microsoft.Extensions.VectorData` in
  the ecosystem docs). Choose the embedding model deliberately - vector
  dimensions and model must match between indexing and querying.

## Secrets (verified in the quickstart)

```bash
dotnet user-secrets init
dotnet user-secrets set OpenAIKey <your-key>
dotnet user-secrets set ModelName <your-model>
```

The quickstart reads them through `Microsoft.Extensions.Configuration` and
constructs the client from them; never commit keys. For Azure OpenAI it uses
`DefaultAzureCredential` instead of a key.

## Pitfalls

- Forgetting to add the response messages to the history (stateless providers).
- Setting `MaxOutputTokens`/temperature globally when only one call needs it.
- Enabling `EnableSensitiveData` in production telemetry.
- Assuming tool calling works with every model - check provider support.
- Re-creating clients per call instead of registering them in DI.

## Sources

- Microsoft Learn: [Microsoft.Extensions.AI libraries](https://learn.microsoft.com/dotnet/ai/microsoft-extensions-ai)
- Microsoft Learn: [Use the IChatClient interface](https://learn.microsoft.com/dotnet/ai/ichatclient)
- Microsoft Learn: [Use the IEmbeddingGenerator interface](https://learn.microsoft.com/dotnet/ai/iembeddinggenerator)
- Microsoft Learn: [Quickstart: Connect to and prompt an AI model](https://learn.microsoft.com/dotnet/ai/quickstarts/prompt-model)
- Microsoft Learn: [How embeddings extend your AI model's reach](https://learn.microsoft.com/dotnet/ai/conceptual/embeddings)
- Microsoft Learn: [.NET + AI ecosystem tools and SDKs](https://learn.microsoft.com/dotnet/ai/dotnet-ai-ecosystem)
- Microsoft Learn: [Develop .NET apps with AI features](https://learn.microsoft.com/dotnet/ai/overview)
