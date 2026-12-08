# Decisiones de arquitectura (públicas)

Notas internas y su razonamiento detallado: submódulo `docs/internal`
(`enerBydev/dotnet-Super-Skills-docs`).

## A1 - Hub-and-spoke en vez de mega-skill

- Contexto: una skill debe descubrirse por `description` y caber en contexto.
- Decisión: router `dotnet` + skills de dominio + referencias bajo demanda.
- Alternativa descartada: una única skill con todo el ecosistema.
- Consecuencia: dueño único por tema y tabla de routing mantenida (validate la
  verifica).

## A2 - Ingesta de repos de docs, no scraping

- Decisión: leer los repos Markdown de Microsoft y renderizar conocimiento
  propio.
- Razón: diff incremental, historial, licencia clara, `ms.date`/`monikerRange`.
- Consecuencia: el pipeline es reproducible y auditable.

## A3 - Contenido canónico + adaptadores generados

- Decisión: `skills/` canónico; `adapters/` output gitignored.
- Razón: el core no debe depender de sintaxis de un harness.
- Consecuencia: `install.sh` regenera antes de copiar.

## A4 - Tooling sin dependencias (Node stdlib)

- Razón: portabilidad, cero supply-chain, CI sin `npm install`.
- Consecuencia: parser YAML propio de subconjunto documentado y testeado.

## A5 - Procedencia verificable

- Decisión: `sources:` en cada referencia + `public_url` en el registro.
- Razón: impedir citas inventadas y medir trazabilidad.
- Consecuencia: `trace --verify` es un gate más.

## A6 - Evals deterministas por defecto

- Decisión: routing léxico (proxy) + cobertura golden QA sin LLM.
- Razón: CI barato y reproducible; un runner LLM es opcional.
- Consecuencia: el proxy mide vocabulario de descripciones, no calidad de
  respuesta; `EVAL_RUNNER` (o `--runner`) permite sustituirlo por un modelo real
  sin añadir dependencias al repo.

## A7 - Documentación híbrida con submódulo interno

- Decisión: `docs/public` versionado; `docs/internal` como submódulo privado.
- Razón: separar audiencias y permisos manteniendo un solo checkout.
- Consecuencia: consumidores públicos clonan sin `--recurse-submodules`.

## A8 - Idiomas

- Decisión: cuerpo de skills en inglés (terminología .NET), triggers EN/ES,
  documentación de proyecto en español.
- Razón: matching con la documentación oficial y comodidad del equipo.
