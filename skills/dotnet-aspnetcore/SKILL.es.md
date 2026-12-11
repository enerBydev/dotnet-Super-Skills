---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-aspnetcore`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# ASP.NET Core

## Cuándo usarla

- Minimal APIs, controladores, enrutamiento, enlace de modelos y validación.
- Orden del middleware, hosting, configuración, entornos.
- Cableado de autenticación/autorización, OpenAPI, assets estáticos.
- Blazor es propiedad de `dotnet-blazor`; SignalR lo es de `dotnet-signalr`.

## Checklist

1. `Program.cs` es la fuente de verdad: revisa los servicios del builder, el
   orden del middleware y los mapeos de endpoints antes de responder.
2. Reproduce mentalmente el orden del pipeline: gana el primer middleware que
   escribe una respuesta.
3. Para "funciona en local, falla desplegado": revisa las fuentes de
   configuración, los nombres de entorno, los forwarded headers y la redirección
   a HTTPS.
4. Para "error de DI en un middleware": el middleware es singleton; los
   servicios scoped van en parámetros de `InvokeAsync`, no en el constructor
   (salvo con `IMiddleware`).

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/minimal-apis.md](references/minimal-apis.md) | Endpoints, enlace, validación, results, OpenAPI |
| [references/openapi.md](references/openapi.md) | OpenAPI integrado, AddOpenApi/MapOpenApi, transformers, comentarios XML, migración desde Swashbuckle |
| [references/middleware-hosting.md](references/middleware-hosting.md) | Orden del pipeline, hosting, configuración, servicios en segundo plano |

## Reglas de oro

- No añadas middleware "por si acaso": el orden es comportamiento.
- Enlaza la configuración con el patrón de opciones y valídala al arrancar.
- Prefiere las características integradas del framework objetivo antes que
  paquetes extra; comprueba el TFM primero.
- Todo endpoint que pueda fallar devuelve un resultado tipado o ProblemDetails.
