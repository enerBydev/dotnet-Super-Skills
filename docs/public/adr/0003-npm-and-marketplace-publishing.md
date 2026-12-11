# 0003 - Publicación en npm, marketplace de Claude Code y bundle offline

- Estado: aceptado · Fecha: 2026-12-11
- Relacionado: [PUBLISHING.md](../PUBLISHING.md), [RELEASE.md](../RELEASE.md), [OFFLINE-INSTALL.md](../OFFLINE-INSTALL.md)

## Contexto

El mismo conocimiento tiene que llegar a tres públicos con restricciones
distintas: usuarios npm (`npx` sin clonar), usuarios de Claude Code (plugin), y
entornos sin red o con instalación controlada. Además, hay acciones que solo
puede hacer el dueño del proyecto (tiene las credenciales), y el repo debe
separar eso de lo que cualquiera puede ejecutar.

## Decisión

Tres canales, un mismo contenido versionado:

- **npm**: el paquete `dotnet-super-skills` (bin `scripts/dotnet-super-skills.mjs`,
  `files` en `package.json`, adaptadores generados en `prepack`,
  `publishConfig.access=public`). El launcher expone
  `install|upgrade|uninstall|list` y delega en `install.sh`.
- **Marketplace de Claude Code**: `.claude-plugin/plugin.json` (manifiesto) y
  `.claude-plugin/marketplace.json` con `source: "./"`. El propio repo es el
  marketplace; no hay registro intermedio.
- **Bundle offline**: `tools/package.mjs` arma `adapters/`, `skills/`,
  `shared/`, `tools/`, `install.sh`, `package.json`, `LICENSE`, `NOTICE` y un
  README; produce un `.tar.gz` determinista (mtime fijado, owner/gid 0, orden
  estable), `SHA256SUMS` y, si hay clave, `SHA256SUMS.asc` (firma detached; nunca
  se finge una firma). No incluye `FILE-MANIFEST.md`: inventaría el repo y
  `audit` fallaría dentro del bundle.

Guardas:

- **Tag guard** en `.github/workflows/release.yml`: el tag debe ser
  exactamente `v<version>` de `package.json`; si no, el workflow falla sin
  publicar nada.
- `package.json` y `CITATION.cff` deben coincidir en versión
  (`test/citation.test.mjs`); el release se etiqueta solo desde `main`
  promovido desde `develop`.

Solo el dueño puede: publicar en npm (token), enviar el plugin al directorio de
Anthropic (`claude.ai/directory`, requiere plan de pago), y aportar la clave GPG
del bundle firmado (`GPG_PRIVATE_KEY` como secret). Cualquiera puede clonar el
repo, usar el paquete publicado o instalar el bundle offline verificando el
checksum.

## Consecuencias

- Un mismo artefacto canónico sirve a registro, marketplace y air-gapped; los
  adaptadores se regeneran antes de empaquetar y nunca se commitean.
- Un tarball publicado no se puede retirar del mundo: un error se corrige con
  una versión nueva (`npm unpublish` solo dentro de las 72 h para errores
  inmediatos). Los tags no se mueven ni se reutilizan.
- La firma del bundle es opcional por diseño: sin secret, el release publica
  checksum y lo dice; nunca un `.asc` falso.
- La parte de publicación depende de credenciales humanas: el repo puede
  quedar "listo para publicar" (paquete empaquetable, manifiestos válidos,
  bundle reproducible) sin que la publicación haya ocurrido.
- El plugin del marketplace se valida en local con
  `claude plugin validate . --strict` (sale 0; solo avisa del icono ausente).

## Alternativas consideradas

- **Solo GitHub releases**: simple, pero obliga a clonar y no da `npx`.
- **Un registro propio**: hosting y disponibilidad que nadie pidió.
- **Publicar el plugin en un registry de terceros**: el marketplace del repo ya
  es el registro y evita un salto extra.
- **Firma obligatoria del bundle**: bloquearía releases sin clave GPG del
  dueño; la firma opcional mantiene el release disponible y auditable por
  checksum.
- **Dejar la publicación automatizada en CI**: npm exige el token del dueño y
  el directorio de Anthropic exige su plan; automatizar no elimina esas
  credenciales y añadiría superficie de secretos.
