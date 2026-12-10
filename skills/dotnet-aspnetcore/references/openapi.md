---
title: OpenAPI in ASP.NET Core
skill: dotnet-aspnetcore
tech:
  - aspnetcore
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/overview
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/aspnetcore-openapi
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/customize-openapi
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/include-metadata
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/openapi-comments
  - https://learn.microsoft.com/aspnet/core/fundamentals/openapi/using-openapi-documents
  - https://learn.microsoft.com/aspnet/core/tutorials/web-api-help-pages-using-swagger
  - https://learn.microsoft.com/aspnet/core/breaking-changes/11/microsoft-openapi-3x
license: CC-BY-4.0
---

# OpenAPI in ASP.NET Core

> Distilled from the official documentation with attribution (CC BY 4.0).

## Built-in Microsoft.AspNetCore.OpenApi (.NET 9+)

- Starting with .NET 9, ASP.NET Core generates OpenAPI documents itself through
  the `Microsoft.AspNetCore.OpenApi` package, for controller-based and Minimal
  API apps alike. The Web API template uses it, and Swashbuckle is no longer in
  the templates (it remains a community package).
- The package generates the document at runtime, serves it from an endpoint and
  exposes the transformer APIs that customize it. It supports JSON Schema draft
  2020-12, several documents per app, and trimming/native AOT.
- Version differences:
  - .NET 10: OpenAPI 3.1 documents by default and a dependency on
    `Microsoft.OpenApi` 2.x.
  - .NET 11: OpenAPI 3.2 by default (`OpenApiVersion` can be set back to 3.1 or
    3.0) and `Microsoft.OpenApi` 3.x, whose type changes often break existing
    transformer code.
- Build-time generation (commit the spec, spec-based tests): add
  `Microsoft.Extensions.ApiDescription.Server` and set
  `OpenApiGenerateDocumentsOnBuild=true`, optionally
  `OpenApiDocumentsDirectory`.

## AddOpenApi and MapOpenApi

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();                 // document name "v1"

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();                          // GET /openapi/v1.json
}

app.MapGet("/", () => "Hello world!");

