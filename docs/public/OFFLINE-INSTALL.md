# Instalación offline

Cómo instalar las skills sin red a partir del bundle
`dotnet-super-skills-offline-<version>.tar.gz` que publica cada release.

## Qué trae el bundle

| Ruta | Contenido |
| --- | --- |
| `adapters/` | árboles ya generados para OpenCode, Claude Code, Codex y Cursor |
| `skills/` | contenido canónico (entrada para regenerar adaptadores) |
| `shared/` | `sources.yaml`, `versions.yaml`, glosario y lock de fuentes |
| `tools/` | CLI del pipeline (Node, sin dependencias) |
| `package.json` | versión y metadatos que `cli.mjs` usa para encontrar la raíz |
| `install.sh` | instalador multi-harness |
| `README.md` | instrucciones cortas del propio bundle |
| `LICENSE`, `NOTICE` | licencias y atribución |

No incluye `FILE-MANIFEST.md`: ese manifiesto inventaría el repositorio
(`test/`, `evals/`, `docs/`) y `audit` fallaría dentro del bundle.

Requisitos: `bash` y Node.js >= 20. No hace falta git ni `npm install`.

## 1. Verificar el checksum

Descarga el tarball y `SHA256SUMS` en el mismo directorio:

```bash
sha256sum -c SHA256SUMS
# macOS: shasum -a 256 -c SHA256SUMS
```

Debe imprimir `dotnet-super-skills-offline-<version>.tar.gz: OK`. Si falla, no
lo uses: descarga de nuevo el asset.

## 2. Verificar la firma (si el release publica `SHA256SUMS.asc`)

La firma es detached y cubre `SHA256SUMS` (que a su vez cubre el tarball), así
que se verifica en cadena:

```bash
gpg --verify SHA256SUMS.asc SHA256SUMS
sha256sum -c SHA256SUMS
```

Un resultado válido dice `Good signature from ...`. Si no tienes la clave
pública del mantenedor, impórtala antes (keyserver o el fingerprint publicado
en el release):

```bash
gpg --import /ruta/a/release-key.asc
```

Un `WARNING: This key is not certified with a trusted signature` solo significa
que no la has marcado como de confianza en tu keyring; comprueba el fingerprint
contra el publicado en el release. Si el release no trae `.asc`, el bundle no
está firmado (la CI imprime `SKIP GPG signature` con el motivo): usa el
checksum como única verificación.

## 3. Extraer

```bash
tar -xzf dotnet-super-skills-offline-<version>.tar.gz
cd dotnet-super-skills-offline-<version>
```

## 4. Instalar por harness

`install.sh` copia los adaptadores ya generados; `--project DIR` instala en un
proyecto (por defecto el directorio actual) y `--global` en la configuración
global del usuario donde el harness lo soporta.

```bash
./install.sh --harness all --project /ruta/a/mi-proyecto
```

| Harness | Comando | Destino (proyecto) | Destino (`--global`) |
| --- | --- | --- | --- |
| OpenCode | `./install.sh --harness opencode --project DIR` | `DIR/.opencode/skills/` | `~/.config/opencode/skills/` |
| Claude Code | `./install.sh --harness claude --project DIR` | `DIR/.claude/skills/` | `~/.claude/skills/` |
| Codex | `./install.sh --harness codex --project DIR` | `DIR/.codex/dotnet-super-skills/` + bloque en `DIR/AGENTS.md` | - |
| Cursor | `./install.sh --harness cursor --project DIR` | `DIR/.cursor/rules/` y `DIR/.cursor/dotnet-skills/` | - |

Notas:

- Ejecuta `install.sh` desde dentro del directorio extraído: resuelve sus rutas
  a partir de su propia ubicación.
- Si el destino ya existe, se salta con `skip (exists, use --force)`: añade
  `--force` para sobrescribir.
- `install.sh` regenera los adaptadores con `node tools/cli.mjs adapters` antes
  de copiar; es local y no necesita red.
- Codex y Cursor solo instalan en proyecto (`--global` se ignora para ellos).
- En Windows usa Git Bash o WSL: el instalador es un script bash.

## 5. Comprobar

```bash
ls /ruta/a/mi-proyecto/.opencode/skills
```

Abre el harness y pide una tarea .NET: el router `dotnet` decide qué skill
cargar. Si el harness no ve las skills, revisa que el destino coincida con la
tabla anterior y que hayas reiniciado la sesión del agente.
