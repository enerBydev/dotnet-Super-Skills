---
title: Web hardening
skill: dotnet-security
tech:
  - aspnetcore
  - security
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/security/cors
  - https://learn.microsoft.com/aspnet/core/security/anti-request-forgery
  - https://learn.microsoft.com/aspnet/core/security/enforcing-ssl
  - https://learn.microsoft.com/aspnet/core/security/cross-site-scripting
  - https://learn.microsoft.com/aspnet/core/security/samesite
  - https://learn.microsoft.com/aspnet/core/security/preventing-open-redirects
license: CC-BY-4.0
---

# Web hardening

Ordering rules that matter (the rest is ordinary middleware):

- `UseAuthentication` before `UseAuthorization`.
- `UseCors` after `UseRouting` and before `UseAuthorization`.
- `UseRateLimiter` after `UseRouting` when using endpoint-specific policies or
  `[EnableRateLimiting]`; if `UseStatusCodePagesWithReExecute` is used, it goes
  before both.
- `UseForwardedHeaders` before `UseHttpsRedirection` when behind a proxy.
- `UseAntiforgery` (token-based) before endpoints that consume forms.

## CORS

CORS is a W3C standard that lets a server *relax* the browser's same-origin
policy. It is **not** a security feature: allowing CORS does not make an API
safer, and the server still executes requests from non-browser clients.

```csharp
var MyAllowSpecificOrigins = "_myAllowSpecificOrigins";

builder.Services.AddCors(options =>
{
    options.AddPolicy(name: MyAllowSpecificOrigins, policy =>
    {
        policy.WithOrigins("https://app.contoso.com", "https://admin.contoso.com")
              .AllowAnyHeader()
              .AllowAnyMethod();
    });
});

var app = builder.Build();
app.UseRouting();
app.UseCors(MyAllowSpecificOrigins);   // after UseRouting, before UseAuthorization
app.UseAuthorization();
```

- Origins are `scheme://host[:port]` with **no trailing slash**: a trailing
  `/` makes the comparison fail and no header is returned.
- `AllowAnyOrigin` is insecure; combining it with `AllowCredentials` is
  invalid and insecure, and `SetIsOriginAllowed(_ => true)` + credentials is
  just as bad. The CORS service returns an invalid response for the forbidden
  combinations.
- `AllowCredentials` lets another site send the signed-in user's credentials:
  allow it only for origins you own.
- Prefer named policies per endpoint (`RequireCors`, `[EnableCors("MyPolicy")]`)
  over one wide default policy. Don't combine the attribute and middleware
  policies.
- `[DisableCors]` does not disable CORS enabled through endpoint routing.
- Exposed response headers must be listed with `WithExposedHeaders`.
- A CORS misconfiguration is not an authentication bypass: if the API is
  anonymous, CORS has nothing to protect; if it uses cookies, a permissive
  credentialed policy is a real cross-site request risk.

## CSRF and antiforgery

CSRF abuses ambient credentials (cookies) that the browser attaches
automatically to a request initiated by another site. HTTPS does not prevent
it, and GET requests that change state are insecure by definition.

Two layers can coexist:

1. **Automatic CSRF protection** (.NET 11): WebApplication-based apps get a
   middleware that inspects `Sec-Fetch-Site` / `Origin` and records a verdict.
   It is enforced when a component consumes form data (MVC, minimal API form
   binding, Blazor SSR). Non-browser clients (no headers) and same-origin
   requests pass. Cross-origin form posts are allowed only when the resolved
   CORS policy trusts the origin **and** has `.AllowCredentials()`.
2. **Token-based antiforgery**: `app.UseAntiforgery()` plus tokens rendered in
   forms. MVC and Razor Pages also validate with filters.

```csharp
// Global filter for MVC views (recommended for non-API apps)
builder.Services.AddControllersWithViews(options =>
{
    options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute());
});

// Minimal APIs / Blazor: add the middleware explicitly
app.UseAntiforgery();
```

- `AutoValidateAntiforgeryToken` validates POST/PUT/PATCH/DELETE but not
  GET/HEAD/OPTIONS/TRACE; it is safer than opting in per action, because a
  forgotten `[ValidateAntiForgeryToken]` is a vulnerability.
- `AddControllers` does **not** enable antiforgery tokens; use
  `AddControllersWithViews` or configure it explicitly.
