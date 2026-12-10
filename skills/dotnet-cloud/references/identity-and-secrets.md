---
title: Identity and secrets for .NET on Azure
skill: dotnet-cloud
tech:
  - azure
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/azure/sdk/authentication/
  - https://learn.microsoft.com/dotnet/azure/sdk/authentication/credential-chains
  - https://learn.microsoft.com/dotnet/azure/sdk/authentication/best-practices
  - https://learn.microsoft.com/dotnet/azure/sdk/authentication/system-assigned-managed-identity
  - https://learn.microsoft.com/azure/app-service/overview-managed-identity
  - https://learn.microsoft.com/azure/app-service/app-service-key-vault-references
  - https://learn.microsoft.com/azure/container-apps/managed-identity
  - https://learn.microsoft.com/azure/key-vault/tutorial-net-create-vault-azure-web-app
  - https://learn.microsoft.com/azure/azure-app-configuration/quickstart-aspnet-core-app
  - https://learn.microsoft.com/azure/azure-app-configuration/howto-integrate-azure-managed-service-identity
license: CC-BY-4.0
---

# Identity and secrets for .NET on Azure

Two separate questions:

1. **Who is the process?** Answered by a `TokenCredential` backed by
   Microsoft Entra ID: a developer account locally, a managed identity in Azure.
2. **Where does secret material live?** Answered by configuration: Key Vault,
   App Configuration, app settings. Files in the repository are for non-secret
   defaults only.

