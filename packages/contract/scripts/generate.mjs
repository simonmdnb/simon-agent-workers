#!/usr/bin/env node
// Generates TypeScript types and zod schemas from shared/schemas/*.json into src/generated/.
// shared/schemas stays the single source of truth. Nothing here is hand-edited downstream.
//
//   node scripts/generate.mjs           write the generated files
//   node scripts/generate.mjs --check   exit 1 if the committed files are stale (used by CI and the root scripts)
//
// Scope: the generator covers the structural keywords the schemas use (type, enum, const, properties,
// required, items, $ref, pattern, min/max, minLength/maxLength, minItems, propertyNames). Cross-field rules
// (allOf, oneOf, if/then/not) are NOT generated: scripts/lead.py and scripts/validate-state.sh enforce them
// and stay authoritative. A keyword the generator does not know makes it fail, so a schema change that adds
// one forces a decision here instead of silently producing a weaker type.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaDir = path.resolve(here, '../../../shared/schemas');
const outDir = path.resolve(here, '../src/generated');

const IGNORED = new Set(['$schema', '$id', 'title', 'description', 'default', 'examples']);
const CONDITIONAL = new Set(['allOf', 'oneOf', 'anyOf', 'if', 'then', 'else', 'not']);
const KNOWN = new Set([
  'type', 'enum', 'const', 'properties', 'required', 'items', '$ref', '$defs', 'pattern', 'minimum', 'maximum',
  'minLength', 'maxLength', 'minItems', 'additionalProperties', 'propertyNames',
]);

/** file -> what to emit. `root` names the root type, `defs` names selected $defs. */
const TARGETS = [
  { file: 'task.schema.json', root: 'TaskMap', defs: { task: 'Task' } },
  { file: 'lead.schema.json', root: 'LeadState', settingsFromDefaults: 'leadSettingKeys' },
  { file: 'metrics.schema.json', root: 'MetricRow' },
  { file: 'report.schema.json', root: 'Report' },
];

const lower = (s) => s[0].toLowerCase() + s.slice(1);
const q = (v) => JSON.stringify(v);

function check(node, where) {
  for (const k of Object.keys(node)) {
    if (IGNORED.has(k) || CONDITIONAL.has(k) || KNOWN.has(k)) continue;
    throw new Error(`generate: unsupported keyword "${k}" at ${where}. Teach scripts/generate.mjs about it.`);
  }
}

function typesOf(node) {
  return Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
}

function refName(ref, defs) {
  const m = /^#\/\$defs\/(.+)$/.exec(ref);
  if (!m || !defs[m[1]]) throw new Error(`generate: cannot resolve ${ref}`);
  return defs[m[1]];
}

