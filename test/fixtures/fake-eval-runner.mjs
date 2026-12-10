#!/usr/bin/env node
// Deterministic fake LLM router used by the eval tests: reads
// { prompt, skills } from stdin and prints a skill id based on keywords.
import { readFileSync } from 'node:fs';

const { prompt } = JSON.parse(readFileSync(0, 'utf8'));
const text = String(prompt);
let skill = 'dotnet';
if (/signalr/i.test(text)) skill = 'dotnet-signalr';
else if (/grpc|protobuf/i.test(text)) skill = 'dotnet-grpc';
else if (/blazor|editform/i.test(text)) skill = 'dotnet-blazor';
else if (/ml\.net|mlcontext|semantic kernel|ichatclient|iembeddinggenerator/i.test(text)) skill = 'dotnet-ai';
else if (/maui|collectionview|gotoasync|xaml/i.test(text)) skill = 'dotnet-maui';
else if (/dapper|ado\.net|dbconnection|micro-orm|commandbehavior/i.test(text)) skill = 'dotnet-data';
else if (/ef core/i.test(text)) skill = 'dotnet-efcore';
else if (/xunit/i.test(text)) skill = 'dotnet-testing';
else if (/aspire|apphost/i.test(text)) skill = 'dotnet-aspire';
else if (/architecture|ddd|aggregate|bounded context|arquitectura|cqrs/i.test(text)) skill = 'dotnet-architecture';
else if (/app service|container apps|azure functions|cold start|deployment slot/i.test(text)) skill = 'dotnet-cloud';
else if (/middleware|asp\.net/i.test(text)) skill = 'dotnet-aspnetcore';
else if (/jwt|oidc|authorize|secrets?|key vault|data protection|cors|csrf|antiforgery|hsts|rate limit/i.test(text)) skill = 'dotnet-security';
else if (/async|deadlock|ioptions|dependency/i.test(text)) skill = 'dotnet-core';
else if (/worker|backgroundservice|hosted service|periodictimer|timeprovider|segundo plano/i.test(text)) skill = 'dotnet-workers';
else if (/nuget|nupkg/i.test(text)) skill = 'dotnet-nuget';
else if (/benchmark|dotnet-trace|dotnet-counters|dotnet-dump|dotnet-gcdump|flame graph|gc pause|allocation|profil/i.test(text)) skill = 'dotnet-perf';
else if (/lts|sts/i.test(text)) skill = 'dotnet';
process.stdout.write(`${skill}\n`);
