# Procedencia y licencias

## De dónde sale la documentación oficial

learn.microsoft.com es un renderer. La fuente de verdad son repos públicos de
GitHub:

| Capa | Fuente real | Repo | Cadencia |
| --- | --- | --- | --- |
| Conceptual/tutoriales/how-to .NET, C#, ML.NET, IA | Markdown | dotnet/docs | diaria |
| ASP.NET Core, Blazor, SignalR | Markdown | dotnet/AspNetCore.Docs | diaria |
| EF Core | Markdown | dotnet/EntityFramework.Docs | diaria |
| .NET MAUI | Markdown | dotnet/docs-maui | diaria |
| NuGet | Markdown | NuGet/docs.microsoft.com-nuget | semanal |
| Aspire | Markdown | dotnet/aspire (`docs/`) | diaria |
| Semantic Kernel | Markdown | microsoft/semantic-kernel (`docs/`) | diaria |
| xUnit | Sitio | xunit.net (+ xunit/xunit) | por release |
| Referencia de API | Comentarios XML → DocFX | dotnet/runtime, aspnetcore, efcore… | por release |
| Samples de docs | Código | dotnet/samples | periódica |
| Notas de versión | Markdown | dotnet/core | por release |
| Especificación C# | Propuestas | dotnet/csharplang + ECMA-334/335 | por feature |

Cada página de learn.microsoft.com enlaza su fuente al pie ("View on GitHub") y
lleva frontmatter con `ms.date`, `ms.topic` y `monikerRange` (selector de
versión). El pipeline ingesta los repos, nunca scrapea el sitio.

## Cómo se propaga la procedencia

```
shared/sources.yaml (url + public_url + license)
        │
        ▼
skills/*/references/*.md  frontmatter: sources[] + last_verified
        │
        ▼
node tools/cli.mjs trace --verify
  cada URL debe empezar por el public_url de una fuente registrada
```

Si una URL no mapea, `trace --verify` falla. Eso impide citar fuentes
inventadas o no registradas.

## Licencias

- **Código** (tools, tests, workflows, install.sh): MIT (ver `LICENSE`).
- **Contenido destilado** (SKILL.md y references): CC BY 4.0 con atribución a
  Microsoft (documentación .NET) y al equipo de xUnit.
- **xUnit**: software Apache 2.0; su documentación se cita con atribución.

Las referencias no redistribuyen páginas completas: resumen y enlazan. Cada una
incluye su lista de fuentes y una sección "Sources" al final. Ver `NOTICE`.
