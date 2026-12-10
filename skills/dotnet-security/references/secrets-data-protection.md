---
title: Secrets and data protection
skill: dotnet-security
tech:
  - aspnetcore
  - security
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/security/app-secrets
  - https://learn.microsoft.com/aspnet/core/security/key-vault-configuration
  - https://learn.microsoft.com/dotnet/azure/sdk/authentication/
  - https://learn.microsoft.com/aspnet/core/security/data-protection/introduction
  - https://learn.microsoft.com/aspnet/core/security/data-protection/configuration/overview
  - https://learn.microsoft.com/aspnet/core/security/data-protection/consumer-apis/overview
  - https://learn.microsoft.com/aspnet/core/security/data-protection/consumer-apis/purpose-strings
  - https://learn.microsoft.com/aspnet/core/security/data-protection/implementation/key-management
  - https://learn.microsoft.com/aspnet/core/security/data-protection/implementation/key-storage-providers
license: CC-BY-4.0
---

# Secrets and data protection

Two related problems:

1. **Secrets**: values that authenticate your app or give it privileges
   (connection strings, API keys, client secrets, certificates).
2. **Data protection**: protecting payloads your app hands to untrusted
   clients (auth cookies, antiforgery tokens, reset links, temporary grants).

Never put either one in source control, logs or container images.

## Where secrets come from

Configuration providers are layered; later providers override earlier ones.

| Store | Use for | Limits |
| --- | --- | --- |
| `appsettings.json` | Non-sensitive defaults (URLs, feature flags, log levels) | Never secrets: it is committed |
| User secrets | Local development only | **Not encrypted**, plain JSON in the user profile |
| Environment variables | Containers, CI, deployment overrides | Plain text; readable by the process/environment |
| Azure Key Vault (+ managed identity) | Test/production | Needs a credential and network access |

### User secrets (development)

```bash
dotnet user-secrets init            # adds <UserSecretsId> to the .csproj
dotnet user-secrets set "Movies:ServiceApiKey" "dev-value"
dotnet user-secrets list
dotnet user-secrets remove "Movies:ServiceApiKey"
dotnet user-secrets clear
```

- Stored in `~/.microsoft/usersecrets/<UserSecretsId>/secrets.json`
  (Linux/macOS) or `%APPDATA%\Microsoft\UserSecrets\<UserSecretsId>\secrets.json`
  (Windows).
- `WebApplication.CreateBuilder` registers user secrets automatically in the
  `Development` environment. Console apps need
  `Microsoft.Extensions.Configuration.UserSecrets` and `.AddUserSecrets<Program>()`.
- Secret Manager does not encrypt anything and is not a trusted store: do not
  use it for production values, and don't write code that depends on the file
  location or format.

### Environment variables

```bash
export ConnectionStrings__Movies="Server=db.internal;Database=Movies;User Id=app"
```

- The colon separator (`Section:Key`) does not work in every shell; the double
  underscore (`Section__Key`) works on all platforms and maps to `:`.
- Environment variables are commonly stored as plain, unencrypted text. If the
  machine or process is compromised, they are exposed. For production prefer a
  secrets manager; use env vars for non-sensitive configuration or as the
  bootstrap reference to a managed store.

### Azure Key Vault and managed identity

Packages: `Azure.Extensions.AspNetCore.Configuration.Secrets` and
`Azure.Identity`.

```csharp
using Azure.Identity;

var builder = WebApplication.CreateBuilder(args);

if (!builder.Environment.IsDevelopment())
{
    builder.Configuration.AddAzureKeyVault(
        new Uri($"https://{builder.Configuration["KeyVaultName"]}.vault.azure.net/"),
        new DefaultAzureCredential());
}
```

- In production prefer a specific credential such as
  `ManagedIdentityCredential` over `DefaultAzureCredential` (which is a
  convenience that chains dev and deployment credentials). Managed identity
  means no secret in the app: Entra ID issues the token and the platform
  handles rotation.
- When the app is hosted outside Azure, use a Microsoft Entra ID application
  ID plus an X.509 certificate (`ClientCertificateCredential`); do not use a
  client secret if a certificate or managed identity is possible.
- Key Vault secret names cannot contain `:`. Use `--` for hierarchy:
  `Section--SecretName` becomes `Section:SecretName` in configuration.
- Separate vaults per app and per environment instead of prefixing names in
  one vault.
- Secrets are cached for the app lifetime by default. Call
  `IConfigurationRoot.Reload()` or set
  `AzureKeyVaultConfigurationOptions.ReloadInterval` to pick up changes.
- Grant least privilege (`get`/`list` for the config provider; `Key Vault
  Crypto User` if the vault also wraps data protection keys).

Token-based authentication is preferred over connection strings: a connection
string grants full access to the resource and is a secret that has to be
stored, while a managed identity grants scoped permissions with nothing to
leak.

## Never log secrets

- Log levels: `Information` and below can print request data. Never log
  configuration values, access tokens, cookies, authorization headers,
  connection strings, keys, passwords or full request/response bodies.
- Exception messages and stack traces can contain connection strings or
  payloads. Sanitize before logging, and return generic errors to clients.
- `IdentityModelEventSource.ShowPII = true` prints token contents; it is for
  local debugging only, never on a deployed server.
- Scrub telemetry too: traces, metrics tags, error reporting and the
  `ILogger` state objects can leak the same data as logs.
- Use redaction/opaque identifiers in logs (user id, not email + token).

## Data protection basics

ASP.NET Core Data Protection is a cryptographic API with key management and rotation built in. It replaces the old `<machineKey>`.

