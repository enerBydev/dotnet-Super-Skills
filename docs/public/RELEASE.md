# Release

Cómo se publica una versión, cómo se deshace y qué restricciones tiene `main`.

## Proceso

### 1. Preparar la versión (PR)

1. Bump de versión en `package.json` y `CITATION.cff` (deben coincidir;
   `test/citation.test.mjs` falla si no). Actualiza también `date-released` en
   el CFF.
2. `CHANGELOG.md`: mueve lo de `## [Unreleased]` a una sección versionada
   `## [X.Y.Z] - YYYY-MM-DD` y deja un `## [Unreleased]` vacío arriba.
3. Busca restos de la versión anterior para no dejar cadenas desactualizadas:
   `grep -rn "<versión anterior>" --include="*.md" --include="*.mjs" --include="*.json" .`
4. Verifica en local:

   ```bash
   npm test
   node tools/cli.mjs pipeline
   ```

5. Abre el PR a `develop` (rama de integración); cuando esté todo,
   promueve `develop` → `main` y espera a que `validate` pase en verde en
   `main`.

### 2. Tag y publicación

Con `develop` ya promovido a `main`:

```bash
git checkout main && git pull
git tag vX.Y.Z
git push origin vX.Y.Z
```

El push del tag dispara `.github/workflows/release.yml`:

- **Guard**: el workflow falla si el tag no es exactamente `v<version>` de
  `package.json` (`vX.Y.Z`). Un tag mal escrito o una versión sin bump no
  publican nada.
- **Verify**: corre `npm test`, `validate`, `eval` y `audit` sobre el tag.
- **Package**: genera adaptadores y empaqueta
  `dist/dotnet-super-skills-vX.Y.Z.tgz` con `skills`, `shared`, `adapters`,
  `install.sh`, `README.md`, `LICENSE` y `NOTICE`.
- **Offline package**: `node tools/package.mjs` construye
  `dist/dotnet-super-skills-offline-<version>.tar.gz` + `SHA256SUMS` (y
  `SHA256SUMS.asc` si el repo tiene el secret `GPG_PRIVATE_KEY`; si no, SKIP con
  motivo). Ver [OFFLINE-INSTALL](OFFLINE-INSTALL.md).
- **Publish**: crea el GitHub release con notas generadas
  (`gh release create vX.Y.Z dist/*.tgz dist/*.cdx.json dist/*.tar.gz dist/SHA256SUMS [dist/SHA256SUMS.asc] --generate-notes`).

### 3. Post-release

- Comprueba el release y el asset en GitHub (`gh release view vX.Y.Z`).
- Verifica que `main` sigue verde tras el tag.
- Anuncia la versión donde corresponda y abre `## [Unreleased]` para el
  siguiente ciclo (ya viene vacío desde el PR de release).
- No muevas ni reutilices un tag publicado: si hace falta corregir, publica
  `X.Y.Z+1`.

## Rollback

Si el release está mal (contenido roto, versión equivocada):

1. Borra el GitHub release (y con él el asset):

   ```bash
   gh release delete vX.Y.Z --yes
   ```

2. Borra el tag en remoto y en local:

   ```bash
   git push origin :refs/tags/vX.Y.Z
   git tag -d vX.Y.Z
   ```

3. Revierte el commit de release en `main` con un PR:

   ```bash
   git revert <sha-del-commit>
   ```

   El revert restaura versión y changelog y pasa otra vez por `validate`.

4. Corrige lo que falló y repite el proceso con una versión nueva.

Un tag re-pusheado vuelve a disparar `release.yml`: borra el tag remoto antes
de re-publicar para no crear releases duplicados. El `.tgz` ya descargado no se
puede retirar del mundo, pero el release y el tag dejan de existir.

## Protección de rama

`main` está protegida: para quien no es admin es **PR-only** (no se puede
pushear directo). Los admins técnicamente pueden saltársela, pero todo cambio
de release va por PR para que `validate` corra antes del merge. El push del tag
es la única escritura directa del proceso, y solo la hacen los mantenedores.

`develop` es la rama de integración y hoy no está protegida: recibe los pushes
del desarrollo diario, pero la release solo se etiqueta desde `main`.
