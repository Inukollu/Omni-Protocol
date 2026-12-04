import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
/** guide.md and every file under guide/. */
export const GUIDE_FILES = ["guide.md", ...readdirSync(join(root, "guide")).filter(name => name.endsWith(".md")).sort().map(name => `guide/${name}`)];
const guide = GUIDE_FILES.map(name => readFileSync(join(root, name), "utf8")).join("\n");
const sources = [
  ...readdirSync(join(root, "src")).filter(name => name.endsWith(".ts")).map(name => join(root, "src", name)),
  ...readdirSync(__dirname).filter(name => name.endsWith(".ts") && name !== "guide.test.ts").map(name => join(__dirname, name)),
];

// A line under `@ts-expect-error` is a refused shape, so its names stay out of the vocabulary.
const vocabulary = new Set<string>();
for (const name of sources) {
  const lines = readFileSync(name, "utf8").split("\n");
  const text = lines.filter((_line, index) => !(lines[index - 1] ?? "").includes("@ts-expect-error")).join("\n");
  for (const word of text.match(/[A-Za-z_$][A-Za-z0-9_$-]*/g) ?? []) vocabulary.add(word);
  for (const literal of text.match(/"([^"\\\n]|\\.)*"|'([^'\\\n]|\\.)*'|`([^`\\]|\\.)*`/g) ?? []) vocabulary.add(literal.slice(1, -1));
}

// The members of every exported interface and object type, to check `Type.field` against the type.
const members = new Map<string, Set<string>>();
{
  const index = readFileSync(join(root, "src", "index.ts"), "utf8");
  for (const block of index.matchAll(/^export (?:interface|type) ([A-Za-z]+)(?:<[^>]*>)?(?: =)? \{\n([\s\S]*?)^\}/gm)) {
    const fields = new Set<string>();
    for (const field of (block[2] as string).matchAll(/^\s+([A-Za-z_$][A-Za-z0-9_$]*)\??(?:[:(<]|\s*\()/gm)) fields.add(field[1] as string);
    members.set(block[1] as string, fields);
  }
}

/** Backticked words the code does not own. */
const PROSE = new Set([
  // Literals and grammar.
  "true", "false", "null", "undefined", "n", "0", "1", "[]", "{}", "enum",
  // Names from outside this contract.
  "URLPattern", "nonce", "not-ready", "AudioContext",
  // TypeScript utility types.
  "Pick",
  // Example values.
  "Lead", "Prospect", "Dept", "Department", "Billing", "Returns", "WhatsApp",
  // Placeholders in the isolation-scheme explanation.
  "TASK_TYPE_NAME", "PROVIDER_NAME",
  // Host state the guide names but the package does not export.
  "readyOnLogin", "working", "requesting-break", "committing-break", "cancelling-break",
]);

const outsideFences = guide.replace(/```[\s\S]*?```/g, "");
const spans = [...outsideFences.matchAll(/`([^`\n]+)`/g)].map(match => match[1] as string);

const identifierLike = (span: string): boolean => /^[A-Za-z_$@.\-/()?[\]0-9]+$/.test(span) && /[A-Za-z]/.test(span);

function pieces(span: string): string[] {
  const bare = span.replace(/\(.*\)$/, "").replace(/\?$/, "");
  if (vocabulary.has(bare)) return [];
  const hop = /^([A-Z][A-Za-z]*)\.([A-Za-z_$][A-Za-z0-9_$]*)/.exec(bare);
  if (hop !== null && members.has(hop[1] as string) && !members.get(hop[1] as string)?.has(hop[2] as string)) {
    return [`${hop[1]}.${hop[2]}`];
  }
  return bare
    .split(/[.\[\]]/)
    .filter(piece => piece.length > 0 && !PROSE.has(piece) && !/^\d+$/.test(piece))
    .filter(piece => !vocabulary.has(piece));
}

/** Names an example uses without declaring them: stand-ins for the adapter's own code. */
const PLACEHOLDERS = new Set(["adapter", "context", "createAcmeAuthentication", "createConnection", "execute", "executeTeam", "expect"]);

// guide-examples.test.ts compiles complete blocks; here every block's keys and type names meet the vocabulary.
const fenced = [...guide.matchAll(/^```ts\n([\s\S]*?)^```/gm)].map(match => match[1] as string);

describe("the guide names nothing the code lacks", () => {
  it("every property key and type name in a fenced block exists somewhere in src/", () => {
    const missing = new Map<string, string>();
    for (const block of fenced) {
      for (const key of block.matchAll(/^\s*([A-Za-z_$][A-Za-z0-9_$]*)\??:\s/gm)) {
        const name = key[1] as string;
        if (!vocabulary.has(name) && !PROSE.has(name) && !PLACEHOLDERS.has(name)) missing.set(name, key[0].trim());
      }
      // Strings and comments are not code.
      const code = block.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\/[^\n]*/g, "");
      for (const type of code.matchAll(/\b([A-Z][A-Za-z0-9]+)\b/g)) {
        const name = type[1] as string;
        if (!vocabulary.has(name) && !PROSE.has(name) && !PLACEHOLDERS.has(name)) missing.set(name, type[0]);
      }
    }
    expect([...missing.entries()].map(([name, where]) => `${name}  (in \`${where}\`)`)).toEqual([]);
  });

  it("every inline-code identifier in the guide exists somewhere in src/", () => {
    const missing = new Map<string, string>();
    for (const span of spans) {
      // A guide file name is not an identifier.
      if (!identifierLike(span) || PROSE.has(span) || span.startsWith("@xema/") || span === "guide.md" || span.startsWith("guide/")) continue;
      for (const piece of pieces(span)) if (!missing.has(piece)) missing.set(piece, span);
    }
    expect([...missing.entries()].map(([piece, span]) => `${piece}  (in \`${span}\`)`)).toEqual([]);
  });
});
