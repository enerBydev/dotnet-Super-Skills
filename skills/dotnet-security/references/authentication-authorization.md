---
title: Authentication and authorization
skill: dotnet-security
tech:
  - aspnetcore
  - security
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/security/authentication/
  - https://learn.microsoft.com/aspnet/core/security/authentication/configure-jwt-bearer-authentication
  - https://learn.microsoft.com/aspnet/core/security/authentication/configure-oidc-web-authentication
  - https://learn.microsoft.com/aspnet/core/security/authentication/jwt-authn
  - https://learn.microsoft.com/aspnet/core/security/authorization/introduction
  - https://learn.microsoft.com/aspnet/core/security/authorization/policies
  - https://learn.microsoft.com/aspnet/core/security/authorization/claims
license: CC-BY-4.0
---

# Authentication and authorization

Authentication answers *who* the caller is (it produces a `ClaimsPrincipal`);
authorization answers *what* that caller may do. Registering authentication
does **not** restrict access to endpoints: you also need the authorization
middleware and metadata (`[Authorize]`, `RequireAuthorization`, a fallback
policy).

## Schemes and defaults

A *scheme* is a name bound to an authentication handler plus its options.

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options => builder.Configuration.Bind("JwtSettings", options))
    .AddCookie(CookieAuthenticationDefaults.AuthenticationScheme);
```

- `AddAuthentication(scheme)` sets the default scheme used when a request
  doesn't ask for a specific one.
- When exactly one scheme is registered it becomes `DefaultScheme`
  automatically. `AppContext.SetSwitch("Microsoft.AspNetCore.Authentication.SuppressAutoDefaultScheme")`
  disables that behavior.
- With several schemes and no default, `[Authorize]` without a scheme throws
  `InvalidOperationException: No authenticationScheme was specified, and there was no DefaultAuthenticateScheme found.`.
  `[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]`
  selects one explicitly.
- `AddAuthentication` can be called several times (Identity does it
  internally): options delegates run in registration order and each one
  overwrites only the properties it assigns. Registering the same scheme name
  twice throws `InvalidOperationException`.
- Pipeline order: `UseRouting` -> `UseAuthentication` -> `UseAuthorization`.

Every scheme exposes three actions:

| Action | Trigger | Typical result |
| --- | --- | --- |
| Authenticate | Decides the identity from the request | Cookie -> principal; JWT -> validated claims |
| Challenge | Unauthenticated caller hits a protected resource | Cookie -> redirect to login; JWT -> `401` + `WWW-Authenticate: Bearer` |
| Forbid | Authenticated caller is not allowed | Cookie -> access-denied page; JWT -> `403` |

## JWT bearer for APIs

Package: `Microsoft.AspNetCore.Authentication.JwtBearer`.

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.Authority = builder.Configuration["Api:Authority"];
        options.Audience = builder.Configuration["Api:Audience"];
        options.MapInboundClaims = false; // keep short claim names (sub, roles)
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateIssuerSigningKey = true,
            ValidIssuers = builder.Configuration.GetSection("Api:ValidIssuers").Get<string[]>(),
            ValidAudiences = builder.Configuration.GetSection("Api:ValidAudiences").Get<string[]>()
        };
    });
```

An API must fully validate: signature (trust and integrity), issuer, audience
and token expiration. If any of them fails, return `401`. OAuth 2.0 access
tokens require `iss`, `exp`, `aud`, `sub`, `client_id`, `iat` and `jti`.

- Don't create your own access tokens in production: use OpenID Connect or an
  OAuth flow. `dotnet user-jwts create` is a development-only helper that
  stores its signing key through the user-secrets infrastructure.
- Asymmetric signing keys are the norm; the API validates with the public key
  from the provider's metadata endpoint.
- The HTTP header format is always `Authorization: Bearer <token>`
  (RFC 6750), even for a custom scheme name. Use `JwtBearerEvents.OnMessageReceived`
  only if a client truly cannot use that format.
- Multiple issuers: separate APIs, or `AddPolicyScheme` to pick a scheme from
  the token. Never accept any issuer "because it is easier".
