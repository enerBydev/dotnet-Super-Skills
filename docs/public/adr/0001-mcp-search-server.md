# 0001 - Servidor MCP de búsqueda BM25 por stdio

- Estado: aceptado · Fecha: 2026-12-11
- Relacionado: A4 (tooling sin dependencias) en [DECISIONS.md](../DECISIONS.md)

## Contexto

Los agentes que no tienen un sistema de skills (o que corren en otro harness)
necesitan consultar el conocimiento .NET del repo sin cargar una skill entera.
Un servidor MCP es el mecanismo estándar para exponer esa búsqueda. El repo
tiene una restricción firme: **cero dependencias de runtime** (Node.js >= 20
stdlib), así que no hay margen para un modelo de embeddings ni para un cliente
de base de datos vectorial.

## Decisión

El servidor MCP es local, de búsqueda **léxica BM25**, y habla JSON-RPC por
**stdio**:

- `mcp/build-index.mjs` recorre `skills/**/*.md` y `.cache/normalized/**/*.md`,
  parte cada documento en secciones H1/H2 (el preámbulo forma la sección
  `(intro)`; el texto bajo un H1 es la sección con ese título), tokeniza con
  stopwords y un stemmer ligero propio, y escribe un índice con estadísticas
  BM25 (`k1 = 1.2`, `b = 0.75`) en `.cache/search-index.json` (`npm run index`).
  La salida es determinista:
  documentos ordenados por ruta y términos por nombre.
- `mcp/search.mjs` carga y valida el índice (`DOTNET_SKILLS_INDEX` puede
  apuntar a otro archivo) y expone `search(query, {limit})` con ranking BM25 y
  snippets; ordena por score y desempata por ruta/sección.
- `mcp/server.mjs` implementa el subconjunto de MCP que hace falta:
  `initialize`, `notifications/initialized`, `ping`, `tools/list` y
  `tools/call` con una sola tool, `search_dotnet_docs`. `stdout` lleva solo
  frames de protocolo; los logs van a `stderr`. Los errores usan los códigos
  JSON-RPC estándar (-32700 a -32603).
- La versión anunciada por el servidor sale de `package.json`, no se escribe a
  mano.

## Consecuencias

- **A favor**: funciona en cualquier máquina con Node 20+, sin red, sin
  instalar nada y sin supply chain; el índice es un JSON legible y su
  construcción es testeable y reproducible (`test/mcp.test.mjs`).
- **En contra**: la búsqueda es léxica. Encuentra vocabulario compartido
  ("migrations", "rowversion") pero no sinónimos ni paráfrasis que no
  compartan términos con la consulta.
- **Rebuild del índice**: `.cache/` está gitignored, así que el índice se
  regenera después de cambiar contenido o de ingerir docs. Sin índice, la tool
  falla con un error claro ("run npm run index first"), no con una búsqueda
  vacía.
- **Solo stdio**: un cliente por proceso, sin transporte HTTP ni acceso
  remoto. El servidor vive donde vive el agente; no hay servicio compartido ni
  autenticación que mantener.
- El snippet es una ventana de 160 caracteres alrededor del primer término de
  la consulta: orienta, no sustituye a leer la referencia.

## Alternativas consideradas

- **Embeddings + vector DB**: mejor recall semántico, pero exige un modelo
  (peso, descarga, red o servicio), una dependencia de runtime y un espacio de
  almacenamiento. Rompe la restricción de cero dependencias y añade coste por
  consulta.
- **Grep/ripgrep sobre Markdown**: cero infraestructura, pero sin ranking, sin
  secciones y sin snippets; el agente tendría que filtrar el ruido.
- **Servicio MCP remoto**: descartado por ahora; obliga a hosting,
  credenciales y disponibilidad, y este servidor debe funcionar offline.
- **Índice de terceros (p. ej. un servidor MCP ya hecho)**: expone un contrato
  ajeno y no conoce la estructura de este repo.
