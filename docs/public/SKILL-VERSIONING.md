# Versionado y deprecación de skills

Qué número sube cuándo, cómo se retira una skill y quién es dueño de cada tema.
[RELEASE](RELEASE.md) describe cómo se publica una versión; este documento fija
las reglas de contenido que el release no cubre.

## 1. Dos ejes que no se mezclan

| Eje | Dónde vive | Qué responde | Quién lo mueve |
| --- | --- | --- | --- |
| Versión del paquete | `package.json` (+ espejos) y el tag `vX.Y.Z` | ¿Cambió el artefacto que instalo? | El PR de release |
| Aplicabilidad .NET | `shared/versions.yaml`; `metadata.versions` en `SKILL.md` y `versions:` en referencias (convención) | ¿Para qué versiones de .NET sirve este consejo? | `versions sync` + revisión del contenido |

Son independientes: un cambio de contenido puede no tocar .NET, y un canal nuevo
de .NET puede no cambiar el paquete. No se deduce uno del otro.

### 1.1 Versión del paquete (SemVer)

- `package.json` es la fuente única. Debe coincidir con `CITATION.cff`
  (`test/citation.test.mjs`), con `.claude-plugin/plugin.json`
  (`test/npm-package.test.mjs`) y con la línea de estado de `README.md`.
- El tag se corta desde `main` como `vX.Y.Z`; `release.yml` falla si no coincide
  exactamente con la versión de `package.json`.
- El borrador de `CHANGELOG.md` sale de commits convencionales
  (`node tools/changelog.mjs`); un `!` en el tipo o un footer `BREAKING CHANGE:`
  agrupa el cambio como Breaking. El borrador se revisa a mano.