- Secure APIs must not redirect to the identity provider: the client app is
  responsible for obtaining the token.
- Don't deploy Swagger UI or test token flows with weakened security to
  production.

`401 Unauthorized` means the token is missing/invalid (signature, expired,
wrong claims). `403 Forbidden` means the token is valid but the caller lacks
permission. RFC 9110 requires a `WWW-Authenticate` header on a 401.

## OIDC for web apps (cookie + OpenID Connect)

For a browser app, authenticate the user with OIDC and keep the session in a
cookie. Use a confidential client with the code flow and PKCE: public OIDC
clients are no longer recommended for web apps.

```csharp
builder.Services.AddAuthentication(options =>
{
    options.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
})
.AddCookie()
.AddOpenIdConnect(options =>
{
    options.Authority = builder.Configuration["OpenIDConnectSettings:Authority"];
    options.ClientId = builder.Configuration["OpenIDConnectSettings:ClientId"];
    options.ClientSecret = builder.Configuration["OpenIDConnectSettings:ClientSecret"];
    options.SignInScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    options.ResponseType = OpenIdConnectResponseType.Code;
    options.SaveTokens = true;
    options.GetClaimsFromUserInfoEndpoint = true;
    options.MapInboundClaims = false;
});
```

- The OIDC handler performs challenges and sign-out; the cookie keeps the
  session.
- `SaveTokens = true` stores tokens in the cookie; retrieve them with
  `HttpContext.GetTokenAsync("access_token")`. It does not refresh them
  automatically, and the cookie grows with every saved token.
- From .NET 9, Pushed Authorization Requests (PAR, RFC 9126) are used by
  default when the provider supports them.
- Sign out both layers: `SignOut` with the cookie scheme *and* the OIDC scheme,
  and register the signed-out callback path (`/signout-callback-oidc` by
  default) with the provider.
- Never put the client secret in `appsettings.json`: user secrets in
  development, Key Vault/managed identity in production.
- `IdentityModelEventSource.ShowPII = true` is for local debugging only; never
  deploy it.

## Policies, requirements and handlers

Use policies instead of scattering claim checks. A policy is one or more
*requirements*; a handler evaluates each requirement against the user.

```csharp
// Marker requirement with a parameter
public class MinimumAgeRequirement(int minimumAge) : IAuthorizationRequirement
{
    public int MinimumAge { get; } = minimumAge;
}

// One handler per requirement
public class MinimumAgeHandler : AuthorizationHandler<MinimumAgeRequirement>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, MinimumAgeRequirement requirement)
    {
        var dobClaim = context.User.FindFirst(c => c.Type == ClaimTypes.DateOfBirth);
        if (dobClaim is null) return Task.CompletedTask;

        var dob = Convert.ToDateTime(dobClaim.Value);
        var age = DateTime.Today.Year - dob.Year;
        if (dob > DateTime.Today.AddYears(-age)) age--;

        if (age >= requirement.MinimumAge) context.Succeed(requirement);
        return Task.CompletedTask;
    }
}

// Registration
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AtLeast21", policy => policy.Requirements.Add(new MinimumAgeRequirement(21)));
builder.Services.AddSingleton<IAuthorizationHandler, MinimumAgeHandler>();
```

Semantics that matter:

- Multiple requirements in one policy are **AND**: all must succeed.
- Multiple handlers for the same requirement are **OR**: any one succeeding is
  enough.
- A handler reports success with `context.Succeed(requirement)`. It does not
  need to report failure (another handler may succeed). `context.Fail()` forces
  failure even if another handler succeeds.
- `InvokeHandlersAfterFailure` defaults to `true`, so all handlers run even
  after a failure. Handlers can run in any order: never depend on their order.
- Handlers run even when authentication failed: check
  `context.User.Identity?.IsAuthenticated` before trusting claims.
- A class can implement both `IAuthorizationRequirement` and
  `IAuthorizationHandler`; the built-in `PassThroughAuthorizationHandler` then
  makes it self-contained (fine for simple rules).
