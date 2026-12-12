# Publicar y distribuir

Cómo llega dotnet-Super-Skills a cada harness. El código y el contenido los
publica el mantenedor: este documento describe el proceso, no lo ejecuta.

## npm

El paquete `dotnet-super-skills` incluye `skills/`, `shared/`, `tools/`, `mcp/`,
`adapters/` (generados por `prepack`), `install.sh`, `scripts/`, `LICENSE`,
`NOTICE` y `README.md`. El launcher `scripts/dotnet-super-skills.mjs` expone
`install|upgrade|uninstall|list` y delega la instalación en `install.sh`. Vive
en `scripts/` y no en `bin/` porque claude.ai rechaza un plugin con archivos en
`bin/`; npm `bin` puede apuntar a cualquier ruta.

Publicar lo hace el dueño, o CI sin credenciales mediante **Trusted
Publishing** (OIDC):

```bash
npm login                                  # solo si publicas a mano
npm test && node tools/cli.mjs pipeline     # gates antes de publicar
npm pack --dry-run                          # revisa el contenido del tarball
npm publish                                # usa publishConfig.access=public
```

### Trusted Publishing (OIDC, recomendado)

El Trusted Publisher de npm está vinculado al repo
`enerBydev/dotnet-Super-Skills` y al workflow **`.github/workflows/publish-npm.yml`**
(nombre exacto: si se renombra, hay que borrar y recrear la conexión en
npmjs.com → Settings → Trusted Publisher). Con él, CI pública sin token ni 2FA:

- `workflow_dispatch` con `mode=publish` (o `mode=stage` para validar OIDC sin
  publicar; `npm stage approve` lo publica después).
- También se dispara con `release: published`, pero un release creado por
  `release.yml` con `GITHUB_TOKEN` no emite eventos a otros workflows: tras un
  release, despacha `publish-npm` a mano.
- Requisitos que ya cumple el workflow: `permissions: id-token: write`, npm
  >= 11.5.1 (Node 22 trae npm 10, el workflow actualiza npm), sin
  `NODE_AUTH_TOKEN` ni `registry-url`, runner de GitHub.

```bash
gh workflow run publish-npm.yml -R enerBydev/dotnet-Super-Skills --ref main -f mode=publish
gh run watch $(gh run list -R enerBydev/dotnet-Super-Skills --workflow publish-npm --limit 1 --json databaseId --jq '.[0].databaseId') -R enerBydev/dotnet-Super-Skills --exit-status
```

Comprobar y probar lo publicado:

```bash
npm view dotnet-super-skills version
npx dotnet-super-skills --help
npx dotnet-super-skills install --harness claude --global
```

Un tarball no se puede retirar del mundo una vez publicado: si algo sale mal,
publica una versión nueva (`npm unpublish` solo para errores inmediatos y dentro
de las 72 h que permite npm). Sube antes `version` en `package.json` y en
`CITATION.cff` (ver `docs/public/RELEASE.md`).

## Claude Code (plugin marketplace)

`.claude-plugin/plugin.json` describe el plugin y `.claude-plugin/marketplace.json`
lo cataloga con `source: "./"` (el propio repo es el marketplace). No hace falta
subir nada a un registro: el marketplace es el repositorio.

Los usuarios instalan:

```bash
claude plugin marketplace add enerBydev/dotnet-Super-Skills
claude plugin install dotnet-super-skills@dotnet-super-skills
```

El dueño, antes de anunciarlo, valida y prueba en local:

```bash
claude plugin validate . --strict   # pasa; solo avisa de que falta un icono
claude plugin marketplace add ./
claude plugin install dotnet-super-skills@dotnet-super-skills
```

`claude plugin validate . --strict` sale 0. El único aviso es que no hay
icono del directorio (`ICON_MISSING`): no cambia el veredicto y se resuelve
añadiendo un PNG cuadrado en `.claude-plugin/icon.png` (512 a 2048 px, menos
de 2 MB) o `icon` en `plugin.json`. Si en el futuro algún aviso lo hiciera
fallar, usa `claude plugin validate .` sin `--strict`, que también sale 0, y
revisa el aviso a mano.

Aparecer en el directorio de Anthropic (`claude.ai/directory`) **solo lo puede
hacer el dueño**: requiere un plan de pago de claude.ai y se envía desde
<https://claude.ai/directory/manage> (ver <https://code.claude.com/docs/en/plugins/publish>).

## Otros harnesses

El mismo paquete instala en OpenCode, Codex y Cursor mediante `install.sh`
(o `npx dotnet-super-skills install --harness <nombre>`):

| Harness | Destino en proyecto | Destino global |
| --- | --- | --- |
| opencode | `.opencode/skills/` | `$XDG_CONFIG_HOME/opencode/skills/` |
| claude | `.claude/skills/` | `~/.claude/skills/` |
| codex | `.codex/dotnet-super-skills/` + bloque en `AGENTS.md` | (solo proyecto) |
| cursor | `.cursor/rules/` + `.cursor/dotnet-skills/` | (solo proyecto) |

```bash
npx dotnet-super-skills install --harness all --project .
npx dotnet-super-skills upgrade --harness all --project .   # sobrescribe copias
npx dotnet-super-skills list --project .
npx dotnet-super-skills uninstall --harness all --project .
```

`install`/`upgrade` necesitan `bash` (en Windows: WSL o Git Bash); el launcher
falla con un error claro si no lo encuentra. `list`/`uninstall` funcionan sin
bash.

## Qué hace falta tener

- **Dueño**: token de npm, acceso a `main` y capacidad de crear tags para el
  release de GitHub. Solo él publica en npm y en el directorio de Claude.
- **Cualquiera**: clonar el repo o usar el paquete npm publicado; no hace falta
  ninguna credencial.
