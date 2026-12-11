---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-ai`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# .NET AI (ML.NET, Microsoft.Extensions.AI, Semantic Kernel)

## Cuándo usarla

- **ML.NET**: tienes datos y necesitas un modelo entrenado (clasificación,
  regresión, detección de anomalías, recomendación, previsión, procesamiento de
  imágenes/texto), o necesitas consumir/exportar un modelo ONNX.
- **Microsoft.Extensions.AI (MEAI)**: tu aplicación llama a modelos de chat,
  embeddings o imágenes y quieres abstracciones neutras respecto al proveedor
  `IChatClient` / `IEmbeddingGenerator`, middleware y cableado de DI.
- **Semantic Kernel (SK)**: necesitas orquestación por encima del modelo:
  plugins, function calling automático, filtros, memoria con vector stores,
  agentes.

Para hospedar estos componentes en ASP.NET Core carga `dotnet-aspnetcore`; para
`IHttpClientFactory`/ciclos de vida de DI carga `dotnet-core`; para testing carga
`dotnet-testing`.

## Qué stack elegir

| Pregunta | Stack |
| --- | --- |
| Necesito predecir un valor o clase a partir de filas, imágenes o texto, y el modelo es mío | ML.NET |
| Necesito llamar a un LLM o a un modelo de embeddings desde el código de la app sin atarme a un proveedor | MEAI |
| Necesito que el modelo elija e invoque mis funciones, u orquestación de agentes en varios pasos | Semantic Kernel |
| Necesito acceso al modelo y orquestación a la vez | MEAI por debajo, SK encima |

El hub de .NET AI ahora también dirige los sistemas agénticos a Microsoft Agent
Framework; SK sigue documentado y soportado. La guía de decisión vive en
[references/semantic-kernel.md](references/semantic-kernel.md).

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/ml-dotnet.md](references/ml-dotnet.md) | MLContext, IDataView, pipelines, TrainTestSplit/Evaluate/CrossValidate, guardar/cargar, PredictionEnginePool, AutoML, ONNX |
| [references/microsoft-extensions-ai.md](references/microsoft-extensions-ai.md) | IChatClient, IEmbeddingGenerator, ChatMessage/ChatRole, GetResponseAsync, streaming, tool calling, middleware, DI |
| [references/semantic-kernel.md](references/semantic-kernel.md) | Kernel, conectores de chat, plugins y KernelFunction, KernelArguments, auto function calling, filtros, vector stores, agentes |

## Reglas de oro

1. **Las API keys nunca en el código.** Usa `dotnet user-secrets` en desarrollo,
   variables de entorno o un almacén de secretos en despliegue, y
   managed identity/tokens de Entra cuando el proveedor lo soporte.
2. **Pasa `CancellationToken`** por las llamadas de chat, embeddings,
   entrenamiento y carga de datos; las llamadas de IA dependen de la red y deben
   poder cancelarse.
3. **Coste y telemetría forman parte del diseño**: habilita el middleware de
   OpenTelemetry/logging, fija `ChatOptions` (modelo, max output tokens,
   temperatura) por llamada y cachea cuando el mismo prompt se repite.
4. **Carga modelos solo de fuentes de confianza**: la documentación marca como
   riesgo de seguridad cargar archivos de modelo ML.NET o modelos ONNX no
   confiables.
5. **No envíes secretos ni datos personales a los modelos**; redacta antes de la
   llamada o usa filtros/prompt filters de SK para PII.
6. **Mide antes de ajustar**: evalúa sobre datos reservados (métricas de ML.NET,
   preguntas golden, evals) antes de cambiar prompts, modelos o pipelines.
