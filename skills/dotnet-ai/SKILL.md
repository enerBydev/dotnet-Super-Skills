---
name: dotnet-ai
description: >
  AI and machine learning in .NET: ML.NET (MLContext, IDataView, training
  pipelines, AutoML, ONNX), Microsoft.Extensions.AI (IChatClient,
  IEmbeddingGenerator, chat, embeddings, middleware, dependency injection) and
  Semantic Kernel (Kernel, plugins, KernelFunction, KernelArguments, function
  calling, filters, vector stores, agents). Úsala para entrenar o evaluar
  modelos con ML.NET, integrar chat o embeddings con IChatClient, y orquestar
  plugins o agentes con Semantic Kernel.
metadata:
  tech:
    - ml-dotnet
    - meai
    - semantic-kernel
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# .NET AI (ML.NET, Microsoft.Extensions.AI, Semantic Kernel)

## When to use

- **ML.NET**: you have data and need a trained model (classification,
  regression, anomaly detection, recommendation, forecasting, image/text
  processing), or you need to consume/export an ONNX model.
- **Microsoft.Extensions.AI (MEAI)**: your app calls chat, embedding or image
  models and you want provider-neutral `IChatClient` /
  `IEmbeddingGenerator` abstractions, middleware, and DI wiring.
- **Semantic Kernel (SK)**: you need orchestration on top of the model -
  plugins, automatic function calling, filters, vector-store memory, agents.

For ASP.NET Core hosting of these components load `dotnet-aspnetcore`; for
`IHttpClientFactory`/DI lifetimes load `dotnet-core`; for testing load
`dotnet-testing`.

## Which stack

| Question | Stack |
| --- | --- |
| I need to predict a value or class from rows, images or text, and own the model | ML.NET |
| I need to call an LLM or embedding model from app code and stay provider-agnostic | MEAI |
| I need the model to choose and invoke my functions, or multi-step agent orchestration | Semantic Kernel |
| I need both model access and orchestration | MEAI underneath, SK on top |

The .NET AI hub now points agentic systems to Microsoft Agent Framework as
well; SK remains documented and supported. The decision guide lives in
[references/semantic-kernel.md](references/semantic-kernel.md).

## References

| File | Load when |
| --- | --- |
| [references/ml-dotnet.md](references/ml-dotnet.md) | MLContext, IDataView, pipelines, TrainTestSplit/Evaluate/CrossValidate, save/load, PredictionEnginePool, AutoML, ONNX |
| [references/microsoft-extensions-ai.md](references/microsoft-extensions-ai.md) | IChatClient, IEmbeddingGenerator, ChatMessage/ChatRole, GetResponseAsync, streaming, tool calling, middleware, DI |
| [references/semantic-kernel.md](references/semantic-kernel.md) | Kernel, chat connectors, plugins and KernelFunction, KernelArguments, auto function calling, filters, vector stores, agents |

## Golden rules

1. **API keys never in code.** Use `dotnet user-secrets` in development,
   environment variables or a secret store in deployment, and managed
   identity/Entra tokens when the provider supports them.
2. **Pass `CancellationToken`** through chat, embedding, training and data
   loading calls; AI calls are network-bound and must be cancellable.
3. **Cost and telemetry are part of the design**: enable OpenTelemetry/logging
   middleware, set `ChatOptions` (model, max output tokens, temperature) per
   call, and cache when the same prompt repeats.
4. **Only load models from trusted sources** - the docs flag loading
   untrusted ML.NET model files or ONNX models as a security risk.
5. **Do not send secrets or personal data to models**; redact before the call
   or use filters/SK prompt filters for PII.
6. **Measure before tuning**: evaluate on held-out data (ML.NET metrics,
   golden questions, evals) before changing prompts, models or pipelines.