- Se aplica [SemVer](https://semver.org/): MAJOR rompe, MINOR añade, PATCH
  corrige.

En `0.x` (hoy `0.2.0`) el proyecto mantiene la misma disciplina, pero por SemVer
el *minor* es el slot de ruptura: un cambio breaking sube `0.MINOR.0`, no
`MAJOR.0.0`, y se sigue marcando como Breaking en el CHANGELOG. Desde `1.0.0`
aplica la tabla de §2 tal cual.

### 1.2 Aplicabilidad .NET

- `shared/versions.yaml` es la matriz: `verified_at` (cuándo se comprobó la
  página de la política), `policy_last_updated` (fecha que publica Microsoft),
  `policy_url`, `current`, `lts` y `channels[]` con `version`, `release`
  (`LTS`/`STS`), `status` (`supported`/`eol`) y `eol`.
- Se regenera con `node tools/cli.mjs versions sync` desde la política oficial;
  **no se editan canales a mano**. `versions sync --check` sale 1 si el archivo
  quedó desfasado, pero es un comando **manual**: ni el pipeline ni ningún
  workflow lo ejecutan todavía (candidato a paso de CI futuro). No es un gate.
- `metadata.versions` de `SKILL.md` solo puede declarar versiones presentes en
  la matriz; `validate` rechaza cualquier otra (`unknown .NET version`). El
  `versions:` de las referencias es una **convención de aplicabilidad**, no un
  contrato: `validate` no lo lee, así que una referencia con una versión ausente
  de la matriz no falla. Se mantiene honesto por revisión, no por gate.
- `validate` avisa si una skill declara una versión EOL. La guía correcta es
  *upgrade-first*: decir que está fuera de soporte y cómo migrar, sin fingir
  soporte.
- "Soportado" no es "aplicable técnicamente": el material puede seguir siendo
  correcto para una versión EOL, pero eso no es soporte.

## 2. Cuándo subir MAJOR, MINOR o PATCH

El bump se decide en el PR de release, sobre el conjunto de cambios desde el
último tag: un commit individual solo marca `!` cuando rompe, y la release toma
el mayor de los cambios incluidos.

| Bump | Criterio | Ejemplos concretos |
| --- | --- | --- |
| **MAJOR** (en `0.x`: MINOR) | Un consumidor existente se rompe: routing, nombres, contrato o CLI. | Renombrar `dotnet-data` a `dotnet-dapper` sin alias; eliminar una skill; borrar o renombrar una referencia enlazada desde un SKILL.md (`migrations.md` → `ef-migrations.md`); retirar un comando o flag del CLI documentado en `README.md`; subir `engines.node`; exigir un campo nuevo de frontmatter. |
| **MINOR** | Se añade superficie sin romper lo existente. | Nueva skill (con fila en el router, caso de routing, golden QA, fuentes y fila en el manifest); nueva referencia; nuevo comando del CLI; nuevo doc o harness; deprecar una skill sin retirarla; dejar de declarar versiones EOL en `versions:`; renombrar una referencia conservando la antigua. |
| **PATCH** | Se corrige lo mismo que ya existía. | API mal nombrada, default equivocado, límite de versión mal puesto, typo, link roto, recorte de presupuesto sin perder hechos, `last_verified` refrescado tras re-verificar sin cambios, `versions sync` que solo mueve `verified_at`. |

- **Sin release por sí solos**: tests, CI, docs internas y artefactos generados;
  viajan con la siguiente release.
- **Un bump por release**, no por PR: si se mezclan una skill nueva y un typo,
  la release es MINOR.
- Un cambio breaking exige `!` en el commit y un `BREAKING CHANGE:` con la
  migración concreta (skill antigua → nueva, referencia antigua → nueva).
- La versión del paquete no sigue a las versiones de .NET. Un canal nuevo o un
  EOL cambia `versions.yaml` y como mucho el contenido, pero no fuerza un bump
  por sí mismo. Precedente: la declaración de soporte 10/11 viajó en la minor
  `0.2.0` (ver `CHANGELOG.md`).

## 3. Ciclo de vida de una skill

```
proposed ──> active ──> deprecated ──> retired
               ^             │
               └─ reactivar si el reemplazo no cuajó
```

| Estado | Señal | Requisitos |
| --- | --- | --- |
| `proposed` | Issue `skill-request` o entrada en `gaps.md` | No hay directorio vacío: nada de stubs |
| `active` | `skills/<nombre>/` con contenido real | Router, caso de routing, golden QA, fuentes registradas, fila en el manifest |
| `deprecated` | Avisa y apunta al reemplazo | Sigue instalada y enrutable durante la gracia |
| `retired` | Ya no existe en el paquete | Checklist de §3.2 |

### 3.1 Deprecar

1. Marca en el front matter de `SKILL.md` (convención; `validate` todavía no la
   exige, pero ignora claves desconocidas de `metadata`, así que no rompe nada):

   ```yaml
   metadata:
     deprecated: true
     replaced_by: dotnet-x
   ```

   El marcador vive solo en el contenido canónico: los adaptadores copian
   únicamente `name` y `description` (más `id` en OpenCode), así que quien
   consume una skill instalada no lo ve. Lo que sí ve es la nota del cuerpo y la
   anotación del router: esos dos son los avisos reales.

2. En el cuerpo, justo tras el título: `> Deprecated: usa \`dotnet-x\` ...` con
   el motivo y el enlace a la skill sucesora.
3. En el router, la fila **se queda**, anotada `(deprecada → dotnet-x)`:
   `validate` exige que toda skill existente siga referenciada.
4. Conserva los triggers antiguos en la `description` para que los prompts viejos
   sigan llegando a ella durante la gracia.
5. Evals: mantén el caso de routing que espera la skill antigua (demuestra que
   aún enruta) y añade o actualiza el caso que espera la nueva para el mismo
   tema.
6. `CHANGELOG.md`: entrada bajo `### Deprecated` (se redacta a mano; el
   generador no tiene ese grupo).
7. No toques `docs/public/FILE-MANIFEST.md`: los archivos siguen existiendo.
8. Gracia: no se retira en la misma release. Como mínimo una release de eje
   completa (MAJOR; en `0.x`, MINOR) después del anuncio y nunca en un PATCH.

### 3.2 Retirar

Checklist de retirada (la hace el PR que borra la skill):

- [ ] `skills/<nombre>/` eliminado.
- [ ] Fila del router eliminada (`skills/dotnet/SKILL.md`), sin menciones que
      sigan enrutando al nombre antiguo.
- [ ] Casos de `evals/routing.yaml` eliminados o re-apuntados a la sucesora
      (`eval` falla con `unknown expected skill`).
- [ ] `evals/golden-qa/<nombre>.yaml` movido a la sucesora o eliminado (`eval`
      falla si un caso apunta a una skill inexistente).
- [ ] Casos de `evals/agent/*.yaml` con `expect_skill` antiguo revisados.
- [ ] `docs/public/FILE-MANIFEST.md`: filas del `SKILL.md`, de sus referencias y
      del golden file (`evals/golden-qa/<nombre>.yaml`) eliminadas o trasladadas
      (`audit` falla si no coincide).
- [ ] Enumeraciones actualizadas: `README.md` (tabla de skills y recuento tipo
      "18 skills operativas"), `.claude-plugin/plugin.json` (`description`) y
      `.claude-plugin/marketplace.json` (`description` del plugin).
- [ ] `shared/sources.yaml`: ninguna referencia restante cita URLs de la skill
      retirada. Una fuente que quede sin uso puede quedarse en el registro (es
      procedencia, no inventario de skills), pero no se borra si aún se cita.
- [ ] `adapters/`: no se toca a mano (generado y gitignored); se regenera.
- [ ] `CHANGELOG.md`: entrada bajo `### Removed`, con aviso a usuarios:
      `install.sh upgrade` copia pero no borra, así que la copia instalada de la
      skill retirada persiste hasta `install.sh uninstall` (o borrar el
      directorio a mano).
- [ ] Release con el bump que corresponda (§2).

## 4. Nombres y propiedad

- Formato `skills/dotnet-<tema>/`, kebab-case en minúsculas; el `name` del front
  matter debe ser igual al directorio (`validate`). Ejemplo: `dotnet-efcore`.
- **Un dueño por tema**: la tabla del router decide. Si dos skills se solapan, se
  carga la dueña del artefacto principal y se cross-linkea la otra; el mismo
  hecho no se duplica en dos skills.
- El router lista todas las skills: `validate` falla si falta una.
- **Renombrar** = skill nueva con el nombre nuevo + skill antigua deprecada con
  `replaced_by` (§3.1); ambas en el router durante la gracia. El nombre antiguo
  no se reutiliza jamás para otro tema: una instalación vieja enrutaría mal.
- Sin sufijos de versión en el nombre (`dotnet-efcore-v2`, `dotnet-core2`): el
  reemplazo se expresa con la gracia, no con el nombre.

## 5. Política de versiones .NET

- La matriz oficial es `shared/versions.yaml`; se consulta antes de cualquier
  afirmación de soporte, se refresca con `versions sync` y se comprueba con
  `versions sync --check` (manual, ver §1.2).
- Hoy declara soportadas **.NET 10 (LTS)** y **.NET 11 (STS)**, y EOL 8.0 y 9.0.
  Las fechas concretas se leen del archivo, no de este documento.
- Líneas: LTS para trabajo nuevo en producción salvo que el proyecto ya esté
  pinneado a STS (regla del router).
- **Canal nuevo** (la política publica una versión): `versions sync`, revisar la
  línea del router y las referencias con hechos versionados, y declararla en
  `versions:` solo si el material se revisó para ella.
- **Canal a EOL**: `versions sync` lo marca; `validate` avisa si alguna skill lo
  declara; se pasa la guía a *upgrade-first* y se retira de `versions:` en la
  siguiente revisión de esa referencia.
- **Interacción con `last_verified`**: no se mezclan. `last_verified` dice cuándo
  se contrastó el contenido contra su fuente; `verified_at` de
  `versions.yaml`, cuándo se contrastó la matriz contra la política. Un release
  de .NET no refresca `last_verified`: solo la revisión real lo hace.

## 6. Cadencia de revisión

- **Trimestral**: revisar cada referencia contra sus fuentes (empezando por las
  más antiguas), correr `versions sync --check`, `validate`, `eval`,
  `trace --verify` y actualizar `last_verified` solo de lo re-verificado.
- **Frescura**: `validate` clasifica `last_verified` con 90 días de aviso y 180
  de error (ver `tools/lib/freshness.mjs` y los SLO de
  [OBSERVABILITY](OBSERVABILITY.md)). Pasado 180, `validate` falla y el CI se
  pone rojo: 180 días es el límite duro, el trimestre mantiene margen.
- `validate --today YYYY-MM-DD` fija "hoy" para reproducir el cálculo.
- `refresh` corre semanalmente, ingesta las fuentes y abre un PR si cambió el
  lock; **no** toca `last_verified`: el drift se revisa a mano.
- `report` mide además `stale_sources` (>365 días de `ms_date` en docs
  normalizados): es una señal sobre la fuente, no sobre la referencia.

## 7. Checklist de mantenedor

Antes de abrir el PR:

- [ ] El bump elegido en §2 es el mayor de los cambios incluidos.
- [ ] Si es breaking: `!` y `BREAKING CHANGE:` con la migración.
- [ ] Nueva skill: router + `evals/routing.yaml` + `evals/golden-qa/` + fuentes +
      `FILE-MANIFEST.md`.
- [ ] Renombrada: antigua deprecada con `replaced_by`, ambas en el router, evals
      de las dos.
- [ ] Retirada: checklist de §3.2 completa.
- [ ] `metadata.versions` (SKILL.md) solo con versiones de
      `shared/versions.yaml`; `versions:` de referencias coherente con la matriz
      (convención, no gate), y `last_verified` solo si se re-verificó de verdad.
- [ ] `npm test` verde y `node tools/cli.mjs pipeline` verde.
- [ ] `CHANGELOG.md` con la entrada revisada a mano.
