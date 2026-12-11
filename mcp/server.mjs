#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { indexPath, loadIndex, search } from './search.mjs';

/** package.json is the single source of truth for the advertised version. */
const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const SERVER_INFO = { name: 'dotnet-super-skills', version: PACKAGE.version };

export const TOOLS = [
  {
    name: 'search_dotnet_docs',
    description: 'Search the .NET skills and normalized documentation with BM25 ranking.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search terms, e.g. "EF Core migrations".' },
        limit: { type: 'integer', description: 'Maximum number of results (default 10).', minimum: 1 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
];

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

export class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

function log(...args) {
  console.error('[mcp]', ...args);
}

/** Handle one JSON-RPC message. Returns a response object, or null for notifications. */
export async function handleMessage(message, { root } = {}) {
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
    return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: INVALID_REQUEST, message: 'invalid JSON-RPC request' } };
  }
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;
  try {
    const result = await dispatch(method, params, { root });
    return isNotification ? null : { jsonrpc: '2.0', id, result };
  } catch (error) {
    if (isNotification) return null;
    const code = error instanceof RpcError ? error.code : INTERNAL_ERROR;
    const response = { jsonrpc: '2.0', id, error: { code, message: error.message } };
    if (error.data !== undefined) response.error.data = error.data;
    return response;
  }
}

async function dispatch(method, params, { root }) {
  switch (method) {
    case 'initialize': {
      const p = params ?? {};
      if (p.protocolVersion !== undefined && typeof p.protocolVersion !== 'string') {
        throw new RpcError(INVALID_PARAMS, 'protocolVersion must be a string');
      }
      return {
        protocolVersion: p.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      };
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      return callTool(params, { root });
    default:
      throw new RpcError(METHOD_NOT_FOUND, `method not found: ${method}`);
  }
}

function callTool(params, { root }) {
  if (!params || typeof params !== 'object') throw new RpcError(INVALID_PARAMS, 'params must be an object');
  const { name, arguments: args = {} } = params;
  if (name !== 'search_dotnet_docs') throw new RpcError(INVALID_PARAMS, `unknown tool: ${name}`);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new RpcError(INVALID_PARAMS, 'arguments must be an object');
  const { query, limit } = args;
  if (typeof query !== 'string') throw new RpcError(INVALID_PARAMS, 'query is required and must be a string');
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw new RpcError(INVALID_PARAMS, 'limit must be a positive integer');
  }
  let index;
  try {
    index = loadIndex(indexPath(root));
  } catch (error) {
    throw new RpcError(INTERNAL_ERROR, error.message);
  }
  const results = search(query, { limit: limit ?? 10, index });
  return { content: [{ type: 'text', text: JSON.stringify(results) }] };
}

/** Serve newline-delimited JSON-RPC over stdio. stdout carries protocol frames only. */
export function serve({ input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    if (line.trim() === '') return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'parse error' } })}\n`);
        return;
      }
      const response = await handleMessage(message);
      if (response) output.write(`${JSON.stringify(response)}\n`);
    });
  });
  return new Promise((resolvePromise) => rl.on('close', () => queue.then(resolvePromise)));
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  log(`starting ${SERVER_INFO.name} ${SERVER_INFO.version}`);
  serve().catch((error) => {
    log('fatal:', error.message);
    process.exitCode = 1;
  });
}
