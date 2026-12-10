---
title: Publishing a NuGet package
skill: dotnet-nuget
tech:
  - nuget
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/nuget/nuget-org/publish-a-package
  - https://learn.microsoft.com/nuget/nuget-org/scoped-api-keys
  - https://learn.microsoft.com/nuget/nuget-org/trusted-publishing
  - https://learn.microsoft.com/nuget/nuget-org/deprecate-packages
  - https://learn.microsoft.com/nuget/reference/cli-reference/cli-ref-push
  - https://learn.microsoft.com/nuget/reference/dotnet-commands
  - https://learn.microsoft.com/nuget/hosting-packages/overview
  - https://learn.microsoft.com/nuget/hosting-packages/local-feeds
  - https://learn.microsoft.com/nuget/reference/nuget-config-file
  - https://learn.microsoft.com/nuget/consume-packages/package-source-mapping
  - https://learn.microsoft.com/nuget/consume-packages/configuring-nuget-behavior
license: CC-BY-4.0
---

# Publishing

> Distilled from the official NuGet documentation with attribution (CC BY 4.0).

Publishing is irreversible: a package id+version can never be replaced or
deleted from nuget.org, only deprecated or unlisted.

## Feeds

- **nuget.org**: the public gallery, V3 endpoint
  `https://api.nuget.org/v3/index.json` (the V2 protocol is deprecated).
- **Private feeds**: local folder feed (hierarchical layout), NuGet.Server,
  NuGet Gallery, or hosted products such as Azure Artifacts, GitHub Packages
  (package registry), MyGet, ProGet, Nexus, Artifactory. See the hosting overview
  for the current list; each product documents its own authentication.
- A local folder feed is just a folder tree; `nuget add` and `nuget init`
  create the `<id>/<version>/<id>.<version>.nupkg` layout (NuGet 3.3+).

## NuGet.Config

The source list and credentials come from `NuGet.Config`, not from code:

```xml
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="Contoso" value="https://nuget.contoso.com/v3/index.json" />
  </packageSources>
  <packageSourceMapping>
    <packageSource key="nuget.org"><package pattern="*" /></packageSource>
    <packageSource key="Contoso"><package pattern="Contoso.*" /></packageSource>
  </packageSourceMapping>
</configuration>
```

- Precedence: solution/repo file over user file over machine file; collection
  elements merge, and `<clear />` drops inherited values. Commit a repo-level
  `nuget.config` for repeatability.
- Credentials: `packageSourceCredentials` (`Username`, `Password` or
  `ClearTextPassword`). Environment variables can be used, but never commit a
  password.
- API keys: `apikeys` section (set with `nuget setapikey`). Precedence is
  command-line option > `NUGET_API_KEY` environment variable > stored key.
- `defaultPushSource` makes `-Source` optional for `nuget push`; it is also a
  safety mechanism to avoid pushing internal packages to nuget.org by accident.
- Package source mapping restricts which feed can serve a package id (exact id
  beats longest prefix, `*` is the fallback); it applies to restore/install,
  not to metadata queries.

## API keys

- nuget.org uses scoped API keys: a key has an expiry, a scope (push new
  packages and versions, push only new versions, or unlist) and a package glob
  pattern (e.g. `fabrikam.service.*`). Create one per CI job or team member.
- The key is shown once: copy it then, and refresh or delete it if it leaks.
  The legacy account-wide key has all permissions, never expires and is
  retired if unused for 365 days.
- Keep the key out of the repository: use a CI secret and pass it at push time.

## Trusted publishing (keyless)

nuget.org can exchange a short-lived OIDC token from your CI system for a
temporary API key instead of storing a long-lived secret:

- Configure a policy on nuget.org (Account > Trusted Publishing): repository
  owner, repository, workflow file name (file only, e.g. `build.yml`) and an
  optional environment.
- The temporary API key is valid for 1 hour and each OIDC token can be
  exchanged only once, so request it just before pushing.
- GitHub Actions: grant `id-token: write`, use `NuGet/login@v1` with your
  nuget.org username, then push with `${{ steps.login.outputs.NUGET_API_KEY }}`.
- GitLab: exchange the OIDC token at `https://www.nuget.org/api/v2/token`
  (`Authorization: Bearer $NUGET_ID_TOKEN`) and use the returned `apiKey`.