- Opt out only for endpoints that are not browser-reachable or use non-cookie
  auth: `.DisableAntiforgery()` or `[IgnoreAntiforgeryToken]`. Never on
  cookie-authenticated browser endpoints.
- Antiforgery is built on Data Protection: in a farm, share and persist the
  key ring or tokens from one instance won't validate on another.
- SPA: read the antiforgery token (e.g. `XSRF-TOKEN` cookie) and echo it in a
  header; the cookie alone is not enough.
- SameSite is defense in depth, not a replacement: `Lax` still sends cookies
  on top-level GET navigation; `None` requires `Secure`; older clients ignore
  it. Cookie defaults in ASP.NET Core: cookie auth and session `Lax`,
  antiforgery `Strict`, remote-auth correlation cookies `None`.

## Security headers and transport

```csharp
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error");
    app.UseHsts();                 // HSTS header
}

app.UseHttpsRedirection();          // redirect HTTP to HTTPS
app.UseStaticFiles();
app.UseRouting();
app.UseAuthorization();
```

- **HTTPS redirection**: `UseHttpsRedirection` sends `307 Temporary Redirect`
  by default; configure `HttpsPort`. Behind a reverse proxy, call
  `UseForwardedHeaders` *before* it, or the app sees `http` and may loop
  ("too many redirects").
- **API projects** should reject HTTP instead of redirecting when handling
  sensitive data: do not use `RequireHttpsAttribute` on APIs, because API
  clients may ignore the redirect and send the payload over HTTP anyway.
  HTTP redirection also breaks CORS preflight (`ERR_INVALID_REDIRECT`).
- **HSTS**: `UseHsts` is not recommended in development (browsers cache it
  aggressively) and excludes loopback hosts. Default `max-age` is 30 days;
  `AddHsts` can set `MaxAge`, `IncludeSubDomains`, `Preload` and
  `ExcludedHosts`. When enabling HTTPS for the first time, start with a short
  `max-age` and raise it once the infrastructure is stable. HSTS is a
  browser-only instruction: API callers such as phone or desktop apps ignore
  it.
- **X-Frame-Options**: the antiforgery system emits `SAMEORIGIN` by default
  (`SuppressXFrameOptionsHeader` disables it).
- **CSP and other headers**: set `Content-Security-Policy`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy` and a
  `Permissions-Policy` for the app's needs; keep CSP strict (nonces/hashes
  instead of `unsafe-inline`) and test it before enforcing.
- **Development certificates**: `dotnet dev-certs https --trust` for local
  development only. Never generate a dev certificate in an image or VM that
  will be redistributed.

## Rate limiting

The `Microsoft.AspNetCore.RateLimiting` middleware
protects against abuse, brute force and resource exhaustion. It is not a DDoS
solution: front the app with a WAF/CDN for volumetric attacks.

```csharp
builder.Services.AddRateLimiter(options =>
{
    options.AddFixedWindowLimiter("fixed", opt =>
    {
        opt.PermitLimit = 10;
        opt.Window = TimeSpan.FromMinutes(1);
        opt.QueueLimit = 0;
    });
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
});