app.Run();
```

- `AddOpenApi()` registers the document generator; `AddOpenApi("internal")`
  registers another named document.
- `MapOpenApi()` maps a regular endpoint at `/openapi/{documentName}.json`.
  `MapOpenApi("/openapi/{documentName}.yaml")` serves YAML and a custom route
  such as `/openapi/{documentName}/openapi.json` is allowed too.
- The document is regenerated on every request: use output caching
  (`CacheOutput()`) if generation is expensive, and `RequireAuthorization(...)`
  if the endpoint must not be public.
- `ShouldInclude` chooses which endpoints go into each document; by default it
  uses `ApiDescription.GroupName`, set with `WithGroupName("internal")`.
- `IOpenApiDocumentProvider` (injectable, .NET 10+) returns the document
  outside an HTTP request, for example to generate clients or validate
  contracts in the background.

## Document, operation and schema transformers

- Three kinds: document transformers (`IOpenApiDocumentTransformer`) see the
  whole document, operation transformers (`IOpenApiOperationTransformer`) see
  one path + HTTP method, and schema transformers (`IOpenApiSchemaTransformer`)
  see one schema.
- Register them inside `AddOpenApi(options => ...)` with
  `AddDocumentTransformer`, `AddOperationTransformer` and
  `AddSchemaTransformer`; each accepts a delegate, an instance or a
  DI-activated generic type.
- Execution order: schema transformers run first (when schemas are
  registered), then operation transformers (as operations are added), then
  document transformers (final pass). Within each group, registration order.
  With several documents, every document runs its own pipeline.
- Transformer contexts carry the document name, the related `ApiDescription`
  or `JsonTypeInfo`, and the `IServiceProvider`.

```csharp
builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer((document, context, ct) =>
    {
        document.Info = new OpenApiInfo { Title = "Checkout API", Version = "v1" };
        return Task.CompletedTask;
    });
    options.AddOperationTransformer((operation, context, ct) =>
    {
        operation.Responses ??= new OpenApiResponses();
        operation.Responses.Add("500", new OpenApiResponse { Description = "Internal server error" });
        return Task.CompletedTask;
    });
});
```

- Per-endpoint customization:
  `app.MapGet(...).AddOpenApiOperationTransformer(...)`.
- `GetOrCreateSchemaAsync` and `context.Document.AddComponent` (.NET 10+) let a
  transformer generate and register reusable schemas.
- Many OpenAPI objects are exposed through interfaces with get-only
  properties: cast to the concrete type (for example `IOpenApiParameter` to
  `OpenApiParameter`) to mutate them.
- In .NET 11, code written for `Microsoft.OpenApi` 2.x usually needs changes:
  extension values are `JsonNode` instead of `OpenApiString`, schema types are
  interfaces, and `OpenApiReference` was reshaped.

## Typed results and response metadata

- Returning `TypedResults.Ok(value)` from a route handler automatically adds
  the matching response to the document, because the result type implements
  `IEndpointMetadataProvider`.
- Common mappings: `Ok` 200, `Created` 201, `Accepted` 202, `NoContent` 204,
  `BadRequest`/`ValidationProblem` 400, `NotFound` 404, `Conflict` 409,
  `UnprocessableEntity` 422, `File` 200.
- Declare unions such as `Results<Ok<Todo>, NotFound>`: every declared type
  contributes metadata and the compiler rejects returning anything else.
- Explicit metadata: `.Produces<Todo>(200)`, `.ProducesProblem(500)` or
  `[ProducesResponseType]` (which also accepts a `Description`).
- `Produces`/`[ProducesResponseType]` only describe the endpoint; they do not
  constrain what the handler returns. `TypedResults` is what shapes it.
- .NET 11 keeps every `Produces` entry per status code (earlier versions kept
  only the last one); several types for the same content type become `anyOf`.

## XML comments

- Set `<GenerateDocumentationFile>true</GenerateDocumentationFile>`: `AddOpenApi()`
  then reads XML docs from the app assembly and from project references that
  also generate them. No further configuration is required.
- In .NET 10+ the implementation is a source generator shipped with the
  package: comments are analyzed at compile time and cached, so runtime cost is
  minimal.
- Supported tags: `<summary>`, `<remarks>`, `<param>`, `<returns>`,
  `<response code="...">`, `<example>`, `<deprecated>` and `<inheritdoc>`.
- `<response>` only describes a status code that the endpoint metadata already
  declares (from `TypedResults`, `Produces` or `[ProducesResponseType]`); it
  cannot add a new response.
- The generator only intercepts the standard `AddOpenApi` overloads with a
  literal document name. `AddOpenApi(documentName)` with a variable gets no XML
  support.
- XML files from referenced packages can be added as `AdditionalFiles`.

## Migrating from Swashbuckle

- Swap packages: remove `Swashbuckle.AspNetCore`, add
  `Microsoft.AspNetCore.OpenApi`.
- Services: `AddSwaggerGen()` becomes `AddOpenApi()`. The current template no
  longer calls `AddEndpointsApiExplorer()`.
- Pipeline: `UseSwagger()` / `UseSwaggerUI()` become `MapOpenApi()` plus an
  optional UI package in development.
- Extensibility: `IDocumentFilter`, `IOperationFilter` and `ISchemaFilter` map
  to document, operation and schema transformers respectively.
- `.WithOpenApi()` is deprecated since .NET 10 (diagnostic `ASPDEPR002`); use
  `AddOpenApiOperationTransformer(...)` instead.
- Never mix Swashbuckle's document generator with the built-in package in one
  project: you get two generators and duplicate endpoints, and both depend on
  `Microsoft.OpenApi` with different expected versions. At most keep the UI
  assets package.

## UI only in development

- The built-in package generates documents only; it ships no interactive UI.
- Swagger UI: `Swashbuckle.AspNetCore.SwaggerUi` (assets only) plus
  `app.UseSwaggerUI(options => options.SwaggerEndpoint("/openapi/v1.json", "v1"))`.
- Scalar: `Scalar.AspNetCore` plus `app.MapScalarApiReference()`.
- Gate both `MapOpenApi()` and the UI behind
  `app.Environment.IsDevelopment()`: documents and UIs expose the API surface
  and should not be public in production.
- The Authorize button comes from registering a security scheme (and a
  security requirement that applies it) with document/operation transformers;
  it describes authentication but does not implement it. Authentication and
  authorization are owned by dotnet-security: see
  [authentication and authorization](../../dotnet-security/references/authentication-authorization.md).

## Sources

- Microsoft Learn: [Overview of OpenAPI support in ASP.NET Core API apps](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/overview)
- Microsoft Learn: [Generate OpenAPI documents](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/aspnetcore-openapi)
- Microsoft Learn: [Customize OpenAPI documents](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/customize-openapi)
- Microsoft Learn: [Include OpenAPI metadata in an ASP.NET Core app](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/include-metadata)
- Microsoft Learn: [OpenAPI XML documentation comment support](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/openapi-comments)
- Microsoft Learn: [Use the generated OpenAPI documents](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/using-openapi-documents)
- Microsoft Learn: [ASP.NET Core web API documentation with Swagger / OpenAPI](https://learn.microsoft.com/aspnet/core/tutorials/web-api-help-pages-using-swagger)
- Microsoft Learn: [Breaking change: Microsoft.OpenApi upgraded to 3.x](https://learn.microsoft.com/aspnet/core/breaking-changes/11/microsoft-openapi-3x)