```csharp
public class TokenService
{
    private readonly IDataProtector _protector;

    public TokenService(IDataProtectionProvider provider)
    {
        // Purpose strings isolate this consumer from every other one.
        _protector = provider.CreateProtector("Contoso.Signing.Token.v1");
    }

    public string Protect(string value) => _protector.Protect(value);

    public string Unprotect(string value) => _protector.Unprotect(value);
}
```

- `IDataProtectionProvider.CreateProtector(purpose)` derives subkeys specific
  to that purpose. Two protectors with different purposes cannot read each
  other's payloads.
- Purpose strings are not secret, just unique and stable (namespace + type +
  version is a good pattern). Never build the purpose chain solely from
  untrusted user input (`CreateProtector([username])` lets a user pick an
  existing purpose).
- `Unprotect` throws `CryptographicException` when the payload was tampered
  with or produced by a different protector. Catch it deliberately where
  failure is expected (for example, a cookie handler) instead of swallowing
  every exception.
- `IDataProtectionProvider` and `IDataProtector` are thread-safe; create a
  protector once and reuse it.
- Data protection is not a password hash and not a long-term secret vault.
  For indefinite confidential storage use a purpose-built service; for
  passwords use the password-hashing APIs (for example
  `Microsoft.AspNetCore.Cryptography.KeyDerivation`).

## Key ring persistence and rotation

The key ring is the set of master keys used to protect/unprotect payloads.
Each key moves through *created* -> *active* -> *expired* -> *revoked*.

- Defaults are meant for a single machine. Multiple instances, containers or
  a farm that share cookies must share the same key ring.
- Key lifetime defaults to 90 days; new keys activate after 2 days so they can
  propagate, and a new key is created automatically before the default one
  expires. `SetDefaultKeyLifetime` can change it (minimum 7 days).
- The key ring is cached in memory and refreshed from the store roughly every
  24 hours or when the default key expires.
- If you configure an explicit persistence location, the default
  encryption-at-rest mechanism is deregistered: also configure an explicit
  key protection mechanism.

Persist keys outside the container and protect them at rest:

```csharp
using Azure.Identity;
using Microsoft.AspNetCore.DataProtection;

var credential = builder.Environment.IsProduction()
    ? new ManagedIdentityCredential(builder.Configuration["Azure:ManagedIdentityClientId"])
    : new DefaultAzureCredential();

builder.Services.AddDataProtection()
    .SetApplicationName("Contoso.Web")          // must match across deployments
    .PersistKeysToAzureBlobStorage(
        new Uri(builder.Configuration["DataProtection:KeyBlobUri"]!), credential)
    .ProtectKeysWithAzureKeyVault(
        new Uri(builder.Configuration["DataProtection:KeyVaultKeyId"]!), credential);
```

Options for persistence: file system (with tight permissions),
Azure Blob Storage, Redis, a `DbContext`, or a custom `IXmlRepository`. For
key protection: Azure Key Vault, X.509 certificate, DPAPI (Windows), or a
custom encryptor. Kubernetes/Docker: mount a persistent volume or use an
external provider; ephemeral container storage loses keys on restart and
invalidates every cookie and token.

`SetApplicationName` sets the application discriminator: apps that should read
each other's payloads must use the same value, and it must match across
deployments. Do not share a key repository between mutually untrusted apps.

Rotation and revocation:

- Data protection keys rotate automatically. Never delete a key file: all
  data protected by it becomes permanently undecipherable.
- To rotate a certificate used for key encryption, call
  `UnprotectKeysWithAnyCertificate` with the old and new certificates.
- When using Key Vault to encrypt keys, use a versionless key identifier so the
  vault can rotate the key; keep expired vault keys because old data protection
  keys reference them.
- Revoking a key in one instance does not invalidate the caches of the other
  running instances. For immediate effect, persist the revocation and
  restart/recycle every instance, verifying they refreshed.
- Redis does not persist data by default; without persistence, a restart can
  generate new keys and invalidate everything protected before.

## Checklist

1. Are there any secrets in `appsettings*.json`, source files, tests, images or
   logs? Move them out.
2. Does production use a managed store with a workload identity (managed
   identity) instead of a client secret?
3. Is the data protection key ring persisted and encrypted at rest, shared by
   all instances, with a stable application name?
4. Is anything sensitive logged (headers, bodies, exceptions, telemetry)?
5. Can each secret and certificate be rotated without redeploying code?

## Sources

- Microsoft Learn: [Safe storage of app secrets in development](https://learn.microsoft.com/aspnet/core/security/app-secrets)
- Microsoft Learn: [Azure Key Vault configuration provider](https://learn.microsoft.com/aspnet/core/security/key-vault-configuration)
- Microsoft Learn: [Authenticate .NET apps with Azure services](https://learn.microsoft.com/dotnet/azure/sdk/authentication/)
- Microsoft Learn: [Data protection overview](https://learn.microsoft.com/aspnet/core/security/data-protection/introduction)
- Microsoft Learn: [Configure data protection](https://learn.microsoft.com/aspnet/core/security/data-protection/configuration/overview)
- Microsoft Learn: [Consumer APIs overview](https://learn.microsoft.com/aspnet/core/security/data-protection/consumer-apis/overview)
- Microsoft Learn: [Purpose strings](https://learn.microsoft.com/aspnet/core/security/data-protection/consumer-apis/purpose-strings)
- Microsoft Learn: [Key management](https://learn.microsoft.com/aspnet/core/security/data-protection/implementation/key-management)
- Microsoft Learn: [Key storage providers](https://learn.microsoft.com/aspnet/core/security/data-protection/implementation/key-storage-providers)