- The policy can belong to a user or an organization; policies for private
  repos stay "temporarily active" until the first successful publish locks the
  repository and owner IDs.

## Push

```bash
# .nupkg (and its .snupkg when present)
dotnet nuget push artifacts/Contoso.Utility.UsefulStuff.1.2.0.nupkg \
  --source https://api.nuget.org/v3/index.json \
  --api-key "$NUGET_API_KEY"

# nuget.exe equivalent
nuget push Contoso.Utility.UsefulStuff.1.2.0.nupkg \
  -Source https://api.nuget.org/v3/index.json \
  -ApiKey "$NUGET_API_KEY"
```

- `--skip-duplicate` (`-SkipDuplicate`, NuGet 5.1+) keeps a retried CI push
  from failing when the version already exists.
- `--no-symbols` (`-NoSymbols`) skips an existing symbols package; use
  `--symbol-source`/`-SymbolSource` and `--symbol-api-key`/`-SymbolApiKey` when
  the symbol server differs from the package feed.
- `--timeout` defaults to 300 seconds; raise it for slow feeds.
- `NUGET_API_KEY` (and `NUGET_SYMBOL_API_KEY`) can replace `--api-key` /
  `-ApiKey` starting with NuGet 7.6 (.NET SDK 10.0.300).
- On nuget.org, an API key is not used to authenticate to private feeds: use
  `packageSourceCredentials` or the feed provider's credential flow.
- nuget.org limits: package id <= 100 characters (start with a letter, number
  or underscore; only letters, numbers, dots and dashes; no consecutive dots or
  dashes), package size around 250 MB.

## Verify the publish

- After push, nuget.org validates and indexes the package (usually under 15
  minutes). Until then it appears under **Unlisted Packages**. You get an email
  when it is published; check `status.nuget.org` if it takes longer.
- `dotnet nuget verify` checks a signed package; `dotnet nuget locals` manages
  the local caches when you need a clean restore.
- `dotnet list package --deprecated` and `--vulnerable` (with
  `--include-transitive`) verify what consumers see.
- Test the whole flow on `https://int.nugettest.org` or a local feed before
  using nuget.org; packages there may not be preserved.

## Deprecation vs unlisting

- **Unlist**: hides the package from search but does not remove it for
  existing consumers.
- **Deprecate**: notifies existing consumers with a reason and an optional
  recommended alternate package; it does not unlist.
- You can do both. On nuget.org: Manage packages > Deprecation, select versions
  (or all), choose a reason (legacy, critical bugs, other), set the alternate
  package and a custom message.
- The custom message is shown only on nuget.org; clients show the reason and
  alternate package.
- Visual Studio 2019 16.3+ warns about deprecated packages; `dotnet list package
  --deprecated` (.NET SDK 3.0+) prints them from the CLI.
- A deprecated package's popularity can be transferred to its successor on
  request (all owners shared, all old versions deprecated toward the new
  packages, stable version published).

## Sources

- Microsoft Learn: [How to publish NuGet packages](https://learn.microsoft.com/nuget/nuget-org/publish-a-package)
- Microsoft Learn: [Scoped API keys](https://learn.microsoft.com/nuget/nuget-org/scoped-api-keys)
- Microsoft Learn: [Trusted Publishing](https://learn.microsoft.com/nuget/nuget-org/trusted-publishing)
- Microsoft Learn: [Deprecating packages on nuget.org](https://learn.microsoft.com/nuget/nuget-org/deprecate-packages)
- Microsoft Learn: [NuGet CLI push command](https://learn.microsoft.com/nuget/reference/cli-reference/cli-ref-push)
- Microsoft Learn: [dotnet CLI NuGet commands](https://learn.microsoft.com/nuget/reference/dotnet-commands)
- Microsoft Learn: [Hosting your own NuGet feeds](https://learn.microsoft.com/nuget/hosting-packages/overview)
- Microsoft Learn: [Local NuGet feeds](https://learn.microsoft.com/nuget/hosting-packages/local-feeds)
- Microsoft Learn: [nuget.config file reference](https://learn.microsoft.com/nuget/reference/nuget-config-file)
- Microsoft Learn: [Package Source Mapping](https://learn.microsoft.com/nuget/consume-packages/package-source-mapping)
- Microsoft Learn: [Common NuGet configurations](https://learn.microsoft.com/nuget/consume-packages/configuring-nuget-behavior)
