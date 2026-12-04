import { spawnSync } from "node:child_process";
import ts from "typescript";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A ```ts block that parses must type-check, and each type it declares must match the package's.
// A block that does not parse is a fragment, left to guide.test.ts.

/** Stand-ins for the adapter's own code. Kept equal to the list in guide.test.ts. */
const PLACEHOLDERS = new Set(["adapter", "context", "createAcmeAuthentication", "createConnection", "execute", "executeTeam", "expect"]);

const root = join(__dirname, "..");
const GUIDE_FILES = ["guide.md", ...readdirSync(join(root, "guide")).filter(name => name.endsWith(".md")).sort().map(name => `guide/${name}`)];
const work = join(root, "node_modules", ".cache", "guide-examples");
const modules = { index: "index.ts", validation: "validation.ts", testing: "testing.ts" } as const;

const exported = (file: string): string[] =>
  [...new Set([...readFileSync(join(root, "src", file), "utf8").matchAll(/^export (?:type|interface|function|const|class|async function) ([A-Za-z_$][A-Za-z0-9_$]*)/gm)]
    .map(match => match[1] as string))].sort();
const exports = Object.fromEntries(Object.entries(modules).map(([key, file]) => [key, exported(file)])) as Record<keyof typeof modules, string[]>;
const source = (file: string) => `../../../src/${file.replace(/\.ts$/, ".js")}`;

interface Block { file: string; line: number; body: string; declared: Set<string>; types: { name: string; generic: boolean; defaulted: boolean }[] }
/** The compiled file's basename for a block, and the guide place it came from. */
const nameOf = (block: Pick<Block, "file" | "line">): string => `${block.file.replace(/\.md$/, "").replace(/[^A-Za-z0-9]/g, "_")}_L${block.line}`;
const placeOf = new Map<string, string>();

const blocks: Block[] = GUIDE_FILES.flatMap(file => { const guide = readFileSync(join(root, file), "utf8"); return [...guide.matchAll(/^```ts\n([\s\S]*?)^```/gm)].map(match => {
  const body = match[1] as string;
  const declared = new Set<string>();
  const types: Block["types"] = [];
  for (const declaration of body.matchAll(/^(?:export )?(type|interface|const|let|function|class|enum|declare const|declare function) ([A-Za-z_$][A-Za-z0-9_$]*)(<[^>]*>)?/gm)) {
    declared.add(declaration[2] as string);
    if (declaration[1] === "type" || declaration[1] === "interface") {
      types.push({ name: declaration[2] as string, generic: declaration[3] !== undefined, defaulted: (declaration[3] ?? "").includes("=") });
    }
  }
  for (const imported of body.matchAll(/^import (?:type )?\{([^}]*)\} from "@xema\/omni-protocol(?:\/[a-z]+)?";/gm)) {
    for (const name of (imported[1] as string).split(",")) declared.add(name.trim().replace(/^type /, "").split(" as ").pop() as string);
  }
  const block = { file, line: guide.slice(0, match.index).split("\n").length + 1, body, declared, types };
  placeOf.set(nameOf(block), `${file}:${block.line}`);
  return block;
}); });

/** The file compiled for one block. */
function fileFor(block: Block, placeholders: readonly string[]): string {
  const body = block.body.replace(/from "@xema\/omni-protocol(?:\/([a-z]+))?"/g, (_, sub: string | undefined) => `from "${source(sub === undefined ? modules.index : `${sub}.ts`)}"`);
  const preamble = Object.entries(modules).map(([key, file]) => {
    const names = exports[key as keyof typeof modules].filter(name => !block.declared.has(name));
    return names.length === 0 ? "" : `import { ${names.join(", ")} } from "${source(file)}";`;
  }).filter(line => line.length > 0);
  const real = exports.index;
  const mirror = block.types.filter(type => real.includes(type.name)).flatMap(({ name, generic, defaulted }) => {
    // A generic type is compared at each channel, and at its default where it has one.
    const pairs = generic ? [...(defaulted ? [""] : []), '<"voice">', '<"chat">', '<"email">'] : [""];
    // Key sets are compared too, since assignability misses an optional field.
    return pairs.flatMap((args, index) => [
      `type __${name}_${index}_a = Real.${name}${args} extends ${name}${args} ? true : never; const __${name}_${index}_a: __${name}_${index}_a = true;`,
      `type __${name}_${index}_b = ${name}${args} extends Real.${name}${args} ? true : never; const __${name}_${index}_b: __${name}_${index}_b = true;`,
      `type __${name}_${index}_c = [Exclude<__Keys<Real.${name}${args}>, __Keys<${name}${args}>>] extends [never] ? true : never; const __${name}_${index}_c: __${name}_${index}_c = true;`,
      `type __${name}_${index}_d = [Exclude<__Keys<${name}${args}>, __Keys<Real.${name}${args}>>] extends [never] ? true : never; const __${name}_${index}_d: __${name}_${index}_d = true;`,
    ]);
  });
  return [
    `import type * as Real from "${source(modules.index)}";`,
    // Distributes over a union.
    "type __Keys<T> = T extends unknown ? keyof T : never;",
    ...preamble,
    ...placeholders.map(name => `declare const ${name}: any;`),
    "",
    body,
    "",
    ...mirror,
    "",
  ].join("\n");
}

const diagnostics = (output: string, status: number | null): Map<string, { code: string; text: string; line: number }[]> => {
  if (status === null) throw new Error(`The guide compiler was terminated:\n${output}`);
  const errors = new Map<string, { code: string; text: string; line: number }[]>();
  for (const line of output.split("\n")) {
    const match = /^(?:.*[\\/])?([A-Za-z0-9_]+_L\d+)\.ts\((\d+),\d+\): error (TS\d+): (.*)$/.exec(line);
    if (match) errors.set(match[1] as string, [...(errors.get(match[1] as string) ?? []), { code: match[3] as string, text: match[4] as string, line: Number(match[2]) }]);
    else if (line.trim() !== "") throw new Error(`Unexpected guide compiler output:\n${line}`);
  }
  if (status !== 0 && errors.size === 0) throw new Error(`The guide compiler failed with exit code ${status}:\n${output}`);
  return errors;
};

const compile = (): Map<string, { code: string; text: string; line: number }[]> => {
  const tsc = spawnSync(join(root, "node_modules", ".bin", "tsc"), ["-p", join(work, "tsconfig.json"), "--pretty", "false"], { encoding: "utf8", cwd: root, timeout: 10_000, killSignal: "SIGKILL" });
  if (tsc.error !== undefined) throw tsc.error;
  return diagnostics(`${tsc.stdout}${tsc.stderr}`, tsc.status);
};

describe("the guide's examples compile", () => {
  it("reports compiler failures outside an example instead of accepting an empty error list", () => {
    expect(diagnostics("", 0).size).toBe(0);
    expect(diagnostics("guide_L12.ts(2,3): error TS2304: Cannot find name 'missing'.", 2).get("guide_L12")).toHaveLength(1);
    expect(() => diagnostics("error TS5058: The specified path does not exist.", 1)).toThrow("Unexpected guide compiler output");
    expect(() => diagnostics("", 1)).toThrow("exit code 1");
    expect(() => diagnostics("", null)).toThrow("terminated");
  });
  it("every complete ```ts block type-checks, and every declared shape mirrors the package's", () => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    writeFileSync(join(work, "tsconfig.json"), JSON.stringify({
      compilerOptions: {
        target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
        noUncheckedIndexedAccess: true, noEmit: true, skipLibCheck: true, lib: ["ES2022", "DOM"],
      },
      include: ["*.ts"],
    }));
    const write = (placeholders: Map<string, string[]>) => {
      for (const block of blocks) writeFileSync(join(work, `${nameOf(block)}.ts`), fileFor(block, placeholders.get(nameOf(block)) ?? []));
    };

    // tsc reports no semantic error while any file fails to parse, so fragments are removed first.
    const fragments = new Set(blocks
      .filter(block => (ts.transpileModule(block.body, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 } }).diagnostics ?? []).length > 0)
      .map(block => nameOf(block)));
    write(new Map());
    for (const name of fragments) rmSync(join(work, `${name}.ts`));

    // A name used without a declaration is declared as a placeholder, and the block checked again.
    const second = compile();
    const placeholders = new Map<string, string[]>();
    for (const [name, found] of second) {
      const missing = found.filter(error => error.code === "TS2304").map(error => /Cannot find name '([^']+)'/.exec(error.text)?.[1]).filter((n): n is string => n !== undefined);
      if (missing.length > 0) placeholders.set(name, [...new Set(missing)]);
    }
    // Every placeholder is on the list.
    const strangers = [...placeholders.entries()].flatMap(([name, names]) => names.filter(n => !PLACEHOLDERS.has(n)).map(n => `${n} (${placeOf.get(name) ?? name})`));
    expect(strangers).toEqual([]);
    for (const block of blocks) {
      const name = nameOf(block);
      if (!fragments.has(name) && placeholders.has(name)) writeFileSync(join(work, `${name}.ts`), fileFor(block, placeholders.get(name) ?? []));
    }
    const third = compile();
    const wrong = [...third.entries()].map(([name, found]) => `${placeOf.get(name) ?? name} — ${found.map(error => `${error.code} ${error.text} (line ${error.line})`).join("; ")}`);
    expect(wrong).toEqual([]);

    const complete = blocks.filter(block => !fragments.has(nameOf(block)));
    // Every type the package exports is declared in the guide.
    const declared = new Set(blocks.flatMap(block => block.types.map(type => type.name)));
    const exportedTypes = [...readFileSync(join(root, "src", "index.ts"), "utf8").matchAll(/^export (?:type|interface) ([A-Za-z_$][A-Za-z0-9_$]*)/gm)].map(match => match[1] as string);
    expect(exportedTypes.filter(name => !declared.has(name))).toEqual([]);
    expect(complete.length).toBeGreaterThanOrEqual(35);
    expect(complete.flatMap(block => block.types).filter(type => exports.index.includes(type.name)).length).toBeGreaterThanOrEqual(60);
  }, 30_000);
});
