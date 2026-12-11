# Idioma (ES | EN)

Política bilingüe del repositorio. El contenido técnico se escribe dos veces con
reglas distintas según quién lo lee: un agente o una persona.

## Qué es canónico

- **Inglés, canónico para agentes.** `skills/<name>/SKILL.md` y las
  referencias de `skills/*/references/*.md` están en inglés. Es lo que cargan los
  harnesses: la `description` decide el routing y el cuerpo entra en contexto
  cuando el harness selecciona la skill. Los presupuestos de tokens se miden
  sobre el inglés.
- **Español, espejo de los puntos de entrada.** Cada `skills/<name>/SKILL.es.md`
  es la traducción del `SKILL.md` de su skill, para lectura humana en OpenCode
  (Rune) o en GitHub. No es contenido canónico y ningún harness la carga.
- **Las referencias no se traducen.** Duplicar 58 documentos técnicos
  multiplicaría el coste de mantenimiento y el riesgo de divergencia sin mejorar
  el routing: el inglés sigue siendo la fuente de precisión.
- **La documentación de proyecto** (`docs/public/`, `shared/glossary.md`) sigue
  en español, como hasta ahora.

## Cómo se reconoce un espejo

`SKILL.es.md` empieza con este front matter y **no** declara `name`:

```yaml
---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---
```

- `translation_of` apunta al original traducido.
- `language` es el idioma del espejo.
- `source_verified` es la fecha en que se revisó el inglés contra el que se
  tradujo.
- Sin `name` ningún harness confunde el espejo con la skill: los puntos de
  entrada se descubren por `SKILL.md` (`tools/lib/skills.mjs`) y los adaptadores
  solo copian `SKILL.md` más `references/`.

Tras el front matter va una línea que lo deja claro (con el nombre de la skill):

> Espejo para personas de `dotnet-efcore`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

## Qué se traduce y qué no

Usa `shared/glossary.md` para la terminología. Se mantienen en inglés:

- nombres de skills (`dotnet-efcore`), rutas de archivo, comandos
  (`dotnet ef`, `aspire publish`), bloques de código y API/tipos
  (`IChatClient`, `BackgroundService`, `x:DataType`);
- claves de front matter y valores de código;
- cada fila de tabla y cada bloque de código del original: el espejo conserva
  todas las tablas y todos los fences del `SKILL.md`.

El resto se traduce de forma fiel: títulos, prosa, checklists y reglas de oro.
Un espejo nunca añade consejos nuevos ni cambia el significado.

## Cómo actualizar ambos

1. Cambia primero el inglés (`SKILL.md`) y pasa `node tools/cli.mjs pipeline`.
2. Actualiza `SKILL.es.md` con el mismo cambio y pon `source_verified` a la
   fecha de la revisión.
3. Si el cambio toca terminología, actualiza `shared/glossary.md` y todos los
   espejos que usen el término.
4. `npm test` ejecuta `test/translations.test.mjs`: falla si falta un espejo, si
   le faltan `translation_of`/`language`, si no menciona la skill o si no tiene
   el mismo número de fences que el original.

## Checklist de revisión

- [ ] Existe `SKILL.es.md` para cada `SKILL.md` y el front matter tiene
      `translation_of: SKILL.md`, `language: es` y `source_verified`.
- [ ] No hay clave `name` en el front matter del espejo.
- [ ] Todos los bloques de código y filas de tabla del original están presentes.
- [ ] Skills, rutas, comandos, API/tipos y claves de front matter siguen en inglés.
- [ ] La terminología sigue `shared/glossary.md`.
- [ ] La traducción no añade ni omite consejos.
- [ ] El espejo no aparece como punto de entrada de harness en
      `docs/public/FILE-MANIFEST.md` ni en adapters/.
- [ ] `npm test` y `node tools/cli.mjs pipeline` verdes.
