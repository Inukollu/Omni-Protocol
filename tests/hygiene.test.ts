import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const decode = (entry: string): string => Buffer.from(entry, "base64").toString();
// Base64, so this file does not carry the names it keeps out.
const INTERNAL = ["amVtYQ==", "ZGIgbWluaQ==", "ZGItbWluaQ==", "ZGJtaW5p", "ZGIgbWF4", "ZGJtYXg=", "bWluaTQ="].map(decode);
const offending = (text: string): string[] => INTERNAL.filter(name => text.toLowerCase().includes(name));

describe("a public repo says less", () => {
  it("finds a planted internal name, and none in anything committed or published", () => {
    expect(offending(`speaks to ${decode("SmVtYQ==")} directly`)).toHaveLength(1);
    const files = [
      "guide.md",
      ...readdirSync(join(root, "guide")).map(name => `guide/${name}`),
      "README.md",
      "package.json",
      ...readdirSync(join(root, ".github/workflows")).map(name => `.github/workflows/${name}`),
      ...readdirSync(join(root, "src")).map(name => `src/${name}`),
      ...readdirSync(__dirname).filter(name => name !== "hygiene.test.ts").map(name => `tests/${name}`),
    ];
    for (const file of files) {
      expect(offending(readFileSync(join(root, file), "utf8")), file).toEqual([]);
    }
  });
});