- Register handlers in DI; a `Func` via `RequireAssertion` is enough for simple
  policies.

Apply a policy: `[Authorize(Policy = "AtLeast21")]`,
`.RequireAuthorization("AtLeast21")` on an endpoint, or
`RequireAuthorization(p => p.RequireClaim("scope", "myapi:secrets"))`.

## `[Authorize]`, default and fallback policies

| Endpoint metadata | Policy used |
| --- | --- |
| None | `FallbackPolicy` if configured (default `null`: anonymous allowed) |
| `[Authorize]` / `RequireAuthorization()` | `DefaultPolicy` (requires an authenticated user by default) |
| `[Authorize(Policy = "X")]` | Named policy `X` |
| `[Authorize(Roles = "Admin,Editor")]` | Policy built from the roles; the default policy is not added |
| `[AllowAnonymous]` / `AllowAnonymous()` | Authorization is not enforced (authentication may still run) |

Make the app secure by default for server-side apps:

```csharp
var requireAuth = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
builder.Services.AddAuthorizationBuilder().SetFallbackPolicy(requireAuth);
```

Then mark intentionally public endpoints with `[AllowAnonymous]`. The fallback
policy does not protect static files served before the authorization
middleware. Never rely on hiding UI elements: enforce the same policy on the
endpoint that performs the action, and check resource ownership (IDOR).

## Claims

A claim is a name/value pair about the subject. `[Authorize]` checks identity;
claim checks go through policies:

```csharp
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("EmployeeOnly", p => p.RequireClaim("EmployeeNumber"))
    .AddPolicy("Founders", p => p.RequireClaim("EmployeeNumber", "1", "2", "3"))
    .AddPolicy("ContosoOnly", p => p.RequireAssertion(ctx =>
        ctx.User.HasClaim(c => c.Type == "email" &&
            c.Value.EndsWith("@contoso.com", StringComparison.OrdinalIgnoreCase))));
```

- Claim **values** are compared with `StringComparison.Ordinal`: `Admin` and
  `admin` are different.
- Claim **type** matching depends on the `ClaimsIdentity` implementation.
  Microsoft.IdentityModel (JWT/OIDC/WsFederation) uses
  `CaseSensitiveClaimsIdentity`; the default runtime identity (cookies) is
  case-insensitive. Use canonical casing everywhere.
- Claims in a token are only as trustworthy as the token validation. Never
  treat a role claim from an unvalidated token as authorization.

## Common pitfalls

1. Registering authentication but forgetting `UseAuthorization` or any
   `[Authorize]`: endpoints stay anonymous.
2. Trusting the UI: a hidden button is not authorization.
3. Using `[Authorize]` on a controller and assuming every action inherits the
   right scheme/policy: check the combined policy rules.
4. Accepting `alg`/`none` or a self-issued key: always let the handler validate
   the signature against the provider metadata.
5. Returning 404 on purpose is allowed when you don't want to reveal that a
   resource exists.
6. Checking `User.Identity.Name` for authorization: use claims/policies.

## Sources

- Microsoft Learn: [Overview of ASP.NET Core authentication](https://learn.microsoft.com/aspnet/core/security/authentication/)
- Microsoft Learn: [Configure JWT bearer authentication](https://learn.microsoft.com/aspnet/core/security/authentication/configure-jwt-bearer-authentication)
- Microsoft Learn: [Configure OpenID Connect web authentication](https://learn.microsoft.com/aspnet/core/security/authentication/configure-oidc-web-authentication)
- Microsoft Learn: [Generate tokens with dotnet user-jwts](https://learn.microsoft.com/aspnet/core/security/authentication/jwt-authn)
- Microsoft Learn: [Introduction to authorization](https://learn.microsoft.com/aspnet/core/security/authorization/introduction)
- Microsoft Learn: [Policy-based authorization](https://learn.microsoft.com/aspnet/core/security/authorization/policies)
- Microsoft Learn: [Claim-based authorization](https://learn.microsoft.com/aspnet/core/security/authorization/claims)
