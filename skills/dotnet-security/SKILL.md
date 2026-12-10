---
name: dotnet-security
description: >
  ASP.NET Core security: authentication and authorization (JWT bearer, OIDC,
  policies, requirements, claims, [Authorize]), secrets management (user
  secrets, environment variables, Azure Key Vault, managed identity), data
  protection (IDataProtector, key ring persistence, rotation) and web hardening
  (CORS, CSRF/antiforgery, security headers, rate limiting, HTTPS/HSTS, input
  validation, OWASP pitfalls). Úsala para authn/authz, JWT, OIDC, políticas,
  secretos, IDataProtector, CORS, CSRF, antiforgery, cabeceras de seguridad,
  rate limiting, HTTPS y endurecimiento web.
metadata:
  tech:
    - aspnetcore
    - security
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Security

## When to use

- Authentication and authorization: schemes, JWT bearer, OIDC, policies,
  requirements/handlers, claims, `[Authorize]`, 401 vs 403.
- Secrets and key material: user secrets, environment variables, Key Vault,
  managed identity, never logging secrets, rotation.
- Data protection: `IDataProtector`, purpose strings, key ring persistence in
  multi-instance deployments.
- Web hardening: CORS, CSRF/antiforgery, security headers, rate limiting,
  HTTPS/HSTS, input validation, open redirects.

For middleware order in general, load `dotnet-aspnetcore`; for hub-specific
auth, `dotnet-signalr`.

## Threat checklist

| Area | Questions to ask |
| --- | --- |
| Authn | Which scheme is the default? Is the token fully validated (signature, issuer, audience, lifetime)? Are cookies `HttpOnly`, `Secure`, `SameSite`? |
| Authz | Is there a fallback policy? Are policies enforced per endpoint, not only hidden in the UI? Is the resource owner checked (IDOR)? |
| Secrets | Where do production secrets live? Are they in git, logs, exceptions or images? Who can read them? Is rotation possible? |
| Input | Is output encoded at the sink? Is untrusted input validated, parameterized or allow-listed? Are redirects local? |
| Transport | HTTPS only? HSTS in production? Forwarded headers configured behind a proxy? |

## References

| File | Load when |
| --- | --- |
| [references/authentication-authorization.md](references/authentication-authorization.md) | Schemes, JWT/OIDC wiring, policies, requirements/handlers, claims, 401 vs 403 |
| [references/secrets-data-protection.md](references/secrets-data-protection.md) | User secrets, env vars, Key Vault, managed identity, `IDataProtector`, key ring, rotation |
| [references/web-hardening.md](references/web-hardening.md) | CORS, CSRF/antiforgery, headers, rate limiting, HTTPS/HSTS, validation, redirects |

## Golden rules

- Deny by default: authenticated the request does not mean authorized the
  resource. Configure a fallback policy and opt out with `[AllowAnonymous]`.
- Never store, log or return secrets, tokens or connection strings with
  credentials. Production secrets come from a managed store, not from files.
- Validate tokens completely (signature, issuer, audience, lifetime) and never
  trust a claim you have not verified.
- Persist the data protection key ring outside the container and protect it at
  rest; losing it invalidates every cookie and protected payload.
- CORS is not a security feature: it relaxes the browser's same-origin policy.
  Never combine `AllowAnyOrigin` with credentials.
- Encode untrusted data at the output, use parameterized queries and local
  redirects only.
- Prefer framework features over hand-rolled crypto or token parsing; check the
  TFM first.
