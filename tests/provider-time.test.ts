import { describe, expect, it } from "vitest";
import type { ProviderTimeCheckResult } from "../src/index.js";
import { validateManifest, validateProviderTimeCheckRequest, validateProviderTimeCheckResult } from "../src/validation.js";
const request = { requestId: "q1" };
const result: ProviderTimeCheckResult = { requestId: "q1", sessionId: "session", clockId: "clock", providerTime: "2026-09-11T04:00:00.000Z" };
describe("optional provider time", () => {
  it("declares clock sampling only through explicit support", () => {
    const manifest = { id: "provider", displayName: "Provider", channel: "voice", supportedProtocolVersions: [1], authenticationMethods: ["credentials"], settleMs: 5000, orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }], phones: ["softphone"] };
    expect(validateManifest(manifest)).toEqual([]);
    expect(validateManifest({ ...manifest, timeCheck: true })).toEqual([]);
    for (const timeCheck of [false, "yes", {}, 1]) expect(validateManifest({ ...manifest, timeCheck }).some(v => v.rule === "manifest.timeCheck")).toBe(true);
  });
  it("correlates a timestamped check with the outstanding request and session", () => {
    expect(validateProviderTimeCheckRequest(request)).toEqual([]);
    expect(validateProviderTimeCheckResult(result, request, "session")).toEqual([]);
    for (const patch of [{ requestId: "old" }, { sessionId: "old" }, { clockId: "" }, { providerTime: "2026-09-11T04:00:00" }, { providerTime: "invalid" }, { extra: true }])
      expect(validateProviderTimeCheckResult({ ...result, ...patch }, request, "session")).not.toEqual([]);
    expect(validateProviderTimeCheckResult(result, {}, "session")).not.toEqual([]);
    expect(validateProviderTimeCheckRequest({ requestId: "q", time: "invented" })).not.toEqual([]);
  });
});