app.UseRouting();
app.UseRateLimiter();
app.MapGet("/api/search", () => "ok").RequireRateLimiting("fixed");
```

- Algorithms: fixed window, sliding window, token bucket, concurrency.
- `UseRateLimiter` goes after `UseRouting` when using endpoint-specific
  policies or `[EnableRateLimiting]`; global limiters alone can run before.
- Partition per user, API key or IP (`PartitionedRateLimiter.Create`), and
  return `429` with `Retry-After`.
- Counters are **in-memory per instance**: with three instances the effective
  limit is three times the configured one. Enforce shared limits at the
  gateway or with a shared store.
- Never partition on unbounded, user-controlled input: each distinct key
  creates a cached limiter and can exhaust memory (a DoS vector).
- Apply stricter limits to login, token, password-reset and expensive
  endpoints, and load test before deploying.

## Input validation and XSS

XSS happens when untrusted data reaches an HTML/JS/URL sink without the right
encoding. Untrusted data includes form fields, query strings, headers and
database content.

- Razor HTML-encodes `@variable` by default. Use `@` only in an HTML context,
  not to build JavaScript.
- Never use `HtmlString` / `Html.Raw` with untrusted input.
- For HTML attributes use attribute encoding, for JavaScript use JavaScript
  encoding, for URLs use URL encoding (`HtmlEncoder`, `JavaScriptEncoder`,
  `UrlEncoder` from `System.Text.Encodings.Web`, injectable via DI).
- Prefer putting data in `data-*` attributes and reading them with
  `textContent` / `dataset` over writing values into `<script>`.
- Don't concatenate untrusted input into DOM elements or use
  `document.write()`: use `createElement`, `textContent`, `createTextNode` or
  `setAttribute`.
- Encode at the output, not before storing in the database.
- Validation limits attacks (a digits-only field can't inject a script) but is
  never sufficient alone; if rich HTML is required, prefer Markdown with an
  HTML-stripping parser.
- Also validate on the server: client validation is a UX feature.
- SQL injection: use parameterized queries / EF Core LINQ, never string
  concatenation with user input.

## Open redirects

Any redirect to a URL from the query string or form is a phishing pivot.

```csharp
// Minimal API
app.MapGet("/go", (string redirectUri) =>
    RedirectHttpResult.IsLocalUrl(redirectUri) ? Results.LocalRedirect(redirectUri)
                                               : Results.Redirect("/"));

// MVC
private IActionResult RedirectToLocal(string returnUrl) =>
    Url.IsLocalUrl(returnUrl) ? Redirect(returnUrl) : RedirectToAction("Index", "Home");
```

- `LocalRedirect` / `LocalRedirectResult` throw for non-local URLs;
  `IsLocalUrl` returns false for absolute URLs and protocol-relative URLs.
- Blazor: `NavigationManager.NavigateTo` does **not** validate the target
  (it follows `javascript:` URLs too). Resolve the return URL against the base
  URI and only use it if the result stays inside the app.
- Don't build URLs from untrusted input in the path; pass it as an encoded
  query value.

## OWASP-relevant pitfalls in ASP.NET Core

| Risk | Typical .NET mistake | Fix |
| --- | --- | --- |
| Broken access control | `[Authorize]` at the controller but no ownership check | Policy + resource check per action; fallback policy |
| Cryptographic failures | Secrets in config, weak custom crypto | Key Vault/managed identity, framework crypto APIs |
| Injection | String-concatenated SQL, `Html.Raw` | Parameterized queries, encode at output |
| Insecure design | Hiding UI instead of authorizing | Threat model; deny by default |
| Security misconfiguration | Dev exception page, Swagger UI, permissive CORS in production | Environment checks, explicit CORS origins, HSTS |
| Vulnerable components | Unpinned/outdated NuGet packages | Keep packages patched; review transitive deps |
| Identification/auth failures | Home-made tokens, no MFA, weak session handling | Standards-based OIDC/OAuth; short sessions |
| CSRF / SSRF / open redirect | Cookie auth without antiforgery; redirect to user URL; server fetches user URL | Antiforgery, local redirects, allow-list outbound hosts |

## Checklist

1. Is CORS explicit per origin, without wildcard + credentials?
2. Are all cookie-auth state-changing endpoints protected by antiforgery (or
   non-browser auth)?
3. Is HTTPS enforced, HSTS enabled in production, and forwarded headers
   configured behind a proxy?
4. Is there rate limiting on authentication and expensive endpoints, and does
   it survive scale-out?
5. Is untrusted data encoded at every sink and parameterized at the database?
6. Are redirects restricted to local URLs?
7. Are headers (CSP, nosniff, frame options, referrer policy) set?

## Sources

- Microsoft Learn: [Enable Cross-Origin Requests (CORS)](https://learn.microsoft.com/aspnet/core/security/cors)
- Microsoft Learn: [Prevent XSRF/CSRF attacks](https://learn.microsoft.com/aspnet/core/security/anti-request-forgery)
- Microsoft Learn: [Enforce HTTPS](https://learn.microsoft.com/aspnet/core/security/enforcing-ssl)
- Microsoft Learn: [Prevent XSS](https://learn.microsoft.com/aspnet/core/security/cross-site-scripting)
- Microsoft Learn: [Work with SameSite cookies](https://learn.microsoft.com/aspnet/core/security/samesite)
- Microsoft Learn: [Prevent open redirect attacks](https://learn.microsoft.com/aspnet/core/security/preventing-open-redirects)