// ---- TypeScript ----
function ts(node, ctx, where, indent = '') {
  check(node, where);
  if (node.$ref) return refName(node.$ref, ctx.defNames);
  if (node.enum) return node.enum.map(q).join(' | ');
  if ('const' in node) return q(node.const);
  const parts = typesOf(node).map((t) => {
    switch (t) {
      case 'string': return 'string';
      case 'integer': case 'number': return 'number';
      case 'boolean': return 'boolean';
      case 'null': return 'null';
      case 'array': return `${wrap(node.items ? ts(node.items, ctx, `${where}[]`, indent) : 'unknown')}[]`;
      case 'object': return obj(node, ctx, where, indent);
      default: throw new Error(`generate: unsupported type ${t} at ${where}`);
    }
  });
  if (parts.length) return parts.join(' | ');
  if (node.properties || node.additionalProperties) return obj(node, ctx, where, indent);
  return 'unknown';
}
const wrap = (s) => (/[ |]/.test(s) && !/^[{(]/.test(s) ? `(${s})` : s);

function obj(node, ctx, where, indent) {
  const props = node.properties ?? {};
  const req = new Set(node.required ?? []);
  const inner = `${indent}  `;
  const lines = Object.entries(props).map(([k, v]) => {
    const doc = v.description ? `${inner}/** ${v.description.replace(/\*\//g, '*\\/')} */\n` : '';
    return `${doc}${inner}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k)}${req.has(k) ? '' : '?'}: ${ts(v, ctx, `${where}.${k}`, inner)};`;
  });
  if (node.additionalProperties && typeof node.additionalProperties === 'object') {
    const extra = ts(node.additionalProperties, ctx, `${where}.*`, inner);
    if (!lines.length) return `Record<string, ${extra}>`;
    lines.push(`${inner}[key: string]: ${extra};`);
  }
  return lines.length ? `{\n${lines.join('\n')}\n${indent}}` : 'Record<string, unknown>';
}

// ---- zod ----
function zod(node, ctx, where) {
  check(node, where);
  if (node.$ref) return ctx.zodNames[/^#\/\$defs\/(.+)$/.exec(node.$ref)?.[1]] ?? refName(node.$ref, ctx.defNames);
  if (node.enum) {
    const vals = node.enum.filter((v) => v !== null);
    if (vals.some((v) => typeof v !== 'string')) throw new Error(`generate: non-string enum at ${where}`);
    return `z.enum([${vals.map(q).join(', ')}])${vals.length < node.enum.length ? '.nullable()' : ''}`;
  }
  if ('const' in node) return `z.literal(${q(node.const)})`;
  const types = typesOf(node);
  const nullable = types.includes('null');
  const base = types.filter((t) => t !== 'null');
  let out;
  if (base.length > 1) {
    out = `z.union([${base.map((t) => zodType(t, node, ctx, where)).join(', ')}])`;
  } else if (base.length === 1) {
    out = zodType(base[0], node, ctx, where);
  } else if (node.properties || node.additionalProperties) {
    out = zodType('object', node, ctx, where);
  } else {
    out = 'z.unknown()';
  }
  return nullable ? `${out}.nullable()` : out;
}

function zodType(t, node, ctx, where) {
  switch (t) {
    case 'string': {
      let s = 'z.string()';
      if (node.minLength != null) s += `.min(${node.minLength})`;
      if (node.maxLength != null) s += `.max(${node.maxLength})`;
      if (node.pattern) s += `.regex(new RegExp(${q(node.pattern)}))`;
      return s;
    }
    case 'integer': case 'number': {
      let s = t === 'integer' ? 'z.number().int()' : 'z.number()';
      if (node.minimum != null) s += `.min(${node.minimum})`;
      if (node.maximum != null) s += `.max(${node.maximum})`;
      return s;
    }
    case 'boolean': return 'z.boolean()';
    case 'null': return 'z.null()';
    case 'array': {
      let s = `z.array(${node.items ? zod(node.items, ctx, `${where}[]`) : 'z.unknown()'})`;
      if (node.minItems != null) s += `.min(${node.minItems})`;
      return s;
    }
    case 'object': {
      const props = node.properties ?? {};
      const req = new Set(node.required ?? []);
      const entries = Object.entries(props).map(
        ([k, v]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k)}: ${zod(v, ctx, `${where}.${k}`)}${req.has(k) ? '' : '.optional()'},`,
      );
      if (node.additionalProperties && typeof node.additionalProperties === 'object' && !entries.length) {
        const key = node.propertyNames?.pattern ? `z.string().regex(new RegExp(${q(node.propertyNames.pattern)}))` : 'z.string()';
        return `z.record(${key}, ${zod(node.additionalProperties, ctx, `${where}.*`)})`;
      }
      return entries.length ? `z.object({\n${entries.join('\n')}\n})` : 'z.record(z.string(), z.unknown())';
    }
    default: throw new Error(`generate: unsupported type ${t} at ${where}`);
  }
}

function render({ file, root, defs = {}, settingsFromDefaults }) {
  const schema = JSON.parse(fs.readFileSync(path.join(schemaDir, file), 'utf8'));
  const defNames = defs;
  const zodNames = Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, `${lower(v)}Schema`]));
  const ctx = { defNames, zodNames };
  const out = [
    `// GENERATED by packages/contract/scripts/generate.mjs from shared/schemas/${file}. Do not edit.`,
    '// Cross-field rules (allOf, oneOf, if/then) are not generated: scripts/lead.py stays authoritative for them.',
    "import { z } from 'zod';",
    '',
  ];
  for (const [key, typeName] of Object.entries(defs)) {
    const node = schema.$defs?.[key];
    if (!node) throw new Error(`generate: ${file} has no $defs.${key}`);
    out.push(`export type ${typeName} = ${ts(node, ctx, `${file}#${key}`)};`);
    out.push(`export const ${zodNames[key]} = ${zod(node, ctx, `${file}#${key}`)};`, '');
  }
  // Root, without $defs (they are emitted above).
  const { $defs: _omit, ...rootNode } = schema;
  out.push(`export type ${root} = ${ts(rootNode, ctx, `${file}#`)};`);
  out.push(`export const ${lower(root)}Schema = ${zod(rootNode, ctx, `${file}#`)};`, '');
  if (settingsFromDefaults) {
    const keys = Object.entries(schema.properties ?? {}).filter(([, v]) => 'default' in v).map(([k]) => k);
    out.push('/** Adjustable settings: the lead.schema.json properties that carry a default. */');
    out.push(`export const ${settingsFromDefaults} = [${keys.map(q).join(', ')}] as const;`, '');
  }
  return out.join('\n');
}

const files = Object.fromEntries(TARGETS.map((t) => [`${t.file.replace('.schema.json', '')}.ts`, render(t)]));
const check_ = process.argv.includes('--check');
fs.mkdirSync(outDir, { recursive: true });

if (check_) {
  const stale = Object.entries(files).filter(([name, body]) => {
    const p = path.join(outDir, name);
    return !fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body;
  });
  if (stale.length) {
    console.error(`contract: generated files are stale: ${stale.map(([n]) => n).join(', ')}. Run: npm run gen`);
    process.exit(1);
  }
  console.log('contract: generated files are up to date');
} else {
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), body);
  console.log(`contract: wrote ${Object.keys(files).join(', ')}`);
}