Token-based authentication is the recommended approach over connection strings
and keys: a connection string or key grants full rights to the resource, while
an identity can be scoped to the exact permissions the app needs and is rotated
by the platform
([Authenticate .NET apps with Azure services](https://learn.microsoft.com/dotnet/azure/sdk/authentication/)).

## DefaultAzureCredential

`DefaultAzureCredential` is an opinionated, preconfigured credential chain: it
tries each credential in order and uses the first that acquires a token
([Credential chains](https://learn.microsoft.com/dotnet/azure/sdk/authentication/credential-chains)).

| Order | Credential | Typical environment |
| --- | --- | --- |
| 1 | `EnvironmentCredential` | CI or server with a service principal in env vars |
| 2 | `WorkloadIdentityCredential` | Kubernetes with workload identity |
| 3 | `ManagedIdentityCredential` | Azure-hosted apps |
| 4 | `VisualStudioCredential` | Local, signed in through Visual Studio |
| 5 | `VisualStudioCodeCredential` | Local, VS Code Azure extension |
| 6 | `AzureCliCredential` | Local, after `az login` |
| 7 | `AzurePowerShellCredential` | Local, after `Connect-AzAccount` |
| 8 | `AzureDeveloperCliCredential` | Local, after `azd auth login` |
| 9 | `InteractiveBrowserCredential` | Excluded by default (enable explicitly) |
| 10 | `BrokerCredential` | OS account broker, requires `Azure.Identity.Broker` |

Useful controls:

- `DefaultAzureCredentialOptions` has `Exclude*Credential` properties to drop
  entries (for example `ExcludeManagedIdentityCredential`).
- The `AZURE_TOKEN_CREDENTIALS` environment variable limits the chain: `prod`
  keeps only deployed-service credentials, `dev` keeps developer-tool
  credentials, and a credential name (for example `AzureCliCredential`) keeps
  just that one. Individual credential names require `Azure.Identity` 1.15.0 or
  later.
- Too many exclusions is a smell: switch to `ChainedTokenCredential` with the
  credentials you actually want.

For local development, sign in once with a tool that is in the chain
(`az login`, `azd auth login`, Visual Studio or VS Code) and
`DefaultAzureCredential` finds it.

## Production: prefer a deterministic credential

`DefaultAzureCredential` is convenient but unpredictable in production: if a
developer runs `az login` on a server, the app may silently authenticate as the
CLI account instead of its managed identity, with different privileges. The
Azure Identity guidance is to replace it in production with a specific
`TokenCredential`, normally `ManagedIdentityCredential`, and to reuse credential
instances so the MSAL token cache works (a high-volume app that doesn't reuse
credentials can be throttled with HTTP 429)
([Authentication best practices](https://learn.microsoft.com/dotnet/azure/sdk/authentication/best-practices)).

```csharp
builder.Services.AddAzureClients(clientBuilder =>
{
    clientBuilder.AddSecretClient(new Uri("https://contoso-vault.vault.azure.net/"));

    TokenCredential credential = builder.Environment.IsProduction()
        ? new ManagedIdentityCredential(ManagedIdentityId.SystemAssigned)
        : new DefaultAzureCredential();

    clientBuilder.UseCredential(credential);
});
```

Register the client once in DI; `UseCredential` ensures every Azure client
shares the same credential instance.

## Managed identity

A managed identity is a Microsoft Entra identity whose lifecycle Azure manages:
no secret to store or rotate. Two kinds
([Managed identities in App Service](https://learn.microsoft.com/azure/app-service/overview-managed-identity)):

| Kind | Lifecycle | Sharing | Use when |
| --- | --- | --- | --- |
| System-assigned | Tied to the app, deleted with it | One per app | Single app, simple setup |
| User-assigned | Standalone resource | Many resources can share it | Several apps need the same permissions, or pre-authorization before app creation |

Setup per host:

```azurecli
# App Service / Functions: enable identity on the app (per slot!)
az webapp identity assign --resource-group <group> --name <app>

# Container Apps
az containerapp identity assign --name <app> --resource-group <group> --system-assigned
```

Then grant the identity a role on the *target* resource (for example
`Key Vault Secrets User` on a vault). A valid token without a role assignment
is still rejected.

- App Service managed identity configuration is **per slot**, and identities are
  not swapped with the slot content.
- For user-assigned identities, pass the client ID explicitly:
  `new ManagedIdentityCredential(clientId)` or
  `ManagedIdentityId.FromUserAssignedClientId(clientId)`. The client ID is not a
  secret; store it as ordinary configuration.
- Role or group membership changes can take up to about 24 hours to be honored
  because the platform caches tokens per resource URI.

For a token from app code, the hosting platform exposes `IDENTITY_ENDPOINT` and
`IDENTITY_HEADER`; the Azure Identity library wraps that endpoint for you.

## Key Vault

Key Vault stores secrets, keys and certificates with access control and audit
history. For an App Service or Functions app there are two complementary ways to
consume it.

### 1. Key Vault references in app settings

The platform resolves the secret and hands it to the app as a normal setting,
with no code change
([Key Vault references](https://learn.microsoft.com/azure/app-service/app-service-key-vault-references)):

```text
@Microsoft.KeyVault(SecretUri=https://contoso-vault.vault.azure.net/secrets/SqlConnection)
@Microsoft.KeyVault(VaultName=contoso-vault;SecretName=SqlConnection)
```

- Grant the app's identity `Key Vault Secrets User` (Azure RBAC) or `Get`
  secret permission (vault access policy).
- System-assigned identity is used by default; set the
  `keyVaultReferenceIdentity` property to a user-assigned identity resource ID
  if needed.
- Rotation: without a pinned version, the app picks up the latest secret within
  24 hours (references are cached and refetched every 24 hours). Any
  configuration change restarts the app and refetches immediately.
- Because each environment should have its own vault, these settings are
  usually configured as **slot settings** so a swap doesn't point staging at
  production secrets.

### 2. Secret client in code

For fetching secrets at runtime, use `SecretClient` from
`Azure.Security.KeyVault.Secrets` with an Azure Identity credential
([Tutorial: Key Vault with a web app](https://learn.microsoft.com/azure/key-vault/tutorial-net-create-vault-azure-web-app)):

```csharp
var client = new SecretClient(
    new Uri("https://contoso-vault.vault.azure.net/"),
    new DefaultAzureCredential());

KeyVaultSecret secret = await client.GetSecretAsync("SqlConnection");
string connectionString = secret.Value;
```

The same tutorial adds a `SecretClientOptions` retry policy (exponential
backoff) because Key Vault throttles bursts. Use separate vaults for each
environment: do not use name prefixes to share one vault across environments.

## App Configuration

Azure App Configuration centralizes settings and feature flags. The ASP.NET
Core provider makes it another configuration source
([Quickstart: App Configuration with ASP.NET Core](https://learn.microsoft.com/azure/azure-app-configuration/quickstart-aspnet-core-app)):

```bash
dotnet add package Microsoft.Azure.AppConfiguration.AspNetCore
dotnet add package Azure.Identity
```

```csharp
var builder = WebApplication.CreateBuilder(args);

string endpoint = builder.Configuration.GetValue<string>("Endpoints:AppConfiguration")
    ?? throw new InvalidOperationException("The setting `Endpoints:AppConfiguration` was not found.");

builder.Configuration.AddAzureAppConfiguration(options =>
{
    options.Connect(new Uri(endpoint), new DefaultAzureCredential());
});
```

For deployed apps, connect with a managed identity instead of a connection
string ([Use managed identities to access App Configuration](https://learn.microsoft.com/azure/azure-app-configuration/howto-integrate-azure-managed-service-identity)):

```csharp
builder.Configuration.AddAzureAppConfiguration(options =>
    options.Connect(
        new Uri(builder.Configuration["AppConfig:Endpoint"]),
        new ManagedIdentityCredential()));

// User-assigned identity: new ManagedIdentityCredential("<ClientId>")
```

The identity needs the **App Configuration Data Reader** role on the store. The
store endpoint is not a secret and can live in `appsettings.json`; the
connection string can't.

## Keeping secrets out of settings files

- `appsettings.json` is committed: only non-sensitive defaults (URLs, log
  levels, feature flags, identity client IDs, store endpoints).
- `local.settings.json` holds local environment variables for Functions: keep
  real secrets out of it and never deploy it.
- Environment variables and app settings are for deployment-time values; they
  are plain text to the process, so prefer a managed store for real secrets.
- Mark environment-specific values as slot settings so swaps don't move them.
- Never log secrets, tokens or full connection strings; don't put them in
  exception messages either.
- For data protection keys (cookies, antiforgery) in multi-instance or
  container hosts, see `dotnet-security` - losing the key ring logs every user
  out.

## Sources

- Microsoft Learn: [Authenticate .NET apps with Azure services](https://learn.microsoft.com/dotnet/azure/sdk/authentication/)
- Microsoft Learn: [Credential chains in the Azure Identity library](https://learn.microsoft.com/dotnet/azure/sdk/authentication/credential-chains)
- Microsoft Learn: [Authentication best practices](https://learn.microsoft.com/dotnet/azure/sdk/authentication/best-practices)
- Microsoft Learn: [System-assigned managed identity](https://learn.microsoft.com/dotnet/azure/sdk/authentication/system-assigned-managed-identity)
- Microsoft Learn: [Managed identities in App Service](https://learn.microsoft.com/azure/app-service/overview-managed-identity)
- Microsoft Learn: [Key Vault references as app settings](https://learn.microsoft.com/azure/app-service/app-service-key-vault-references)
- Microsoft Learn: [Managed identities in Container Apps](https://learn.microsoft.com/azure/container-apps/managed-identity)
- Microsoft Learn: [Use Key Vault with an Azure web app in .NET](https://learn.microsoft.com/azure/key-vault/tutorial-net-create-vault-azure-web-app)
- Microsoft Learn: [App Configuration with ASP.NET Core](https://learn.microsoft.com/azure/azure-app-configuration/quickstart-aspnet-core-app)
- Microsoft Learn: [App Configuration with managed identities](https://learn.microsoft.com/azure/azure-app-configuration/howto-integrate-azure-managed-service-identity)
