---
title: Minimal APIs in ASP.NET Core
skill: dotnet-aspnetcore
tech:
  - aspnetcore
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/fundamentals/minimal-apis
  - https://learn.microsoft.com/aspnet/core/fundamentals/minimal-apis/parameter-binding
license: CC-BY-4.0
---

# Minimal APIs

## Shape

```csharp
var group = app.MapGroup("/orders").WithTags("Orders");

group.MapGet("/{id:int}", async (int id, IOrderRepository repo, CancellationToken ct) =>
{
    var order = await repo.FindAsync(id, ct);
    return order is null ? TypedResults.NotFound() : TypedResults.Ok(order);
});

group.MapPost("/", async (CreateOrderRequest request, IOrderService service, CancellationToken ct) =>
{
    var created = await service.CreateAsync(request, ct);
    return TypedResults.Created($"/orders/{created.Id}", created);
});
```

## Binding rules

- Complex types from the body by default (`[FromBody]` optional); `IFormFile`
  from form data.
- Simple types from the route if the name matches, otherwise from the query.
- `HttpContext`, `HttpRequest`, `HttpResponse`, `ClaimsPrincipal`,
  `CancellationToken`, `ILogger<T>`, `[FromServices]` services and
  `[FromHeader]`/`[FromQuery]` parameters are injected without attributes.
- `[AsParameters]` binds a DTO from multiple simple sources.
- Arrays and `StringValues` bind from the query.

## Results

- Return `TypedResults.Ok(value)`, `Created(...)`, `NotFound()`,
  `ValidationProblem(...)`; declare the union with
  `Results<Ok<T>, NotFound>` for OpenAPI.
- `IResult` implementations are testable without a server.
- Enable ProblemDetails: `builder.Services.AddProblemDetails()` and
  `app.UseExceptionHandler()`.

## Validation

- .NET 8: manual validation or a library (FluentValidation, MinimalApis
  filters). DataAnnotations do not run automatically in minimal APIs.
- Newer TFMs added built-in validation support (`AddValidation()` /
  `ValidationFilter`); check the target framework before promising it.
- Always return a `ValidationProblemDetails` with field errors.

## OpenAPI

- .NET 9+ ships `Microsoft.AspNetCore.OpenApi`:
  `builder.Services.AddOpenApi(); app.MapOpenApi();`.
- .NET 8 and earlier commonly use Swashbuckle. Do not mix both in one project.

## Cross-cutting

- Rate limiting: `AddRateLimiter` + `UseRateLimiter` (after routing).
- Output caching: `AddOutputCache` + `UseOutputCache` + `.CacheOutput()`.
- Auth: `.RequireAuthorization("policy")`; add `UseAuthentication` and
  `UseAuthorization` in the pipeline.
- Filters: `AddEndpointFilter` for validation/logging per endpoint or group.
- Cancellation: always accept `CancellationToken` in async handlers.

## Testing

```csharp
var app = new WebApplicationFactory<Program>().WithWebHostBuilder(b => { });
var client = app.CreateClient();
var response = await client.GetAsync("/orders/1");
```

`Program` must be reachable: add `public partial class Program { }` at the end
of `Program.cs` if your test project needs it.

## Sources

- Microsoft Learn: [Minimal APIs overview](https://learn.microsoft.com/aspnet/core/fundamentals/minimal-apis)
- Microsoft Learn: [Parameter binding in minimal APIs](https://learn.microsoft.com/aspnet/core/fundamentals/minimal-apis/parameter-binding)
