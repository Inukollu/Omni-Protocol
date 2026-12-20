import { describe, expect, it } from "vitest";
import { BREAK_KINDS, BROWSER_ISOLATION_SCHEMES, IDLE_CAPABILITIES, isMissedCall } from "../src/index.js";
import {
  assertNoViolations,
  validateScheduleCallRequest,
  validateDialRequest,
  validateCancelScheduledCallRequest,
  validateRescheduleCallRequest,
  ProtocolConformanceError,
  validateAuthenticationState,
  validateAuthenticationFailure,
  validateAuthenticationResult,
  validateCallHistory,
  validateAttachment,
  validateTaskMessages,
  validateSendResult,
  validateUpload,
  validateColleagueMessages,
  validateColleagueRead,
  validateColleagueSend,
  validateColleagueSendResult,
  validateColleagueSearch,
  validateColleagueTyping,
  validateContact,
  validateEventEnvelope,
  validateHistoryReport,
  validateHostGuarantees,
  validateHostMute,
  validateSessionStore,
  validateCapacity,
  validateHostReport,
  validateManifest,
  validateScheduledActivity,
  validateSnapshot,
  validateTask,
  validateTaskCommand,
  validateTeamCommand,
  validateLanguages,
  validateTimeZone,
  validatePhone,
  isTimeZone,
  sameTimeZone,
  validateResult,
  validateTeamMember,
  validateTeamMembers,
  validateNextCall,
  validateLinedUp,
  validateLabels,
  validateRedirectUri,
  validatePhoneState,
  validateUserDetails,
  validateRecordingOutcome,
  type ProtocolViolation,
} from "../src/validation.js";

const EVERY_LEAD_CAPABILITY = { join: true, decline: true, listen: true, coach: true, joinCall: true, takeOverCall: true, decideBreakRequest: true, setBreakPolicy: true, promptBreak: true, ban: true, setPolicy: true } as const;

const LEVELS = ["org", "site", "team", "person"];

const rules = (violations: readonly ProtocolViolation[]) => violations.map(violation => violation.rule);

describe("untrusted values in violation messages", () => {
  it("reports malformed JSON values without trying to call their conversion methods", () => {
    const bad: unknown = JSON.parse('{"toString":null}');
    for (const value of [bad, [bad]]) {
      expect(rules(validateManifest(manifest({ channel: value })))).toContain("manifest.channel");
      expect(rules(validateTask(task({ phase: value }), { levels: LEVELS, channel: "voice" }))).toContain("task.phase");
      expect(rules(validateEventEnvelope(envelope({ type: value }), manifest()))).toContain("event.type");
      expect(rules(validateResult({ status: value }, "execute"))).toContain("result.status");
      expect(rules(validateAuthenticationResult({ status: value }, "start", "result", { levels: LEVELS }))).toContain("authentication.result.status");
      expect(rules(validatePhone("softphone", manifest({ phones: [value] })))).toContain("context.phone.unsupported");
    }
  });

  it("keeps reporting violations when nested wire fields are replaced with malformed JSON", () => {
    const cases: [unknown, (value: unknown) => ProtocolViolation[]][] = [
      [manifest(), value => validateManifest(value)],
      [task(), value => validateTask(value, { levels: LEVELS, channel: "voice" })],
      [snapshot({ tasks: [task()], providerTime: CLOCK }), value => validateSnapshot(value, timed())],
      [envelope({ type: "task-updated", task: task() }), value => validateEventEnvelope(value, timed())],
      [{ status: "authenticated", identity: { id: "A-1", displayName: "Ada", timeZone: "Asia/Kolkata" }, capabilities: {} }, value => validateAuthenticationState(value, "authentication", { levels: LEVELS })],
      [{ status: "failed", failure: { code: "provider.busy", message: "Busy", retryable: true } }, value => validateResult(value, "execute")],
      [{ online: true, audio: { input: { status: "unavailable", reason: "no-device", failure: { code: "device.missing", message: "No microphone", retryable: false } }, output: { status: "available" } } }, value => validateHostReport(value)],
    ];
    const paths = (value: unknown, at: string[] = []): string[][] => [at, ...(
      value !== null && typeof value === "object"
        ? Object.entries(value).flatMap(([key, child]) => paths(child, [...at, key])) : []
    )];
    const bad: unknown = JSON.parse('{"toString":null,"valueOf":null}');
    for (const [valid, validate] of cases) {
      expect(validate(valid)).toEqual([]);
      for (const path of paths(valid)) {
        for (const replacement of [null, false, 17, "invalid", {}, [], bad, [bad]]) {
          let changed: unknown = structuredClone(valid);
          if (path.length === 0) changed = replacement;
          else {
            let parent = changed as Record<string, unknown>;
            for (const key of path.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
            parent[path[path.length - 1]!] = replacement;
          }
          const violations = validate(changed);
          expect(Array.isArray(violations), path.join(".")).toBe(true);
          for (const violation of violations) {
            expect(typeof violation.rule).toBe("string");
            expect(typeof violation.path).toBe("string");
            expect(typeof violation.message).toBe("string");
          }
        }
      }
    }
  });
});

describe("audio events belong to voice", () => {
  it("rejects audio transitions on chat and email providers", () => {
    for (const type of ["task-audio-started", "task-audio-ended"]) {
      const event = envelope({ type, assignmentId: "alloc-42" });
      expect(validateEventEnvelope(event, manifest())).toEqual([]);
      for (const channel of ["chat", "email"]) {
        expect(rules(validateEventEnvelope(event, manifest({ channel })))).toEqual(["event.audio.channel"]);
      }
    }
  });
});

const manifest = (over: Record<string, unknown> = {}) => ({
  id: "acme-voice",
  displayName: "Acme Voice",
  channel: "voice",
  supportedProtocolVersions: [1],
  authenticationMethods: ["credentials"],
  settleMs: 5000,
  orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }],
  // A voice manifest says which phones it supports; any other channel says nothing.
  ...(over.channel !== undefined && over.channel !== "voice" ? {} : { phones: ["softphone"] }),
  ...over,
});

const task = (over: Record<string, unknown> = {}) => {
  const capabilities = (over.capabilities ?? { browsers: true, hold: true }) as Record<string, unknown>;
  const built: Record<string, unknown> = {
    title: "Customer call",
    channel: "voice",
    taskType: "Customer Support",
    capabilities,
    capabilitySource: "queue",
    assignmentId: "alloc-42",
    // A task supplies browsers only under the capability that shows them.
    browsers: capabilities.browsers === true ? [{ id: "crm", name: "CRM", purpose: "Account", url: "https://crm.example.com", sharedProfile: false }] : [],
    phase: "in-progress",
    completionMode: "agent-command",
    wrapAllowance: 15,
    // A call under way says when it was answered; the call timer counts from it.
    ...((over.phase ?? "in-progress") === "in-progress" || over.phase === "paused" ? { history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }] } } : {}),
    // A completing task with an allowance says how much is left; the fixture's wrap has just begun.
    ...(over.phase === "completing" && (over.wrapAllowance !== undefined || !("wrapAllowance" in over)) && !("wrapEndsInSeconds" in over) ? { wrapEndsInSeconds: (over.wrapAllowance as number | undefined) ?? 15 } : {}),
    // A call says which way it went: a preview, or a call the agent dialled, went out.
    ...((over.channel ?? "voice") === "voice" ? { direction: over.phase === "preview" || (over.phase === "pending"
      && Array.isArray(over.onCall) && over.onCall.some(entry => (entry as { role?: unknown; dialId?: unknown }).role === "party" && (entry as { dialId?: unknown }).dialId !== undefined)) ? "outbound" : "inbound" } : {}),
    // A chat carries its conversation.
    ...(over.channel === "chat" ? { conversation: chatConversation } : over.channel === "email" ? { conversation: emailConversation } : {}),
    ...over,
  };
  // A call that went out was dialled to a number.
  return built.direction === "outbound" && !("party" in over) ? { ...built, party: { name: "Maya Rao", number: "+919876543210" } } : built;
};

const chatConversation = { presence: { state: "present", since: "2026-08-21T09:00:00Z" }, unread: 0 };
const emailConversation = { subject: "Refund", unread: 0 };

const snapshot = (over: Record<string, unknown> = {}) => ({
  transport: "active",
  sessionId: "session-1",
  textLanguage: "en",
  break: { status: "not-requested", canRequestBreak: true },
  tasks: [],
  ...over,
});

// A provider with a call timer declares the clock and states it on every snapshot.
const CLOCK = "2026-08-21T09:00:00Z";
const timed = (over: Record<string, unknown> = {}) => manifest({ timeCheck: true, ...over });

const envelope = (event: unknown, over: Record<string, unknown> = {}) => ({
  id: "evt-1",
  sessionId: "session-1",
  occurredAt: "2026-08-21T09:00:00Z",
  event,
  ...over,
});

describe("assertNoViolations", () => {
  it("throws only when something is wrong, and carries every violation", () => {
    expect(() => assertNoViolations([])).not.toThrow();
    const found = [{ rule: "task.assignmentId", path: "task.assignmentId", message: "needed" }];
    expect(() => assertNoViolations(found)).toThrow(ProtocolConformanceError);
    try {
      assertNoViolations(found);
    } catch (error) {
      expect((error as ProtocolConformanceError).violations).toEqual(found);
    }
  });
});

describe("timestamps", () => {
  it("rejects impossible calendar dates and hour 24 instead of normalizing them", () => {
    const at = (startsAt: string) => rules(validateScheduledActivity({ id: "a", title: "T", startsAt }, LEVELS));
    for (const date of ["2026-02-30", "2025-02-29", "1900-02-29", "2100-02-29", "2026-04-31", "2026-00-10", "2026-13-01", "2026-01-00"]) {
      for (const zone of ["Z", "+05:30", "-04:00"]) expect(at(`${date}T09:00:00${zone}`)).toEqual(["activity.startsAt"]);
    }
    for (const time of ["24:00:00", "24:00:00.000", "12:60:00", "12:00:61"]) {
      expect(at(`2026-09-09T${time}Z`)).toEqual(["activity.startsAt"]);
    }
    for (const date of ["2000-02-29", "2024-02-29", "2026-02-28", "2026-04-30", "2026-12-31", "0000-02-29", "0096-02-29"]) {
      for (const zone of ["Z", "+05:30", "-04:00"]) expect(at(`${date}T23:59:59.125${zone}`)).toEqual([]);
    }
    expect(at("2024-02-29t00:00:00z")).toEqual([]);
    expect(at("2026-09-09T00:00:00+24:00")).toEqual(["activity.startsAt"]);
    expect(at("2026-09-09T00:00:00+05:60")).toEqual(["activity.startsAt"]);
  });
  it("requires a zone, because a timezone-less value is a different instant on every host", () => {
    const at = (value: unknown) => rules(validateScheduledActivity({ id: "a", title: "T", startsAt: value }, LEVELS));
    expect(at("2026-08-21T09:00:00Z")).toEqual([]);
    expect(at("2026-08-21T09:00:00+05:30")).toEqual([]);
    expect(at("2026-08-21T09:00:00.250Z")).toEqual([]);
    expect(at("2026-08-21T09:00:00")).toContain("activity.startsAt");
    expect(at("2026-08-21")).toContain("activity.startsAt");
    expect(at("just now")).toContain("activity.startsAt");
    expect(at(1_760_000_000)).toContain("activity.startsAt");
  });
});

describe("validateManifest", () => {
  it("requires the whole ladder the manifest states, each level labelled per language", () => {
    const m = (orgLevels: unknown) => rules(validateManifest(manifest({ orgLevels })));
    expect(m(undefined)).toEqual(["manifest.orgLevels.required"]);
    expect(m([{ id: "region", label: { en: "Your region" } }, { id: "person", label: { en: "You" } }])).toEqual([]);
    expect(m("region")).toEqual(["manifest.orgLevels.shape"]);
    expect(m(["region"])).toEqual(["manifest.orgLevel.shape"]);
    expect(m([{ label: { en: "Your region" } }])).toEqual(["manifest.orgLevel.id"]);
    expect(m([{ id: "region" }])).toEqual(["manifest.orgLevel.label"]);
    expect(m([{ id: "region", label: { en: "Your region", hi: "आपका क्षेत्र" } }, { id: "person", label: { en: "You" } }])).toEqual([]);
    expect(m([{ id: "region", label: "Your region" }, { id: "person", label: { en: "You" } }])).toEqual(["manifest.orgLevel.label"]);
    expect(m([{ id: "region", label: {} }, { id: "person", label: { en: "You" } }])).toEqual(["manifest.orgLevel.label"]);
    expect(m([{ id: "region", label: { en_US: "Your region" } }, { id: "person", label: { en: "You" } }])).toEqual(["manifest.orgLevel.label.language"]);
    expect(m([{ id: "region", label: { en: "" } }, { id: "person", label: { en: "You" } }])).toEqual(["manifest.orgLevel.label.text"]);
    expect(m([{ id: "region", label: { en: "A" } }, { id: "region", label: { en: "B" } }])).toEqual(["manifest.orgLevel.unique"]);
    expect(m([{ id: "org", label: { en: "Your organisation" } }, { id: "team", label: { en: "Your team" } }])).toEqual(["manifest.orgLevels.person"]);
  });

  it("accepts a conforming manifest", () => {
    expect(validateManifest(manifest())).toEqual([]);
    expect(validateManifest(manifest({ idleCapabilities: { dial: { destinations: "any-number" }, contacts: true }, dialOutcomes: ["answered", "no-answer"] }))).toEqual([]);
  });

  it.each([
    ["a missing id", manifest({ id: "" }), "manifest.id"],
    ["an unknown channel", manifest({ channel: "fax" }), "manifest.channel"],
    ["no protocol versions", manifest({ supportedProtocolVersions: [] }), "manifest.supportedProtocolVersions"],
    ["a non-integer version", manifest({ supportedProtocolVersions: [1.5] }), "manifest.supportedProtocolVersions.value"],
    ["no version this host speaks", manifest({ supportedProtocolVersions: [99] }), "manifest.supportedProtocolVersions.interoperable"],
    ["no authentication method", manifest({ authenticationMethods: [] }), "manifest.authenticationMethods"],
    ["an unknown authentication method", manifest({ authenticationMethods: ["magic-link"] }), "manifest.authenticationMethod"],
  ])("rejects %s", (_label, value, rule) => {
    expect(rules(validateManifest(value))).toContain(rule);
    expect(rules(validateManifest(manifest()))).not.toContain(rule);
  });

  it("lets only voice declare dial", () => {
    const chat = { ...manifest({ channel: "chat" }), idleCapabilities: { dial: { destinations: "any-number" } } };
    expect(rules(validateManifest(chat))).toContain("manifest.idleCapability.channel");
    expect(validateManifest(manifest({ idleCapabilities: { dial: { destinations: "any-number" } }, dialOutcomes: ["answered", "no-answer"] }))).toEqual([]);
  });

  it("declares presence capabilities by presence", () => {
    expect(rules(validateManifest(manifest({ idleCapabilities: { contacts: false } })))).toContain("manifest.idleCapability.value");
    expect(validateManifest(manifest({ idleCapabilities: { contacts: true } }))).toEqual([]);
  });
});

describe("validateTask", () => {
  const check = (over: Record<string, unknown> = {}, channel = "voice") => rules(validateTask(task(over), { levels: LEVELS, channel }));

  it("lets each task browser say what the agent sees of its URL, in one of three words", () => {
    const browser = (extra: Record<string, unknown>) => rules(validateTask(task({ capabilities: { browsers: true }, browsers: [{ id: "crm", name: "CRM", purpose: "Customer record", url: "https://crm.example.com/42", sharedProfile: false, ...extra }] }), { levels: LEVELS, channel: "voice" }));
    expect(browser({})).toEqual([]);
    expect(browser({ urlVisibility: "hidden" })).toEqual([]);
    expect(browser({ urlVisibility: "domain" })).toEqual([]);
    expect(browser({ urlVisibility: "full" })).toEqual([]);
    expect(browser({ urlVisibility: "partial" })).toEqual(["task.browser.urlVisibility"]);
  });
  it("carries the task's audio state on voice alone, in one of two words", () => {
    const audio = (value: unknown, channel = "voice") => rules(validateTask(task({ channel, audio: value }), { levels: LEVELS, channel }));
    expect(audio("started")).toEqual([]);
    expect(audio("ended")).toEqual([]);
    expect(audio(undefined)).toEqual([]);
    expect(audio("live")).toEqual(["task.audio"]);
    for (const phase of ["pending", "confirmed", "preview"]) {
      expect(rules(validateTask(task({ phase, audio: "started", ...(phase === "pending" ? { acceptance: "consent" } : {}) }), { levels: LEVELS, channel: "voice", dialOutcomesDeclared: true })), phase).toEqual(["task.audio.beforeWork"]);
    }
    expect(rules(validateTask(task({ phase: "paused", audio: "started" }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(audio("ready", "chat")).toEqual(["task.audio.channel"]);
  });
  it("lets a control stand locked in its place, naming the level, and never a queue's own content", () => {
    const caps = (capabilities: unknown) => rules(validateTask(task({ capabilities }), { channel: "voice", levels: ["org", "site", "team", "person"] }));
    expect(caps({ hold: true, recording: { lockedBy: "team", reason: "Nobody on this team records" }, endCall: { lockedBy: "site" } })).toEqual([]);
    expect(caps({ addToCall: { lockedBy: "org" } })).toEqual([]);
    expect(caps({ recording: { lockedBy: "person" } })).toEqual(["task.capability.locked.lockedBy.person"]);
    // A level is one the manifest declares.
    expect(caps({ recording: { lockedBy: "org" } })).toEqual([]);
    expect(caps({ recording: { lockedBy: "region" } })).toEqual(["task.capability.locked.lockedBy.unknown"]);
    // The manifest's ladder is in force on its wire.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { recording: { lockedBy: "site" } } })], providerTime: CLOCK }), timed()))).toEqual([]);
    const regional = timed({ orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "region", label: { en: "Your region" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }] });
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { recording: { lockedBy: "region" } } })], providerTime: CLOCK }), regional))).toEqual([]);
    // A level the manifest left out is not in force.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { recording: { lockedBy: "site" } } })], providerTime: CLOCK }), regional))).toEqual(["task.capability.locked.lockedBy.unknown"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { recording: { lockedBy: "district" } } })], providerTime: CLOCK }), regional))).toEqual(["task.capability.locked.lockedBy.unknown"]);
    expect(caps({ recording: { lockedBy: "team", reason: "" } })).toEqual(["task.capability.locked.reason"]);
    expect(caps({ browsers: { lockedBy: "team" } })).toEqual(["task.capability.locked.unexpected"]);
    expect(caps({ addToCall: { destinations: "contacts-only" } })).toEqual([]);
    expect(caps({ removeFromCall: true })).toEqual([]);
    expect(caps({ addToCall: { lockedBy: "org" } })).toEqual([]);
    // Schedule is a flag control: present, or locked in its place.
    expect(caps({ schedule: true })).toEqual([]);
    expect(caps({ schedule: { lockedBy: "team" } })).toEqual([]);
    expect(caps({ schedule: { destinations: [] } })).toEqual(["task.capability.value"]);
    // Schedule is a control on every channel.
    expect(rules(validateTask(task({ channel: "chat", capabilities: { schedule: true } }), { levels: LEVELS, channel: "chat" }))).toEqual([]);
    expect(rules(validateTask(task({ channel: "email", capabilities: { schedule: true } }), { levels: LEVELS, channel: "email" }))).toEqual([]);
    // A schedule needs a declared calendar, even when locked.
    const scheduling = task({ capabilities: { schedule: true } });
    expect(rules(validateSnapshot(snapshot({ tasks: [scheduling], calendar: [], providerTime: CLOCK }), timed({ idleCapabilities: { calendar: true } })))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ tasks: [scheduling], providerTime: CLOCK }), timed()))).toEqual(["task.capability.calendar.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { schedule: { lockedBy: "team" } } })], providerTime: CLOCK }), timed()))).toEqual(["task.capability.calendar.required"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: scheduling }), timed()))).toEqual(["task.capability.calendar.required"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: scheduling }), timed({ idleCapabilities: { calendar: true } })))).toEqual([]);
    // On chat the channel rule speaks first.
    expect(rules(validateTask(task({ channel: "chat", capabilities: { recording: { lockedBy: "team" } } }), { levels: LEVELS, channel: "chat" }))).toEqual(["task.capability.channel"]);
  });
  it("withholds a number by locking it in place, never by a flag", () => {
    const contact = (value: unknown) => rules(validateTask(task({ party: value }), { levels: LEVELS, channel: "voice" }));
    expect(contact({ name: "Asha", number: "+14155550111" })).toEqual([]);
    expect(contact({ name: "Asha", number: { lockedBy: "org" } })).toEqual([]);
    expect(contact({ name: "Asha", number: { lockedBy: "person" } })).toEqual(["contact.number.locked.lockedBy.person"]);
    // Email is locked as a number is; a name is not.
    expect(contact({ name: "Asha", email: { lockedBy: "site" } })).toEqual([]);
    expect(contact({ name: "Asha", email: { lockedBy: "person" } })).toEqual(["contact.email.locked.lockedBy.person"]);
    expect(contact({ name: { lockedBy: "org" } })).toEqual(["contact.name"]);
    expect(contact({ name: "Asha", number: "" })).toEqual(["contact.number"]);
  });
  it("masks a number the agent may see, so nobody looking on reads it", () => {
    const contact = (value: unknown) => rules(validateTask(task({ party: value }), { levels: LEVELS, channel: "voice" }));
    expect(contact({ number: "+14155550111", numberMask: { visibleDigits: 4 } })).toEqual([]);
    expect(contact({ number: "+14155550111", numberMask: { visibleDigits: 0 } })).toEqual([]);
    // A mask hides what the agent may see: a locked or missing number has nothing to mask.
    expect(contact({ number: { lockedBy: "org" }, numberMask: { visibleDigits: 4 } })).toEqual(["contact.numberMask.number"]);
    expect(contact({ name: "Asha", numberMask: { visibleDigits: 4 } })).toEqual(["contact.numberMask.number"]);
    for (const visibleDigits of [-1, 2.5, "4", undefined]) {
      expect(contact({ number: "+14155550111", numberMask: { visibleDigits } }), String(visibleDigits)).toEqual(["contact.numberMask.visibleDigits"]);
    }
    expect(contact({ number: "+14155550111", numberMask: true })).toEqual(["contact.numberMask.visibleDigits"]);
    expect(contact({ number: "+14155550111", numberMask: null })).toEqual(["contact.numberMask.visibleDigits"]);
  });
  it("shows the last digits of a locked number, at most four, and never of an email", () => {
    const contact = (value: unknown) => rules(validateTask(task({ party: value }), { levels: LEVELS, channel: "voice" }));
    expect(contact({ number: { lockedBy: "org", lastDigits: "0111" } })).toEqual([]);
    expect(contact({ number: { lockedBy: "org", lastDigits: "1" } })).toEqual([]);
    expect(contact({ number: { lockedBy: "org", lastDigits: "\u0663\u0662" } })).toEqual([]);
    for (const lastDigits of ["", "50111", "01-1", "+111", 111, null]) {
      expect(contact({ number: { lockedBy: "org", lastDigits } }), String(lastDigits)).toEqual(["contact.number.locked.lastDigits"]);
    }
    expect(contact({ email: { lockedBy: "org", lastDigits: "0111" } })).toEqual(["contact.email.locked.lastDigits"]);
  });
  it("lets a custom action ask for what it needs and say where it renders", () => {
    const custom = (over: Record<string, unknown>) => rules(validateTask(task({ capabilities: { custom: [{ id: "transfer-out", ui: { control: "button", label: "Transfer out", placement: "secondary", render: "inline" }, ...over }] } }), { levels: LEVELS, channel: "voice" }));
    const destination = { name: "destination", label: "Number", type: "text" };
    expect(custom({})).toEqual([]);
    expect(custom({ prompt: { fields: [destination] } })).toEqual([]);
    expect(custom({ ui: { control: "button", label: "Transfer out", placement: "secondary", render: "page" } })).toEqual([]);
    expect(custom({ ui: { control: "button", label: "Transfer out", placement: "secondary", render: "popup" } })).toEqual(["task.custom.ui.render"]);
    expect(custom({ prompt: { fields: [] } })).toEqual(["task.custom.prompt.fields"]);
    expect(custom({ prompt: "destination" })).toEqual(["task.custom.prompt.shape"]);
    expect(custom({ prompt: { fields: ["destination"] } })).toEqual(["task.custom.prompt.field.shape"]);
    expect(custom({ prompt: { fields: [{ label: "Number", type: "text" }] } })).toEqual(["task.custom.prompt.field.name"]);
    expect(custom({ prompt: { fields: [{ name: "destination", type: "text" }] } })).toEqual(["task.custom.prompt.field.label"]);
    expect(custom({ prompt: { fields: [{ ...destination, type: "number" }] } })).toEqual(["task.custom.prompt.field.type"]);
    expect(custom({ prompt: { fields: [{ ...destination, required: "yes" }] } })).toEqual(["task.custom.prompt.field.required"]);
    expect(custom({ prompt: { fields: [{ ...destination, autocomplete: 1 }] } })).toEqual(["task.custom.prompt.field.autocomplete"]);
    expect(custom({ prompt: { fields: [{ ...destination, required: false, autocomplete: "tel" }] } })).toEqual([]);
  });
  it("states what the record adds up to before this agent, each total present when known", () => {
    const record = (over: Record<string, unknown>) => rules(validateTask(task({ history: { steps: [{ step: "answered", at: "2026-08-21T00:59:41Z", by: "a-17" }], ...over } }), { levels: LEVELS, channel: "voice" }));
    expect(record({ interactionSeconds: 312, holdSeconds: 95, queueSeconds: 41, transfers: 2 })).toEqual([]);
    expect(record({ interactionSeconds: 0, holdSeconds: 0, transfers: 0 })).toEqual([]);
    // A total the provider does not know is absent, never nought.
    expect(record({ transfers: 2 })).toEqual([]);
    expect(record({})).toEqual([]);
    expect(record({ holdSeconds: -5 })).toEqual(["task.history.holdSeconds"]);
    expect(record({ queueSeconds: 1.5 })).toEqual(["task.history.queueSeconds"]);
    expect(record({ interactionSeconds: "312" })).toEqual(["task.history.interactionSeconds"]);
    expect(record({ transfers: -1 })).toEqual(["task.history.transfers"]);
    // A record without its steps cannot say the call was answered either.
    expect(rules(validateTask(task({ history: { transfers: 2 } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.history.steps.shape", "task.history.answered.required"]);
    expect(rules(validateTask(task({ history: [] }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.history.shape", "task.history.answered.required"]);
    // A violation names the step's path.
    const misstep = validateTask(task({ history: { steps: [{ step: "ringing", at: "2026-08-21T09:00:00Z" }] } }), { levels: LEVELS, channel: "voice" });
    expect(misstep.map(v => `${v.rule} @ ${v.path}`)).toEqual(["task.history.step @ task.history.steps[0].step", "task.history.answered.required @ task.history"]);
  });

  it("records each hold as its own entry, oldest first", () => {
    const history = (steps: unknown) => rules(validateTask(task({ history: { steps } }), { levels: LEVELS, channel: "voice" }));
    const answered = { step: "answered", at: "2026-08-21T00:59:41Z", by: "a-17" };
    // Two holds are two entries; the open one runs only while the task is paused.
    const paused = (steps: unknown) => rules(validateTask(task({ phase: "paused", history: { steps } }), { levels: LEVELS, channel: "voice" }));
    expect(paused([answered, { step: "held", at: "2026-08-21T01:02:10Z", by: "a-17" }])).toEqual([]);
    expect(history([answered, { step: "held", at: "2026-08-21T01:02:10Z", by: "a-17" }])).toEqual(["task.history.held.open"]);
    expect(history([answered, { step: "held", at: "2026-08-21T01:02:10Z", seconds: 35, by: "a-17" }])).toEqual([]);
    // An open mute runs only while the audio is up.
    const over = (steps: unknown, over: Record<string, unknown>) => rules(validateTask(task({ ...over, history: { steps } }), { levels: LEVELS, channel: "voice" }));
    const openMute = { step: "muted", at: "2026-08-21T01:00:00Z", by: "a-17", mutedBy: "host" };
    expect(over([answered, openMute], { audio: "started" })).toEqual([]);
    expect(over([answered, openMute], { audio: "ended" })).toEqual(["task.history.muted.open"]);
    expect(over([answered, openMute], { phase: "completing", onCall: [] })).toEqual(["task.history.muted.open"]);
    // A completing task's audio is ended or absent, never started.
    expect(rules(validateTask(task({ phase: "completing", onCall: [], audio: "ended" }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(rules(validateTask(task({ phase: "completing", onCall: [] }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(rules(validateTask(task({ phase: "completing", onCall: [], audio: "started" }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.audio.completing"]);
    expect(rules(validateTask(task({ phase: "in-progress", audio: "started" }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(over([answered, { ...openMute, seconds: 4 }], { audio: "ended" })).toEqual([]);
    expect(paused([answered, { step: "held", at: "2026-08-21T01:02:10Z", seconds: 35, by: "a-17" }, { step: "held", at: "2026-08-21T01:06:48Z", by: "a-17" }])).toEqual([]);
    expect(history([answered, { step: "muted", at: "2026-08-21T01:00:00Z", seconds: 4, by: "a-17", mutedBy: "host" }, { step: "muted", at: "2026-08-21T01:01:00Z", seconds: 9, by: "a-17", mutedBy: "station" }])).toEqual([]);
    // A muted leg names the agent; a held leg may not.
    expect(history([answered, { step: "muted", at: "2026-08-21T01:00:00Z", seconds: 4, mutedBy: "host" }])).toEqual(["task.history.muted.by"]);
    expect(history([answered, { step: "held", at: "2026-08-21T01:00:00Z", seconds: 4 }])).toEqual([]);
    // A call that joined two queues has two queued entries.
    expect(history([{ step: "queued", at: "2026-08-21T00:55:00Z", seconds: 240 }, { step: "queued", at: "2026-08-21T00:59:00Z", seconds: 30 }, { step: "offered", at: "2026-08-21T00:59:30Z", by: "a-17" }, answered])).toEqual([]);
    // Only a muted entry carries mutedBy.
    expect(history([answered, { step: "muted", at: "2026-08-21T01:00:00Z", seconds: 4, by: "a-17" }])).toEqual(["task.history.mutedBy"]);
    expect(history([answered, { step: "muted", at: "2026-08-21T01:00:00Z", seconds: 4, by: "a-17", mutedBy: "headset" }])).toEqual(["task.history.mutedBy"]);
    expect(history([answered, { step: "held", at: "2026-08-21T01:00:00Z", seconds: 4, mutedBy: "host" }])).toEqual(["task.history.mutedBy.unexpected"]);
    // Oldest first.
    expect(history([{ step: "held", at: "2026-08-21T01:02:10Z", seconds: 35, by: "a-17" }, answered])).toEqual(["task.history.order"]);
    expect(paused([answered, { step: "held", at: "2026-08-21T00:59:41Z", by: "a-17" }])).toEqual([]);
    // A malformed instant is its own violation and takes no part in the ordering.
    expect(paused([answered, { step: "held", at: "soon", by: "a-17" }, { step: "held", at: "2026-08-21T01:06:48Z", by: "a-17" }])).toEqual(["task.history.at"]);
  });

  it("gives a task whose party the host is dialling its audio from dialling, and no other task not at work", () => {
    const ringing = { onCall: [{ role: "party", dialId: "dial-3", stage: "ringing", since: "2026-08-21T09:00:00Z" }] };
    const voice = { channel: "voice", dialOutcomesDeclared: true };
    expect(rules(validateTask(task({ phase: "pending", acceptance: "automatic", audio: "started", ...ringing }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ phase: "preview", capabilities: {}, audio: "started", ...ringing }), { ...voice, levels: LEVELS }))).toEqual([]);
    // Controls: nobody ringing, or a ring with no host dial, means no audio before work.
    expect(rules(validateTask(task({ phase: "pending", audio: "started" }), { ...voice, levels: LEVELS }))).toEqual(["task.audio.beforeWork"]);
    expect(rules(validateTask(task({ phase: "preview", capabilities: {}, audio: "started", onCall: [{ role: "party", stage: "ringing", since: "2026-08-21T09:00:00Z" }] }), { ...voice, levels: LEVELS }))).toEqual(["task.audio.beforeWork"]);
  });

  it("holds a task whose party is locked to carrying the locked value nowhere else, given the values", () => {
    const locked = ["+91 98765 43210", "Asha.Rao@example.com"];
    const withLocked = (over: Record<string, unknown>) =>
      rules(validateTask(task({ party: { name: "Asha", number: { lockedBy: "team" }, email: { lockedBy: "team" } }, ...over }), { levels: LEVELS, channel: "voice", locked }));
    // Digits leak whatever the formatting, an address whatever the case.
    expect(withLocked({ title: "Customer call" })).toEqual([]);
    expect(withLocked({ title: "Call from +91-98765-43210" })).toEqual(["task.locked.leak"]);
    expect(withLocked({ reference: "asha.rao@EXAMPLE.com" })).toEqual(["task.locked.leak"]);
    expect(withLocked({ attributes: [{ key: "cli", type: "text", value: "919876543210" }] })).toEqual(["task.locked.leak"]);
    expect(withLocked({ attributes: [{ key: "cli", type: "text", value: "last four 3210" }] })).toEqual([]);
    // A contact attribute's number is held like any other text.
    expect(withLocked({ attributes: [{ key: "caller", type: "contact", party: { name: "Asha", number: "+919876543210" } }] })).toEqual(["task.locked.leak"]);
    expect(withLocked({ attributes: [{ key: "caller", type: "contact", party: { name: "Asha", number: { lockedBy: "team" } } }] })).toEqual([]);
    const crm = { id: "crm", name: "CRM", purpose: "Customer record", url: "https://crm.example.com/?ani=919876543210", sharedProfile: false };
    expect(withLocked({ browsers: [crm] })).toEqual(["task.locked.leak"]);
    expect(withLocked({ browsers: [{ ...crm, urlVisibility: "hidden" }] })).toEqual([]);
    // Nothing locked means nothing held; without the values nothing is checked.
    expect(rules(validateTask(task({ party: { name: "Asha", number: "+919876543210" }, title: "Call from +91 98765 43210" }), { levels: LEVELS, channel: "voice", locked }))).toEqual([]);
    expect(rules(validateTask(task({ party: { name: "Asha", number: { lockedBy: "team" } }, title: "Call from +91 98765 43210" }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
  });

  it("accepts a conforming task", () => {
    expect(check()).toEqual([]);
  });

  it.each([
    ["an unknown phase", { phase: "ringing" }, "task.phase"],
    ["an unknown completion mode", { completionMode: "whenever" }, "task.completionMode"],
    ["a fractional allowance", { wrapAllowance: 1.5 }, "task.wrapAllowance"],
    ["a negative allowance", { wrapAllowance: -1 }, "task.wrapAllowance"],
    ["an empty assignment id", { assignmentId: "  " }, "task.assignmentId"],
    ["no title", { title: "" }, "task.title"],
  ])("rejects %s", (_label, over, rule) => {
    expect(check(over)).toContain(rule);
    expect(check()).not.toContain(rule);
  });

  it("requires the task to agree with the provider's channel", () => {
    expect(check({ channel: "chat" })).toContain("task.channel");
    // Control: the same task on a chat provider is fine.
    expect(rules(validateTask(task({ channel: "chat", capabilities: { hold: true } }), { levels: LEVELS, channel: "chat" }))).toEqual([]);
  });

  it("requires a task to name this life of itself, the assignment minted per offer", () => {
    expect(rules(validateTask(task(), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(rules(validateTask(task({ assignmentId: undefined }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.assignmentId"]);
    expect(rules(validateTask(task({ assignmentId: "" }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.assignmentId"]);
  });

  it("requires the words a task and a manifest are shown by, and refuses a repeated browser id", () => {
    expect(rules(validateTask(task({ taskType: "" }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.taskType"]);
    expect(rules(validateTask(task({ reference: "" }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.reference"]);
    expect(rules(validateTask(task({ reference: "ORD-7" }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    const browser = { id: "crm", name: "CRM", purpose: "Account", url: "https://crm.example.com", sharedProfile: false };
    expect(rules(validateTask(task({ capabilities: { browsers: true }, browsers: [browser, { ...browser, name: "CRM 2" }] }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.browser.unique"]);
    expect(rules(validateTask(task({ capabilities: { browsers: true }, browsers: [browser, { ...browser, id: "kb", name: "KB" }] }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    expect(rules(validateManifest(manifest({ displayName: "" })))).toEqual(["manifest.displayName"]);
    expect(rules(validateManifest(manifest()))).toEqual([]);
    expect(rules(validateEventEnvelope({ id: "e1", sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z", event: { type: "transport-status", status: "flaky" } }, manifest()))).toEqual(["event.transportStatus.status"]);
    expect(rules(validateEventEnvelope({ id: "e1", sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z", event: { type: "transport-status", status: "active" } }, manifest()))).toEqual([]);
  });

  it("gates capabilities by channel", () => {
    // Hold is a voice control.
    expect(rules(validateTask(task({ channel: "email", capabilities: { hold: true } }), { levels: LEVELS, channel: "email" })))
      .toContain("task.capability.channel");
    // Mute is the host's, so no provider declares it.
    expect(rules(validateTask(task({ capabilities: { mute: true } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.capability.unknown"]);
    expect(rules(validateTask(task({ capabilities: { mute: { lockedBy: "team" } } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.capability.unknown"]);
    expect(rules(validateTask(task({ capabilities: { hold: true } }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    // An unknown name is not a capability.
    expect(rules(validateTask(task({ capabilities: { zap: true } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.capability.unknown"]);
    expect(rules(validateTask(task({ channel: "email", capabilities: { decline: true } }), { levels: LEVELS, channel: "email" }))).toEqual([]);
  });

  it("ties browser reuse to an isolation scheme in both directions", () => {
    const browser = (over: Record<string, unknown>) =>
      check({ browsers: [{ id: "b", name: "B", purpose: "P", url: "https://x.example.com", ...over }] });
    expect(browser({ sharedProfile: true })).toContain("task.browser.isolationScheme.required");
    expect(browser({ sharedProfile: true })).not.toContain("task.browser.isolationScheme");
    expect(browser({ sharedProfile: true, isolationScheme: "Nonsense" })).toContain("task.browser.isolationScheme");
    expect(browser({ sharedProfile: false, isolationScheme: "TabName" })).toContain("task.browser.isolationScheme.unexpected");
    expect(browser({})).toContain("task.browser.sharedProfile");
    // Controls: both legal shapes pass.
    expect(browser({ sharedProfile: true, isolationScheme: "TabName" })).toEqual([]);
    expect(browser({ sharedProfile: false })).toEqual([]);
  });

  it("allows only http and https for a browser url", () => {
    const url = (value: string) => check({ browsers: [{ id: "b", name: "B", purpose: "P", url: value, sharedProfile: false }] });
    expect(url("file:///etc/passwd")).toContain("task.browser.url.scheme");
    expect(url("javascript:alert(1)")).toContain("task.browser.url.scheme");
    expect(url("https://ok.example.com")).toEqual([]);
    expect(url("http://ok.example.com")).toEqual([]);
  });

  it("omits an unfinished duration rather than reporting nought", () => {
    const history = (over: Record<string, unknown>) =>
      check({ history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", ...over }] } });
    expect(history({ seconds: 0 })).toContain("task.history.seconds");
    expect(history({ seconds: -5 })).toContain("task.history.seconds");
    expect(history({ seconds: 22 })).toEqual([]);
    expect(history({})).toEqual([]);
  });

  it("takes a history step without a person, and rejects an empty one", () => {
    const history = (over: Record<string, unknown>) =>
      check({ history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", ...over }] } });
    // Absent means the provider could not attribute it, which is a legitimate report.
    expect(history({})).toEqual([]);
    expect(history({ by: "" })).toContain("task.history.by");
    expect(history({ by: "agent-17" })).toEqual([]);
    expect(check({ history: { steps: [{ step: "ringing", at: "2026-08-21T09:00:00Z" }] } })).toContain("task.history.step");
  });

  it("validates each kind of task attribute", () => {
    const attribute = (value: unknown) => check({ attributes: [value] });
    expect(attribute({ key: "order", type: "text", value: "A-1" })).toEqual([]);
    expect(attribute({ key: "caller", type: "contact", party: { name: "Maya" } })).toEqual([]);
    // The manifest's ladder reaches the attribute's contact, as it reaches the task's party.
    expect(rules(validateTask(task({ attributes: [{ key: "caller", type: "contact", party: { number: { lockedBy: "region" } } }] }), { channel: "voice", levels: ["team", "person"] }))).toEqual(["contact.number.locked.lockedBy.unknown"]);
    const regional = manifest({ orgLevels: [{ id: "org", label: { en: "Org" } }, { id: "region", label: { en: "Region" } }, { id: "team", label: { en: "Team" } }, { id: "person", label: { en: "You" } }] });
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ attributes: [{ key: "caller", type: "contact", party: { number: { lockedBy: "region" } } }] })], providerTime: CLOCK }), { ...regional, timeCheck: true }))).toEqual([]);
    const directory = (m: unknown) => rules(validateSnapshot(snapshot({ contacts: [{ id: "c-1", name: "Maya", number: { lockedBy: "region" } }] }), { ...(m as object), idleCapabilities: { contacts: true } }));
    expect(directory(regional)).toEqual([]);
    expect(directory(manifest())).toEqual(["contact.number.locked.lockedBy.unknown"]);
    expect(attribute({ key: "due", type: "timestamp", at: "2026-08-21T09:00:00Z" })).toEqual([]);
    expect(attribute({ key: "order", type: "text" })).toContain("task.attribute.text");
    expect(attribute({ key: "due", type: "timestamp", at: "soon" })).toContain("task.attribute.timestamp");
    expect(attribute({ key: "x", type: "colour", value: "red" })).toContain("task.attribute.type");
    expect(attribute({ type: "text", value: "A-1" })).toContain("task.attribute.key");
  });
});

describe("break state", () => {
  const check = (over: Record<string, unknown>) =>
    rules(validateSnapshot(snapshot({ break: { status: "not-requested", canRequestBreak: true, ...over } }), manifest()));

  it("requires canRequestBreak as a boolean", () => {
    const brk = (state: Record<string, unknown>) => rules(validateSnapshot(snapshot({ break: { status: "not-requested", ...state } }), manifest()));
    expect(brk({ canRequestBreak: true })).toEqual([]);
    expect(brk({ canRequestBreak: "yes" })).toEqual(["break.canRequestBreak"]);
  });

  it("accepts each approval status", () => {
    for (const status of ["not-requested", "awaiting-approval", "granted", "on-break"]) {
      expect(check({ status, ...(status === "on-break" ? { type: "break" } : {}) })).toEqual([]);
    }
    // starting-after-task needs a task to wait on.
    expect(rules(validateSnapshot(snapshot({ break: { status: "starting-after-task", type: "break", canRequestBreak: true }, tasks: [task()], providerTime: CLOCK }), timed()))).toEqual([]);
    expect(check({ status: "starting-after-task", type: "break" })).toEqual(["break.starting-after-task.tasks"]);
  });

  it("refuses a break in effect beside a task, and accepts one that is waiting for it to end", () => {
    // on-break cannot stand beside a task; starting-after-task can.
    const withTask = (status: string) =>
      rules(validateSnapshot(snapshot({ tasks: [task()], break: { status, canRequestBreak: true, ...(status === "on-break" || status === "starting-after-task" ? { type: "break" } : {}) }, providerTime: CLOCK }), timed()));
    expect(withTask("starting-after-task")).toEqual([]);
    expect(withTask("granted")).toEqual([]);
    expect(withTask("on-break")).toEqual(["break.on-break.tasks"]);
    expect(check({ status: "on-break", type: "break" })).toEqual([]);
  });

  it("reports an active reason only when a break is happening", () => {
    expect(check({ status: "not-requested", activeReasonId: "lunch" })).toContain("break.activeReasonId.status");
    expect(check({ status: "on-break", type: "break", activeReasonId: "lunch" })).toEqual([]);
    expect(check({ status: "on-break", type: "break", activeReasonId: "" })).toContain("break.activeReasonId");
  });

  it("states when a break in effect began, and the agent's own words for it", () => {
    const at = "2026-08-21T09:00:00Z";
    const timedCheck = (over: Record<string, unknown>) =>
      rules(validateSnapshot(snapshot({ providerTime: at, break: { status: "not-requested", canRequestBreak: true, ...over } }), timed()));
    expect(timedCheck({ status: "on-break", type: "break", since: at })).toEqual([]);
    expect(timedCheck({ status: "on-break", type: "ban", ban: { by: "provider" }, since: at })).toEqual([]);
    expect(timedCheck({ status: "on-break", type: "break", since: "soon" })).toContain("break.since");
    expect(timedCheck({ status: "starting-after-task", type: "break", since: at })).toContain("break.since.status");
    expect(timedCheck({ status: "not-requested", since: at })).toEqual(["break.since.status"]);
    for (const status of ["awaiting-approval", "granted"]) expect(check({ status, canRequestBreak: true, reason: "School pickup" })).toEqual([]);
    expect(check({ status: "starting-after-task", type: "break", reason: "School pickup" }).filter(r => r.startsWith("break.reason"))).toEqual([]);
    expect(check({ status: "on-break", type: "break", reason: "School pickup" })).toEqual([]);
    expect(check({ status: "on-break", type: "break", reason: "" })).toContain("break.reason");
    expect(check({ status: "not-requested", reason: "School pickup" })).toContain("break.reason.status");
    expect(check({ status: "on-break", type: "ban", ban: { by: "provider" }, reason: "School pickup" })).toContain("break.reason.type");
    expect(check({ status: "on-break", type: "tools-not-ready", reason: "School pickup" })).toContain("break.reason.type");
  });

  it("validates break reasons and their kinds", () => {
    const reasons = (value: unknown) => check({ reasons: value });
    expect(reasons([{ id: "lunch", label: "Lunch", kind: "meal" }])).toEqual([]);
    expect(reasons([{ id: "lunch", label: "Lunch", kind: "luncheon" }])).toContain("break.reason.kind");
    expect(reasons([{ id: "lunch", label: "" }])).toContain("break.reason.label");
    expect(reasons([{ id: "a", label: "A" }, { id: "a", label: "Again" }])).toContain("break.reason.unique");
    expect(reasons([{ id: "rest", label: "Rest", alwaysAvailable: false }])).toContain("break.reason.alwaysAvailable");
    expect(reasons([{ id: "rest", label: "Rest", alwaysAvailable: true }])).toEqual([]);
    expect(reasons([{ id: "no-phone", label: "No phone", providerOnly: true }])).toEqual([]);
    expect(reasons([{ id: "no-phone", label: "No phone", providerOnly: false }])).toContain("break.reason.providerOnly");
    expect(reasons([{ id: "no-phone", label: "No phone", providerOnly: true, alwaysAvailable: true }]))
      .toEqual(["break.reason.providerOnly.alwaysAvailable"]);
  });

  it("names tools not ready by the provider's own reason, and a ban by its own words", () => {
    const reasons = [{ id: "lunch", label: "Lunch" }, { id: "no-phone", label: "No phone", kind: "technical", providerOnly: true }];
    expect(check({ status: "on-break", type: "tools-not-ready", reasons, activeReasonId: "no-phone" })).toEqual([]);
    expect(check({ status: "on-break", type: "tools-not-ready", reasons })).toContain("break.activeReasonId.required");
    expect(check({ status: "on-break", type: "ban", reasons, ban: { by: "provider", reason: "Compliance hold" } })).toEqual([]);
    // The one break the platform places is on its own reason too, after an offer rang out.
    expect(check({ status: "on-break", type: "break", reasons, activeReasonId: "no-phone" })).toEqual([]);
  });

  it("carries a ban's terms: who placed it, the words why, and the time left", () => {
    const banned = (ban: unknown) => check({ status: "on-break", type: "ban", ban });
    expect(banned({ by: "lead-3" })).toEqual([]);
    expect(banned({ by: "provider", reason: "Compliance hold", endsInSeconds: 0 })).toEqual([]);
    expect(banned("x")).toEqual(["ban.shape"]);
    expect(banned({})).toEqual(["ban.by"]);
    expect(banned({ by: "lead-3", reason: "" })).toEqual(["ban.reason"]);
    for (const endsInSeconds of [-1, 1.5, Infinity, NaN, "500", null]) expect(banned({ by: "lead-3", endsInSeconds })).toEqual(["ban.endsInSeconds"]);
    expect(banned({ by: "lead-3", until: "2026-11-26T09:00:00Z" })).toEqual(["ban.field"]);
  });

  it("holds a lead's prompt to its shape, beside no break, on a reason the agent could ask for", () => {
    const ask = { id: "prompt-1", by: "lead-3", reasonId: "lunch", reason: "Training, room 4", durationSeconds: 1800, since: "2026-11-25T14:00:00Z" };
    const reasons = [{ id: "lunch", label: "Lunch" }, { id: "no-phone", label: "No phone", providerOnly: true }];
    const asked = (value: unknown, over: Record<string, unknown> = {}) => check({ reasons, pendingPrompt: value, ...over });
    expect(asked(ask)).toEqual([]);
    expect(asked("x")).toEqual(["break.pendingPrompt.shape"]);
    expect(asked({ ...ask, id: "" })).toEqual(["break.pendingPrompt.id"]);
    expect(asked({ ...ask, by: "" })).toEqual(["break.pendingPrompt.by"]);
    expect(asked({ ...ask, reason: "" })).toEqual(["break.pendingPrompt.reason"]);
    expect(asked({ ...ask, durationSeconds: 0 })).toEqual(["break.pendingPrompt.durationSeconds"]);
    expect(asked({ ...ask, since: "soon" })).toEqual(["break.pendingPrompt.since"]);
    expect(asked({ ...ask, declinedAt: "2026-11-25T14:01:00Z" })).toEqual(["break.pendingPrompt.field"]);
    expect(asked({ ...ask, reasonId: "tea" })).toEqual(["break.pendingPrompt.reasonId"]);
    expect(asked({ ...ask, reasonId: "no-phone" })).toEqual(["break.pendingPrompt.reasonId.providerOnly"]);
    expect(check({ pendingPrompt: { ...ask, reasonId: undefined } })).toEqual([]);
    expect(check({ pendingPrompt: ask })).toEqual(["break.pendingPrompt.reasonId"]);
    expect(asked(ask, { status: "granted" })).toEqual(["break.pendingPrompt.status"]);
  });

  it("requires a break in effect on a provider that publishes reasons to name the one it is on, a ban excepted", () => {
    const reasons = [{ id: "meal", label: "Meal", kind: "meal" }, { id: "coach", label: "Coaching", kind: "coaching" }];
    expect(check({ status: "on-break", type: "break", reasons, activeReasonId: "meal" })).toEqual([]);
    expect(check({ status: "on-break", type: "break", reasons })).toEqual(["break.activeReasonId.required"]);
    expect(check({ status: "on-break", type: "ban", reasons, ban: { by: "lead-3" } })).toEqual([]);
    // No reasons published, nothing to name; not in effect, nothing to name yet.
    expect(check({ status: "on-break", type: "break" })).toEqual([]);
    expect(check({ status: "granted", reasons })).toEqual([]);
  });
});

describe("validateTeamMembers", () => {
  const teamMembers = (over: Record<string, unknown> = {}) => ({
    members: [{ id: "A-2", availability: "ready" }],
    ...over,
  });

  it("carries the team's policies on the team member list, as the lead sees them", () => {
    const may = { capabilities: { lead: EVERY_LEAD_CAPABILITY } };
    const policies = (value: unknown) => rules(validateTeamMembers({ members: [], policies: value }, "team", { ...may, levels: LEVELS }));
    expect(policies({ endCall: { setting: "off", setBy: "team" }, hold: { setting: "person", setBy: "team" }, recording: { setting: "on", setBy: "site", lockedBy: "site", reason: "Compliance" }, dial: { setting: "on", setBy: "provider" }, "skill:billing": { setting: "person", setBy: "org" } })).toEqual([]);
    expect(policies({ telepathy: { setting: "on", setBy: "team" } })).toEqual(["team.policy.key"]);
    // Mute is the host's: no team sets a policy on it.
    expect(policies({ mute: { setting: "off", setBy: "team" } })).toEqual(["team.policy.key"]);
    // A chat control is a policy; saved replies are the queue's content, and are not.
    expect(policies({ endChat: { setting: "off", setBy: "team" } })).toEqual([]);
    expect(policies({ savedReplies: { setting: "off", setBy: "team" } })).toEqual(["team.policy.key"]);
    expect(policies({ hold: "off" })).toEqual(["team.policy.shape"]);
    expect(policies({ hold: { setting: "maybe", setBy: "team" } })).toEqual(["team.policy.setting"]);
    expect(policies({ connectBack: { setting: "person", setBy: "team" } })).toEqual(["team.policy.person"]);
    expect(policies({ dial: { setting: "person", setBy: "team" } })).toEqual(["team.policy.person"]);
    expect(policies({ hold: { setting: "off" } })).toEqual(["team.policy.setBy"]);
    expect(policies({ hold: { setting: "off", setBy: "person" } })).toEqual(["team.policy.setBy"]);
    expect(policies("off")).toEqual(["team.policies.shape"]);
    // Policies are optional.
    expect(rules(validateTeamMembers({ members: [] }, "team", { ...may, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [], policies: {} }, "team", { ...may, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [], policies: {} }, "team", { levels: LEVELS }))).toEqual([]);
  });
  it("accepts a conforming team member list", () => {
    expect(validateTeamMembers(teamMembers(), "team", { levels: LEVELS })).toEqual([]);
    expect(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", since: "2026-08-21T09:00:00Z", break: "starting-after-task" }] }, "team", { levels: LEVELS })).toEqual([]);
    // elsewhere is an availability of its own.
    expect(validateTeamMembers({ members: [{ id: "A-2", availability: "elsewhere", since: "2026-08-21T09:00:00Z" }] }, "team", { levels: LEVELS })).toEqual([]);
    expect(validateTeamMembers({ members: [] }, "team", { levels: LEVELS })).toEqual([]);
  });

  it("carries each member's open tasks, trimmed by the provider, and the lead's own listening", () => {
    const at = "2026-08-21T09:00:00Z";
    const trimmed = { assignmentId: "alloc-7", title: "Billing call", channel: "voice", taskType: "Billing", phase: "in-progress", history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }] } };
    const withTasks = (tasks: unknown, over: Record<string, unknown> = {}) => rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", tasks, ...over }] }, "team", { levels: LEVELS }));
    expect(withTasks([trimmed])).toEqual([]);
    expect(withTasks([])).toEqual([]);
    // The completion terms travel; the workspace never does.
    expect(withTasks([{ ...trimmed, completionMode: "agent-command", wrapAllowance: 60 }])).toEqual([]);
    expect(withTasks([{ ...trimmed, phase: "completing", completionMode: "agent-command", wrapAllowance: 60, wrapEndsInSeconds: 20 }])).toEqual([]);
    expect(withTasks([{ ...trimmed, phase: "completing", completionMode: "agent-command", wrapAllowance: 60 }])).toEqual(["task.completing.wrapEndsInSeconds.required"]);
    for (const field of ["capabilities", "capabilitySource", "browsers"]) {
      expect(withTasks([{ ...trimmed, [field]: field === "browsers" ? [] : field === "capabilities" ? { hold: true } : "queue" }])).toEqual(["team.member.task.workspace"]);
    }
    // The lock is per audience: a copy that locks the number keeps its own lock whole.
    const locked = { ...trimmed, party: { name: "Maya Rao", number: { lockedBy: "org" } } };
    const leaking = { ...locked, title: "Call from +91 98765 43210" };
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", tasks: [locked] }] }, "team", { levels: LEVELS, locked: ["+919876543210"] }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", tasks: [leaking] }] }, "team", { levels: LEVELS, locked: ["+919876543210"] }))).toEqual(["task.locked.leak"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", tasks: [{ ...trimmed, party: { name: "Maya Rao", number: "+919876543210" } }] }] }, "team", { levels: LEVELS, locked: ["+919876543210"] }))).toEqual([]);
    expect(withTasks([{ ...trimmed, history: { steps: [{ step: "answered", at: "2026-08-21T08:59:00Z", by: "A-2" }, { step: "held", at, seconds: 12, by: "A-2" }] }, onCall: [{ role: "party", since: at }] }])).toEqual([]);
    expect(withTasks([{ ...trimmed, audio: "started", phase: "completing" }])).toEqual(["task.audio.completing"]);
    expect(withTasks([{ ...trimmed, phase: "ringing" }])).toEqual(["task.phase"]);
    expect(withTasks([{ ...trimmed, assignmentId: "" }])).toEqual(["task.assignmentId"]);
    expect(withTasks([trimmed, trimmed])).toEqual(["team.member.tasks.unique"]);
    expect(withTasks("none")).toEqual(["team.member.tasks.shape"]);
    expect(withTasks([trimmed], { availability: "signed-out" })).toEqual(["team.member.tasks.availability"]);
    // Every lead on this member's call, in the mode they are heard.
    const entry = (over: Record<string, unknown> = {}) => ({ leadId: "L-9", assignmentId: "alloc-7", mode: "listen", since: at, ...over });
    const listening = (over: Record<string, unknown>, tasks?: unknown[]) => rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", ...(tasks === undefined ? {} : { tasks }), listening: [entry(over)] }] }, "team", { levels: LEVELS }));
    for (const mode of ["listen", "coach"]) expect(listening({ mode })).toEqual([]);
    expect(listening({ mode: "shout" })).toEqual(["team.member.listening.mode"]);
    expect(listening({ leadId: "" })).toEqual(["team.member.listening.leadId"]);
    // The lead names the member's call they are on.
    expect(listening({ assignmentId: undefined })).toEqual(["team.member.listening.assignmentId"]);
    expect(listening({}, [trimmed])).toEqual([]);
    expect(listening({ assignmentId: "alloc-9" }, [trimmed])).toEqual(["team.member.listening.assignment"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", listening: entry() }] }, "team", { levels: LEVELS }))).toEqual(["team.member.listening.shape"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", listening: [] }] }, "team", { levels: LEVELS }))).toEqual(["team.member.listening.empty"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", listening: ["L-9"] }] }, "team", { levels: LEVELS }))).toEqual(["team.member.listening.entry"]);
    // Two leads on one member's call is ordinary; the same lead twice is not.
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", listening: [entry(), entry({ leadId: "L-4", mode: "coach" })] }] }, "team", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", listening: [entry(), entry({ mode: "coach" })] }] }, "team", { levels: LEVELS }))).toEqual(["team.member.listening.unique"]);
    expect(rules(validateTeamMembers({ members: [
      { id: "A-2", availability: "on-task", listening: [entry()] },
      { id: "A-3", availability: "on-task", listening: [entry({ assignmentId: "alloc-8", mode: "coach" })] },
    ] }, "team", { levels: LEVELS }))).toEqual(["team.listening.single"]);
    expect(rules(validateTeamMembers({ members: [
      { id: "A-2", availability: "on-task", listening: [entry()] },
      { id: "A-3", availability: "on-task", listening: [entry({ leadId: "L-4", assignmentId: "alloc-8", mode: "coach" })] },
    ] }, "team", { levels: LEVELS }))).toEqual([]);
    // A lead who is heard is in the room the member sees; a silent one leaves no trace there.
    const room = (onCall: unknown[]) => ({ ...trimmed, onCall });
    const party = { role: "party", since: at };
    expect(listening({ mode: "join-call" }, [room([party, { role: "agent", userId: "A-2", since: at }, { role: "agent", userId: "L-9", since: at }])])).toEqual([]);
    expect(listening({ mode: "join-call" }, [room([party, { role: "agent", userId: "A-2", since: at }])])).toEqual(["team.member.listening.heard"]);
    expect(listening({ mode: "listen" }, [room([party, { role: "agent", userId: "A-2", since: at }])])).toEqual([]);
    expect(listening({ mode: "listen" }, [room([party, { role: "agent", userId: "A-2", since: at }, { role: "agent", userId: "L-9", since: at }])])).toEqual(["team.member.listening.silent"]);
    // A coaching lead is heard by the member alone: in the room, marked coaching, and only then.
    const coach = { role: "agent", userId: "L-9", coaching: true, since: at };
    expect(listening({ mode: "coach" }, [room([party, { role: "agent", userId: "A-2", since: at }, coach])])).toEqual([]);
    expect(listening({ mode: "coach" }, [room([party, { role: "agent", userId: "A-2", since: at }])])).toEqual(["team.member.listening.coaching"]);
    expect(listening({ mode: "coach" }, [room([party, { role: "agent", userId: "A-2", since: at }, { role: "agent", userId: "L-9", since: at }])])).toEqual(["team.member.listening.coaching"]);
    // A joined lead is heard by everyone, so is not coaching.
    expect(listening({ mode: "join-call" }, [room([party, { role: "agent", userId: "A-2", since: at }, coach])])).toEqual(["team.member.listening.heard"]);
  });

  it.each([
    ["a member with no id", { members: [{ availability: "ready" }] }, "team.member.id"],
    ["an unknown availability", { members: [{ id: "A-2", availability: "asleep" }] }, "team.member.availability"],
    ["a duplicate member", { members: [{ id: "A-2", availability: "ready" }, { id: "A-2", availability: "on-task" }] }, "team.member.unique"],
    ["a since without a zone", { members: [{ id: "A-2", availability: "ready", since: "2026-08-21T09:00:00" }] }, "team.member.since"],
    ["no members array", {}, "team.members.shape"],
  ])("rejects %s", (_label, value, rule) => {
    expect(rules(validateTeamMembers(value, "team", { levels: LEVELS }))).toContain(rule);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "ready" }] }, "team", { levels: LEVELS }))).not.toContain(rule);
  });

  it("carries the agent's own queue: the ask while an assignment is at work, the lined-up call, and the release the provider grants", () => {
    const at = "2026-08-21T09:00:00Z";
    const working = task({ phase: "in-progress", audio: "started", capabilities: {} });
    // The ask needs an assignment at work.
    expect(rules(validateSnapshot(snapshot({ tasks: [working], nextCall: { since: at }, providerTime: CLOCK }), timed()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ tasks: [{ ...working, phase: "completing", audio: "ended", onCall: [], wrapAllowance: 60, wrapEndsInSeconds: 60 }], nextCall: { since: at }, providerTime: CLOCK }), timed()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ nextCall: { since: at } }), manifest()))).toEqual(["snapshot.nextCall.idle"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [working], nextCall: { since: "now" }, providerTime: CLOCK }), timed()))).toEqual(["nextCall.since"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [working], nextCall: { since: at, assignmentId: "alloc-42" }, providerTime: CLOCK }), timed()))).toEqual(["nextCall.field"]);
    const lined = { party: { name: "Priya S", number: { lockedBy: "org" } }, queue: "Billing", queuedSince: at, since: at, release: true };
    const busy = (over: Record<string, unknown>) => snapshot({ tasks: [working], providerTime: CLOCK, ...over });
    expect(rules(validateSnapshot(busy({ linedUp: lined }), timed()))).toEqual([]);
    expect(rules(validateSnapshot(busy({ linedUp: { since: at } }), timed()))).toEqual([]);
    expect(rules(validateSnapshot(busy({ linedUp: { ...lined, release: false } }), timed()))).toEqual(["linedUp.release"]);
    expect(rules(validateSnapshot(busy({ linedUp: { ...lined, queue: "" } }), timed()))).toEqual(["linedUp.queue"]);
    expect(rules(validateSnapshot(busy({ linedUp: { ...lined, queuedSince: "then" } }), timed()))).toEqual(["linedUp.queuedSince"]);
    expect(rules(validateSnapshot(busy({ linedUp: { ...lined, since: undefined } }), timed()))).toEqual(["linedUp.since"]);
    expect(rules(validateSnapshot(busy({ linedUp: { ...lined, assignmentId: "alloc-57" } }), timed()))).toEqual(["linedUp.field"]);
    expect(rules(validateSnapshot(busy({ linedUp: "next" }), timed()))).toEqual(["linedUp.shape"]);
    // A lined-up call needs an agent at work too.
    expect(rules(validateSnapshot(snapshot({ linedUp: lined }), manifest()))).toEqual(["snapshot.linedUp.idle"]);
    // Neither stands beside a break in flight or in effect.
    const onBreak = (status: string) => ({ status, canRequestBreak: true, ...(status === "on-break" || status === "starting-after-task" ? { type: "break" } : {}) });
    for (const status of ["awaiting-approval", "granted", "starting-after-task"]) {
      expect(rules(validateSnapshot(busy({ nextCall: { since: at }, break: onBreak(status) }), timed())), status).toEqual(["snapshot.nextCall.break"]);
      expect(rules(validateSnapshot(busy({ linedUp: lined, break: onBreak(status) }), timed())), status).toEqual(["snapshot.linedUp.break"]);
    }
    expect(rules(validateSnapshot(busy({ nextCall: { since: at }, break: onBreak("on-break") }), timed()))).toContain("snapshot.nextCall.break");
    expect(rules(validateSnapshot(busy({ linedUp: lined, break: onBreak("on-break") }), timed()))).toContain("snapshot.linedUp.break");
    expect(rules(validateSnapshot(busy({ nextCall: { since: at }, linedUp: lined, break: onBreak("not-requested") }), timed()))).toEqual([]);
    const check = (event: unknown) => rules(validateEventEnvelope(envelope(event), manifest()));
    expect(check({ type: "next-call", nextCall: { since: at } })).toEqual([]);
    expect(check({ type: "next-call" })).toEqual([]);
    expect(check({ type: "next-call", nextCall: { since: "now" } })).toEqual(["nextCall.since"]);
    expect(check({ type: "lined-up", linedUp: lined })).toEqual([]);
    expect(check({ type: "lined-up" })).toEqual([]);
    expect(check({ type: "lined-up", linedUp: { ...lined, release: "yes" } })).toEqual(["linedUp.release"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", nextCall: { since: at }, linedUp: lined }] }, "team", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", linedUp: { since: "then" } }] }, "team", { levels: LEVELS }))).toEqual(["linedUp.since"]);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: { id: "agent-1", displayName: "Ada", timeZone: "Asia/Kolkata" }, capabilities: { nextCall: true } }, "authentication", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: { id: "agent-1", displayName: "Ada", timeZone: "Asia/Kolkata" }, capabilities: { nextCall: "yes" } }, "authentication", { levels: LEVELS }))).toEqual(["authentication.capability.value"]);
    expect(rules(validateResult({ status: "requested" }, "requestNextCall"))).toEqual([]);
    expect(rules(validateResult({ status: "applied" }, "requestNextCall"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "cancelled" }, "cancelNextCall"))).toEqual([]);
    expect(rules(validateResult({ status: "released" }, "releaseLinedUp"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure: { code: "omni.capability-not-enabled", message: "Not yours to let go", retryable: false } }, "releaseLinedUp"))).toEqual([]);
  });

  it("carries the phone's own view from a provider that can see it: the device, its mute, its channels, agreeing with the tasks", () => {
    const at = "2026-08-21T09:00:00Z";
    const seeing = manifest({ phoneStatus: true, phones: ["softphone", "hardphone"] });
    // A snapshot with calls states the provider's clock.
    const read = (phone: unknown, over: Record<string, unknown> = {}) => rules(validateSnapshot(snapshot({ phone, ...over, ...(over.tasks === undefined ? {} : { providerTime: CLOCK }) }), over.tasks === undefined ? seeing : { ...seeing, timeCheck: true }, "snapshot", { phone: "hardphone" }));
    const idle = { phone: "hardphone", status: "ready", channels: [] };
    expect(read(idle)).toEqual([]);
    // Owed only by a provider that declared phoneStatus.
    expect(rules(validateSnapshot(snapshot(), seeing))).toEqual(["snapshot.phone.required"]);
    expect(rules(validateSnapshot(snapshot({ phone: idle }), manifest()))).toEqual(["snapshot.phone.unexpected"]);
    expect(rules(validateManifest(manifest({ phoneStatus: "yes" })))).toEqual(["manifest.phoneStatus"]);
    expect(read({ ...idle, phone: "softphone" })).toEqual(["phone.phone.mismatch"]);
    expect(read({ ...idle, status: "busy" })).toEqual(["phone.status"]);
    expect(read({ ...idle, since: "now" })).toEqual(["phone.since"]);
    expect(read({ ...idle, status: "unregistered", since: at })).toEqual([]);
    for (const status of ["unregistered", "off-hook"]) {
      expect(read({ ...idle, status, channels: [{ state: "active", since: at }] })).toEqual(["phone.status.channels"]);
    }
    // Only a hardphone reports its own mute.
    expect(read({ ...idle, muted: true })).toEqual([]);
    expect(read({ ...idle, muted: false })).toEqual(["phone.muted"]);
    expect(rules(validateSnapshot(snapshot({ phone: { ...idle, phone: "softphone", muted: true } }), seeing, "snapshot", { phone: "softphone" }))).toEqual(["phone.muted.softphone"]);
    // One active channel at most, any number held.
    const call = (over: Record<string, unknown>) => ({ ...task({ phase: "in-progress", audio: "started", capabilities: {} }), ...over });
    const working = call({ assignmentId: "alloc-42" });
    const parked = call({ assignmentId: "alloc-43", phase: "paused" });
    const both = { tasks: [working, parked] };
    expect(read({ ...idle, channels: [{ state: "active", since: at, assignmentId: "alloc-42" }, { state: "held", since: at, assignmentId: "alloc-43" }] }, both)).toEqual([]);
    expect(read({ ...idle, channels: [{ state: "active", since: at, assignmentId: "alloc-42" }, { state: "active", since: at, assignmentId: "alloc-43" }] }, both)).toEqual(["phone.channel.active.single", "phone.channel.task"]);
    expect(read({ ...idle, channels: [{ state: "ringing", since: at }, { state: "held", since: at }, { state: "held", since: at }] })).toEqual([]);
    expect(read({ ...idle, channels: [{ state: "parked", since: at }] })).toEqual(["phone.channel.state"]);
    expect(read({ ...idle, channels: [{ state: "held" }] })).toEqual(["phone.channel.since"]);
    expect(read({ ...idle, channels: [{ state: "held", since: at, assignmentId: "" }] })).toEqual(["phone.channel.assignmentId"]);
    expect(read({ ...idle, channels: "none" })).toEqual(["phone.channels.shape"]);
    // A channel and its task agree.
    expect(read({ ...idle, channels: [{ state: "held", since: at, assignmentId: "alloc-42" }, { state: "active", since: at, assignmentId: "alloc-43" }] }, both)).toEqual(["phone.channel.task", "phone.channel.task"]);
    // A paused task with audio still has a channel.
    expect(read({ ...idle, channels: [{ state: "active", since: at, assignmentId: "alloc-42" }] }, both)).toEqual(["phone.channel.missing"]);
    expect(read({ ...idle, channels: [] }, { tasks: [working] })).toEqual(["phone.channel.missing"]);
    expect(read({ ...idle, channels: [{ state: "active", since: at, assignmentId: "alloc-99" }] }, { tasks: [working] })).toEqual(["phone.channel.assignment", "phone.channel.missing"]);
    // A provider that cannot see channels leaves them out, and no channel check applies.
    const { channels: _unseen, ...unseen } = idle;
    expect(read({ ...unseen, status: "unregistered", since: at })).toEqual([]);
    expect(read(unseen, { tasks: [working] })).toEqual([]);
    expect(read({ ...unseen, channels: null })).toEqual(["phone.channels.shape"]);
    const offered = { ...task({ phase: "pending", acceptance: "consent", capabilities: {} }), assignmentId: "alloc-44" };
    expect(read({ ...idle, channels: [{ state: "ringing", since: at, assignmentId: "alloc-44" }] }, { tasks: [offered] })).toEqual([]);
    expect(rules(validateEventEnvelope(envelope({ type: "phone-updated", phone: idle }), seeing, "event", { phone: "hardphone" }))).toEqual([]);
    expect(rules(validateEventEnvelope(envelope({ type: "phone-updated", phone: idle }), manifest()))).toEqual(["event.phone.capability"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", phone: idle }] }, "team", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", phone: { ...idle, status: "busy" } }] }, "team", { levels: LEVELS }))).toEqual(["phone.status"]);
  });

  it("moves a signed-in session to the other phone the manifest lists, and never to the one it is on", () => {
    const both = manifest({ phones: ["softphone", "hardphone"] });
    const moved = (phone: unknown, m: unknown = both, on?: "softphone" | "hardphone") =>
      rules(validateEventEnvelope(envelope({ type: "phone-changed", phone }), m, "event", on === undefined ? {} : { phone: on }));
    expect(moved("hardphone", both, "softphone")).toEqual([]);
    expect(moved("softphone", both, "hardphone")).toEqual([]);
    expect(moved("hardphone")).toEqual([]);
    // Only to a phone the manifest lists, and never the one the session is on.
    expect(moved("hardphone", manifest({ phones: ["softphone"] }), "softphone")).toEqual(["event.phoneChanged.unsupported"]);
    expect(moved("softphone", both, "softphone")).toEqual(["event.phoneChanged.same"]);
    expect(moved("headset", both, "softphone")).toEqual(["event.phoneChanged.phone"]);
    // A chat or email session has no phone to move.
    expect(moved("hardphone", manifest({ channel: "chat" }))).toEqual(["event.phoneChanged.channel"]);
  });

  it("carries the customer's own words on the snapshot and on labels-updated, per language", () => {
    const singular = { en: "Support call", hi: "सहायता कॉल" };
    const plural = { en: "Support calls", hi: "सहायता कॉलें" };
    const words = {
      phases: { pending: { en: "Ringing", hi: "घंटी बज रही है" } },
      historySteps: { arrived: { en: "New call", hi: "नई कॉल" }, queued: { en: "Waiting" } },
      taskTypes: { Support: { singular, plural, referenceLabel: { en: "Case" } } },
    };
    expect(rules(validateSnapshot(snapshot({ labels: words }), manifest()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ labels: "x" }), manifest()))).toEqual(["labels.shape"]);
    const check = (event: unknown) => rules(validateEventEnvelope(envelope(event), manifest()));
    expect(check({ type: "labels-updated", labels: words })).toEqual([]);
    // Empty labels mean the application's own words.
    expect(check({ type: "labels-updated", labels: {} })).toEqual([]);
    expect(check({ type: "labels-updated" })).toEqual(["labels.shape"]);
    const labels = (over: Record<string, unknown>) => rules(validateLabels(over));
    // Labels rename; they add no phase or step.
    expect(labels({ phases: { ringing: { en: "Ringing" } } })).toEqual(["labels.phases.phase"]);
    expect(labels({ historySteps: { processing: { en: "Processing" } } })).toEqual(["labels.historySteps.step"]);
    // One text per language; a bare string is refused.
    expect(labels({ phases: { pending: "Ringing" } })).toEqual(["labels.phases.label"]);
    expect(labels({ historySteps: { arrived: "Entered" } })).toEqual(["labels.historySteps.label"]);
    expect(labels({ phases: { pending: {} } })).toEqual(["labels.phases.label"]);
    expect(labels({ phases: { pending: { en: "" } } })).toEqual(["labels.phases.label.text"]);
    expect(labels({ phases: { pending: { en_US: "Ringing" } } })).toEqual(["labels.phases.label.language"]);
    expect(labels({ phases: { pending: { "en-IN": "Ringing", "en-in": "Ringing" } } })).toEqual(["labels.phases.label.language.unique"]);
    expect(labels({ taskTypes: { Support: "call" } })).toEqual(["labels.taskTypes.entry"]);
    expect(labels({ taskTypes: { Support: { plural } } })).toEqual(["labels.taskTypes.singular"]);
    expect(labels({ taskTypes: { Support: { singular } } })).toEqual(["labels.taskTypes.plural"]);
    expect(labels({ taskTypes: { Support: { singular: "Support call", plural } } })).toEqual(["labels.taskTypes.singular"]);
    expect(labels({ taskTypes: { Support: { singular, plural, referenceLabel: { en: "" } } } })).toEqual(["labels.taskTypes.referenceLabel.text"]);
  });

  it("gives a lead the overall demand queue by queue: the work waiting in each and the agents who can take it", () => {
    const billing = { id: "billing", name: "Billing", waiting: 6, longestWaitSeconds: 240, staffing: { ready: 0, "on-task": 7, "on-break": 2 } };
    const hindi = { id: "hindi", name: "Hindi", waiting: 4, longestWaitSeconds: 95, staffing: { ready: 1, "on-task": 3 } };
    const overall = { queues: [billing, hindi] };
    const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY } };
    const agent = { capabilities: { breaks: true } } as const;
    const check = (demand: unknown, context: object = lead) => rules(validateEventEnvelope(envelope({ type: "demand-updated", demand }), manifest(), "event", context));
    expect(rules(validateSnapshot(snapshot({ demand: overall }), manifest(), "snapshot", lead))).toEqual([]);
    expect(check(overall)).toEqual([]);
    // A lead's view and nobody else's.
    expect(rules(validateSnapshot(snapshot({ demand: overall }), manifest(), "snapshot", agent))).toEqual(["demand.unentitled"]);
    expect(check(overall, agent)).toEqual(["event.demand.capability"]);
    expect(check({ queues: [{ id: "billing", name: "Billing" }] })).toEqual([]);
    // A lead given no queues sees an empty list.
    expect(check({ queues: [] })).toEqual([]);
    expect(check([billing])).toEqual(["demand.shape"]);
    expect(check({ skills: [billing] })).toEqual(["demand.shape"]);
    expect(check({ queues: ["billing"] })).toEqual(["demand.queue.shape"]);
    expect(check({ queues: [{ ...billing, id: "" }] })).toEqual(["demand.queue.id"]);
    expect(check({ queues: [billing, billing] })).toEqual(["demand.queue.unique"]);
    expect(check({ queues: [{ ...billing, name: "" }] })).toEqual(["demand.queue.name"]);
    for (const waiting of [-1, 1.5, "6"]) expect(check({ queues: [{ ...billing, waiting }] })).toEqual(["demand.queue.waiting"]);
    for (const wait of [-1, 1.5, "4:00"]) expect(check({ queues: [{ ...billing, longestWaitSeconds: wait }] })).toEqual(["demand.queue.longestWaitSeconds"]);
    expect(check({ queues: [{ ...billing, waiting: 0 }] })).toEqual(["demand.queue.longestWaitSeconds.empty"]);
    expect(check({ queues: [{ ...billing, staffing: 9 }] })).toEqual(["demand.queue.staffing"]);
    // A signed-out agent staffs nothing.
    expect(check({ queues: [{ ...billing, staffing: { "signed-out": 4 } }] })).toEqual(["demand.queue.staffing.state"]);
    expect(check({ queues: [{ ...billing, staffing: { lunch: 1 } }] })).toEqual(["demand.queue.staffing.state"]);
    for (const agents of [-1, 1.5, "2"]) expect(check({ queues: [{ ...billing, staffing: { ready: agents } }] })).toEqual(["demand.queue.staffing.count"]);
  });


  it("lists the agent's skills and the work waiting on each, on the snapshot and on skills-updated", () => {
    const billing = { id: "billing", name: "Billing", waiting: 4, longestWaitSeconds: 192 };
    const hindi = { id: "hindi", name: "Hindi", waiting: 2, longestWaitSeconds: 40 };
    const mine = { waiting: 5, skills: [billing, hindi] };
    const check = (skills: unknown) => rules(validateEventEnvelope(envelope({ type: "skills-updated", skills }), manifest()));
    expect(rules(validateSnapshot(snapshot({ skills: mine }), manifest()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ skills: { skills: "billing" } }), manifest()))).toEqual(["skills.shape"]);
    expect(check(mine)).toEqual([]);
    // Names and nothing else are enough; a provider says what it knows.
    expect(check({ skills: [{ id: "billing", name: "Billing" }] })).toEqual([]);
    expect(check({ skills: [] })).toEqual([]);
    expect(check([billing])).toEqual(["skills.shape"]);
    expect(check({ skills: ["billing"] })).toEqual(["skills.skill.shape"]);
    expect(check({ skills: [{ ...billing, id: "" }] })).toEqual(["skills.skill.id"]);
    expect(check({ skills: [billing, billing] })).toEqual(["skills.skill.unique"]);
    expect(check({ skills: [{ ...billing, name: "" }] })).toEqual(["skills.skill.name"]);
    for (const waiting of [-1, 1.5, "4"]) expect(check({ skills: [{ ...billing, waiting }] })).toEqual(["skills.skill.waiting"]);
    for (const wait of [-1, 1.5, "3:12"]) expect(check({ skills: [{ ...billing, longestWaitSeconds: wait }] })).toEqual(["skills.skill.longestWaitSeconds"]);
    expect(check({ skills: [{ ...billing, waiting: 0, longestWaitSeconds: 0 }] })).toEqual(["skills.skill.longestWaitSeconds.empty"]);
    expect(check({ skills: [{ id: "billing", name: "Billing", waiting: 0 }] })).toEqual([]);
    // The agent's total and a skill's demand are counted apart: neither bounds the other.
    for (const waiting of [0, 3, 7]) expect(check({ ...mine, waiting })).toEqual([]);
    expect(check({ waiting: 1.5, skills: [] })).toEqual(["skills.waiting"]);
  });

  it("carries the agent's own day on their snapshot and on shift-updated, in the shape their lead sees", () => {
    const at = "2026-08-21T08:58:12Z";
    const day = { signedInAt: at, talkSeconds: 4210, holdSeconds: 305, breakSeconds: 900, tasksHandled: 12, events: [{ at, kind: "signed-in" }] };
    const ticking = manifest({ timeCheck: true });
    const read = (over: Record<string, unknown>) => snapshot({ providerTime: at, ...over });
    expect(rules(validateSnapshot(read({ shift: day }), ticking))).toEqual([]);
    expect(rules(validateSnapshot(read({ shift: { talkSeconds: 5 } }), ticking))).toEqual(["shift.signedInAt"]);
    expect(rules(validateSnapshot(read({ shift: "today" }), ticking))).toEqual(["shift.shape"]);
    const check = (event: unknown) => rules(validateEventEnvelope(envelope(event), ticking));
    expect(check({ type: "shift-updated", shift: day })).toEqual([]);
    expect(check({ type: "shift-updated", shift: { ...day, tasksHandled: 2.5 } })).toEqual(["shift.tasksHandled"]);
    expect(check({ type: "shift-updated", shift: { ...day, tasksMissed: 3 } })).toEqual([]);
    expect(check({ type: "shift-updated", shift: { ...day, tasksMissed: 0 } })).toEqual([]);
    for (const missed of [-1, 1.5, "3"]) expect(check({ type: "shift-updated", shift: { ...day, tasksMissed: missed } })).toEqual(["shift.tasksMissed"]);
    expect(check({ type: "shift-updated", shift: { ...day, ringSeconds: 240, approximate: true, running: [{ figure: "ring", since: at }] } })).toEqual([]);
    expect(check({ type: "shift-updated", shift: { ...day, ringSeconds: -1 } })).toEqual(["shift.ringSeconds"]);
    for (const approximate of [false, "yes"]) expect(check({ type: "shift-updated", shift: { ...day, approximate } })).toEqual(["shift.approximate"]);
    const counted = (count: unknown) => check({ type: "shift-updated", shift: { ...day, breaks: [{ reasonId: "lunch", seconds: 900, count }] } });
    expect(counted(3)).toEqual([]);
    expect(counted(undefined)).toEqual([]);
    for (const count of [0, 1.5, "3"]) expect(counted(count)).toEqual(["shift.breaks.count"]);
    // The member's copy on the lead's list is the same shape under its own rule prefix.
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: { ...day, tasksHandled: 2.5 } }] }, "team", { levels: LEVELS }))).toEqual(["team.member.shift.tasksHandled"]);
    expect(check({ type: "shift-updated", shift: { ...day, talkSeconds: -1 } })).toEqual(["shift.talkSeconds"]);
  });

  it("carries the stretches still running beside the totals that leave them out, one per figure", () => {
    const at = "2026-08-21T08:58:12Z";
    const ticking = manifest({ timeCheck: true });
    const check = (shift: unknown) => rules(validateEventEnvelope(envelope({ type: "shift-updated", shift }), ticking));
    const day = { signedInAt: at, talkSeconds: 4210 };
    expect(check({ ...day, running: [{ figure: "talk", since: "2026-08-21T10:02:00Z" }, { figure: "hold", since: "2026-08-21T10:05:00Z" }] })).toEqual([]);
    expect(check({ ...day, running: [] })).toEqual([]);
    expect(check({ ...day, running: { figure: "talk" } })).toEqual(["shift.running.shape"]);
    expect(check({ ...day, running: [{ figure: "lunch", since: at }] })).toEqual(["shift.running.figure"]);
    for (const figure of ["wrap", "preview", "signed-in"]) expect(check({ ...day, running: [{ figure, since: at }] })).toEqual([]);
    // Time signed in stops running at sign-out.
    expect(check({ ...day, signedOutAt: "2026-08-21T17:00:00Z", running: [{ figure: "signed-in", since: at }] })).toEqual(["shift.running.signedOut"]);
    expect(check({ ...day, signedOutAt: "2026-08-21T17:00:00Z", running: [{ figure: "wrap", since: at }] })).toEqual([]);
    expect(check({ ...day, running: [{ figure: "talk", since: "10:02" }] })).toEqual(["shift.running.since"]);
    expect(check({ ...day, running: [{ figure: "talk", since: at }, { figure: "talk", since: at }] })).toEqual(["shift.running.duplicate"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: { ...day, running: [{ figure: "break", since: "x" }] } }] }, "team", { levels: LEVELS })))
      .toEqual(["team.member.shift.running.since"]);
  });

  it("carries the day panel's figures as the provider counts them, the break split adding up to the break total", () => {
    const at = "2026-08-21T08:58:12Z";
    const ticking = manifest({ timeCheck: true });
    const check = (shift: unknown) => rules(validateEventEnvelope(envelope({ type: "shift-updated", shift }), ticking));
    const day = { signedInAt: at, breakSeconds: 1800 };
    const figures = { wrapSeconds: 600, previewSeconds: 120, signedInSeconds: 14400, averageHandleSeconds: 310 };
    expect(check({ ...day, ...figures, breaks: [{ reasonId: "lunch", seconds: 1500 }, { reasonId: "provider.no-phone", seconds: 300 }] })).toEqual([]);
    for (const [field, value] of Object.entries(figures)) {
      expect(check({ ...day, [field]: value + 0.5 })).toEqual([`shift.${field}`]);
      expect(check({ ...day, [field]: -1 })).toEqual([`shift.${field}`]);
    }
    // The split must add up to the total.
    expect(check({ ...day, breaks: [{ reasonId: "lunch", seconds: 1500 }] })).toEqual(["shift.breaks.total"]);
    expect(check({ signedInAt: at, breaks: [{ reasonId: "lunch", seconds: 1500 }] })).toEqual(["shift.breaks.total"]);
    expect(check({ ...day, breaks: [{ reasonId: "lunch", seconds: 900 }, { reasonId: "lunch", seconds: 900 }] })).toEqual(["shift.breaks.duplicate"]);
    expect(check({ ...day, breaks: [{ reasonId: "", seconds: 1800 }] })).toEqual(["shift.breaks.reasonId"]);
    expect(check({ ...day, breaks: [{ reasonId: "lunch", seconds: 1800.5 }] })).toEqual(["shift.breaks.seconds"]);
    expect(check({ ...day, breaks: { lunch: 1800 } })).toEqual(["shift.breaks.shape"]);
    expect(check({ ...day, breaks: [] })).toEqual(["shift.breaks.total"]);
    expect(check({ signedInAt: at, breakSeconds: 0, breaks: [] })).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: { ...day, breaks: [{ reasonId: "lunch", seconds: 1 }] } }] }, "team", { levels: LEVELS })))
      .toEqual(["team.member.shift.breaks.total"]);
  });

  it("counts every duration off the active call from the provider's clock: timeCheck where a running instant is published, providerTime with it", () => {
    const at = "2026-08-21T09:00:00Z";
    const ticking = manifest({ timeCheck: true });
    // A snapshot from a provider with a clock states it; one without a clock states none.
    expect(rules(validateSnapshot(snapshot({ providerTime: at }), ticking))).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), ticking))).toEqual(["snapshot.providerTime"]);
    expect(rules(validateSnapshot(snapshot({ providerTime: "now" }), ticking))).toEqual(["snapshot.providerTime"]);
    expect(rules(validateSnapshot(snapshot({ providerTime: at }), manifest()))).toEqual(["snapshot.providerTime.unexpected"]);
    // A running instant needs the provider's clock.
    const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY }, leadFeatures: true };
    const member = (over: Record<string, unknown>) => ({ members: [{ id: "A-2", availability: "on-task", ...over }] });
    expect(rules(validateSnapshot(snapshot({ providerTime: at, team: member({ since: at }) }), ticking, "snapshot", lead))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team: member({ since: at }) }), manifest(), "snapshot", lead))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ team: member({}) }), manifest(), "snapshot", lead))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ shift: { signedInAt: at } }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ onCall: [{ role: "party", since: at }] })] }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ phase: "completing", audio: "ended", onCall: [], completionMode: "agent-command", completingSince: at })] }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ onCall: [{ role: "party", since: at }] })], providerTime: at }), ticking))).toEqual([]);
    const on = (event: unknown, m: unknown) => rules(validateEventEnvelope(envelope(event), m, "event", lead as never));
    expect(on({ type: "team-member-updated", member: { id: "A-2", availability: "on-task", listening: [{ leadId: "L-9", assignmentId: "alloc-7", mode: "listen", since: at }] } }, manifest())).toEqual(["manifest.timeCheck.required"]);
    expect(on({ type: "team-member-updated", member: { id: "A-2", availability: "on-task", listening: [{ leadId: "L-9", assignmentId: "alloc-7", mode: "listen", since: at }] } }, ticking)).toEqual([]);
    expect(on({ type: "shift-updated", shift: { signedInAt: at } }, manifest())).toEqual(["manifest.timeCheck.required"]);
    const away = { status: "on-break", canRequestBreak: false, type: "break", since: at };
    expect(rules(validateSnapshot(snapshot({ break: away }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ break: away, providerTime: at }), ticking))).toEqual([]);
    expect(on({ type: "break-state", break: away }, manifest())).toEqual(["manifest.timeCheck.required"]);
    expect(on({ type: "break-state", break: away }, ticking)).toEqual([]);
    expect(rules(validateEventEnvelope(envelope({ type: "snapshot", reason: "reconnected", snapshot: snapshot({ shift: { signedInAt: at } }) }), manifest()))).toEqual(["manifest.timeCheck.required"]);
  });

  it("carries each member's own shift: sign-in, sign-out, the day's totals and its events", () => {
    const at = "2026-08-21T09:00:00Z";
    const shift = (over: Record<string, unknown>) => rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: { signedInAt: at, ...over } }] }, "team", { levels: LEVELS }));
    expect(shift({})).toEqual([]);
    expect(shift({ signedOutAt: "2026-08-21T17:00:00Z", talkSeconds: 5400, holdSeconds: 300, breakSeconds: 1800, tasksHandled: 42,
      events: [{ at, kind: "signed-in" }, { at: "2026-08-21T12:00:00Z", kind: "break-started" }, { at: "2026-08-21T12:30:00Z", kind: "break-ended" }] })).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: { talkSeconds: 5 } }] }, "team", { levels: LEVELS }))).toEqual(["team.member.shift.signedInAt"]);
    expect(shift({ signedOutAt: "2026-08-21T08:00:00Z" })).toEqual(["team.member.shift.signedOutAt.order"]);
    expect(shift({ signedOutAt: "2026-08-21T17:00:00" })).toEqual(["team.member.shift.signedOutAt"]);
    // Totals are whole and not negative.
    expect(shift({ talkSeconds: 1.5 })).toEqual(["team.member.shift.talkSeconds"]);
    expect(shift({ holdSeconds: -1 })).toEqual(["team.member.shift.holdSeconds"]);
    expect(shift({ tasksHandled: 2.5 })).toEqual(["team.member.shift.tasksHandled"]);
    expect(shift({ events: [{ at, kind: "lunch" }] })).toEqual(["team.member.shift.event.kind"]);
    expect(shift({ events: [{ at: "2026-08-21T12:00:00Z", kind: "break-started" }, { at, kind: "signed-in" }] })).toEqual(["team.member.shift.events.order"]);
    expect(shift({ events: "none" })).toEqual(["team.member.shift.events.shape"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", shift: "today" }] }, "team", { levels: LEVELS }))).toEqual(["team.member.shift.shape"]);
  });

  it("rejects the agent it is published to, once told who that is", () => {
    // A lead is not on their own team member list.
    const published = {
      members: [{ id: "A-2", availability: "ready" }, { id: "1042", availability: "on-task" }],
    };
    const found = (self: string) =>
      validateTeamMembers(published, "team", { levels: LEVELS, self }).map(violation => `${violation.rule} at ${violation.path}`).sort();
    expect(found("1042")).toEqual(["team.member.self at team.members[1].id"]);
    // One member alone, as team-member-updated carries them, is held to the same reader.
    expect(rules(validateTeamMember({ id: "1042", availability: "on-task" }, "member", { levels: LEVELS, self: "1042" }))).toEqual(["team.member.self"]);
    expect(rules(validateTeamMember({ id: "A-2", availability: "on-task" }, "member", { levels: LEVELS, self: "1042" }))).toEqual([]);
    // Without a reader there is nothing to compare.
    expect(found("A-9")).toEqual([]);
    expect(validateTeamMembers(published, "team", { levels: LEVELS })).toEqual([]);
  });
});

describe("validateSnapshot", () => {
  it("points a transport violation at the transport field", () => {
    expect(validateSnapshot(snapshot({ transport: "flaky" }), manifest(), "session.snapshot")).toEqual([
      expect.objectContaining({ rule: "snapshot.transport", path: "session.snapshot.transport" }),
    ]);
    expect(validateSnapshot(snapshot(), manifest(), "session.snapshot")).toEqual([]);
  });

  it("accepts a conforming snapshot", () => {
    expect(validateSnapshot(snapshot(), manifest())).toEqual([]);
    // Any tag the provider settled on: one of the agent's, or its own default.
    expect(validateSnapshot(snapshot({ textLanguage: "ar" }), manifest())).toEqual([]);
    expect(validateSnapshot(snapshot({ tasks: [task()], providerTime: CLOCK }), timed())).toEqual([]);
  });

  it.each([
    ["no session id", snapshot({ sessionId: "" }), "snapshot.sessionId"],
    ["no text language", snapshot({ textLanguage: undefined }), "snapshot.textLanguage"],
    ["a text language that is no tag", snapshot({ textLanguage: "ar_SA" }), "snapshot.textLanguage"],
    ["two tasks with one id", snapshot({ tasks: [task(), task()] }), "task.assignmentId.unique"],
  ])("rejects %s", (_label, value, rule) => {
    expect(rules(validateSnapshot(value, manifest()))).toContain(rule);
    expect(rules(validateSnapshot(snapshot(), manifest()))).not.toContain(rule);
  });

  it("requires each contribution the manifest declares, [] included, and refuses one it does not", () => {
    const declaring = manifest({ idleCapabilities: { contacts: true, calendar: true } });
    expect(rules(validateSnapshot(snapshot({ contacts: [], calendar: [] }), declaring))).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), declaring)).sort()).toEqual(["snapshot.calendar.required", "snapshot.contacts.required"]);
    expect(rules(validateSnapshot(snapshot(), manifest()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ contacts: [], calendar: [] }), manifest())).sort()).toEqual(["snapshot.calendar.capability", "snapshot.contacts.capability"]);
  });

  it("carries the reader into the team member list", () => {
    const team = { members: [{ id: "A-2", availability: "ready" }, { id: "1042", availability: "ready" }] };
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", { self: "1042" }))).toEqual(["team.member.self"]);
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", { self: "A-9" }))).toEqual([]);
  });

  it("holds the team member list to the session once told what it declares", () => {
    // Only a lead's snapshot may carry a team list, and once features are on it must.
    const team = { members: [{ id: "A-2", availability: "ready" }] };
    const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY } };
    const on = { ...lead, leadFeatures: true };
    const agent = { capabilities: {} };
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", on))).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", agent))).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", on))).toEqual(["team.required"]);
    // The flag alone owes nothing until features are switched on.
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", lead))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", agent))).toEqual(["team.unentitled"]);
    // The team member list validator refuses the same on its own.
    expect(rules(validateTeamMembers(team, "team", { ...lead, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers(team, "team", { ...agent, levels: LEVELS }))).toEqual(["team.unentitled"]);
    // Without the session in hand, neither direction can be checked.
    expect(rules(validateSnapshot(snapshot(), manifest()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team }), manifest()))).toEqual([]);
  });

  it("refuses data the manifest never declared a capability for", () => {
    expect(rules(validateSnapshot(snapshot({ contacts: [{ id: "c-1", name: "Asha" }] }), manifest())))
      .toContain("snapshot.contacts.capability");
    expect(rules(validateSnapshot(snapshot({ calendar: [] }), manifest())))
      .toContain("snapshot.calendar.capability");
    // Controls: with the capability declared, the same data is fine.
    expect(validateSnapshot(snapshot({ contacts: [{ id: "c-1", name: "Asha" }] }), manifest({ idleCapabilities: { contacts: true } }))).toEqual([]);
    // Each contact has a unique id.
    const listed = (contacts: unknown) => rules(validateSnapshot(snapshot({ contacts }), manifest({ idleCapabilities: { contacts: true } })));
    expect(listed([{ id: "c-1", name: "Asha" }, { id: "c-2", name: "Tier 2" }])).toEqual([]);
    expect(listed([{ name: "Asha" }])).toEqual(["contact.id"]);
    expect(listed([{ id: "c-1", name: "Asha" }, { id: "c-1", name: "Tier 2" }])).toEqual(["contact.id.unique"]);
    expect(validateSnapshot(snapshot({ calendar: [] }), manifest({ idleCapabilities: { calendar: true } }))).toEqual([]);
  });
});

describe("validateEventEnvelope", () => {
  const check = (event: unknown, over: Record<string, unknown> = {}) =>
    rules(validateEventEnvelope(envelope(event, over), manifest()));

  it("requires the envelope to name its session", () => {
    expect(check({ type: "transport-status", status: "active" }, { sessionId: "" })).toContain("event.sessionId");
    expect(check({ type: "transport-status", status: "active" })).toEqual([]);
  });

  it("carries a diagnostic as two sentences and, where there is one, a task", () => {
    const diagnostic = { type: "diagnostic", expected: "a state read answers with the agent's tasks or with nothing", observed: "GetMyState answered null one second after a live call was answered" };
    expect(check(diagnostic)).toEqual([]);
    expect(check({ ...diagnostic, assignmentId: "alloc-77" })).toEqual([]);
    expect(check({ ...diagnostic, assignmentId: "" })).toEqual(["event.diagnostic.assignmentId"]);
    expect(check({ ...diagnostic, expected: "" })).toEqual(["event.diagnostic.expected"]);
    expect(check({ ...diagnostic, observed: undefined })).toEqual(["event.diagnostic.observed"]);
  });

  it("requires an error to name its recovery, and nothing else to carry one", () => {
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect", message: "session gone" })).toEqual([]);
    expect(check({ type: "transport-status", status: "error", recovery: "reauthenticate", message: "Your session ended. Sign in again." })).toEqual([]);
    // displaced: another client took the session.
    expect(check({ type: "transport-status", status: "error", recovery: "displaced", message: "Signed in from another agent computer" })).toEqual([]);
    expect(check({ type: "transport-status", status: "error", message: "session gone" })).toEqual(["event.transportStatus.recovery.required"]);
    expect(check({ type: "transport-status", status: "error", recovery: "retry", message: "session gone" })).toEqual(["event.transportStatus.recovery"]);
    // A status with nothing to revive carries no recovery.
    expect(check({ type: "transport-status", status: "connecting", recovery: "reconnect" })).toEqual(["event.transportStatus.recovery.unexpected"]);
    expect(check({ type: "transport-status", status: "active" })).toEqual([]);
  });

  it("requires an error to say why, and lets the other statuses go without", () => {
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect", message: "session gone" })).toEqual([]);
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect" })).toEqual(["event.transportStatus.message.required"]);
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect", message: "" })).toEqual(["event.transportStatus.message"]);
    expect(check({ type: "transport-status", status: "connecting" })).toEqual([]);
    expect(check({ type: "transport-status", status: "connecting", message: "" })).toEqual(["event.transportStatus.message"]);
  });

  it("carries the reader into a team-updated and into a reconnect snapshot", () => {
    const team = { members: [{ id: "A-2", availability: "ready" }, { id: "1042", availability: "ready" }] };
    const withReader = (event: unknown, self: string) =>
      rules(validateEventEnvelope(envelope(event), manifest(), "event", { self }));
    expect(withReader({ type: "team-updated", team }, "1042")).toEqual(["team.member.self"]);
    expect(withReader({ type: "team-updated", team }, "A-9")).toEqual([]);
    expect(withReader({ type: "snapshot", reason: "reconnected", snapshot: snapshot({ team }) }, "1042")).toEqual(["team.member.self"]);
    expect(withReader({ type: "snapshot", reason: "reconnected", snapshot: snapshot({ team }) }, "A-9")).toEqual([]);
  });

  it("holds a reconnect snapshot to the session as it holds the first one", () => {
    const team = { members: [{ id: "A-2", availability: "ready" }] };
    const reconnect = (snap: unknown, context: unknown) =>
      rules(validateEventEnvelope(envelope({ type: "snapshot", reason: "reconnected", snapshot: snap }), manifest(), "event", context as never));
    const on = { capabilities: { lead: EVERY_LEAD_CAPABILITY }, leadFeatures: true };
    expect(reconnect(snapshot({ team }), on)).toEqual([]);
    expect(reconnect(snapshot(), { capabilities: {} })).toEqual([]);
    expect(reconnect(snapshot(), on)).toEqual(["team.required"]);
    expect(reconnect(snapshot({ team }), { capabilities: {} })).toEqual(["team.unentitled"]);
  });

  it("refuses a team-updated to a session that does not lead", () => {
    const team = { members: [{ id: "A-2", availability: "ready" }] };
    const to = (capabilities: unknown) => rules(validateEventEnvelope(envelope({ type: "team-updated", team }), manifest(), "event", { capabilities } as never));
    expect(to({ lead: EVERY_LEAD_CAPABILITY })).toEqual([]);
    expect(to({})).toEqual(["event.team.capability", "team.unentitled"]);
    expect(check({ type: "team-updated", team })).toEqual([]);
  });

  it("validates each event type", () => {
    expect(check({ type: "snapshot", reason: "reconnected", snapshot: snapshot() })).toEqual([]);
    expect(check({ type: "snapshot", reason: "because", snapshot: snapshot() })).toContain("event.snapshot.reason");
    expect(check({ type: "break-state", break: { status: "on-break", type: "break", canRequestBreak: false } })).toEqual([]);
    expect(check({ type: "task-offered", task: task({ phase: "pending", acceptance: "consent" }) })).toEqual([]);
    expect(check({ type: "task-offered", task: task({ phase: "pending", acceptance: "whenever" }) })).toContain("task.acceptance");
    expect(check({ type: "task-audio-ended", assignmentId: "alloc-42" })).toEqual([]);
    expect(check({ type: "task-audio-ended", assignmentId: "" })).toContain("event.taskAudioEnded.assignmentId");
    expect(check({ type: "task-audio-started", assignmentId: "alloc-42" })).toEqual([]);
    expect(check({ type: "task-audio-started", assignmentId: "" })).toContain("event.taskAudioStarted.assignmentId");
    expect(check({ type: "announcement", text: "Hello", announcedAt: "2026-08-21T09:00:00Z" })).toEqual([]);
    expect(check({ type: "announcement", text: "", announcedAt: "2026-08-21T09:00:00Z" })).toContain("event.announcement.text");
    expect(check({ type: "team-updated", team: { members: [] } })).toEqual([]);
    // One member at a time: updated, removed, and the policies.
    expect(check({ type: "team-member-updated", member: { id: "A-2", availability: "on-task" } })).toEqual([]);
    expect(check({ type: "team-member-updated", member: { id: "", availability: "on-task" } })).toEqual(["team.member.id"]);
    expect(check({ type: "team-member-updated", member: "A-2" })).toEqual(["team.member.shape"]);
    expect(check({ type: "team-member-removed", memberId: "A-2" })).toEqual([]);
    expect(check({ type: "team-member-removed", memberId: "" })).toEqual(["event.teamMemberRemoved.memberId"]);
    expect(check({ type: "team-policies-updated", policies: { hold: { setting: "off", setBy: "team" } } })).toEqual([]);
    expect(check({ type: "team-policies-updated", policies: { hold: { setting: "sometimes", setBy: "team" } } })).toEqual(["team.policy.setting"]);
    expect(rules(validateEventEnvelope(envelope({ type: "contacts-updated", contacts: [{ id: "c-1", name: "Asha" }] }), manifest({ idleCapabilities: { contacts: true } })))).toEqual([]);
    expect(check({ type: "contacts-updated", contacts: "Asha" })).toContain("event.contacts.shape");
    expect(check({ type: "smoke-signal" })).toContain("event.type");
  });

  it("validates every task outcome", () => {
    const ended = (outcome: unknown) => check({ type: "task-ended", assignmentId: "alloc-42", outcome });
    expect(ended({ type: "completed", by: "agent" })).toEqual([]);
    expect(ended({ type: "completed", by: "somebody" })).toContain("event.taskEnded.outcome.completed");
    expect(ended({ type: "cancelled", by: "provider" })).toEqual([]);
    expect(ended({ type: "cancelled" })).toEqual(["event.taskEnded.outcome.cancelled.by"]);
    // Only the phases in which somebody is still being waited on can expire.
    expect(ended({ type: "expired", phase: "pending" })).toEqual([]);
    expect(ended({ type: "expired", phase: "confirmed" })).toEqual([]);
    expect(ended({ type: "expired", phase: "in-progress" })).toContain("event.taskEnded.outcome.expired");
    // Nothing expires a preview.
    expect(ended({ type: "expired", phase: "preview" })).toEqual(["event.taskEnded.outcome.expired"]);
    expect(ended({ type: "cancelled", by: "provider", reason: "Campaign closed" })).toEqual([]);
    expect(ended({ type: "failed", failure: { code: "x", message: "y", retryable: false } })).toEqual([]);
    expect(ended({ type: "failed" })).toContain("event.taskEnded.outcome.failed");
    expect(ended({ type: "vanished" })).toContain("event.taskEnded.outcome.type");
  });

  it("validates a provider summary", () => {
    const summary = (value: unknown) => check({ type: "queue-summary", summary: value });
    const base = { title: { en: "Queue", hi: "कतार" }, waitingCount: 3, updatedAt: "2026-08-21T09:00:00Z" };
    expect(summary(base)).toEqual([]);
    expect(summary({ ...base, waitingCount: -1 })).toContain("event.summary.waitingCount");
    // Every word is one text per language, as the customer's labels are.
    expect(summary({ ...base, title: "Queue" })).toEqual(["event.summary.title"]);
    expect(summary({ ...base, title: { en: "" } })).toEqual(["event.summary.title.text"]);
    expect(summary({ ...base, title: { "en_US": "Queue" } })).toEqual(["event.summary.title.language"]);
    expect(summary({ ...base, subtitle: { en: "Main line" } })).toEqual([]);
    expect(summary({ ...base, subtitle: "Main line" })).toEqual(["event.summary.subtitle"]);
    expect(summary({ ...base, metrics: [{ id: "longest", label: { en: "Longest wait" }, value: "3:12" }] })).toEqual([]);
    expect(summary({ ...base, metrics: [{ id: "longest", label: "Longest wait", value: "3:12" }] })).toEqual(["event.summary.metric.label"]);
    expect(summary({ ...base, metrics: [{ id: "a", label: { en: "A" }, value: 7 }] })).toEqual(["event.summary.metric.value"]);
  });
});

describe("validateCapacity", () => {
  it("is a whole number of zero or more, zero being host-stopped", () => {
    expect(rules(validateCapacity({ count: 1 }))).toEqual([]);
    expect(rules(validateCapacity({ count: 0 }))).toEqual([]);
    expect(rules(validateCapacity({ count: 3 }))).toEqual([]);
    expect(rules(validateCapacity({ count: -1 }))).toEqual(["capacity.count"]);
    expect(rules(validateCapacity({ count: 1.5 }))).toEqual(["capacity.count"]);
    expect(rules(validateCapacity({ count: "1" }))).toEqual(["capacity.count"]);
    expect(rules(validateCapacity(1))).toEqual(["capacity.shape"]);
  });
});

describe("validateSessionStore", () => {
  it("is an object with get, set and delete, and nothing else is a store", () => {
    const store = { get: async () => undefined, set: async () => undefined, delete: async () => undefined };
    expect(rules(validateSessionStore(store))).toEqual([]);
    expect(rules(validateSessionStore({ ...store, delete: undefined }))).toEqual(["store.delete"]);
    expect(rules(validateSessionStore({ get: store.get }))).toEqual(["store.set", "store.delete"]);
    expect(rules(validateSessionStore(undefined))).toEqual(["store.shape"]);
    expect(rules(validateSessionStore("localStorage"))).toEqual(["store.shape"]);
  });
});

describe("validateHostMute", () => {
  it("is stated where the host holds a microphone, in one of two words, and nowhere else", () => {
    expect(rules(validateHostMute("stream", true))).toEqual([]);
    expect(rules(validateHostMute("station", true))).toEqual([]);
    expect(rules(validateHostMute(undefined, false))).toEqual([]);
    // Neither the value nor its absence is inferred from what the host is.
    expect(rules(validateHostMute(undefined, true))).toEqual(["host.mute.required"]);
    expect(rules(validateHostMute("stream", false))).toEqual(["host.mute.unexpected"]);
    expect(rules(validateHostMute("soft", true))).toEqual(["host.mute"]);
  });
});

describe("validateHistoryReport", () => {
  it("takes a leg the host performed as it begins, runs, and ends", () => {
    const report = (over: Record<string, unknown> = {}) => rules(validateHistoryReport({ assignmentId: "alloc-42", step: "muted", at: "2026-08-21T09:00:00Z", mutedBy: "host", ...over }));
    expect(report()).toEqual([]);
    // Only a muted leg names mutedBy.
    expect(report({ mutedBy: "station" })).toEqual([]);
    expect(report({ mutedBy: undefined })).toEqual(["historyReport.mutedBy"]);
    expect(report({ mutedBy: "headset" })).toEqual(["historyReport.mutedBy"]);
    expect(report({ step: "held", mutedBy: undefined })).toEqual([]);
    expect(report({ step: "held" })).toEqual(["historyReport.mutedBy.unexpected"]);
    // The host's Mute cannot begin on a paused task.
    const on = (phase: string, over: Record<string, unknown> = {}) => rules(validateHistoryReport({ assignmentId: "alloc-42", step: "muted", at: "2026-08-21T09:00:00Z", mutedBy: "host", ...over }, "historyReport", undefined, { phase }));
    expect(on("paused")).toEqual(["historyReport.muted.held"]);
    expect(on("in-progress")).toEqual([]);
    // A station mute on hold stands, as do reports of a leg begun before the hold.
    expect(on("paused", { mutedBy: "station" })).toEqual([]);
    expect(on("paused", { seconds: 15 })).toEqual([]);
    expect(on("paused", { seconds: 42, ended: true })).toEqual([]);
    expect(on("paused", { step: "held", mutedBy: undefined })).toEqual([]);
    expect(report({ seconds: 15 })).toEqual([]);
    expect(report({ seconds: 42, ended: true })).toEqual([]);
    // The end is stated, never inferred, and it carries the final duration.
    expect(report({ ended: true })).toEqual(["historyReport.ended.seconds"]);
    expect(report({ ended: false })).toEqual(["historyReport.ended"]);
    expect(report({ seconds: 0 })).toEqual(["historyReport.seconds"]);
    expect(report({ assignmentId: "" })).toEqual(["historyReport.assignmentId"]);
    expect(report({ step: "whispered" })).toEqual(["historyReport.step"]);
    expect(report({ at: "now" })).toEqual(["historyReport.at"]);
    expect(rules(validateHistoryReport("muted"))).toEqual(["historyReport.shape"]);
    // A running report reaches only a manifest that declares it.
    const running = { assignmentId: "alloc-42", step: "muted", at: "2026-08-21T09:00:00Z", mutedBy: "host", seconds: 15 };
    expect(rules(validateHistoryReport(running, "report", manifest({ runningStepReports: true })))).toEqual([]);
    expect(rules(validateHistoryReport(running, "report", manifest()))).toEqual(["historyReport.running.unexpected"]);
    expect(rules(validateHistoryReport({ ...running, seconds: 42, ended: true }, "report", manifest()))).toEqual([]);
    expect(rules(validateHistoryReport({ assignmentId: "alloc-42", step: "muted", at: "2026-08-21T09:00:00Z", mutedBy: "host" }, "report", manifest()))).toEqual([]);
    expect(rules(validateManifest(manifest({ runningStepReports: true })))).toEqual([]);
    expect(rules(validateManifest(manifest({ runningStepReports: false })))).toEqual(["manifest.runningStepReports"]);
    // Every provider states settleMs as a positive whole number.
    expect(rules(validateManifest(manifest({ settleMs: 5000 })))).toEqual([]);
    expect(rules(validateManifest(manifest({ settleMs: 0 })))).toEqual(["manifest.settleMs"]);
    expect(rules(validateManifest(manifest({ settleMs: 1.5 })))).toEqual(["manifest.settleMs"]);
    expect(rules(validateManifest({ ...manifest(), settleMs: undefined }))).toEqual(["manifest.settleMs"]);
    expect(rules(validateResult({ status: "recorded", at: "2026-09-11T00:00:00Z" }, "recordStep"))).toEqual([]);
    expect(rules(validateResult({ status: "recorded" }, "recordStep"))).toEqual(["result.recordStep.at"]);
    expect(rules(validateResult({ status: "applied" }, "recordStep"))).toEqual(["result.status"]);
  });
});

describe("validateHostGuarantees", () => {
  it("names only the guarantees the contract lists, each by presence and never false", () => {
    expect(rules(validateHostGuarantees({}))).toEqual([]);
    expect(rules(validateHostGuarantees({ browserUrlVisibility: true }))).toEqual([]);
    expect(rules(validateHostGuarantees({ browserUrlVisibility: true, personConsent: true }))).toEqual([]);
    // A withheld promise is an absent key, never false.
    expect(rules(validateHostGuarantees({ personConsent: false }))).toEqual(["host.guarantee.value"]);
    expect(rules(validateHostGuarantees({ hidesUrls: true }))).toEqual(["host.guarantee.unknown"]);
    expect(rules(validateHostGuarantees("yes"))).toEqual(["host.guarantees.shape"]);
  });

  it("holds the mute promise to the session's phone: required of a softphone host, refused of any other", () => {
    expect(rules(validateHostGuarantees({ muteUnavailableOnHold: true }, "host.guarantees", "softphone"))).toEqual([]);
    expect(rules(validateHostGuarantees({}, "host.guarantees", "softphone"))).toEqual(["host.guarantee.muteUnavailableOnHold.required"]);
    expect(rules(validateHostGuarantees({ muteUnavailableOnHold: true }, "host.guarantees", "hardphone"))).toEqual(["host.guarantee.muteUnavailableOnHold.unexpected"]);
    expect(rules(validateHostGuarantees({}, "host.guarantees", "hardphone"))).toEqual([]);
    // Without the phone, the promise is only held to its shape, as any other guarantee.
    expect(rules(validateHostGuarantees({ muteUnavailableOnHold: true }))).toEqual([]);
    expect(rules(validateHostGuarantees({ muteUnavailableOnHold: false }, "host.guarantees", "softphone"))).toEqual(["host.guarantee.muteUnavailableOnHold.required", "host.guarantee.value"]);
  });
});

describe("validateHostReport", () => {
  const microphone = { id: "mic" };
  const failure = { code: "host.permission-denied", message: "Microphone access was refused", retryable: true };
  const ready = { status: "available", localAudio: microphone, flowing: true };
  const denied = { status: "unavailable", reason: "denied", failure };
  const audio = (input: unknown, output: unknown = { status: "available" }) => rules(validateHostReport({ online: true, audio: { input, output } }));

  it("accepts a report with and without audio, and holds each part to its shape", () => {
    expect(rules(validateHostReport({ online: true }))).toEqual([]);
    expect(rules(validateHostReport({ online: false }))).toEqual([]);
    expect(rules(validateHostReport({}))).toEqual(["host.online"]);
    expect(rules(validateHostReport("online"))).toEqual(["host.shape"]);
    expect(rules(validateHostReport({ online: true, audio: "ready" }))).toEqual(["host.audio.shape"]);
    expect(audio(ready)).toEqual([]);
    expect(audio({ ...ready, flowing: false, mutedBy: "station" })).toEqual([]);
    expect(audio({ ...ready, flowing: false, mutedBy: "host" })).toEqual([]);
    expect(audio(denied)).toEqual([]);
    // A speaker says whether it is flowing; silenced, it says by whom.
    expect(audio(ready, { status: "available", flowing: true })).toEqual([]);
    expect(audio(ready, { status: "available", flowing: false, mutedBy: "station" })).toEqual([]);
    expect(audio(ready, { status: "unavailable", reason: "no-device", failure })).toEqual([]);
    for (const reason of ["no-device", "denied", "not-asked", "in-use", "lost"]) expect(audio({ ...denied, reason })).toEqual([]);
  });

  it("refuses an input or output that carries the wrong things", () => {
    expect(audio({ status: "available", flowing: true })).toEqual(["host.audio.input.localAudio"]);
    expect(audio({ status: "available", localAudio: microphone })).toEqual(["host.audio.input.flowing"]);
    expect(audio({ ...ready, failure })).toEqual(["host.audio.input.failure.unexpected"]);
    expect(audio({ ...ready, reason: "lost" })).toEqual(["host.audio.input.reason.unexpected"]);
    expect(audio({ ...denied, flowing: true })).toEqual(["host.audio.input.flowing.unexpected"]);
    expect(audio(ready, { status: "available", reason: "no-device" })).toEqual(["host.audio.output.reason.unexpected"]);
    expect(audio({ status: "unavailable", failure })).toEqual(["host.audio.input.reason"]);
    expect(audio({ status: "unavailable", reason: "broken", failure })).toEqual(["host.audio.input.reason"]);
    expect(audio({ status: "unavailable", reason: "lost" })).toEqual(["host.audio.input.failure.required"]);
    expect(audio({ ...denied, failure: { code: "x" } })).toEqual(["failure.message", "failure.retryable"]);
    expect(audio({ ...denied, localAudio: microphone })).toEqual(["host.audio.input.localAudio.unexpected"]);
    expect(audio({ status: "muted" })).toEqual(["host.audio.input.status"]);
    // A silenced device names who silenced it; a flowing one names nobody.
    expect(audio({ ...ready, flowing: false })).toEqual(["host.audio.input.mutedBy"]);
    expect(audio({ ...ready, flowing: false, mutedBy: "headset" })).toEqual(["host.audio.input.mutedBy"]);
    expect(audio({ ...ready, mutedBy: "host" })).toEqual(["host.audio.input.mutedBy.unexpected"]);
    expect(audio({ ...denied, mutedBy: "station" })).toEqual(["host.audio.input.mutedBy.unexpected"]);
    expect(audio(ready, { status: "available", flowing: false })).toEqual(["host.audio.output.mutedBy"]);
    expect(audio(ready, { status: "available", mutedBy: "station" })).toEqual(["host.audio.output.mutedBy.unexpected"]);
    expect(audio(ready, { status: "available", flowing: "yes" })).toEqual(["host.audio.output.flowing"]);
    expect(audio(ready, { status: "unavailable", reason: "lost", failure, flowing: false, mutedBy: "station" }))
      .toEqual(["host.audio.output.flowing.unexpected", "host.audio.output.mutedBy.unexpected"]);
    expect(audio(undefined)).toEqual(["host.audio.input.shape"]);
    expect(audio(ready, { status: "available", failure })).toEqual(["host.audio.output.failure.unexpected"]);
    expect(audio(ready, { status: "unavailable", reason: "no-device" })).toEqual(["host.audio.output.failure.required"]);
    expect(audio(ready, { status: "unavailable", failure })).toEqual(["host.audio.output.reason"]);
    expect(audio(ready, { status: "unavailable", reason: "denied", failure })).toEqual(["host.audio.output.reason"]);
    expect(audio(ready, { status: "silent" })).toEqual(["host.audio.output.status"]);
    expect(rules(validateHostReport({ online: true, audio: { input: ready } }))).toEqual(["host.audio.output.shape"]);
  });
});

describe("validateResult", () => {
  const failure = { code: "provider.busy", message: "Try later", retryable: true, retryAfterMs: 500 };

  it("validates a preference or policy result like any other", () => {
    expect(rules(validateResult({ status: "applied" }, "setPreference"))).toEqual([]);
    expect(rules(validateResult({ status: "applied" }, "executeTeam"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure: { code: "omni.capability-not-enabled", message: "Not yours to set", retryable: false } }, "setPreference"))).toEqual([]);
    expect(rules(validateResult({ status: "set" }, "executeTeam"))).toEqual(["result.status"]);
  });

  it("accepts each method's own answers and refuses a status it does not give", () => {
    const pairs = [
      ["execute", "applied"], ["setCapacity", "applied"], ["requestBreak", "requested"],
      ["commitBreak", "committed"], ["cancelBreak", "cancelled"], ["endBreak", "ended"],
      ["executeTeam", "applied"], ["scheduleCall", "applied"],
    ] as const;
    for (const [method, status] of pairs) {
      expect(rules(validateResult({ status }, method))).toEqual([]);
      // setCapacity has no failure status.
      expect(rules(validateResult({ status: "failed", failure }, method))).toEqual(method === "setCapacity" ? ["result.status"] : []);
    }
    expect(rules(validateResult({ status: "applied" }, "dial"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "dialling", dialId: "dial-1" }, "scheduleCall"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "ok" }, "execute"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "opened", audio: { remoteAudio: {}, setMuted: () => undefined, close: () => undefined } }, "openAudio"))).toEqual([]);
    expect(rules(validateResult({ status: "unavailable", failure }, "openAudio"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure }, "openAudio"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "opened" }, "openAudio"))).toEqual(["result.audio"]);
    expect(rules(validateResult("applied", "execute"))).toEqual(["result.shape"]);
  });

  it("holds a failure to its shape, and a success to carrying none", () => {
    expect(rules(validateResult({ status: "failed" }, "execute"))).toEqual(["result.failure.required"]);
    expect(rules(validateResult({ status: "failed", failure: "busy" }, "execute"))).toEqual(["failure.shape"]);
    expect(rules(validateResult({ status: "failed", failure: { message: "x", retryable: false } }, "execute"))).toEqual(["failure.code"]);
    expect(rules(validateResult({ status: "failed", failure: { code: "x", retryable: false } }, "execute"))).toEqual(["failure.message"]);
    expect(rules(validateResult({ status: "failed", failure: { code: "x", message: "x" } }, "execute"))).toEqual(["failure.retryable"]);
    expect(rules(validateResult({ status: "failed", failure: { ...failure, retryAfterMs: -1 } }, "execute"))).toEqual(["failure.retryAfterMs"]);
    expect(rules(validateResult({ status: "applied", failure }, "execute"))).toEqual(["result.failure.unexpected"]);
  });

  it("requires the audio and controls promised by an opened audio session", () => {
    const session = { remoteAudio: {}, setMuted: () => undefined, close: () => undefined };
    expect(validateResult({ status: "opened", audio: session }, "openAudio")).toEqual([]);
    for (const key of ["remoteAudio", "setMuted", "close"] as const) {
      for (const value of [undefined, null, false, "invalid", []]) {
        expect(rules(validateResult({ status: "opened", audio: { ...session, [key]: value } }, "openAudio"))).toEqual([`result.audio.${key}`]);
      }
    }
    expect(rules(validateResult({ status: "opened", audio: {} }, "openAudio"))).toEqual([
      "result.audio.remoteAudio", "result.audio.setMuted", "result.audio.close",
    ]);
    expect(rules(validateResult({ status: "unavailable", failure, audio: session }, "openAudio"))).toEqual(["result.audio.unexpected"]);
  });

  it("lets a provider name its own codes and holds the omni namespace to the contract", () => {
    expect(rules(validateResult({ status: "failed", failure: { ...failure, code: "omni.unavailable" } }, "execute"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure: { ...failure, code: "acme.circuit-open" } }, "execute"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure: { ...failure, code: "omni.retry-later" } }, "execute"))).toEqual(["failure.code.unknown"]);
    // The same failure shape on a task's failed outcome.
    const ended = (failure: unknown) => rules(validateEventEnvelope(envelope({ type: "task-ended", assignmentId: "alloc-42", outcome: { type: "failed", failure } }), manifest()));
    expect(ended(failure)).toEqual([]);
    expect(ended({ ...failure, code: "omni.retry-later" })).toEqual(["failure.code.unknown"]);
  });
});

describe("the other direction, everywhere", () => {
  const voice = { channel: "voice" };
  const declaring = () => manifest({ idleCapabilities: { contacts: true, calendar: true } });

  it("refuses a duplicate authentication method", () => {
    expect(rules(validateManifest(manifest({ authenticationMethods: ["credentials", "browser-sso"] })))).toEqual([]);
    expect(rules(validateManifest(manifest({ authenticationMethods: ["credentials", "credentials"] })))).toEqual(["manifest.authenticationMethod.unique"]);
  });

  it("says whom the agent may add to the call, in the dialpad's own words", () => {
    const addToCall = (over: unknown) => rules(validateTask(task({ capabilities: { addToCall: over } }), { ...voice, levels: LEVELS }));
    expect(addToCall({ destinations: "contacts-only" })).toEqual([]);
    expect(addToCall({ destinations: "any-number" })).toEqual([]);
    expect(addToCall({ destinations: "anyone" })).toEqual(["task.addToCall.destinations"]);
    expect(addToCall({})).toEqual(["task.addToCall.destinations"]);
    expect(addToCall(true)).toEqual(["task.addToCall.shape"]);
    const newCall = (over: unknown) => rules(validateTask(task({ capabilities: { newCall: over } }), { ...voice, levels: LEVELS }));
    expect(newCall({ destinations: "contacts-only" })).toEqual([]);
    expect(newCall({ destinations: "any-number" })).toEqual([]);
    expect(newCall({ destinations: "anyone" })).toEqual(["task.newCall.destinations"]);
    expect(newCall(true)).toEqual(["task.newCall.shape"]);
    expect(newCall({ lockedBy: "team" })).toEqual([]);
    // A task may narrow the contacts it offers, by id.
    expect(addToCall({ destinations: "contacts-only", contactIds: ["c-17", "c-31"] })).toEqual([]);
    expect(addToCall({ destinations: "contacts-only", contactIds: [] })).toEqual(["task.addToCall.contactIds"]);
    expect(addToCall({ destinations: "contacts-only", contactIds: ["c-17", ""] })).toEqual(["task.addToCall.contactIds"]);
    expect(addToCall({ destinations: "contacts-only", contactIds: ["c-17", "c-17"] })).toEqual(["task.addToCall.contactIds.unique"]);
  });

  it("gives a required outcome policy a code to collect", () => {
    const policy = (over: Record<string, unknown>) => rules(validateTask(task({ capabilities: { outcomes: over } }), { ...voice, levels: LEVELS }));
    expect(policy({ required: true, codes: [{ id: "resolved", label: "Resolved" }] })).toEqual([]);
    expect(policy({ required: false })).toEqual([]);
    expect(policy({ required: true })).toEqual(["task.outcomes.required.codes"]);
    expect(policy({ required: true, codes: [] })).toEqual(["task.outcomes.required.codes"]);
  });

  it("gives a required outcome to the agent to complete, and a wrap to collect it in", () => {
    const codes = [{ id: "resolved", label: "Resolved" }];
    const under = (over: Record<string, unknown>) => rules(validateTask(task({ capabilities: { outcomes: { required: true, codes } }, ...over }), { ...voice, levels: LEVELS }));
    // A required code binds the agent's complete under either mode.
    expect(under({ completionMode: "agent-command" })).toEqual([]);
    expect(under({ completionMode: "provider-automatic", wrapAllowance: 30 })).toEqual([]);
    // Optional outcomes may ride on a provider-automatic task.
    expect(rules(validateTask(task({ capabilities: { outcomes: { codes } }, completionMode: "provider-automatic", wrapAllowance: 30 }), { ...voice, levels: LEVELS }))).toEqual([]);
    // provider-automatic with no wrap publishes no outcomes; agent-command may.
    expect(under({ completionMode: "agent-command", wrapAllowance: 0 })).toEqual([]);
    expect(rules(validateTask(task({ capabilities: { outcomes: true }, completionMode: "provider-automatic", wrapAllowance: 0 }), { ...voice, levels: LEVELS }))).toEqual(["task.outcomes.wrapAllowance"]);
    expect(rules(validateTask(task({ capabilities: { hold: true }, completionMode: "provider-automatic", wrapAllowance: 0 }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ capabilities: { outcomes: true }, completionMode: "provider-automatic", wrapAllowance: 30 }), { ...voice, levels: LEVELS }))).toEqual([]);
  });

  it("keeps browser names and attribute keys unique within a task", () => {
    const crm = { id: "crm", name: "CRM", purpose: "Account", url: "https://crm.example.com", sharedProfile: false };
    expect(rules(validateTask(task({ browsers: [crm, { ...crm, id: "kb", name: "Knowledge" }] }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ browsers: [crm, { ...crm, id: "kb" }] }), { ...voice, levels: LEVELS }))).toEqual(["task.browser.name.unique"]);
    const order = { type: "text", key: "order", value: "42" };
    expect(rules(validateTask(task({ attributes: [order, { ...order, key: "region" }] }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ attributes: [order, order] }), { ...voice, levels: LEVELS }))).toEqual(["task.attribute.unique"]);
  });

  it("names nobody on an arrived, self-service or queued step", () => {
    // One entry on a call in wrap, so no answer is owed.
    const step = (entry: Record<string, unknown>) => rules(validateTask(task({ phase: "completing", history: { steps: [{ at: "2026-08-21T09:00:00Z", ...entry }] } }), { ...voice, levels: LEVELS }));
    expect(step({ step: "answered", by: "A-1" })).toEqual([]);
    expect(step({ step: "queued" })).toEqual([]);
    expect(step({ step: "queued", by: "A-1" })).toEqual(["task.history.by.unexpected"]);
    expect(step({ step: "arrived", seconds: 20 })).toEqual([]);
    expect(step({ step: "arrived", by: "A-1" })).toEqual(["task.history.by.unexpected"]);
    expect(step({ step: "self-service", seconds: 45 })).toEqual([]);
    expect(step({ step: "self-service", by: "A-1" })).toEqual(["task.history.by.unexpected"]);
    // A queue callback is the caller's own choice; a reconnect is the agent's dial.
    expect(step({ step: "callback-requested" })).toEqual([]);
    expect(step({ step: "callback-requested", by: "A-1" })).toEqual(["task.history.by.unexpected"]);
    expect(step({ step: "connected-back", by: "A-1", dialId: "dial-7", contactId: "c-17", outcome: "answered" })).toEqual([]);
  });

  it("says which way a call went, set by the provider, and holds the calls placed to the party to outbound", () => {
    const check = (over: Record<string, unknown>, channel = "voice") => rules(validateTask(task({ ...over, ...(channel === "voice" ? {} : { channel, capabilities: {} }) }), { ...voice, channel, levels: LEVELS }));
    expect(check({ direction: "inbound" })).toEqual([]);
    // A call the platform dialled out, a dialler's, is outbound under way like any other.
    expect(check({ direction: "outbound" })).toEqual([]);
    expect(check({ direction: undefined })).toEqual(["task.direction"]);
    expect(check({ direction: "sideways" })).toEqual(["task.direction"]);
    // A chat or an email is not a call.
    expect(check({ direction: undefined }, "chat")).toEqual([]);
    expect(check({ direction: "inbound" }, "chat")).toEqual(["task.direction.channel"]);
    expect(check({ direction: "outbound" }, "email")).toEqual(["task.direction.channel"]);
    // A preview, and a dialpad call still ringing, went out.
    expect(check({ phase: "preview", direction: "inbound" })).toEqual(["task.direction.outbound"]);
    const dialled = { phase: "pending", acceptance: "automatic", onCall: [{ role: "party", stage: "ringing", dialId: "dial-7f2", since: "2026-08-21T09:00:00Z" }] };
    expect(check({ ...dialled, direction: "outbound" })).toEqual([]);
    expect(check({ ...dialled, direction: "inbound", party: { number: "+919876543210" } })).toEqual(["task.direction.outbound"]);
    // An offer the queue routed may be either, as the provider says.
    expect(check({ phase: "pending", acceptance: "consent", direction: "inbound" })).toEqual([]);
    expect(check({ phase: "pending", acceptance: "consent", direction: "outbound" })).toEqual([]);
    // A caller waiting on an offer is no dial of the agent's.
    expect(check({ phase: "pending", acceptance: "consent", direction: "inbound", onCall: [{ role: "party", since: "2026-08-21T09:00:00Z" }] })).toEqual([]);
    // Any other call's number is the provider's to show, lock or leave out: a scheduled call another agent takes among them.
    expect(check({ direction: "outbound", party: undefined })).toEqual([]);
    expect(check({ direction: "outbound", party: { name: "Maya Rao" } })).toEqual([]);
    expect(check({ direction: "outbound", party: { number: { lockedBy: "team" } } })).toEqual([]);
    // A dialpad call always carries its party's number: typed, it is shown; picked from a past call or a contact, it may be locked.
    expect(check({ ...dialled, direction: "outbound", party: { name: "Maya Rao", number: "+919876543210" } })).toEqual([]);
    expect(check({ ...dialled, direction: "outbound", party: { number: { lockedBy: "team", lastDigits: "3210" } } })).toEqual([]);
    expect(check({ ...dialled, direction: "outbound", party: { name: "Maya Rao" } })).toEqual(["task.party.dialpad"]);
    expect(check({ ...dialled, direction: "outbound", party: undefined })).toEqual(["task.party.dialpad"]);
    // A preview's number came from the queue, and may be locked.
    expect(check({ phase: "preview", direction: "outbound", party: { number: { lockedBy: "team" } } })).toEqual([]);
    // A caller who withheld their number is an inbound call's party, or no party at all.
    expect(check({ direction: "inbound", party: undefined })).toEqual([]);
    expect(check({ direction: "inbound", party: { name: "Maya Rao" } })).toEqual([]);
    // A call that went out never arrived: no Incoming call in its record.
    const arrived = { step: "arrived", at: "2026-08-21T08:58:40Z" };
    const answered = { step: "answered", at: "2026-08-21T08:59:41Z", by: "a-17" };
    expect(check({ direction: "inbound", history: { steps: [arrived, answered] } })).toEqual([]);
    expect(check({ direction: "outbound", history: { steps: [arrived, answered] } })).toEqual(["task.history.arrived.outbound"]);
  });

  it("starts the record where the call arrived, once", () => {
    const history = (steps: unknown[]) => rules(validateTask(task({ history: { steps } }), { ...voice, levels: LEVELS }));
    const arrived = { step: "arrived", at: "2026-08-21T08:58:40Z", seconds: 20 };
    const queued = { step: "queued", at: "2026-08-21T08:59:00Z", seconds: 41 };
    const answered = { step: "answered", at: "2026-08-21T08:59:41Z", by: "a-17" };
    expect(history([arrived, queued, answered])).toEqual([]);
    // A provider that did not see the arrival omits it.
    expect(history([queued, answered])).toEqual([]);
    // Anywhere but first is out of turn.
    expect(history([queued, { ...arrived, at: "2026-08-21T08:59:10Z" }, answered])).toEqual(["task.history.arrived.first"]);
    expect(history([arrived, { ...arrived, at: "2026-08-21T08:58:50Z" }, queued, answered])).toEqual(["task.history.arrived.first"]);
  });

  it("records time with the IVR or a bot as self-service, once per visit, on any channel", () => {
    const menu = { step: "self-service", at: "2026-08-21T08:58:42Z", seconds: 18 };
    const steps = [
      { step: "arrived", at: "2026-08-21T08:58:40Z", seconds: 2 }, menu,
      { step: "queued", at: "2026-08-21T08:59:00Z", seconds: 41 },
      { step: "answered", at: "2026-08-21T08:59:41Z", seconds: 60, by: "a-17" },
      { step: "transferred", at: "2026-08-21T09:00:41Z", by: "a-17", contactId: "billing-menu" },
      // Sent back to a menu after the transfer: a second visit, a second entry.
      { ...menu, at: "2026-08-21T09:00:45Z", seconds: 12 },
    ];
    expect(rules(validateTask(task({ history: { steps } }), { ...voice, levels: LEVELS }))).toEqual([]);
    // A chat customer with a bot before a person is the same step.
    const chat = { channel: "chat" };
    expect(rules(validateTask(task({ taskType: "Chat", history: { steps: [menu] } }), { ...chat, levels: LEVELS })).filter(rule => rule.startsWith("task.history"))).toEqual([]);
    expect(rules(validateTask(task({ history: { steps: [{ ...menu, by: "a-17" }, { step: "answered", at: "2026-08-21T08:59:41Z", by: "a-17" }] } }), { ...voice, levels: LEVELS }))).toEqual(["task.history.by.unexpected"]);
  });

  it("declares the capability that shows a task's browsers", () => {
    const crm = { id: "crm", name: "CRM", purpose: "Account", url: "https://crm.example.com", sharedProfile: false };
    expect(rules(validateTask(task({ capabilities: { browsers: true }, browsers: [crm] }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ capabilities: {}, browsers: [] }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ capabilities: {}, browsers: [crm] }), { ...voice, levels: LEVELS }))).toEqual(["task.browsers.capability"]);
    // The capability needs at least one browser.
    expect(rules(validateTask(task({ capabilities: { browsers: true }, browsers: [] }), { ...voice, levels: LEVELS }))).toEqual(["task.browsers.required"]);
  });

  it("holds the break state's parts to its approval", () => {
    const check = (over: Record<string, unknown>) =>
      rules(validateSnapshot(snapshot({ break: { status: "not-requested", canRequestBreak: true, ...over } }), manifest()));
    expect(check({ canRequestBreak: false, requestUnavailableReason: "Busy hours" })).toEqual([]);
    expect(check({ canRequestBreak: true, requestUnavailableReason: "Busy hours" })).toEqual(["break.requestUnavailableReason.canRequestBreak"]);
    expect(check({ status: "on-break", type: "ban", ban: { by: "M-1" } })).toEqual([]);
    expect(check({ status: "not-requested", type: "ban", ban: { by: "M-1" } })).toEqual(["break.type.status"]);
    const reasons = [{ id: "lunch", label: "Lunch" }];
    expect(check({ status: "on-break", type: "break", reasons, activeReasonId: "lunch" })).toEqual([]);
    expect(check({ status: "on-break", type: "break", activeReasonId: "lunch" })).toEqual([]);
    expect(check({ status: "on-break", type: "break", reasons, activeReasonId: "tea" })).toEqual(["break.activeReasonId.known"]);
    // No reasons means the field is absent; an empty list is refused.
    expect(check({ reasons })).toEqual([]);
    expect(check({})).toEqual([]);
    expect(check({ reasons: [] })).toEqual(["break.reasons.empty"]);
  });

  it("stops new work beside a ban as beside any break in effect, and shows it on the member", () => {
    const at = "2026-08-21T09:00:00Z";
    const ban = { by: "M-1", reason: "Compliance review", endsInSeconds: 3600 };
    const banned = { status: "on-break", type: "ban", canRequestBreak: false, ban };
    const working = task({ phase: "in-progress", audio: "started", capabilities: {} });
    expect(rules(validateSnapshot(snapshot({ break: banned }), manifest()))).toEqual([]);
    // A task in hand runs first: the ban starts after it.
    expect(rules(validateSnapshot(snapshot({ break: { ...banned, status: "starting-after-task" }, tasks: [working], providerTime: CLOCK }), timed()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ break: banned, tasks: [working], providerTime: CLOCK }), timed()))).toContain("break.on-break.tasks");
    expect(rules(validateSnapshot(snapshot({ break: { ...banned, status: "starting-after-task" }, tasks: [working], nextCall: { since: at }, providerTime: CLOCK }), timed()))).toContain("snapshot.nextCall.break");
    // On the member, a ban stands only with banned, on-task or signed-out.
    const member = (over: Record<string, unknown>) => rules(validateTeamMembers({ members: [{ id: "A-2", ...over }] }, "team", { levels: LEVELS }));
    for (const availability of ["banned", "on-task", "signed-out"]) expect(member({ availability, ban }), availability).toEqual([]);
    for (const availability of ["ready", "on-break", "elsewhere", "tools-not-ready"]) expect(member({ availability, ban }), availability).toEqual(["team.member.ban.availability"]);
    expect(member({ availability: "banned" })).toEqual(["team.member.ban.required"]);
    expect(member({ availability: "banned", ban: { by: "" } })).toEqual(["ban.by"]);
    expect(member({ availability: "tools-not-ready" })).toEqual([]);
    // A lead's ask stands while the member is here with no break, or is declined.
    const ask = { id: "prompt-1", by: "L-9", since: at };
    expect(member({ availability: "ready", pendingPrompt: ask })).toEqual([]);
    expect(member({ availability: "on-break", pendingPrompt: ask })).toEqual(["team.member.pendingPrompt.standing"]);
    expect(member({ availability: "signed-out", pendingPrompt: { ...ask, declinedAt: at } })).toEqual([]);
    expect(member({ availability: "ready", pendingPrompt: { ...ask, declinedAt: "then" } })).toEqual(["break.pendingPrompt.declinedAt"]);
  });

  it("lets only an outstanding request appear on a team member", () => {
    const member = (over: Record<string, unknown>) => rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", ...over }] }, "team", { levels: LEVELS }));
    for (const status of ["awaiting-approval", "granted", "starting-after-task"]) expect(member({ break: status })).toEqual([]);
    expect(member({ availability: "on-break" })).toEqual([]);
    expect(member({ break: "on-break" })).toEqual(["team.member.break"]);
    expect(member({ break: "not-requested" })).toEqual(["team.member.break"]);
    expect(member({ availability: "signed-out", break: "granted" })).toEqual(["team.member.break.availability"]);
    expect(member({ availability: "on-break", break: "granted" })).toEqual(["team.member.break.availability"]);
  });

  it("names the reason a member is on, only while they are on one", () => {
    const member = (over: Record<string, unknown>) => rules(validateTeamMembers({ members: [{ id: "A-2", ...over }] }, "team", { levels: LEVELS }));
    expect(member({ availability: "on-break", breakReasonId: "lunch" })).toEqual([]);
    expect(member({ availability: "tools-not-ready", breakReasonId: "phone-setup" })).toEqual([]);
    expect(member({ availability: "on-break" })).toEqual([]);
    expect(member({ availability: "on-break", breakReasonId: "" })).toEqual(["team.member.breakReasonId"]);
    for (const availability of ["ready", "on-task", "elsewhere", "banned", "signed-out"]) {
      expect(member({ availability, breakReasonId: "lunch", ...(availability === "banned" ? { ban: { by: "provider" } } : {}) }), availability).toEqual(["team.member.breakReasonId.availability"]);
    }
  });

  it("holds a snapshot and an event to the session's session, once told it", () => {
    const signedIn = { sessionId: "session-1" };
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", signedIn))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ sessionId: "session-0" }), manifest(), "snapshot", signedIn))).toEqual(["snapshot.sessionId.mismatch"]);
    expect(rules(validateSnapshot(snapshot({ sessionId: "session-0" }), manifest()))).toEqual([]);
    const status = { type: "transport-status", status: "active" };
    expect(rules(validateEventEnvelope(envelope(status), manifest(), "event", signedIn))).toEqual([]);
    expect(rules(validateEventEnvelope(envelope(status, { sessionId: "session-0" }), manifest(), "event", signedIn))).toEqual(["event.sessionId.mismatch"]);
  });

  it("lets a call a lead took over sit beside the lead's break, and no other task", () => {
    const at = "2026-08-21T09:05:00Z";
    const taken = task({ assignmentId: "call-1", capabilities: {}, takenOver: { memberId: "A-1", since: at } });
    const onBreak = (tasks: unknown[]) => rules(validateSnapshot(snapshot({ break: { status: "on-break", type: "break", canRequestBreak: true }, tasks, providerTime: CLOCK }), timed()));
    expect(onBreak([taken])).toEqual([]);
    expect(onBreak([task({ assignmentId: "call-2" })])).toEqual(["break.on-break.tasks"]);
    expect(onBreak([taken, task({ assignmentId: "call-2" })])).toEqual(["break.on-break.tasks"]);
    // The marker itself: who it was taken from, and when; voice only.
    expect(rules(validateTask(task({ takenOver: { since: at } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.takenOver.memberId"]);
    expect(rules(validateTask(task({ takenOver: { memberId: "A-1" } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.takenOver.since"]);
    expect(rules(validateTask(task({ channel: "chat", capabilities: {}, takenOver: { memberId: "A-1", since: at } }), { levels: LEVELS, channel: "chat" }))).toEqual(["task.takenOver.channel"]);
  });

  it("emits a contribution only under its capability, on the event path as on the snapshot", () => {
    const activity = { id: "cb-1", title: "Callback", startsAt: "2026-08-21T10:00:00Z" };
    const on = (event: unknown, m: unknown) => rules(validateEventEnvelope(envelope(event), m));
    expect(on({ type: "contacts-updated", contacts: [] }, declaring())).toEqual([]);
    expect(on({ type: "contacts-updated", contacts: [] }, manifest())).toEqual(["event.contacts.capability"]);
    expect(on({ type: "calendar-updated", calendar: [activity] }, declaring())).toEqual([]);
    expect(on({ type: "calendar-updated", calendar: [activity] }, manifest())).toEqual(["event.calendar.capability"]);
    expect(on({ type: "calendar-updated", calendar: [activity, activity] }, declaring())).toEqual(["activity.id.unique"]);
  });

  it("offers a task only before it is under way, with the acceptance the session asked for on the task", () => {
    const offer = (over: Record<string, unknown>, context: Record<string, unknown> = {}) =>
      rules(validateEventEnvelope(envelope({ type: "task-offered", task: task({ phase: "pending", acceptance: "consent", ...over }) }), timed(), "event", context));
    expect(offer({})).toEqual([]);
    // An offer introduces only pending work.
    expect(offer({ phase: "confirmed", acceptance: undefined })).toEqual(["event.taskOffered.phase"]);
    // A preview is offered pending, so one offered at preview skipped acceptance.
    expect(rules(validateEventEnvelope(envelope({ type: "task-offered", task: task({ capabilities: {}, phase: "preview" }) }), manifest({ dialOutcomes: ["answered", "no-answer"] })))).toEqual(["event.taskOffered.phase"]);
    for (const phase of ["in-progress", "paused", "completing"]) expect(offer({ phase, acceptance: undefined })).toEqual(["event.taskOffered.phase"]);
    expect(offer({}, { autoAcceptTasks: true })).toEqual([]);
    expect(offer({ acceptance: undefined }, { autoAcceptTasks: true })).toEqual(["task.acceptance.required"]);
    expect(offer({ acceptance: undefined }, { autoAcceptTasks: false })).toEqual([]);
    expect(offer({}, { autoAcceptTasks: false })).toEqual(["task.acceptance.unexpected"]);
    expect(offer({ acceptance: undefined })).toEqual([]);
    // Past pending, acceptance has nothing to say.
    expect(offer({ phase: "confirmed" })).toEqual(["task.acceptance.unexpected", "event.taskOffered.phase"]);
    // A reconnect snapshot follows the same rule.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ phase: "pending" })] }), manifest(), "snapshot", { autoAcceptTasks: true }))).toEqual(["task.acceptance.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ phase: "pending", acceptance: "consent" })] }), manifest(), "snapshot", { autoAcceptTasks: true }))).toEqual([]);
  });

  it("lets a hardphone offer be taken on the handset, whatever the provisioning says", () => {
    const device = (over: Record<string, unknown>, ctx: Record<string, unknown>) =>
      rules(validateTask(task({ phase: "pending", acceptance: "device", ...over }), { levels: LEVELS, channel: (over.channel as string) ?? "voice", ...ctx }));
    expect(device({}, { phone: "hardphone", autoAcceptTasks: false })).toEqual([]);
    expect(device({}, { phone: "hardphone", autoAcceptTasks: true })).toEqual([]);
    expect(device({}, {})).toEqual([]);
    expect(device({}, { phone: "softphone" })).toEqual(["task.acceptance.device.phone"]);
    expect(device({ channel: "chat", capabilities: {} }, {})).toContain("task.acceptance.device.channel");
    // The control: on a hardphone with the policy off, any other word is still refused.
    expect(rules(validateTask(task({ phase: "pending", acceptance: "automatic" }), { levels: LEVELS, channel: "voice", phone: "hardphone", autoAcceptTasks: false }))).toEqual(["task.acceptance.unexpected"]);
    // A reconnect snapshot carries the session's phone to the check.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ phase: "pending", acceptance: "device" })] }), manifest(), "snapshot", { phone: "softphone" }))).toEqual(["task.acceptance.device.phone"]);
    // The agent application sends no accept on a device offer.
    expect(rules(validateTaskCommand({ type: "accept" }, task({ phase: "pending", acceptance: "device" }), "command", { levels: LEVELS }))).toEqual(["command.accept.device"]);
    expect(rules(validateTaskCommand({ type: "accept" }, task({ phase: "pending", acceptance: "automatic" }), "command", { levels: LEVELS }))).toEqual([]);
  });

  it("holds work the agent originated to acceptance: automatic, whatever the provisioning says", () => {
    const at = "2026-08-21T09:00:00Z";
    const dialled = { onCall: [{ role: "party", dialId: "dial-3", stage: "ringing", since: at }] };
    const originated = (over: Record<string, unknown>, autoAcceptTasks?: boolean) =>
      rules(validateTask(task({ phase: "pending", ...over }), { levels: LEVELS, channel: "voice", dialOutcomesDeclared: true, ...(autoAcceptTasks === undefined ? {} : { autoAcceptTasks }) }));
    // The agent's own dial is automatic, whatever the provisioning.
    expect(originated({ ...dialled, acceptance: "automatic" }, false)).toEqual([]);
    expect(originated({ ...dialled, acceptance: "automatic" }, true)).toEqual([]);
    expect(originated({ ...dialled, acceptance: "automatic" })).toEqual([]);
    expect(originated({ ...dialled, acceptance: "consent" }, false)).toEqual(["task.acceptance.originated"]);
    expect(originated({ ...dialled }, false)).toEqual(["task.acceptance.originated"]);
    expect(originated({ ...dialled }, true)).toEqual(["task.acceptance.originated"]);
    // A call a lead took over is the lead's own doing too.
    expect(originated({ capabilities: {}, takenOver: { memberId: "A-1", since: at }, acceptance: "automatic" }, false)).toEqual([]);
    expect(originated({ capabilities: {}, takenOver: { memberId: "A-1", since: at } }, false)).toEqual(["task.acceptance.originated"]);
    expect(originated({ capabilities: {}, takenOver: { memberId: "A-1", since: at }, acceptance: "automatic" }, true)).toEqual([]);
    // The control: queue-routed work keeps the provisioning's rule.
    expect(originated({ acceptance: "automatic" }, false)).toEqual(["task.acceptance.unexpected"]);
    expect(originated({}, false)).toEqual([]);
    // Past pending the word has nothing to say of a dialled task either.
    expect(originated({ ...dialled, phase: "in-progress" }, false)).toEqual([]);
  });

  it("keeps summary metric ids unique", () => {
    const summary = (metrics: unknown[]) => rules(validateEventEnvelope(envelope({ type: "queue-summary", summary: { title: { en: "Voice" }, waitingCount: 0, updatedAt: "2026-08-21T09:00:00Z", metrics } }), manifest()));
    const waiting = { id: "waiting", label: { en: "Waiting" }, value: "3" };
    expect(summary([waiting, { ...waiting, id: "longest" }])).toEqual([]);
    expect(summary([waiting, waiting])).toEqual(["event.summary.metric.unique"]);
  });

  it("carries a failure only on an expired state", () => {
    const user = { id: "agent-1", displayName: "Ada", timeZone: "Asia/Kolkata" };
    const failure = { code: "expired", message: "Sign in again", retryable: true };
    expect(rules(validateAuthenticationState({ status: "expired", identity: user, failure }, "authentication", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationState({ status: "signed-out", failure }, "authentication", { levels: LEVELS }))).toEqual(["authentication.failure.unexpected"]);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: {}, failure }, "authentication", { levels: LEVELS }))).toEqual(["authentication.failure.unexpected"]);
  });
});

describe("more rules", () => {
  const voice = { channel: "voice" };

  it("manifest dial and personal browser", () => {
    const m = (over: Record<string, unknown>) => rules(validateManifest(manifest(over)));
    expect(m({})).toEqual([]);
    expect(m({ idleCapabilities: { dial: { destinations: "any-number" } }, dialOutcomes: ["answered", "no-answer"] })).toEqual([]);
    expect(m({ idleCapabilities: { dial: {} }, dialOutcomes: ["answered", "no-answer"] })).toEqual(["manifest.dial.destinations"]);
    // A booked call lands on the calendar, under the dialpad's destinations.
    expect(m({ idleCapabilities: { calendar: true, scheduleCall: { destinations: "contacts-only" } } })).toEqual([]);
    expect(m({ idleCapabilities: { scheduleCall: { destinations: "contacts-only" } } })).toEqual(["manifest.scheduleCall.calendar"]);
    expect(m({ idleCapabilities: { calendar: true, scheduleCall: { destinations: "anyone" } } })).toEqual(["manifest.scheduleCall.destinations"]);
    expect(m({ idleCapabilities: { calendar: true, scheduleCall: true } })).toEqual(["manifest.scheduleCall.shape"]);
    // The agent cancels or moves a call on the calendar, each declared by presence.
    expect(m({ idleCapabilities: { calendar: true, cancelScheduledCall: true, rescheduleCall: true } })).toEqual([]);
    expect(m({ idleCapabilities: { cancelScheduledCall: true } })).toEqual(["manifest.cancelScheduledCall.calendar"]);
    expect(m({ idleCapabilities: { rescheduleCall: true } })).toEqual(["manifest.rescheduleCall.calendar"]);
    expect(m({ idleCapabilities: { calendar: true, cancelScheduledCall: {} } })).toEqual(["manifest.cancelScheduledCall.shape"]);
    expect(m({ idleCapabilities: { calendar: true, rescheduleCall: false } })).toEqual(["manifest.rescheduleCall.shape"]);
    // Which navigations the access applies to is required.
    expect(m({ idleCapabilities: { personalBrowser: { access: { mode: "block-all", allowList: [], blockList: [] }, accessAppliesTo: "initial-url" } } })).toEqual([]);
    expect(m({ idleCapabilities: { personalBrowser: { access: { mode: "block-all", allowList: [], blockList: [] } } } })).toEqual(["manifest.personalBrowser.accessAppliesTo"]);
    expect(m({ idleCapabilities: { personalBrowser: { access: "block-all" } } })).toEqual(["manifest.personalBrowser.access.shape", "manifest.personalBrowser.accessAppliesTo"]);
  });

  it("outcome policies and codes", () => {
    const policy = (over: unknown) => rules(validateTask(task({ capabilities: { outcomes: over } }), { ...voice, levels: LEVELS }));
    const resolved = { id: "resolved", label: "Resolved" };
    expect(policy({ required: false, notes: "optional", codes: [resolved] })).toEqual([]);
    expect(policy({ required: "yes" })).toEqual(["task.outcomes.required"]);
    expect(policy({ notes: "sometimes" })).toEqual(["task.outcomes.notes"]);
    expect(policy({ codes: "resolved" })).toEqual(["task.outcomes.codes"]);
    expect(policy({ codes: [{ label: "Resolved" }] })).toEqual(["task.outcome.id"]);
    expect(policy({ codes: [{ id: "resolved" }] })).toEqual(["task.outcome.label"]);
    expect(policy({ codes: [resolved, resolved] })).toEqual(["task.outcome.unique"]);
  });

  it("custom controls", () => {
    const custom = (over: unknown) => rules(validateTask(task({ capabilities: { custom: over } }), { ...voice, levels: LEVELS }));
    const control = { id: "supervisor", ui: { control: "button", label: "Request supervisor", placement: "secondary", render: "inline" } };
    expect(custom([control])).toEqual([]);
    // Every control states where its work renders.
    expect(custom([{ ...control, ui: { control: "button", label: "Request supervisor", placement: "secondary" } }])).toEqual(["task.custom.ui.render"]);
    expect(custom("supervisor")).toEqual(["task.custom.shape"]);
    expect(custom(["supervisor"])).toEqual(["task.custom.entry"]);
    expect(custom([{ ui: control.ui }])).toEqual(["task.custom.id"]);
    expect(custom([control, control])).toEqual(["task.custom.unique"]);
    expect(custom([{ id: "supervisor" }])).toEqual(["task.custom.ui"]);
    expect(custom([{ ...control, ui: { ...control.ui, control: "dial" } }])).toEqual(["task.custom.ui.control"]);
    expect(custom([{ ...control, ui: { ...control.ui, label: "" } }])).toEqual(["task.custom.ui.label"]);
    expect(custom([{ ...control, ui: { ...control.ui, placement: "footer" } }])).toEqual(["task.custom.ui.placement"]);
  });

  it("scheduled activities on the snapshot", () => {
    const calendar = (activities: unknown[]) => rules(validateSnapshot(snapshot({ calendar: activities }), manifest({ idleCapabilities: { calendar: true } })));
    const activity = { id: "cb-1", title: "Callback", startsAt: "2026-08-21T10:00:00Z", endsAt: "2026-08-21T10:15:00Z" };
    expect(calendar([activity])).toEqual([]);
    expect(calendar([{ ...activity, endsAt: "2026-08-21T09:00:00Z" }])).toEqual(["activity.endsAt.order"]);
    expect(calendar([activity, activity])).toEqual(["activity.id.unique"]);
  });

  it("an expired state's failure", () => {
    const expired = (failure: unknown) => rules(validateAuthenticationState({ status: "expired", failure }, "authentication", { levels: LEVELS }));
    expect(expired({ code: "expired", message: "Sign in again", retryable: true })).toEqual([]);
    expect(expired("expired")).toEqual(["authentication.failure.shape"]);
    expect(expired({ message: "Sign in again", retryable: true })).toEqual(["authentication.failure.code"]);
    expect(expired({ code: "expired", retryable: true })).toEqual(["authentication.failure.message"]);
    expect(expired({ code: "expired", message: "Sign in again" })).toEqual(["authentication.failure.retryable"]);
  });

  it("event timestamps, outcomes, and status messages", () => {
    const check = (event: unknown) => rules(validateEventEnvelope(envelope(event), manifest()));
    const offer = (over: Record<string, unknown> = {}) => ({ type: "task-offered", task: task({ phase: "pending", acceptance: "consent", ...over }) });
    // The offer's time left rides on the pending task, in seconds.
    expect(check(offer({ expiresInSeconds: 30 }))).toEqual([]);
    expect(check(offer({ expiresInSeconds: 0 }))).toEqual([]);
    for (const bad of ["soon", "2026-08-21T09:01:00Z", 1.5, -1]) expect(check(offer({ expiresInSeconds: bad }))).toEqual(["task.pending.expiresInSeconds"]);
    expect(check({ ...offer(), expiresInSeconds: 30 })).toEqual(["event.taskOffered.expiresInSeconds.unexpected"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ phase: "pending", acceptance: "consent", expiresInSeconds: 18 })] }), manifest()))).toEqual([]);
    expect(rules(validateTask(task({ phase: "confirmed", expiresInSeconds: 18 }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.pending.expiresInSeconds.unexpected"]);
    const ended = (outcome: unknown) => check({ type: "task-ended", assignmentId: "alloc-42", outcome });
    expect(ended({ type: "cancelled", by: "party" })).toEqual([]);
    // A take-over names the lead by user id.
    expect(ended({ type: "taken-over", leadId: "L-9" })).toEqual([]);
    expect(ended({ type: "taken-over" })).toEqual(["event.taskEnded.outcome.takenOver"]);
    // cancelled names who called the work off.
    expect(ended({ type: "cancelled", by: "party", reason: "Caller hung up" })).toEqual([]);
    expect(ended({ type: "cancelled", by: "agent" })).toEqual([]);
    expect(ended({ type: "cancelled", by: "provider" })).toEqual([]);
    expect(ended({ type: "cancelled", reason: "Caller hung up" })).toEqual(["event.taskEnded.outcome.cancelled.by"]);
    expect(ended({ type: "cancelled", by: "system" })).toEqual(["event.taskEnded.outcome.cancelled.by"]);
    expect(ended({ type: "cancelled", by: "party", reason: "" })).toEqual(["event.taskEnded.outcome.cancelled"]);
    // An offer that lapsed expired while pending.
    expect(ended({ type: "expired", phase: "pending" })).toEqual([]);
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect", message: "Upstream down" })).toEqual([]);
    expect(check({ type: "transport-status", status: "error", recovery: "reconnect", message: "" })).toEqual(["event.transportStatus.message"]);
  });
});

describe("validateAuthenticationState", () => {
  const user = { id: "agent-1", displayName: "Ada", timeZone: "Asia/Kolkata" };

  it("tells a session ended from outside from the agent's own sign-out and from an expiry, with who ended it", () => {
    const state = (value: Record<string, unknown>) => rules(validateAuthenticationState(value, "authentication", { levels: LEVELS }));
    const reason = { code: "provider.session-terminated", message: "Your session was ended by Ravi Kumar", retryable: false };
    expect(state({ status: "terminated", by: "u-77", failure: reason })).toEqual([]);
    expect(state({ status: "terminated", by: "provider", identity: user, failure: reason })).toEqual([]);
    // Who ended it, and why, and nothing to retry.
    expect(state({ status: "terminated", failure: reason })).toEqual(["authentication.terminated.by"]);
    expect(state({ status: "terminated", by: "", failure: reason })).toEqual(["authentication.terminated.by"]);
    expect(state({ status: "terminated", by: "u-77" })).toEqual(["authentication.terminated.failure"]);
    expect(state({ status: "terminated", by: "u-77", failure: { ...reason, retryable: true } })).toEqual(["authentication.terminated.retryable"]);
    // The agent's own sign-out and an expiry name nobody.
    expect(state({ status: "signed-out" })).toEqual([]);
    expect(state({ status: "signed-out", by: "u-77" })).toEqual(["authentication.by.unexpected"]);
    expect(state({ status: "expired", identity: user, failure: { ...reason, retryable: true } })).toEqual([]);
    expect(state({ status: "expired", by: "u-77" })).toEqual(["authentication.by.unexpected"]);
    expect(state({ status: "signed-out", failure: reason })).toEqual(["authentication.failure.unexpected"]);
  });

  it("declares what the team left to the person on the session, with who set it", () => {
    const user = { id: "agent-1", displayName: "Ada", timeZone: "Asia/Kolkata" };
    const prefs = (value: unknown) => rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { preferences: value } }, "authentication", { levels: ["org", "site", "team", "person"] }));
    const hold = { id: "hold", label: "Hold", enabled: true, setBy: "team" };
    expect(prefs([hold, { id: "skill:tier2", label: "Tier 2", enabled: false, setBy: "person" }, { id: "skill:billing", label: "Billing", enabled: true, setBy: "provider" }])).toEqual([]);
    // A preference a level above locked is still listed.
    expect(prefs([{ ...hold, lockedBy: "site", reason: "No hold at this site" }])).toEqual([]);
    expect(prefs(undefined)).toEqual([]);
    expect(prefs([])).toEqual(["authentication.capability.preferences.empty"]);
    expect(prefs([{ ...hold, id: "connectBack" }])).toEqual(["preference.id"]);
    // Mute is the host's, never a preference.
    expect(prefs([{ ...hold, id: "mute" }])).toEqual(["preference.id"]);
    expect(prefs([{ ...hold, id: "skill:" }])).toEqual(["preference.id"]);
    expect(prefs([hold, hold])).toEqual(["preference.unique"]);
    expect(prefs([{ id: "hold", enabled: true, setBy: "team" }])).toEqual(["preference.label"]);
    expect(prefs([{ id: "hold", label: "Hold", setBy: "team" }])).toEqual(["preference.enabled"]);
    expect(prefs([{ id: "hold", label: "Hold", enabled: true }])).toEqual(["preference.setBy"]);
    expect(prefs([{ ...hold, setBy: "queue" }])).toEqual(["preference.setBy.unknown"]);
    expect(prefs([{ ...hold, lockedBy: "person" }])).toEqual(["preference.lockedBy.person"]);
    // A declared level is accepted; an undeclared one is not.
    const declared = { levels: ["org", "region", "team", "person"] };
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { preferences: [{ ...hold, setBy: "region" }] } }, "authentication", declared))).toEqual([]);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { preferences: [{ ...hold, setBy: "site" }] } }, "authentication", declared))).toEqual(["preference.setBy.unknown"]);
    // An empty ladder refuses every level; provider still stands.
    const none = { levels: [] };
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { preferences: [{ ...hold, setBy: "provider" }] } }, "authentication", none))).toEqual([]);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { preferences: [hold] } }, "authentication", none))).toEqual(["preference.setBy.unknown"]);
    expect(prefs([{ ...hold, reason: "Because" }])).toEqual(["preference.reason.unexpected"]);
    expect(prefs(["hold"])).toEqual(["preference.shape"]);
    expect(prefs("hold")).toEqual(["preferences.shape"]);
  });

  it("declares what the session may do by presence, on the session and nowhere else", () => {
    const signedIn = (capabilities: unknown, status = "authenticated") => rules(validateAuthenticationState({ status, identity: user, capabilities }, "authentication", { levels: LEVELS }));
    expect(signedIn({})).toEqual([]);
    expect(signedIn(undefined)).toEqual(["authentication.capabilities.shape"]);
    expect(signedIn({ breaks: true })).toEqual([]);
    expect(signedIn({ breaks: false })).toEqual(["authentication.capability.value"]);
    expect(signedIn({ lead: EVERY_LEAD_CAPABILITY })).toEqual([]);
    expect(signedIn({ lead: false })).toEqual(["authentication.capability.lead.shape"]);
    expect(signedIn({ telepathy: true })).toEqual(["authentication.capability.unknown"]);
    expect(signedIn({}, "refreshing")).toEqual([]);
    expect(signedIn({}, "expired")).toEqual(["authentication.capabilities.unexpected"]);
    expect(rules(validateAuthenticationState({ status: "expired", identity: user }, "authentication", { levels: LEVELS }))).toEqual([]);
  });

  it("accepts each state with what it must carry", () => {
    expect(validateAuthenticationState({ status: "signed-out" }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "authenticating" }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: {} }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: {}, expiresAt: "2026-08-21T10:00:00Z" }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "refreshing", identity: user, capabilities: {} }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: { breaks: true, lead: EVERY_LEAD_CAPABILITY } }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "expired" }, "authentication", { levels: LEVELS })).toEqual([]);
    expect(validateAuthenticationState({ status: "expired", identity: user }, "authentication", { levels: LEVELS })).toEqual([]);
  });

  it.each([
    ["an unknown status", { status: "connected" }, "authentication.status"],
    ["authenticated with no identity", { status: "authenticated" }, "authentication.identity"],
    ["refreshing with no identity", { status: "refreshing" }, "authentication.identity"],
    ["an identity with no id", { status: "authenticated", identity: { displayName: "Ada", timeZone: "Asia/Kolkata" } }, "authentication.identity.id"],
    ["an identity on a signed-out state", { status: "signed-out", identity: user }, "authentication.identity.unexpected"],
    // A usable session states its capabilities, {} included.
    ["authenticated with no capabilities", { status: "authenticated", identity: user }, "authentication.capabilities.shape"],
    ["refreshing with no capabilities", { status: "refreshing", identity: user }, "authentication.capabilities.shape"],
    ["a capability the contract lacks", { status: "authenticated", identity: user, capabilities: { telepathy: true } }, "authentication.capability.unknown"],
    ["a capability declared false", { status: "authenticated", identity: user, capabilities: { breaks: false } }, "authentication.capability.value"],
    ["lead declared false", { status: "authenticated", identity: user, capabilities: { lead: false } }, "authentication.capability.lead.shape"],
    ["capabilities as a flag", { status: "authenticated", identity: user, capabilities: true }, "authentication.capabilities.shape"],
    ["capabilities on an expired state", { status: "expired", identity: user, capabilities: {} }, "authentication.capabilities.unexpected"],
    // Only an authenticated session has something to expire.
    ["an expiry on a refreshing state", { status: "refreshing", identity: user, expiresAt: "2026-08-21T10:00:00Z" }, "authentication.expiresAt.unexpected"],
    ["an expiry with no zone", { status: "authenticated", identity: user, expiresAt: "2026-08-21T10:00:00" }, "authentication.expiresAt"],
  ])("rejects %s", (_label, value, rule) => {
    expect(rules(validateAuthenticationState(value, "authentication", { levels: LEVELS }))).toContain(rule);
    expect(rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities: {} }, "authentication", { levels: LEVELS }))).not.toContain(rule);
  });
});

describe("validateContact", () => {
  it("checks what is present rather than what is missing", () => {
    // Every field is optional, so an empty contact is legal.
    expect(validateContact({}, LEVELS)).toEqual([]);
    expect(validateContact({ name: "Asha", number: "+91", email: "a@example.com" }, LEVELS)).toEqual([]);
    expect(rules(validateContact({ name: "  " }, LEVELS))).toContain("contact.name");
    expect(rules(validateContact({ attributes: [{ key: "", value: "x" }] }, LEVELS))).toContain("attribute.key");
    expect(rules(validateContact("Asha", LEVELS))).toContain("contact.shape");
  });
});

describe("the validators accept exactly what the contract publishes", () => {
  // Each published value is accepted and an unpublished one refused.
  it("every published isolation scheme, and no unpublished one", () => {
    const reusing = (isolationScheme: unknown) =>
      task({ browsers: [{ id: "crm", name: "CRM", purpose: "Account", url: "https://crm.example.com", sharedProfile: true, isolationScheme }] });
    for (const scheme of Object.values(BROWSER_ISOLATION_SCHEMES)) {
      expect(rules(validateTask(reusing(scheme), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    }
    expect(rules(validateTask(reusing("ProviderName.Whatever"), { levels: LEVELS, channel: "voice" }))).toContain("task.browser.isolationScheme");
  });

  it("every published break kind, and no unpublished one", () => {
    const withKind = (kind: unknown) => snapshot({ break: { status: "not-requested", canRequestBreak: true, reasons: [{ id: "r1", label: "Rest", kind }] } });
    for (const kind of BREAK_KINDS) {
      expect(rules(validateSnapshot(withKind(kind), manifest()))).toEqual([]);
    }
    expect(rules(validateSnapshot(withKind("nap"), manifest()))).toContain("break.reason.kind");
  });

  it("books a call with no task open: a destination, a time and a note, under a declared scheduleCall", () => {
    const request = { destination: "+919876543210", at: "2026-12-22T10:00:00Z", note: "Call back about the refund" };
    const declaring = manifest({ idleCapabilities: { calendar: true, scheduleCall: { destinations: "any-number" } } });
    expect(rules(validateScheduleCallRequest(request))).toEqual([]);
    expect(rules(validateScheduleCallRequest({ destination: request.destination, at: request.at }, declaring))).toEqual([]);
    expect(rules(validateScheduleCallRequest(request, manifest({ idleCapabilities: { calendar: true } })))).toEqual(["scheduleCall.capability"]);
    expect(rules(validateScheduleCallRequest({ ...request, destination: "" }))).toEqual(["scheduleCall.destination"]);
    expect(rules(validateScheduleCallRequest({ ...request, at: "Monday at ten" }))).toEqual(["scheduleCall.at"]);
    expect(rules(validateScheduleCallRequest({ ...request, note: "" }))).toEqual(["scheduleCall.note"]);
    expect(rules(validateScheduleCallRequest({ ...request, dialId: "dial-1" }))).toEqual(["scheduleCall.field"]);
    expect(rules(validateScheduleCallRequest("+919876543210"))).toEqual(["scheduleCall.shape"]);
    // A locked number is booked by the past call or the contact it belongs to: the provider finds the number.
    const when = { at: request.at };
    expect(rules(validateScheduleCallRequest({ ...when, pastCallId: "call-9" }, declaring))).toEqual([]);
    expect(rules(validateScheduleCallRequest({ ...when, contactId: "c-17" }, declaring))).toEqual([]);
    expect(rules(validateScheduleCallRequest({ ...when, pastCallId: "" }))).toEqual(["scheduleCall.pastCallId"]);
    expect(rules(validateScheduleCallRequest({ ...when, contactId: "" }))).toEqual(["scheduleCall.contactId"]);
    expect(rules(validateScheduleCallRequest(when))).toEqual(["scheduleCall.target"]);
    expect(rules(validateScheduleCallRequest({ ...request, pastCallId: "call-9" }))).toEqual(["scheduleCall.target"]);
    expect(rules(validateScheduleCallRequest({ ...when, pastCallId: "call-9", contactId: "c-17" }))).toEqual(["scheduleCall.target"]);
  });

  it("cancels or moves a scheduled call the provider marks, by its activity id, under a declared capability", () => {
    const declaring = manifest({ idleCapabilities: { calendar: true, cancelScheduledCall: true, rescheduleCall: true } });
    const calendarOnly = manifest({ idleCapabilities: { calendar: true } });
    const activity = { id: "cb-1", title: "Call back", startsAt: "2026-12-22T10:00:00Z" };
    // Which calls the agent may change is the provider's to mark, under what it declares.
    const calendar = (entry: Record<string, unknown>, on = declaring) => rules(validateSnapshot(snapshot({ calendar: [entry] }), on));
    expect(calendar({ ...activity, canCancel: true, canReschedule: true })).toEqual([]);
    expect(calendar({ ...activity, canCancel: true }, calendarOnly)).toEqual(["activity.canCancel.capability"]);
    expect(calendar({ ...activity, canReschedule: true }, calendarOnly)).toEqual(["activity.canReschedule.capability"]);
    expect(calendar({ ...activity, canCancel: false })).toEqual(["activity.canCancel"]);
    expect(calendar({ ...activity, canReschedule: "yes" })).toEqual(["activity.canReschedule"]);
    const updated = (entry: Record<string, unknown>, on = declaring) =>
      rules(validateEventEnvelope(envelope({ type: "calendar-updated", calendar: [entry] }), on));
    expect(updated({ ...activity, canCancel: true })).toEqual([]);
    expect(updated({ ...activity, canCancel: true }, calendarOnly)).toEqual(["activity.canCancel.capability"]);
    expect(updated({ ...activity, canReschedule: true }, calendarOnly)).toEqual(["activity.canReschedule.capability"]);
    // The requests.
    expect(rules(validateCancelScheduledCallRequest({ activityId: "cb-1" }, declaring))).toEqual([]);
    expect(rules(validateCancelScheduledCallRequest({ activityId: "cb-1" }, calendarOnly))).toEqual(["cancelScheduledCall.capability"]);
    expect(rules(validateCancelScheduledCallRequest({ activityId: "" }))).toEqual(["cancelScheduledCall.activityId"]);
    expect(rules(validateCancelScheduledCallRequest({ activityId: "cb-1", at: "2026-12-22T10:00:00Z" }))).toEqual(["cancelScheduledCall.field"]);
    expect(rules(validateCancelScheduledCallRequest("cb-1"))).toEqual(["cancelScheduledCall.shape"]);
    const move = { activityId: "cb-1", at: "2026-12-23T10:00:00Z" };
    expect(rules(validateRescheduleCallRequest(move, declaring))).toEqual([]);
    expect(rules(validateRescheduleCallRequest(move, calendarOnly))).toEqual(["rescheduleCall.capability"]);
    expect(rules(validateRescheduleCallRequest({ ...move, at: "tomorrow" }))).toEqual(["rescheduleCall.at"]);
    expect(rules(validateRescheduleCallRequest({ activityId: "cb-1" }))).toEqual(["rescheduleCall.at"]);
    expect(rules(validateRescheduleCallRequest({ ...move, activityId: undefined }))).toEqual(["rescheduleCall.activityId"]);
    expect(rules(validateRescheduleCallRequest({ ...move, note: "later" }))).toEqual(["rescheduleCall.field"]);
    expect(rules(validateRescheduleCallRequest(null))).toEqual(["rescheduleCall.shape"]);
    // Answered as a booking is.
    expect(rules(validateResult({ status: "applied" }, "rescheduleCall"))).toEqual([]);
    expect(rules(validateResult({ status: "applied" }, "cancelScheduledCall"))).toEqual([]);
    expect(rules(validateResult({ status: "moved" }, "cancelScheduledCall"))).toEqual(["result.status"]);
  });

  it("dials from the idle dialpad: a dialId and one of a number, a past call or a contact, under a declared dial", () => {
    const declaring = manifest({ idleCapabilities: { dial: { destinations: "any-number" } } });
    const dialId = "dial-7f2";
    expect(rules(validateDialRequest({ dialId, destination: "+919876543210" }, declaring))).toEqual([]);
    expect(rules(validateDialRequest({ dialId, pastCallId: "call-9" }, declaring))).toEqual([]);
    expect(rules(validateDialRequest({ dialId, contactId: "c-17" }))).toEqual([]);
    expect(rules(validateDialRequest({ dialId, contactId: "c-17" }, manifest({ idleCapabilities: {} })))).toEqual(["dial.capability"]);
    expect(rules(validateDialRequest({ destination: "+919876543210" }))).toEqual(["dial.dialId"]);
    expect(rules(validateDialRequest({ dialId }))).toEqual(["dial.target"]);
    expect(rules(validateDialRequest({ dialId, destination: "+919876543210", contactId: "c-17" }))).toEqual(["dial.target"]);
    expect(rules(validateDialRequest({ dialId, destination: "" }))).toEqual(["dial.destination"]);
    expect(rules(validateDialRequest({ dialId, pastCallId: "" }))).toEqual(["dial.pastCallId"]);
    expect(rules(validateDialRequest({ dialId, contactId: "" }))).toEqual(["dial.contactId"]);
    expect(rules(validateDialRequest({ dialId, contactId: "c-17", at: "2026-12-22T10:00:00Z" }))).toEqual(["dial.field"]);
    expect(rules(validateDialRequest("+919876543210"))).toEqual(["dial.shape"]);
  });

  it("every published idle capability on voice, and dial, scheduleCall and callHistory on nothing else", () => {
    const declaring = (name: string, channel: string) => {
      const value = name === "dial" || name === "scheduleCall" ? { destinations: "any-number" }
        : name === "personalBrowser" ? { access: { mode: "allow-all" }, accessAppliesTo: "all-navigation" }
        : name === "colleagueChat" ? {}
        : true;
      // Declaring dial on voice declares dialOutcomes too.
      const onCalendar = ["scheduleCall", "cancelScheduledCall", "rescheduleCall"].includes(name);
      return manifest({ channel, idleCapabilities: { [name]: value, ...(onCalendar ? { calendar: true } : {}) }, ...(name === "dial" && channel === "voice" ? { dialOutcomes: ["answered", "no-answer"] } : {}) });
    };
    for (const name of IDLE_CAPABILITIES) {
      expect(rules(validateManifest(declaring(name, "voice")))).toEqual([]);
      const onChat = rules(validateManifest(declaring(name, "chat")));
      if (["dial", "scheduleCall", "cancelScheduledCall", "rescheduleCall", "callHistory"].includes(name)) expect(onChat).toContain("manifest.idleCapability.channel");
      else expect(onChat).toEqual([]);
    }
    expect(rules(validateManifest(manifest({ idleCapabilities: { audio: true } })))).toContain("manifest.idleCapability.channel");
  });
});

describe("the wrap allowance follows the completion mode", () => {
  const voice = { channel: "voice" };
  it("may be omitted only where the provider will not act on it", () => {
    // A provider waiting for `complete` may leave the deadline open...
    expect(rules(validateTask(task({ completionMode: "agent-command", wrapAllowance: undefined }), { ...voice, levels: LEVELS }))).toEqual([]);
    // ...and one that completes the task itself must say when.
    expect(rules(validateTask(task({ completionMode: "provider-automatic", wrapAllowance: undefined }), { ...voice, levels: LEVELS })))
      .toContain("task.wrapAllowance.required");
    // Controls: stated, either mode is fine, and zero is a deadline of now.
    expect(rules(validateTask(task({ completionMode: "provider-automatic", wrapAllowance: 0 }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ completionMode: "agent-command", wrapAllowance: 0 }), { ...voice, levels: LEVELS }))).toEqual([]);
  });

  it("is still a duration when present, whatever the mode", () => {
    expect(rules(validateTask(task({ completionMode: "agent-command", wrapAllowance: 1.5 }), { ...voice, levels: LEVELS }))).toContain("task.wrapAllowance");
    expect(rules(validateTask(task({ completionMode: "agent-command", wrapAllowance: "60" }), { ...voice, levels: LEVELS }))).toContain("task.wrapAllowance");
  });
});

describe("connectBack is a voice capability", () => {
  it("is accepted on voice and refused on every other channel, like the rest of the voice arm", () => {
    expect(rules(validateTask(task({ capabilities: { connectBack: true } }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
    for (const channel of ["chat", "email"]) {
      expect(rules(validateTask(task({ channel, capabilities: { connectBack: true } }), { levels: LEVELS, channel }))).toContain("task.capability.channel");
    }
    // Presence is the permission: the flag carries no payload.
    expect(rules(validateTask(task({ capabilities: { connectBack: false } }), { levels: LEVELS, channel: "voice" }))).toContain("task.capability.value");
  });
});

describe("transfers and added parties", () => {
  const voice = { channel: "voice" };
  const since = "2026-08-21T09:05:00Z";
  it("adds a colleague to the call", () => {
    expect(rules(validateTask(task({ capabilities: { addToCall: { destinations: "contacts-only" } } }), { levels: LEVELS, ...voice, dialOutcomesDeclared: true }))).toEqual([]);
    const added = { role: "added", contactId: "tier2", label: "Tier 2", dialId: "dial-3", stage: "ringing", since };
    expect(rules(validateTask(task({ onCall: [added] }), { ...voice, levels: LEVELS }))).toEqual([]);
  });

  it("keeps the record of a transfer the platform made: the step and the total stay", () => {
    // A transfer the platform made stays on the record.
    expect(rules(validateTask(task({ history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }, { step: "transferred", at: since, contactId: "tier2" }], transfers: 1 } }), { ...voice, levels: LEVELS }))).toEqual([]);
  });
});

describe("who is on the call", () => {
  const voice = { channel: "voice" };
  const since = "2026-08-21T09:05:00Z";
  const onCall = (entries: unknown) => rules(validateTask(task({ onCall: entries }), { ...voice, levels: LEVELS }));
  const party = { role: "party", since };
  const agent = { role: "agent", userId: "A-1", since };
  const added = { role: "added", contactId: "tier2", dialId: "dial-7f2", label: "Tier 2", stage: "joined", since };

  it("empties once the call has ended, even while the task goes on", () => {
    // A completing task, or one whose audio ended, has nobody on the call.
    const live = [party, agent];
    expect(rules(validateTask(task({ onCall: live }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ phase: "completing", onCall: live }), { ...voice, levels: LEVELS }))).toEqual(["task.onCall.ended"]);
    expect(rules(validateTask(task({ audio: "ended", onCall: live }), { ...voice, levels: LEVELS }))).toEqual(["task.onCall.ended"]);
    expect(rules(validateTask(task({ phase: "completing", onCall: [] }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ phase: "completing" }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ audio: "started", onCall: live }), { ...voice, levels: LEVELS }))).toEqual([]);
  });

  it("states each role with what that role needs, and refuses what another role would carry", () => {
    expect(onCall([party, agent, added])).toEqual([]);
    expect(onCall([{ ...party, held: true }, { ...added, held: true }])).toEqual([]);
    expect(onCall([])).toEqual([]);
    expect(onCall([{ role: "caller", since }])).toEqual(["task.onCall.role"]);
    expect(onCall(["A-1"])).toEqual(["task.onCall.entry"]);
    expect(onCall([{ ...party, held: false }])).toEqual(["task.onCall.held"]);
    expect(onCall([{ role: "agent", since }])).toEqual(["task.onCall.userId"]);
    expect(onCall([{ ...party, userId: "A-1" }])).toEqual(["task.onCall.userId.unexpected"]);
    expect(onCall([{ ...added, userId: "A-1" }])).toEqual(["task.onCall.userId.unexpected"]);
    // A party or an agent was dialled from nowhere.
    expect(onCall([{ ...party, contactId: "tier2" }])).toEqual(["task.onCall.contactId.unexpected"]);
    expect(onCall([{ ...agent, contactId: "c-88" }])).toEqual(["task.onCall.contactId.unexpected"]);
    // An added person is named by contact id.
    expect(onCall([{ role: "added", stage: "joined", since }])).toEqual(["task.onCall.contactId"]);
    expect(onCall([{ ...added, contactId: "" }])).toEqual(["task.onCall.contactId"]);
    expect(onCall([{ ...agent, dialId: "dial-1" }])).toEqual(["task.onCall.dialId.unexpected"]);
    expect(onCall([{ ...party, label: "Maya" }])).toEqual(["task.onCall.label.unexpected"]);
    // Coaching marks a lead on the call as an agent, by presence.
    expect(onCall([party, agent, { role: "agent", userId: "L-9", coaching: true, since }])).toEqual([]);
    expect(onCall([{ role: "agent", userId: "L-9", coaching: false, since }])).toEqual(["task.onCall.coaching"]);
    expect(onCall([{ ...party, coaching: true }])).toEqual(["task.onCall.coaching.unexpected"]);
    // A new call is consulted, by presence, one at a time, while the party is on hold.
    const consulted = { ...added, consulting: true };
    expect(onCall([{ ...party, held: true }, agent, consulted])).toEqual([]);
    expect(onCall([{ ...party, held: true }, { ...added, consulting: false }])).toEqual(["task.onCall.consulting"]);
    expect(onCall([{ ...party, held: true, consulting: true }])).toEqual(["task.onCall.consulting.unexpected"]);
    expect(onCall([{ ...party, held: true }, consulted, { ...consulted, contactId: "c-20" }])).toEqual(["task.onCall.consulting.single"]);
    expect(onCall([party, consulted])).toEqual(["task.onCall.consulting.held"]);
    // The party hung up on hold: the new call carries on.
    expect(onCall([agent, consulted])).toEqual([]);
    expect(onCall([{ ...added, dialId: "" }])).toEqual(["task.onCall.dialId"]);
    expect(onCall([{ ...added, label: "" }])).toEqual(["task.onCall.label"]);
    expect(onCall([party, party])).toEqual(["task.onCall.party.single"]);
    // A dialled entry says where it stands, and nobody ringing is held.
    expect(onCall([{ ...added, stage: "ringing" }])).toEqual([]);
    expect(onCall([{ ...added, stage: undefined }])).toEqual(["task.onCall.stage"]);
    expect(onCall([{ ...added, stage: "answered" }])).toEqual(["task.onCall.stage"]);
    expect(onCall([{ ...added, stage: "ringing", held: true }])).toEqual(["task.onCall.held.ringing"]);
    expect(onCall([{ ...added, stage: "joined", held: true }])).toEqual([]);
    // The party carries a dial and a stage together, on a connect-back.
    expect(onCall([{ ...party, dialId: "dial-9", stage: "ringing" }])).toEqual([]);
    expect(onCall([{ ...party, dialId: "dial-9", stage: "joined" }, agent])).toEqual([]);
    // A platform callback carries a stage and no dial; a dial without a stage is refused.
    expect(onCall([{ ...party, stage: "ringing" }])).toEqual([]);
    expect(onCall([{ ...party, stage: "joined" }])).toEqual([]);
    expect(onCall([{ ...party, dialId: "dial-9" }])).toEqual(["task.onCall.party.dial"]);
    expect(onCall([{ ...party, dialId: "dial-9", stage: "ringing", held: true }])).toEqual(["task.onCall.held.ringing"]);
    expect(onCall([{ ...party, dialId: "dial-9", stage: "parked" }])).toEqual(["task.onCall.stage"]);
    expect(onCall([{ ...party, dialId: "dial-9", stage: "ringing", label: "Maya" }])).toEqual(["task.onCall.label.unexpected"]);
    expect(onCall([{ ...agent, stage: "ringing" }])).toEqual(["task.onCall.stage.unexpected"]);
    // Two added people are ordinary; the singular rule is the party.
    expect(onCall([added, { ...added, contactId: "tier3", dialId: "dial-3c9" }])).toEqual([]);
  });
});

describe("every dial has an outcome", () => {
  const voice = { channel: "voice" };
  const dialling = (over: Record<string, unknown> = {}) => manifest({ dialOutcomes: ["answered", "no-answer"], ...over });

  it("takes a manifest's word for which outcomes it distinguishes, both ways", () => {
    const m = (over: Record<string, unknown>) => rules(validateManifest(manifest(over)));
    expect(m({ dialOutcomes: ["answered", "busy", "no-answer", "unreachable", "rejected", "cancelled", "unexplained"] })).toEqual([]);
    // unexplained needs another failure outcome beside it.
    expect(m({ dialOutcomes: ["answered", "no-answer", "unexplained"] })).toEqual([]);
    expect(m({ dialOutcomes: ["answered", "unexplained"] })).toEqual(["manifest.dialOutcomes.unexplained.alone"]);
    expect(m({ dialOutcomes: ["answered", "no-answer"] })).toEqual([]);
    expect(m({ dialOutcomes: [] })).toEqual(["manifest.dialOutcomes.shape"]);
    expect(m({ dialOutcomes: "answered" })).toEqual(["manifest.dialOutcomes.shape"]);
    expect(m({ dialOutcomes: ["answered", "ringing"] })).toEqual(["manifest.dialOutcome"]);
    expect(m({ dialOutcomes: ["answered", "busy", "busy"] })).toEqual(["manifest.dialOutcome.unique"]);
    // A manifest needs answered and at least one failure.
    expect(m({ dialOutcomes: ["busy", "no-answer"] })).toEqual(["manifest.dialOutcomes.answered"]);
    expect(m({ dialOutcomes: ["answered"] })).toEqual(["manifest.dialOutcomes.failure"]);
    expect(m({ channel: "chat", dialOutcomes: ["answered", "no-answer"] })).toEqual(["manifest.dialOutcomes.channel"]);
    // A dialpad dials.
    expect(m({ idleCapabilities: { dial: { destinations: "any-number" } } })).toEqual(["manifest.dialOutcomes.required"]);
    expect(m({ idleCapabilities: { contacts: true } })).toEqual([]);
  });

  it("requires a task that may dial to come from a manifest that says how a dial ends", () => {
    for (const name of ["connectBack", "addToCall", "newCall"]) {
      const dials = task({ capabilities: { [name]: name === "connectBack" ? true : { destinations: "contacts-only" } } });
      expect(rules(validateSnapshot(snapshot({ tasks: [dials], providerTime: CLOCK }), dialling({ timeCheck: true })))).toEqual([]);
      expect(rules(validateSnapshot(snapshot({ tasks: [dials], providerTime: CLOCK }), timed()))).toEqual(["task.capability.dialOutcomes.required"]);
      expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: dials }), timed()))).toEqual(["task.capability.dialOutcomes.required"]);
    }
    // A locked control is still declared.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { addToCall: { lockedBy: "team" } } })], providerTime: CLOCK }), timed()))).toEqual(["task.capability.dialOutcomes.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: { hold: true } })], providerTime: CLOCK }), timed()))).toEqual([]);
    // Without a manifest to ask, the question is not asked.
    expect(rules(validateTask(task({ capabilities: { addToCall: { destinations: "contacts-only" } } }), { ...voice, levels: LEVELS }))).toEqual([]);
  });

  it("carries the outcome once the manifest declared it, against a task or none, with the switch's words", () => {
    const check = (event: unknown, m = dialling()) => rules(validateEventEnvelope(envelope(event), m));
    const answered = { type: "dial-outcome", dialId: "dial-7f2", outcome: "answered" };
    expect(check(answered)).toEqual([]);
    expect(check({ ...answered, assignmentId: "alloc-91", contactId: "tier2" })).toEqual([]);
    // The outcome may name its assignment.
    expect(check({ ...answered, assignmentId: "alloc-91" })).toEqual([]);
    expect(check({ ...answered, assignmentId: "" })).toEqual(["event.dialOutcome.assignmentId"]);
    expect(check({ ...answered, outcome: "no-answer", reason: "No route to destination" })).toEqual([]);
    // cancelled is its own outcome.
    expect(check({ ...answered, outcome: "cancelled" }, manifest({ dialOutcomes: ["answered", "cancelled"] }))).toEqual([]);
    expect(check({ ...answered, outcome: "unexplained", reason: "Cause 0" }, manifest({ dialOutcomes: ["answered", "busy", "unexplained"] }))).toEqual([]);
    expect(check({ ...answered, dialId: "" })).toEqual(["event.dialOutcome.dialId"]);
    expect(check({ ...answered, outcome: "ringing" })).toEqual(["event.dialOutcome.outcome"]);
    // An undeclared outcome is refused.
    expect(check({ ...answered, outcome: "busy" })).toEqual(["event.dialOutcome.undeclared"]);
    expect(check(answered, manifest())).toEqual(["event.dialOutcome.undeclared"]);
    expect(check({ ...answered, contactId: "" })).toEqual(["event.dialOutcome.contactId"]);
    expect(check({ ...answered, contactId: "c-88" })).toEqual([]);
    expect(check({ ...answered, reason: "" })).toEqual(["event.dialOutcome.reason"]);
  });

  it("answers dialling with the host's dialId restated, and applied names no dial", () => {
    expect(rules(validateResult({ status: "dialling", dialId: "dial-7f2" }, "dial", "result", "dial-7f2"))).toEqual([]);
    expect(rules(validateResult({ status: "dialling", dialId: "dial-7f2" }, "dial"))).toEqual([]);
    expect(rules(validateResult({ status: "dialling" }, "dial"))).toEqual(["result.dialId"]);
    // A dialId for another dial is refused.
    expect(rules(validateResult({ status: "dialling", dialId: "dial-000" }, "dial", "result", "dial-7f2"))).toEqual(["result.dialId.mismatch"]);
    // execute dials when its command did, and then answers dialling rather than applied.
    expect(rules(validateResult({ status: "dialling", dialId: "dial-7f2" }, "execute", "result", "dial-7f2"))).toEqual([]);
    expect(rules(validateResult({ status: "applied" }, "execute", "result", "dial-7f2"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "dialling", dialId: "dial-7f2" }, "execute"))).toEqual(["result.status"]);
    expect(rules(validateResult({ status: "applied", dialId: "dial-7f2" }, "execute"))).toEqual(["result.dialId.unexpected"]);
    expect(rules(validateResult({ status: "failed", failure: { code: "omni.destination-not-permitted", message: "Not in contacts", retryable: false } }, "execute", "result", "dial-7f2"))).toEqual([]);
    // A phone not permitted is refused by the contract's code.
    expect(rules(validateResult({ status: "failed", failure: { code: "omni.phone-not-permitted", message: "This agent is configured for a hardphone", retryable: false } }, "execute"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure: { code: "omni.station-mismatch", message: "x", retryable: false } }, "execute"))).toEqual(["failure.code.unknown"]);
  });

  it("lets a step that dialled say which dial and where, and no other step", () => {
    // One entry on a call in wrap, so no answer is owed.
    const step = (entry: Record<string, unknown>) => rules(validateTask(task({ phase: "completing", history: { steps: [{ at: "2026-08-21T09:00:00Z", by: "A-1", ...entry }] } }), { ...voice, levels: LEVELS }));
    for (const [dialled, ended] of [["transferred", {}], ["added", { outcome: "answered" }], ["unanswered", { outcome: "no-answer" }]] as const) {
      expect(step({ step: dialled, dialId: "dial-7f2", contactId: "tier2", ...ended })).toEqual([]);
      expect(step({ step: dialled, contactId: "tier2", ...ended })).toEqual([]);
    }
    expect(step({ step: "transferred", dialId: "" })).toEqual(["task.history.dialId"]);
    expect(step({ step: "transferred", contactId: "" })).toEqual(["task.history.contactId"]);
    expect(step({ step: "held", seconds: 12, dialId: "dial-7f2" })).toEqual(["task.history.dialId.unexpected"]);
    expect(step({ step: "answered", contactId: "tier2" })).toEqual(["task.history.contactId.unexpected"]);
    // A typed number is recorded by the contact id the provider gave it.
    expect(step({ step: "added", dialId: "dial-9b4", contactId: "c-88", outcome: "answered" })).toEqual([]);
  });

  it("has every step that ends a dial say how it ended", () => {
    const history = (steps: Record<string, unknown>[], over: Record<string, unknown> = {}) => rules(validateTask(task({ phase: "completing",
      history: { steps: steps.map(entry => ({ at: "2026-08-21T09:00:00Z", by: "A-1", ...entry })) }, ...over }), { ...voice, levels: LEVELS }));
    const back = { step: "connected-back", dialId: "dial-5e1", contactId: "c-17" };
    expect(history([{ ...back, outcome: "answered" }])).toEqual([]);
    expect(history([{ step: "added", contactId: "c-88", outcome: "answered" }])).toEqual([]);
    expect(history([{ step: "unanswered", contactId: "c-88", outcome: "busy" }])).toEqual([]);
    // Every dial-ending step states it, from the closed set.
    expect(history([back])).toEqual(["task.history.outcome.required"]);
    expect(history([{ step: "added", contactId: "c-88" }])).toEqual(["task.history.outcome.required"]);
    expect(history([{ step: "unanswered", contactId: "c-88" }])).toEqual(["task.history.outcome.required"]);
    expect(history([{ ...back, outcome: "voicemail" }])).toEqual(["task.history.outcome"]);
    // No other step ended a dial: a transfer is the platform's routing, not a dial.
    expect(history([{ step: "transferred", contactId: "tier2", outcome: "answered" }])).toEqual(["task.history.outcome.unexpected"]);
    expect(history([{ step: "answered", outcome: "answered" }])).toEqual(["task.history.outcome.unexpected"]);
    // The step and its outcome agree.
    expect(history([{ step: "added", contactId: "c-88", outcome: "busy" }])).toEqual(["task.history.outcome.added"]);
    expect(history([{ step: "unanswered", contactId: "c-88", outcome: "answered" }])).toEqual(["task.history.outcome.unanswered"]);
    // A reconnect that rang out is one dial ending once: both steps say the same.
    const rangOut = { step: "unanswered", dialId: "dial-5e1", contactId: "c-17" };
    expect(history([{ ...back, outcome: "no-answer" }, { ...rangOut, outcome: "no-answer" }])).toEqual([]);
    expect(history([{ ...back, outcome: "no-answer" }, { ...rangOut, outcome: "busy" }])).toEqual(["task.history.outcome.agrees"]);
    // While the reconnect still rings on onCall, its outcome is not stated yet.
    // A reconnect brings the task back in progress while the party rings.
    const ringing = { phase: "in-progress", onCall: [{ role: "party", since: "2026-08-21T09:00:00Z", stage: "ringing", dialId: "dial-5e1" }] };
    const answered = { step: "answered" };
    expect(history([answered, back], ringing)).toEqual([]);
    expect(history([answered, { ...back, outcome: "answered" }], ringing)).toEqual(["task.history.outcome.ringing"]);
    // Ringing names this dial: another dial ringing leaves this one owed.
    expect(history([answered, back], { ...ringing, onCall: [{ ...ringing.onCall[0], dialId: "dial-000" }] })).toEqual(["task.history.outcome.required"]);
  });
});

describe("consulting a lead", () => {
  const voice = { channel: "voice" };
  it("is its own voice capability", () => {
    expect(rules(validateTask(task({ capabilities: { leadAssist: true } }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ capabilities: { leadAssist: false } }), { ...voice, levels: LEVELS }))).toContain("task.capability.value");
    for (const channel of ["chat", "email"]) {
      expect(rules(validateTask(task({ channel, capabilities: { leadAssist: true } }), { levels: LEVELS, channel }))).toContain("task.capability.channel");
    }
  });

  it("carries the request on the agent's task: requested names nobody, joined names the lead", () => {
    const since = "2026-08-21T09:04:00Z";
    expect(rules(validateTask(task({ leadAssist: { stage: "requested", note: "Refund dispute", since } }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ leadAssist: { stage: "joined", leadId: "L-9", since } }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(task({ leadAssist: { stage: "joined", since } }), { ...voice, levels: LEVELS }))).toContain("task.leadAssist.leadId");
    expect(rules(validateTask(task({ leadAssist: { stage: "requested", leadId: "L-9", since } }), { ...voice, levels: LEVELS }))).toContain("task.leadAssist.leadId.unexpected");
    expect(rules(validateTask(task({ leadAssist: { stage: "declined", since } }), { ...voice, levels: LEVELS }))).toContain("task.leadAssist.stage");
    expect(rules(validateTask(task({ leadAssist: { stage: "requested" } }), { ...voice, levels: LEVELS }))).toContain("task.leadAssist.since");
    expect(rules(validateTask(task({ channel: "chat", capabilities: {}, leadAssist: { stage: "requested", since } }), { levels: LEVELS, channel: "chat" })))
      .toContain("task.leadAssist.channel");
  });

  it("carries a member's request on the member, naming the assignment the lead would join", () => {
    const since = "2026-08-21T09:04:00Z";
    const request = { assignmentId: "alloc-42", note: "Refund dispute", since };
    const trimmed = { assignmentId: "alloc-42", title: "Billing call", channel: "voice", taskType: "Billing", phase: "in-progress", history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }] } };
    const asking = (over: Record<string, unknown> = {}) => [{ id: "A-1", availability: "on-task", request: { ...request, ...over } }];
    const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY } };
    const agent = { capabilities: {} };
    expect(rules(validateTeamMembers({ members: asking() }, "team", { ...lead, levels: LEVELS }))).toEqual([]);
    // Nobody asking means no request on the member.
    expect(rules(validateTeamMembers({ members: [{ id: "A-1", availability: "on-task" }] }, "team", { ...lead, levels: LEVELS }))).toEqual([]);
    // Only a lead's session gets the team.
    expect(rules(validateTeamMembers({ members: asking() }, "team", { ...agent, levels: LEVELS }))).toEqual(["team.unentitled"]);
    // Through the snapshot too.
    expect(rules(validateSnapshot(snapshot({ team: { members: asking() } }), manifest(), "snapshot", { ...lead, leadFeatures: true }))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team: { members: asking() } }), manifest(), "snapshot", agent))).toEqual(["team.unentitled"]);
    // The request names one of the member's calls, where the list shows them.
    expect(rules(validateTeamMembers({ members: [{ ...asking()[0], tasks: [trimmed] }] }, "team", { ...lead, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTeamMembers({ members: [{ ...asking({ assignmentId: "alloc-43" })[0], tasks: [trimmed] }] }, "team", { ...lead, levels: LEVELS }))).toEqual(["team.member.request.assignment"]);
    expect(rules(validateTeamMembers({ members: asking({ assignmentId: "" }) }, "team", { ...lead, levels: LEVELS }))).toEqual(["team.member.request.assignmentId"]);
    expect(rules(validateTeamMembers({ members: asking({ since: "now" }) }, "team", { ...lead, levels: LEVELS }))).toEqual(["team.member.request.since"]);
    expect(rules(validateTeamMembers({ members: asking({ note: "" }) }, "team", { ...lead, levels: LEVELS }))).toEqual(["team.member.request.note"]);
    expect(rules(validateTeamMembers({ members: [{ id: "A-1", availability: "on-task", request: "help" }] }, "team", { ...lead, levels: LEVELS }))).toEqual(["team.member.request.shape"]);
    // The lead's join and decline answer the member's own request, and no other member's.
    const context = { authentication: { status: "authenticated", identity: { id: "L-9", displayName: "Lead", timeZone: "Asia/Kolkata" }, capabilities: { lead: EVERY_LEAD_CAPABILITY } }, transport: "active", levels: LEVELS, team: { members: asking() } };
    expect(rules(validateTeamCommand({ command: { type: "join", memberId: "A-1" } }, context))).toEqual([]);
    expect(rules(validateTeamCommand({ command: { type: "decline", memberId: "A-1", assignmentId: "alloc-42" } }, context))).toEqual([]);
    expect(rules(validateTeamCommand({ command: { type: "join", memberId: "A-1" } }, { ...context, team: { members: [{ id: "A-1", availability: "on-task" }] } }))).toEqual(["team.command.request"]);
  });

  it("ends the member's task with taken-over at their completion", () => {
    const ended = (outcome: unknown) => envelope({ type: "task-ended", assignmentId: "alloc-42", outcome });
    expect(rules(validateEventEnvelope(ended({ type: "taken-over", leadId: "L-9" }), manifest()))).toEqual([]);
    expect(rules(validateEventEnvelope(ended({ type: "vanished" }), manifest()))).toContain("event.taskEnded.outcome.type");
  });
});

describe("validateTaskCommand", () => {
  const voice = task({ capabilities: { hold: true, endCall: true, recording: { start: true }, addToCall: { destinations: "contacts-only" }, removeFromCall: true, schedule: true } });
  const since = "2026-08-21T09:05:00Z";
  const cmd = (command: unknown, on: unknown = voice) => rules(validateTaskCommand(command, on, "command", { levels: LEVELS }));

  it("checks a command's own shape with or without a task", () => {
    expect(rules(validateTaskCommand({ type: "hold" }))).toEqual([]);
    expect(rules(validateTaskCommand("hold"))).toEqual(["command.shape"]);
    expect(rules(validateTaskCommand({ type: "hang-up" }))).toEqual(["command.type"]);
    expect(rules(validateTaskCommand({ type: "custom", name: "request-supervisor" }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "custom", name: "" }))).toEqual(["command.custom.name"]);
    // Mute is the host's: there is no mute command.
    expect(rules(validateTaskCommand({ type: "mute", muted: true }))).toEqual(["command.type"]);
    expect(rules(validateTaskCommand({ type: "mute", muted: true }, voice, "command", { levels: LEVELS }))).toEqual(["command.type"]);
    expect(rules(validateTaskCommand({ type: "dial", dialId: "dial-1" }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "dial" }))).toEqual(["command.dial.dialId"]);
    expect(rules(validateTaskCommand({ type: "connect-back" }))).toEqual(["command.connectBack.dialId"]);
    // A follow-up on the calendar: the time, and a note where the agent wrote one.
    expect(rules(validateTaskCommand({ type: "schedule", at: since }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "schedule", at: since, note: "Call back about the refund" }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "schedule" }))).toEqual(["command.schedule.at"]);
    expect(rules(validateTaskCommand({ type: "schedule", at: "tomorrow" }))).toEqual(["command.schedule.at"]);
    expect(rules(validateTaskCommand({ type: "schedule", at: since, note: "" }))).toEqual(["command.schedule.note"]);
    expect(rules(validateTaskCommand({ type: "schedule", at: since, dialId: "dial-2" }))).toEqual(["command.field"]);
    expect(rules(validateTaskCommand({ type: "schedule", at: since }, task({ channel: "chat", capabilities: { schedule: true } }), "command", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "schedule", at: since }, task({ channel: "email", capabilities: { schedule: true }, phase: "completing" }), "command", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "add-to-call", dialId: "dial-4", contactId: "tier2" }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "add-to-call", contactId: "tier2" }))).toEqual(["command.addToCall.dialId"]);
    expect(rules(validateTaskCommand({ type: "remove-from-call", party: true }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "remove-from-call", contactId: "tier2" }))).toEqual([]);
    expect(rules(validateTaskCommand({ type: "remove-from-call" }))).toEqual(["command.removeFromCall.target"]);
    expect(rules(validateTaskCommand({ type: "remove-from-call", party: true, contactId: "tier2" }))).toEqual(["command.removeFromCall.target"]);
    expect(rules(validateTaskCommand({ type: "recording", recordingId: "r", action: "rewind" }))).toEqual(["recording.command.action"]);
    // A recording command carries no request id.
    expect(rules(validateTaskCommand({ type: "recording", requestId: "q", follows: "party", action: "start" }))).toEqual(["recording.field"]);
    expect(rules(validateTaskCommand({ type: "lead-assist", action: "join" }))).toEqual(["command.leadAssist.action"]);
    expect(rules(validateTaskCommand({ type: "complete", outcome: "" }))).toEqual(["command.complete.outcome"]);
  });

  it("holds a command only to a task the wire published, and names a mapped one", () => {
    // A host's own mapping of the task is not the published task.
    expect(cmd({ type: "hold" }, { id: "call-42", phase: "in-progress", hasHold: true })).toEqual(["command.task"]);
    expect(cmd({ type: "hold" }, { ...voice, capabilities: { hold: "yes" } })).toEqual(["command.task"]);
    // The control: the published task is checked.
    expect(cmd({ type: "hold" })).toEqual([]);
    expect(cmd({ type: "hold" }, task({ capabilities: {} }))).toEqual(["command.capability.hold"]);
  });

  it("holds complete to the outcomes the task published, both ways", () => {
    const wrapping = (outcomes: unknown) => task({ phase: "completing", capabilities: outcomes === undefined ? {} : { outcomes } });
    const codes = { codes: [{ id: "resolved", label: "Resolved" }, { id: "callback", label: "Callback" }] };
    expect(cmd({ type: "complete", outcome: "resolved" }, wrapping(codes))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "escalated" }, wrapping(codes))).toEqual(["command.complete.outcome.unknown"]);
    expect(cmd({ type: "complete" }, wrapping({ ...codes, required: true }))).toEqual(["command.complete.outcome.required"]);
    expect(cmd({ type: "complete", outcome: "resolved" }, wrapping({ ...codes, required: true }))).toEqual([]);
    // The same binds an early close of a provider-automatic wrap.
    const enforced = (outcomes: unknown) => ({ ...wrapping(outcomes), completionMode: "provider-automatic", wrapAllowance: 30, wrapEndsInSeconds: 12 });
    expect(cmd({ type: "complete" }, enforced({ ...codes, required: true }))).toEqual(["command.complete.outcome.required"]);
    expect(cmd({ type: "complete", outcome: "resolved" }, enforced({ ...codes, required: true }))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "resolved", notes: "Called back" }, wrapping({ ...codes, notes: "optional" }))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "resolved", notes: "Called back" }, wrapping({ ...codes, notes: "none" }))).toEqual(["command.complete.notes.unexpected"]);
    expect(cmd({ type: "complete", outcome: "resolved" }, wrapping({ ...codes, notes: "required" }))).toEqual(["command.complete.notes.required"]);
    // A bare control publishes no code to choose, so complete carries none.
    expect(cmd({ type: "complete" }, wrapping(undefined))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "resolved" }, wrapping(undefined))).toEqual(["command.complete.outcome.unexpected"]);
    expect(cmd({ type: "complete" }, wrapping(true))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "whatever the agent typed" }, wrapping(true))).toEqual(["command.complete.outcome.unexpected"]);
  });

  it("holds a custom command to a control the task published, with what the control asked for", () => {
    const control = { id: "request-supervisor", ui: { control: "button", label: "Request supervisor", placement: "secondary", render: "inline" } };
    const asking = { ...control, id: "escalate", prompt: { fields: [{ name: "reason", label: "Reason", type: "text", required: true }] } };
    const withControls = task({ capabilities: { custom: [control, asking] } });
    expect(cmd({ type: "custom", name: "request-supervisor" }, withControls)).toEqual([]);
    expect(cmd({ type: "custom", name: "escalate", reason: "Billing dispute" }, withControls)).toEqual([]);
    expect(cmd({ type: "custom", name: "escalate" }, withControls)).toEqual(["command.custom.prompt"]);
    expect(cmd({ type: "custom", name: "refund" }, withControls)).toEqual(["command.capability.custom"]);
    expect(cmd({ type: "custom", name: "request-supervisor" }, task({ capabilities: {} }))).toEqual(["command.capability.custom"]);
    // Without a task only the shape is checked, as for every command.
    expect(rules(validateTaskCommand({ type: "custom", name: "refund" }))).toEqual([]);
  });

  it("checks the published task before permitting a custom control", () => {
    const custom = [{ id: "flag", ui: { control: "button", label: "Flag", placement: "primary", render: "inline" } }];
    const published = task({ capabilities: { custom } });
    expect(cmd({ type: "custom", name: "flag" }, published)).toEqual([]);
    expect(cmd({ type: "custom", name: "flag" }, { capabilities: { custom } })).toEqual(["command.task"]);
    expect(rules(validateTaskCommand({ type: "custom", name: "flag" }, null, "command", { levels: LEVELS }))).toEqual(["command.task"]);
    expect(rules(validateTaskCommand({ type: "hold" }, null, "command", { levels: LEVELS }))).toEqual(["command.task"]);
  });

  it("requires a custom toggle's target state and only requires declared mandatory fields", () => {
    const control = { id: "flag", ui: { control: "toggle", label: "Flag", placement: "primary", render: "inline" },
      prompt: { fields: [{ name: "note", label: "Note", type: "text", required: false }] } };
    const published = task({ capabilities: { custom: [control] } });
    for (const on of [true, false]) {
      expect(cmd({ type: "custom", name: "flag", on }, published)).toEqual([]);
      expect(cmd({ type: "custom", name: "flag", on, note: "" }, published)).toEqual([]);
      expect(cmd({ type: "custom", name: "flag", on, note: "For review" }, published)).toEqual([]);
    }
    for (const on of [undefined, null, "yes", 1]) {
      expect(cmd({ type: "custom", name: "flag", on }, published)).toEqual(["command.custom.on"]);
    }
    expect(cmd({ type: "custom", name: "flag", on: true, note: 1 }, published)).toEqual(["command.custom.prompt"]);
    const optional = task({ capabilities: { custom: [{ ...control, prompt: { fields: [{ name: "note", label: "Note", type: "text" }] } }] } });
    expect(cmd({ type: "custom", name: "flag", on: true }, optional)).toEqual([]);
  });

  it("adds a contact by its id, and a typed number only under any-number", () => {
    expect(cmd({ type: "add-to-call", dialId: "dial-4", contactId: "c-17" })).toEqual([]);
    const typed = { type: "add-to-call", dialId: "dial-9b4", number: "+914023456789" };
    const anyNumber = task({ capabilities: { addToCall: { destinations: "any-number" } } });
    expect(cmd(typed, anyNumber)).toEqual([]);
    expect(cmd({ type: "add-to-call", dialId: "dial-4", contactId: "c-17" }, anyNumber)).toEqual([]);
    expect(cmd(typed)).toEqual(["command.addToCall.number.contactsOnly"]);
    expect(cmd({ ...typed, number: "" }, anyNumber)).toEqual(["command.addToCall.number"]);
    expect(cmd({ ...typed, contactId: "c-17" }, anyNumber)).toEqual(["command.addToCall.number.both"]);
    expect(cmd({ type: "add-to-call", dialId: "dial-4" })).toEqual(["command.addToCall.contactId"]);
    // Narrowed, the task offers those contacts and no others.
    const billing = task({ capabilities: { addToCall: { destinations: "contacts-only", contactIds: ["c-17", "c-31"] } } });
    expect(cmd({ type: "add-to-call", dialId: "dial-4", contactId: "c-31" }, billing)).toEqual([]);
    expect(cmd({ type: "add-to-call", dialId: "dial-4", contactId: "c-20" }, billing)).toEqual(["command.addToCall.contactId.unlisted"]);
  });

  it("holds a control on the contact to a contact being handled: in-progress or paused", () => {
    // Every call or conversation control, in every phase.
    const controls: [unknown, Record<string, unknown>][] = [
      [{ type: "hold" }, {}],
      [{ type: "resume" }, {}],
      [{ type: "end-call" }, {}],
      [{ type: "add-to-call", dialId: "dial-4", contactId: "tier2" }, {}],
      [{ type: "remove-from-call", party: true }, { onCall: [{ role: "party", since }, { role: "added", contactId: "tier2", stage: "joined", since }] }],
      [{ type: "lead-assist", action: "request", note: "Angry customer" }, { capabilities: { leadAssist: true } }],
      [{ type: "lead-assist", action: "cancel" }, { capabilities: { leadAssist: true }, leadAssist: { stage: "requested", since } }],
      [{ type: "terminate-call" }, { capabilities: { terminateCall: true } }],
    ];
    for (const [command, state] of controls) {
      const on = (phase: string) => task({ ...voice, ...state, phase, ...(phase === "completing" ? { onCall: [] } : {}), ...(phase === "preview" ? { direction: "outbound" } : {}) });
      expect(cmd(command, on("in-progress")), `${JSON.stringify(command)} in-progress`).toEqual([]);
      // end-call alone waits for resume.
      expect(cmd(command, on("paused")), `${JSON.stringify(command)} paused`).toEqual((command as { type: string }).type === "end-call" ? ["command.endCall.held"] : []);
      // Once the call is over, the phase rule speaks first.
      for (const phase of ["pending", "confirmed", "preview", "completing"]) {
        expect(cmd(command, on(phase)), `${JSON.stringify(command)} ${phase}`).toContain("command.phase.interaction");
      }
    }
    // end-call calls off the agent application's own dial while it rings, whatever the phase.
    const ringing = (phase: string, dialId?: string) => task({ ...voice, phase, direction: phase === "preview" || (phase === "pending" && dialId !== undefined) ? "outbound" : "inbound", ...(phase === "pending" ? { acceptance: dialId === undefined ? "consent" : "automatic" } : {}),
      onCall: [{ role: "party", stage: "ringing", since, ...(dialId === undefined ? {} : { dialId }) }] });
    for (const phase of ["pending", "confirmed", "preview", "in-progress"]) {
      expect(cmd({ type: "end-call" }, ringing(phase, "dial-7f2")), phase).toEqual([]);
    }
    // A dial the platform placed is not the agent application's to call off before the call.
    expect(cmd({ type: "end-call" }, ringing("preview"))).toEqual(["command.phase.interaction"]);
    expect(cmd({ type: "end-call" }, ringing("pending"))).toEqual(["command.phase.interaction"]);
    // A colleague ringing is not the agent's own call.
    expect(cmd({ type: "end-call" }, task({ ...voice, phase: "preview", direction: "outbound", onCall: [{ role: "added", contactId: "c-17", stage: "ringing", dialId: "dial-3", since }] }))).toEqual(["command.phase.interaction"]);
    // Once the dial is answered it is no longer ringing, and the phase rule speaks again.
    for (const phase of ["confirmed", "preview"]) {
      expect(cmd({ type: "end-call" }, task({ ...voice, phase, direction: phase === "preview" ? "outbound" : "inbound", onCall: [{ role: "party", stage: "joined", dialId: "dial-7f2", since }] })), phase).toEqual(["command.phase.interaction"]);
    }
    // schedule also reaches into completing.
    for (const phase of ["in-progress", "paused", "completing"]) {
      expect(cmd({ type: "schedule", at: since }, task({ ...voice, phase, ...(phase === "completing" ? { onCall: [] } : {}) })), phase).toEqual([]);
    }
    for (const phase of ["pending", "confirmed", "preview"]) {
      expect(cmd({ type: "schedule", at: since }, task({ ...voice, phase, ...(phase === "pending" ? { acceptance: "consent" } : {}), ...(phase === "preview" ? { direction: "outbound" } : {}) })), phase).toEqual(["command.phase.interaction"]);
    }
    expect(cmd({ type: "schedule", at: since }, task({ capabilities: { hold: true } }))).toEqual(["command.capability.schedule"]);
    expect(cmd({ type: "schedule", at: since }, task({ capabilities: { schedule: { lockedBy: "team" } } }))).toEqual(["command.capability.locked"]);
    // On chat the same words hold and resume a conversation.
    const chat = (phase: string) => task({ channel: "chat", capabilities: { hold: true }, phase });
    expect(cmd({ type: "hold" }, chat("in-progress"))).toEqual([]);
    expect(cmd({ type: "resume" }, chat("paused"))).toEqual([]);
    expect(cmd({ type: "hold" }, chat("completing"))).toEqual(["command.phase.interaction"]);
    expect(cmd({ type: "hold" }, chat("pending"))).toEqual(["command.phase.interaction"]);
    // The phases with their own commands are untouched by it.
    expect(cmd({ type: "accept" }, task({ phase: "pending" }))).toEqual([]);
    expect(cmd({ type: "connect-back", dialId: "dial-1" }, task({ phase: "completing", capabilities: { connectBack: true } }))).toEqual([]);
    expect(cmd({ type: "complete", outcome: "resolved" }, task({ phase: "completing", capabilities: { outcomes: { codes: [{ id: "resolved", label: "Resolved" }] } } }))).toEqual([]);
  });

  it("holds a command to the task's channel, capabilities, phase and state", () => {
    expect(cmd({ type: "end-call" })).toEqual([]);
    expect(cmd({ type: "end-call" }, task({ capabilities: { hold: true } }))).toEqual(["command.capability.endCall"]);
    expect(cmd({ type: "end-call" }, task({ capabilities: { endCall: { lockedBy: "team" } } }))).toEqual(["command.capability.locked"]);
    expect(cmd({ type: "end-call" }, task({ channel: "chat", capabilities: {} }))).toEqual(["command.type"]);
    expect(cmd({ type: "accept" }, task({ phase: "pending" }))).toEqual([]);
    expect(cmd({ type: "accept" })).toEqual(["command.phase.pending"]);
    expect(cmd({ type: "dial", dialId: "dial-1" }, task({ phase: "preview", capabilities: {} }))).toEqual([]);
    expect(cmd({ type: "dial", dialId: "dial-1" })).toEqual(["command.phase.preview"]);
    expect(cmd({ type: "connect-back", dialId: "dial-1" }, task({ phase: "completing", capabilities: { connectBack: true } }))).toEqual([]);
    expect(cmd({ type: "connect-back", dialId: "dial-1" }, task({ phase: "completing", capabilities: {} }))).toEqual(["command.capability.connectBack"]);
    expect(cmd({ type: "connect-back", dialId: "dial-1" }, task({ capabilities: { connectBack: true } }))).toEqual(["command.phase.completing"]);
    // Lead assist on the task is the agent's ask and its withdrawal.
    expect(cmd({ type: "lead-assist", action: "request", note: "Refund" }, task({ capabilities: { leadAssist: true } }))).toEqual([]);
    expect(cmd({ type: "lead-assist", action: "cancel" }, task({ capabilities: { leadAssist: true } }))).toEqual(["command.leadAssist.requested"]);
    expect(cmd({ type: "lead-assist", action: "cancel" }, task({ capabilities: { leadAssist: true }, leadAssist: { stage: "requested", since } }))).toEqual([]);
    for (const action of ["take-over-call", "leave", "take-over"]) {
      expect(cmd({ type: "lead-assist", action }, task({ capabilities: { leadAssist: true } }))).toContain("command.leadAssist.action");
    }
    // Ending my part and ending the call are two commands with two capabilities.
    expect(cmd({ type: "end-call" }, task({ capabilities: { endCall: true } }))).toEqual([]);
    expect(cmd({ type: "terminate-call" }, task({ capabilities: { terminateCall: true } }))).toEqual([]);
    expect(cmd({ type: "terminate-call" }, task({ capabilities: { endCall: true } }))).toEqual(["command.capability.terminateCall"]);
    expect(cmd({ type: "end-call" }, task({ capabilities: { terminateCall: true } }))).toEqual(["command.capability.endCall"]);
    expect(cmd({ type: "terminate-call" }, task({ capabilities: { terminateCall: { lockedBy: "team" } } }))).toEqual(["command.capability.locked"]);
    expect(cmd({ type: "terminate-call", party: true }, task({ capabilities: { terminateCall: true } }))).toEqual(["command.field"]);
    expect(cmd({ type: "complete" })).toEqual([]);
    // The agent may finish early; a task with no wrap has nothing to complete.
    expect(cmd({ type: "complete" }, task({ completionMode: "provider-automatic", wrapAllowance: 10 }))).toEqual([]);
    expect(cmd({ type: "complete" }, task({ completionMode: "provider-automatic", wrapAllowance: 0 }))).toEqual(["command.complete.wrapAllowance"]);
    // Under agent-command the task waits for complete.
    expect(cmd({ type: "complete" }, task({ completionMode: "agent-command", wrapAllowance: 0 }))).toEqual([]);
    expect(cmd({ type: "complete" }, task({ completionMode: "agent-command", wrapAllowance: 10 }))).toEqual([]);
    // Another system is closing it: the agent is not offered Complete.
    expect(cmd({ type: "complete" }, task({ phase: "completing", externalClosure: { system: "the CRM" } }))).toEqual(["command.complete.externalClosure"]);
    expect(cmd({ type: "complete" }, task({ phase: "completing", externalClosure: {} }))).toEqual(["command.complete.externalClosure"]);
  });

  it("places a new call with the party on hold, as a consultation on the same task, under the call's own terms", () => {
    const held = (capabilities: unknown, phase = "paused") => task({ ...voice, capabilities, phase });
    const contactsOnly = { hold: true, newCall: { destinations: "contacts-only" } };
    const anyNumber = { hold: true, newCall: { destinations: "any-number" } };
    const toContact = { type: "new-call", dialId: "dial-3", contactId: "c-17" };
    const typed = { type: "new-call", dialId: "dial-3", number: "+914023456789" };
    expect(cmd(toContact, held(contactsOnly))).toEqual([]);
    expect(cmd(typed, held(anyNumber))).toEqual([]);
    // Hold first, so the party does not hear it.
    expect(cmd(toContact, held(contactsOnly, "in-progress"))).toEqual(["command.newCall.held"]);
    expect(cmd(toContact, held(contactsOnly, "completing"))).toEqual(["command.phase.interaction"]);
    expect(cmd(typed, held(contactsOnly))).toEqual(["command.newCall.number.contactsOnly"]);
    expect(cmd({ ...typed, contactId: "c-17" }, held(anyNumber))).toEqual(["command.newCall.number.both"]);
    expect(cmd({ type: "new-call", dialId: "dial-3" }, held(anyNumber))).toEqual(["command.newCall.contactId"]);
    expect(cmd({ type: "new-call", contactId: "c-17" }, held(anyNumber))).toEqual(["command.newCall.dialId"]);
    // Its own permission: neither the dialpad nor addToCall stands in for it.
    expect(cmd(toContact, held({ hold: true, addToCall: { destinations: "any-number" } }))).toEqual(["command.capability.newCall"]);
    // Not offered, the permission is the only answer, whatever the call is doing.
    expect(cmd(typed, held({ hold: true }, "in-progress"))).toEqual(["command.capability.newCall"]);
    expect(cmd(toContact, held({ hold: true, newCall: { lockedBy: "team" } }))).toEqual(["command.capability.locked"]);
    expect(cmd({ ...toContact, party: true }, held(contactsOnly))).toEqual(["command.field"]);
    // The person called is consulted on this task: one at a time, ended before the party is resumed.
    const consulting = (capabilities: unknown) => ({ ...held(capabilities), onCall: [
      { role: "party", since, held: true },
      { role: "added", contactId: "c-17", stage: "joined", dialId: "dial-3", consulting: true, since },
    ] });
    expect(cmd({ ...toContact, dialId: "dial-4" }, consulting(contactsOnly))).toEqual(["command.newCall.single"]);
    expect(cmd({ type: "resume" }, consulting(contactsOnly))).toEqual(["command.resume.consulting"]);
    expect(cmd({ type: "resume" }, held(contactsOnly))).toEqual([]);
    // Ending the new call needs newCall alone; anybody else still needs removeFromCall.
    expect(cmd({ type: "remove-from-call", contactId: "c-17" }, consulting(contactsOnly))).toEqual([]);
    expect(cmd({ type: "remove-from-call", party: true }, consulting(contactsOnly))).toEqual(["command.capability.removeFromCall"]);
    expect(cmd({ type: "remove-from-call", contactId: "c-17" }, consulting({ hold: true, newCall: { lockedBy: "team" } }))).toEqual(["command.capability.removeFromCall"]);
    // With the party gone, the consulted person is the last one: the agent ends their part.
    const partyGone = { ...held(contactsOnly, "in-progress"), onCall: [{ role: "added", contactId: "c-17", stage: "joined", dialId: "dial-3", consulting: true, since }] };
    expect(cmd({ type: "remove-from-call", contactId: "c-17" }, partyGone)).toEqual(["command.removeFromCall.alone"]);
  });

  it("lets a remove take one person off a call with somebody else still on it, never the last", () => {
    const party = { role: "party", since };
    const colleague = { role: "added", contactId: "tier2", stage: "joined", since };
    const agent = { role: "agent", userId: "A-1", since };
    const room = (...entries: unknown[]) => ({ ...voice, onCall: entries });
    expect(cmd({ type: "remove-from-call", party: true }, room(party, agent, colleague))).toEqual([]);
    expect(cmd({ type: "remove-from-call", contactId: "tier2" }, room(party, agent, colleague))).toEqual([]);
    // The agent would be alone: that is end-call.
    expect(cmd({ type: "remove-from-call", party: true }, room(party, agent))).toEqual(["command.removeFromCall.alone"]);
    expect(cmd({ type: "remove-from-call", contactId: "tier2" }, room(agent, colleague))).toEqual(["command.removeFromCall.alone"]);
    expect(cmd({ type: "remove-from-call", contactId: "tier9" }, room(party, agent, colleague))).toEqual(["command.removeFromCall.unknown"]);
    // Never the party and a contact at once.
    expect(cmd({ type: "remove-from-call", party: true, contactId: "tier2" }, room(party, agent, colleague))).toEqual(["command.removeFromCall.target"]);
    // Its own permission: offered without addToCall, and not implied by it.
    const removeOnly = { ...task({ capabilities: { removeFromCall: true } }), onCall: [party, agent, colleague] };
    expect(cmd({ type: "remove-from-call", party: true }, removeOnly)).toEqual([]);
    expect(cmd({ type: "add-to-call", dialId: "dial-4", contactId: "tier2" }, removeOnly)).toEqual(["command.capability.addToCall"]);
    const addOnly = { ...task({ capabilities: { addToCall: { destinations: "contacts-only" } } }), onCall: [party, agent, colleague] };
    expect(cmd({ type: "remove-from-call", party: true }, addOnly)).toEqual(["command.capability.removeFromCall"]);
    // Not offered, the permission is the only answer, whoever is on the call.
    expect(cmd({ type: "remove-from-call", party: true }, { ...addOnly, onCall: [party, agent] })).toEqual(["command.capability.removeFromCall"]);
    expect(cmd({ type: "remove-from-call", party: true }, { ...task({ capabilities: { removeFromCall: { lockedBy: "team" } } }), onCall: [party, agent, colleague] })).toEqual(["command.capability.locked"]);
  });
});

describe("an authentication refusal", () => {
  const refusal = { code: "omni.phone-not-permitted", message: "This agent is configured for a hardphone", retryable: false };
  it("validates the challenge a host must render", () => {
    const field = { name: "username", label: "Username", type: "text", required: true, autocomplete: "username" };
    const credentials = { flowId: "flow-1", method: "credentials", fields: [field] };
    const sso = { flowId: "flow-2", method: "browser-sso", authorizationUrl: "https://identity.example.com/authorize", browser: "system" };
    const check = (challenge: unknown) => rules(validateAuthenticationResult({ status: "interaction-required", challenge }, "start", "result", { levels: LEVELS }));
    expect(check(credentials)).toEqual([]);
    expect(check(sso)).toEqual([]);
    expect(check({ ...sso, browser: "omni" })).toEqual([]);
    expect(check({ ...credentials, fields: [] })).toEqual([]);
    expect(check({})).toEqual(["authentication.challenge.flowId", "authentication.challenge.method"]);
    expect(check({ ...credentials, flowId: " " })).toEqual(["authentication.challenge.flowId"]);
    expect(check({ ...credentials, fields: null })).toEqual(["authentication.challenge.fields"]);
    expect(check({ ...credentials, fields: [null] })).toEqual(["authentication.challenge.field.shape"]);
    for (const [key, value] of [["name", ""], ["label", ""], ["type", "number"], ["required", "yes"], ["autocomplete", 1]] as const) {
      expect(check({ ...credentials, fields: [{ ...field, [key]: value }] })).toEqual([`authentication.challenge.field.${key}`]);
    }
    expect(check({ ...credentials, fields: [field, field] })).toEqual(["authentication.challenge.field.unique"]);
    expect(check({ ...sso, authorizationUrl: "" })).toEqual(["authentication.challenge.authorizationUrl"]);
    expect(check({ ...sso, browser: "external" })).toEqual(["authentication.challenge.browser"]);
    expect(rules(validateAuthenticationResult({ status: "interaction-required", challenge: credentials, failure: refusal }, "start", "result", { levels: LEVELS }))).toEqual(["authentication.failure.unexpected"]);
    expect(rules(validateAuthenticationResult({ status: "rejected", failure: refusal, challenge: credentials }, "start", "result", { levels: LEVELS }))).toEqual(["authentication.challenge.unexpected"]);
    const violations = validateAuthenticationResult({ status: "interaction-required", challenge: { ...credentials, fields: [{ ...field, type: false }] } }, "start", "session.start", { levels: LEVELS });
    expect(violations[0]?.path).toBe("session.start.challenge.fields[0].type");
  });
  it("requires a finite non-negative retry delay", () => {
    for (const retryAfterMs of [0, 30000]) {
      expect(rules(validateAuthenticationFailure({ ...refusal, retryAfterMs }))).toEqual([]);
    }
    for (const retryAfterMs of [Infinity, -Infinity, NaN, -1, "500", null]) {
      expect(rules(validateAuthenticationFailure({ ...refusal, retryAfterMs }))).toEqual(["authentication.failure.retryAfterMs"]);
    }
  });
  it("names the phone the platform does not permit with the contract's code, never retryable", () => {
    expect(rules(validateAuthenticationFailure(refusal))).toEqual([]);
    expect(rules(validateAuthenticationFailure({ ...refusal, retryable: true }))).toEqual(["authentication.failure.phone.retryable"]);
    // An invented omni code is refused; a provider's own is not.
    expect(rules(validateAuthenticationFailure({ ...refusal, code: "omni.station-mismatch" }))).toEqual(["failure.code.unknown"]);
    expect(rules(validateAuthenticationFailure({ code: "acme.locked-out", message: "Locked", retryable: true, retryAfterMs: 30000 }))).toEqual([]);
    expect(rules(validateAuthenticationFailure({ code: "acme.locked-out", message: "Locked", retryable: true, retryAfterMs: -1 }))).toEqual(["authentication.failure.retryAfterMs"]);
    expect(rules(validateAuthenticationFailure({ code: "", message: "Locked", retryable: true }))).toEqual(["authentication.failure.code"]);
    expect(rules(validateAuthenticationFailure("locked"))).toEqual(["authentication.failure.shape"]);
  });

  it("holds start and complete to their answers", () => {
    expect(rules(validateAuthenticationResult({ status: "rejected", failure: refusal }, "start", "result", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationResult({ status: "rejected", failure: refusal }, "complete", "result", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationResult({ status: "rejected", failure: { ...refusal, retryable: true } }, "start", "result", { levels: LEVELS }))).toEqual(["authentication.failure.phone.retryable"]);
    expect(rules(validateAuthenticationResult({ status: "interaction-required", challenge: { flowId: "f1", method: "credentials", fields: [] } }, "start", "result", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationResult({ status: "interaction-required" }, "start", "result", { levels: LEVELS }))).toEqual(["authentication.result.challenge"]);
    expect(rules(validateAuthenticationResult({ status: "authenticated", identity: { id: "1042", displayName: "Asha Rao", timeZone: "Asia/Kolkata" }, capabilities: {} }, "complete", "result", { levels: LEVELS }))).toEqual([]);
    expect(rules(validateAuthenticationResult({ status: "authenticated", identity: { id: "1042", displayName: "Asha Rao" }, capabilities: {} }, "complete", "result", { levels: LEVELS }))).toEqual(["authentication.identity.timeZone"]);
    expect(rules(validateAuthenticationResult({ status: "authenticated", identity: { id: "1042", displayName: "Asha Rao", timeZone: "Asia/Kolkata" }, capabilities: {} }, "start", "result", { levels: LEVELS }))).toEqual(["authentication.result.status"]);
    expect(rules(validateAuthenticationResult("ok", "start", "result", { levels: LEVELS }))).toEqual(["authentication.result.shape"]);
  });
});

describe("how the agent hears the call", () => {
  it("has a voice manifest list its phones, and no other channel list any", () => {
    const m = (over: Record<string, unknown>) => rules(validateManifest(manifest(over)));
    expect(m({ phones: ["softphone"] })).toEqual([]);
    expect(m({ phones: ["hardphone"] })).toEqual([]);
    expect(m({ phones: ["softphone", "hardphone"] })).toEqual([]);
    expect(m({ phones: undefined })).toEqual(["manifest.phones.required"]);
    expect(m({ phones: [] })).toEqual(["manifest.phones.required"]);
    expect(m({ phones: ["handset"] })).toEqual(["manifest.phone"]);
    expect(m({ phones: ["softphone", "softphone"] })).toEqual(["manifest.phone.unique"]);
    expect(m({ channel: "chat", phones: ["softphone"] })).toEqual(["manifest.phones.channel"]);
    expect(m({ channel: "chat" })).toEqual([]);
  });

  it("holds the host's choice of phone to the manifest", () => {
    const voice = manifest({ phones: ["softphone"] });
    expect(rules(validatePhone("softphone", voice))).toEqual([]);
    expect(rules(validatePhone("hardphone", voice))).toEqual(["context.phone.unsupported"]);
    expect(rules(validatePhone("hardphone", manifest({ phones: ["softphone", "hardphone"] })))).toEqual([]);
    expect(rules(validatePhone("handset", voice))).toEqual(["context.phone"]);
    expect(rules(validatePhone(undefined, voice))).toEqual(["context.phone.required"]);
    expect(rules(validatePhone("softphone", manifest({ channel: "chat" })))).toEqual(["context.phone.unexpected"]);
    expect(rules(validatePhone(undefined, manifest({ channel: "chat" })))).toEqual([]);
  });
});

describe("the agent's day", () => {
  const user = { id: "1042", displayName: "Asha Rao", timeZone: "Asia/Kolkata" };
  const identity = (timeZone: unknown) =>
    rules(validateAuthenticationState({ status: "authenticated", identity: { ...user, timeZone }, capabilities: {}, expiresAt: "2026-08-21T12:00:00Z" }, "authentication", { levels: LEVELS }));

  it("carries an IANA zone on every identity, never absent", () => {
    expect(identity("Asia/Kolkata")).toEqual([]);
    expect(identity("America/Chicago")).toEqual([]);
    expect(identity(undefined)).toEqual(["authentication.identity.timeZone"]);
    // An offset or a made-up name is not a zone.
    expect(identity("+05:30")).toEqual(["authentication.identity.timeZone"]);
    expect(identity("Mars/Olympus")).toEqual(["authentication.identity.timeZone"]);
    expect(identity("")).toEqual(["authentication.identity.timeZone"]);
  });

  it("requires the host to state the agent's languages: at least one well-formed tag, none twice", () => {
    expect(rules(validateLanguages(["hi-IN", "en"]))).toEqual([]);
    expect(rules(validateLanguages(["zh-Hant-TW"]))).toEqual([]);
    // Any well-formed BCP 47 tag.
    expect(rules(validateLanguages(["en-US-u-ca-gregory", "de-x-private", "english"]))).toEqual([]);
    expect(rules(validateLanguages(["en-"]))).toEqual(["context.languages.tag"]);
    // A bare private-use tag names no language for anyone else to match.
    expect(rules(validateLanguages(["x-private"]))).toEqual(["context.languages.tag"]);
    expect(rules(validateLanguages(undefined))).toEqual(["context.languages"]);
    expect(rules(validateLanguages([]))).toEqual(["context.languages"]);
    expect(rules(validateLanguages("en"))).toEqual(["context.languages"]);
    expect(rules(validateLanguages(["en", "hi_IN"]))).toEqual(["context.languages.tag"]);
    expect(rules(validateLanguages(["en", ""]))).toEqual(["context.languages.tag"]);
    expect(rules(validateLanguages(["en-GB", "EN-gb"]))).toEqual(["context.languages.unique"]);
  });

  it("holds the host's connect-time zone to the same rule, and requires one", () => {
    expect(rules(validateTimeZone("Europe/London"))).toEqual([]);
    expect(rules(validateTimeZone(undefined))).toEqual(["context.timeZone"]);
    expect(rules(validateTimeZone("UTC+1"))).toEqual(["context.timeZone"]);
    expect(isTimeZone("Asia/Kolkata")).toBe(true);
    expect(isTimeZone("Asia/Nowhere")).toBe(false);
    // One zone under two names is one zone; two zones are two, whatever their offsets.
    expect(sameTimeZone("Asia/Kolkata", "Asia/Calcutta")).toBe(true);
    expect(sameTimeZone("Europe/Berlin", "Europe/Paris")).toBe(false);
    expect(sameTimeZone("Asia/Kolkata", undefined)).toBe(false);
  });
});

describe("preview: the agent presses Call", () => {
  const voice = { channel: "voice" };
  const at = "2026-08-21T09:02:00Z";
  const preview = (over: Record<string, unknown> = {}) => task({ capabilities: {}, phase: "preview", ...over });

  it("is a voice phase, and a dial the manifest must have an outcome for", () => {
    expect(rules(validateTask(preview(), { ...voice, levels: LEVELS }))).toEqual([]);
    for (const channel of ["chat", "email"]) {
      expect(rules(validateTask(preview({ channel }), { levels: LEVELS, channel }))).toEqual(["task.phase.channel"]);
    }
    const dialling = manifest({ dialOutcomes: ["answered", "no-answer"] });
    expect(rules(validateSnapshot(snapshot({ tasks: [preview()] }), dialling))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ tasks: [preview()] }), manifest()))).toEqual(["task.preview.dialOutcomes.required"]);
    // The control: the same manifest carries a confirmed task without complaint.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ capabilities: {}, phase: "confirmed" })] }), manifest()))).toEqual([]);
  });

  it("carries the deadline and what happens at it together, and only while previewing", () => {
    expect(rules(validateTask(preview({ previewEndsInSeconds: 120, atDeadline: "provider-dials" }), { ...voice, levels: LEVELS }))).toEqual([]);
    // The wrap left travels on the completing task.
    const wrapping = (over: Record<string, unknown>) => rules(validateTask(task({ phase: "completing", audio: "ended", onCall: [], completionMode: "provider-automatic", wrapAllowance: 60, ...over }), { ...voice, levels: LEVELS }));
    expect(wrapping({ wrapEndsInSeconds: 20 })).toEqual([]);
    expect(wrapping({ wrapEndsInSeconds: 0 })).toEqual([]);
    expect(wrapping({ wrapEndsInSeconds: undefined })).toEqual(["task.completing.wrapEndsInSeconds.required"]);
    for (const bad of ["soon", 1.5, -1]) expect(wrapping({ wrapEndsInSeconds: bad })).toEqual(["task.completing.wrapEndsInSeconds"]);
    // Past the expected wrap, the task says how far over it is.
    expect(wrapping({ completionMode: "agent-command", wrapAllowance: 120, wrapEndsInSeconds: 0, wrapOverSeconds: 0 })).toEqual([]);
    expect(wrapping({ completionMode: "agent-command", wrapAllowance: 120, wrapEndsInSeconds: 0 })).toEqual(["task.completing.wrapOverSeconds.required"]);
    expect(wrapping({ completionMode: "agent-command", wrapAllowance: undefined })).toEqual([]);
    expect(wrapping({ completionMode: "agent-command", wrapAllowance: undefined, wrapEndsInSeconds: 5 })).toEqual(["task.completing.wrapEndsInSeconds.unexpected"]);
    expect(rules(validateTask(task({ phase: "in-progress", completionMode: "provider-automatic", wrapAllowance: 60, wrapEndsInSeconds: 60 }), { ...voice, levels: LEVELS }))).toEqual(["task.completing.wrapEndsInSeconds.unexpected"]);
    expect(rules(validateTask(preview({ previewEndsInSeconds: 0, atDeadline: "waits" }), { ...voice, levels: LEVELS }))).toEqual([]);
    expect(rules(validateTask(preview({ previewEndsInSeconds: 120 }), { ...voice, levels: LEVELS }))).toEqual(["task.preview.atDeadline.required"]);
    expect(rules(validateTask(preview({ atDeadline: "provider-dials" }), { ...voice, levels: LEVELS }))).toEqual(["task.preview.previewEndsInSeconds.required"]);
    // Seconds left, whole and not negative.
    for (const bad of ["soon", at, 1.5, -1]) expect(rules(validateTask(preview({ previewEndsInSeconds: bad, atDeadline: "provider-dials" }), { ...voice, levels: LEVELS }))).toEqual(["task.preview.previewEndsInSeconds"]);
    expect(rules(validateTask(preview({ previewEndsInSeconds: 120, atDeadline: "dials" }), { ...voice, levels: LEVELS }))).toEqual(["task.preview.atDeadline"]);
    expect(rules(validateTask(task({ phase: "in-progress", previewEndsInSeconds: 120, atDeadline: "provider-dials" }), { ...voice, levels: LEVELS }))).toEqual(["task.preview.deadline.unexpected"]);
    // No deadline at all: the agent has as long as they need.
    expect(rules(validateTask(preview(), { ...voice, levels: LEVELS }))).toEqual([]);
  });
});

describe("the lead surface", () => {
  const user = { id: "L-9", displayName: "Lead", timeZone: "Asia/Kolkata" };
  const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY } };
  const signedIn = (capabilities: unknown) =>
    rules(validateAuthenticationState({ status: "authenticated", identity: user, capabilities, expiresAt: "2026-08-21T12:00:00Z" }, "authentication", { levels: LEVELS }));

  it("states the lead capabilities the session holds, each by presence, at least one", () => {
    expect(signedIn({ lead: EVERY_LEAD_CAPABILITY })).toEqual([]);
    expect(signedIn({ lead: EVERY_LEAD_CAPABILITY, breaks: true })).toEqual([]);
    // A lead may hold some capabilities or all.
    expect(signedIn({ lead: { join: true, decline: true, listen: true, coach: true, decideBreakRequest: true } })).toEqual([]);
    expect(signedIn({ lead: true })).toEqual(["authentication.capability.lead.shape"]);
    expect(signedIn({ lead: false })).toEqual(["authentication.capability.lead.shape"]);
    expect(signedIn({ lead: {} })).toEqual(["authentication.capability.lead.empty"]);
    expect(signedIn({ lead: { listen: false } })).toEqual(["authentication.capability.lead.value"]);
    expect(signedIn({ lead: { listen: true, telepathy: true } })).toEqual(["authentication.capability.lead.unknown"]);
    // Switching features and leaving a call need no capability.
    expect(signedIn({ lead: { listen: true, leave: true } })).toEqual(["authentication.capability.lead.unknown"]);
  });

  it("publishes the team while the feature is on, and nothing of it once the lead turned it off", () => {
    const team = { members: [{ id: "A-2", availability: "ready" }] };
    const on = { ...lead, leadFeatures: true };
    const off = { ...lead, leadFeatures: false };
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", on))).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", on))).toEqual(["team.required"]);
    // Not yet told, nothing is checked.
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", lead))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", lead))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ team }), manifest(), "snapshot", off))).toEqual(["team.unexpected"]);
    expect(rules(validateSnapshot(snapshot(), manifest(), "snapshot", off))).toEqual([]);
    const updated = (context: unknown) => rules(validateEventEnvelope(envelope({ type: "team-updated", team }), manifest(), "event", context as never));
    expect(updated(on)).toEqual([]);
    expect(updated(off)).toEqual(["event.team.features"]);
    expect(updated({ capabilities: {} })).toEqual(["event.team.capability", "team.unentitled"]);
    // The per-member events are held to the same session and the same switch.
    const member = (context: unknown) => rules(validateEventEnvelope(envelope({ type: "team-member-updated", member: { id: "A-2", availability: "ready" } }), manifest(), "event", context as never));
    expect(member(on)).toEqual([]);
    expect(member(off)).toEqual(["event.team.features"]);
    expect(member({ capabilities: {} })).toEqual(["event.team.capability"]);
    const removed = (context: unknown) => rules(validateEventEnvelope(envelope({ type: "team-member-removed", memberId: "A-2" }), manifest(), "event", context as never));
    expect(removed(on)).toEqual([]);
    expect(removed(off)).toEqual(["event.team.features"]);
    expect(removed({ ...on, self: "A-2" })).toEqual(["team.member.self"]);
  });

  it("carries the lead's audio as listening on the member", () => {
    const at = "2026-08-21T09:04:00Z";
    const on = (members: unknown[]) => rules(validateTeamMembers({ members }, "team", { ...lead, levels: LEVELS }));
    expect(on([{ id: "A-2", availability: "on-task", listening: [{ leadId: "L-9", assignmentId: "alloc-42", mode: "listen", since: at }] }])).toEqual([]);
  });

  it("answers the one lead method as every provider method answers", () => {
    const failure = { code: "omni.capability-not-enabled", message: "Not a lead", retryable: false };
    expect(rules(validateResult({ status: "applied" }, "executeTeam"))).toEqual([]);
    expect(rules(validateResult({ status: "failed", failure }, "executeTeam"))).toEqual([]);
  });
});

describe("protocol-version interoperability", () => {
  it("is checked on the manifest, as the guide's validator table promises", () => {
    // A manifest with no version this package speaks is refused.
    expect(rules(validateManifest(manifest({ supportedProtocolVersions: [99] })))).toContain("manifest.supportedProtocolVersions.interoperable");
    // Controls: this version among others is fine, and a bad entry is reported as such.
    expect(rules(validateManifest(manifest({ supportedProtocolVersions: [99, 1] })))).toEqual([]);
    expect(rules(validateManifest(manifest({ supportedProtocolVersions: [1, 1.5] })))).toEqual(["manifest.supportedProtocolVersions.value"]);
  });
});

describe("validateTask capabilitySource", () => {
  const voice = { channel: "voice" };
  const rules = (t: unknown) => validateTask(t, { ...voice, levels: LEVELS }).map(v => v.rule);

  it("requires the task to say where its capabilities came from, and closes the set", () => {
    for (const source of ["queue", "dialer", "nobody", "not-yet-read"]) expect(rules(task({ capabilitySource: source }))).toEqual([]);
    // One spelling: dialler is refused.
    expect(rules(task({ capabilitySource: "dialler" }))).toEqual(["task.capabilitySource"]);
    expect(rules(task({ capabilitySource: undefined }))).toEqual(["task.capabilitySource"]);
    expect(rules(task({ capabilitySource: "Unreadable" }))).toEqual(["task.capabilitySource"]);
  });

  it("holds not-yet-read terms to no shape of their own: what the provider will honour is what it publishes", () => {
    expect(rules(task({ capabilitySource: "not-yet-read", capabilities: {} }))).toEqual([]);
    expect(rules(task({ capabilitySource: "not-yet-read", capabilities: { hold: true, endCall: true } }))).toEqual([]);
    expect(rules(task({ capabilitySource: "queue", capabilities: {} }))).toEqual([]);
  });
});

describe("outcomes on every channel", () => {
  it("accepts an outcome policy and a complete that names its code", () => {
    const outcomes = { required: true, codes: [{ id: "resolved", label: "Resolved" }] };
    for (const channel of ["voice", "chat", "email"] as const) {
      const current = task({ channel, phase: "completing", capabilities: { outcomes } });
      expect(validateTask(current, { levels: LEVELS, channel })).toEqual([]);
      expect(validateTaskCommand({ type: "complete", outcome: "resolved" }, current, "command", { levels: LEVELS })).toEqual([]);
    }
  });
});

describe("validateNextCall, validateLinedUp and validatePhoneState, each on its own", () => {
  const at = "2026-08-21T09:00:00Z";
  it("takes the agent's standing ask for the next call: since when, and nothing else", () => {
    expect(validateNextCall({ since: at })).toEqual([]);
    expect(rules(validateNextCall({ since: "soon" }))).toEqual(["nextCall.since"]);
    expect(rules(validateNextCall({ since: at, assignmentId: "alloc-1" }))).toEqual(["nextCall.field"]);
    expect(rules(validateNextCall("now"))).toEqual(["nextCall.shape"]);
  });
  it("takes a call lined up in the agent's own queue, its caller held to the same contact rules", () => {
    const lined = { party: { name: "Priya S" }, queue: "Billing", queuedSince: at, since: at, release: true };
    expect(validateLinedUp(lined, LEVELS)).toEqual([]);
    expect(validateLinedUp({ since: at }, LEVELS)).toEqual([]);
    expect(rules(validateLinedUp({ ...lined, release: false }, LEVELS))).toEqual(["linedUp.release"]);
    expect(rules(validateLinedUp({ ...lined, queue: "" }, LEVELS))).toEqual(["linedUp.queue"]);
    expect(rules(validateLinedUp({ ...lined, since: undefined }, LEVELS))).toEqual(["linedUp.since"]);
    expect(rules(validateLinedUp({ ...lined, ringing: true }, LEVELS))).toEqual(["linedUp.field"]);
    expect(rules(validateLinedUp({ ...lined, party: { name: "" } }, LEVELS))).toContain("contact.name");
    expect(rules(validateLinedUp(null, LEVELS))).toEqual(["linedUp.shape"]);
  });
  it("takes the phone as the platform sees it", () => {
    expect(validatePhoneState({ phone: "hardphone", status: "ready", channels: [] })).toEqual([]);
    expect(validatePhoneState({ phone: "softphone", status: "ready", channels: [{ state: "active", since: at, assignmentId: "alloc-42" }] })).toEqual([]);
    expect(rules(validatePhoneState({ phone: "hardphone", status: "asleep", channels: [] }))).toContain("phone.status");
    expect(rules(validatePhoneState({ phone: "softphone", status: "ready", muted: true, channels: [] }))).toEqual(["phone.muted.softphone"]);
    expect(rules(validatePhoneState("ready"))).toEqual(["phone.shape"]);
  });
});

describe("every refusal of the wrong shape names its rule", () => {
  // Each row: the broken input, the whole input, and the rule.
  const t = (over: Record<string, unknown>) => validateTask(task(over), { levels: LEVELS, channel: "voice" });
  const m = (over: Record<string, unknown>) => validateManifest(manifest(over));
  const snap = (over: Record<string, unknown>) => validateSnapshot(snapshot(over), manifest({ idleCapabilities: { contacts: true, calendar: true } }));
  const ev = (event: Record<string, unknown>) => validateEventEnvelope(envelope(event), manifest({ idleCapabilities: { calendar: true } }));
  const at = "2026-08-21T09:00:00Z";
  const summary = { title: { en: "Voice" }, waitingCount: 0, updatedAt: at, metrics: [] };
  const breakOn = { status: "on-break", type: "break", canRequestBreak: false, activeReasonId: "lunch", reasons: [{ id: "lunch", label: "Lunch", kind: "meal" }] };
  const rows: [string, () => ProtocolViolation[], () => ProtocolViolation[], string][] = [
    ["contact attributes", () => validateContact({ name: "A", attributes: "x" }, LEVELS), () => validateContact({ name: "A", attributes: [] }, LEVELS), "attributes.shape"],
    ["contact attribute", () => validateContact({ name: "A", attributes: ["x"] }, LEVELS), () => validateContact({ name: "A", attributes: [] }, LEVELS), "attribute.shape"],
    ["scheduled activity", () => validateScheduledActivity("x", LEVELS), () => validateScheduledActivity({ id: "cb-1", title: "Follow-up", startsAt: at, endsAt: at }, LEVELS), "activity.shape"],
    ["idle capabilities", () => m({ idleCapabilities: "x" }), () => m({ idleCapabilities: { contacts: true } }), "manifest.idleCapabilities.shape"],
    ["personal browser", () => m({ idleCapabilities: { personalBrowser: "x" } }), () => m({ idleCapabilities: {} }), "manifest.personalBrowser.shape"],
    ["personal browser list", () => m({ idleCapabilities: { personalBrowser: { access: { mode: "allow-list", allowList: "x" } } } }),
      () => m({ idleCapabilities: { personalBrowser: { access: { mode: "allow-list", allowList: ["crm.example.com"] } } } }), "manifest.personalBrowser.access.list"],
    ["dial", () => m({ idleCapabilities: { dial: "x" } }), () => m({ idleCapabilities: { dial: { destinations: "any-number" } }, dialOutcomes: ["answered"] }), "manifest.dial.shape"],
    ["labels", () => validateLabels("x"), () => validateLabels({}), "labels.shape"],
    ["phase labels", () => validateLabels({ phases: "x" }), () => validateLabels({ phases: {} }), "labels.phases.shape"],
    ["task type labels", () => validateLabels({ taskTypes: "x" }), () => validateLabels({ taskTypes: {} }), "labels.taskTypes.shape"],
    ["add-to-call destinations", () => t({ capabilities: { addToCall: { destinations: "anyone" } } }), () => t({ capabilities: { addToCall: { destinations: "contacts-only" } } }), "task.addToCall.destinations"],
    ["outcomes", () => t({ capabilities: { outcomes: "x" } }), () => t({ capabilities: { outcomes: true } }), "task.outcomes.shape"],
    ["outcome code", () => t({ capabilities: { outcomes: { codes: ["x"] } } }), () => t({ capabilities: { outcomes: { codes: [{ id: "resolved", label: "Resolved" }] } } }), "task.outcome.shape"],
    ["task attributes", () => t({ attributes: "x" }), () => t({ attributes: [] }), "task.attributes.shape"],
    ["task attribute", () => t({ attributes: ["x"] }), () => t({ attributes: [{ key: "k", type: "text", value: "v" }] }), "task.attribute.shape"],
    ["task attribute label", () => t({ attributes: [{ key: "k", type: "text", value: "v", label: "" }] }), () => t({ attributes: [{ key: "k", type: "text", value: "v", label: "Plan" }] }), "task.attribute.label"],
    ["history step", () => t({ history: { steps: ["x"] } }), () => t({ history: { steps: [] } }), "task.history.entry"],
    ["on the call", () => t({ onCall: "x" }), () => t({ onCall: [] }), "task.onCall.shape"],
    ["lead assist", () => t({ capabilities: { leadAssist: true }, leadAssist: "x" }), () => t({ capabilities: { leadAssist: true } }), "task.leadAssist.shape"],
    ["taken over", () => t({ takenOver: "x" }), () => t({ takenOver: { memberId: "A-1", since: at } }), "task.takenOver.shape"],
    ["ban", () => snap({ break: { ...breakOn, type: "ban", activeReasonId: undefined, ban: "x" } }), () => snap({ break: { ...breakOn, type: "ban", activeReasonId: undefined, ban: { by: "M-1" } } }), "ban.shape"],
    ["break reasons", () => snap({ break: { status: "not-requested", canRequestBreak: true, reasons: "x" } }), () => snap({}), "break.reasons.shape"],
    ["break reason", () => snap({ break: { status: "not-requested", canRequestBreak: true, reasons: ["x"] } }), () => snap({}), "break.reason.shape"],
    ["team", () => validateTeamMembers("x", "team", { levels: LEVELS }), () => validateTeamMembers({ members: [] }, "team", { levels: LEVELS }), "team.shape"],
    ["snapshot contacts", () => snap({ contacts: "x" }), () => snap({ contacts: [] }), "snapshot.contacts.shape"],
    ["snapshot calendar", () => snap({ calendar: "x" }), () => snap({ calendar: [] }), "snapshot.calendar.shape"],
    ["task-ended outcome", () => ev({ type: "task-ended", assignmentId: "alloc-42", outcome: "x" }), () => ev({ type: "task-ended", assignmentId: "alloc-42", outcome: { type: "completed", by: "agent" } }), "event.taskEnded.outcome.shape"],
    ["queue summary", () => ev({ type: "queue-summary", summary: "x" }), () => ev({ type: "queue-summary", summary }), "event.summary.shape"],
    ["summary subtitle", () => ev({ type: "queue-summary", summary: { ...summary, subtitle: "Main line" } }), () => ev({ type: "queue-summary", summary: { ...summary, subtitle: { en: "Main line" } } }), "event.summary.subtitle"],
    ["summary metrics", () => ev({ type: "queue-summary", summary: { ...summary, metrics: "x" } }), () => ev({ type: "queue-summary", summary }), "event.summary.metrics.shape"],
    ["summary metric", () => ev({ type: "queue-summary", summary: { ...summary, metrics: ["x"] } }), () => ev({ type: "queue-summary", summary }), "event.summary.metric.shape"],
    ["announcement html", () => ev({ type: "announcement", text: "Hello", announcedAt: at, html: 5 }), () => ev({ type: "announcement", text: "Hello", announcedAt: at, html: "<p>Hello</p>" }), "event.announcement.html"],
    ["calendar event", () => ev({ type: "calendar-updated", calendar: "x" }), () => ev({ type: "calendar-updated", calendar: [] }), "event.calendar.shape"],
    ["user details", () => validateUserDetails("x", []), () => validateUserDetails([], []), "getUserDetails.shape"],
    ["recording outcome", () => validateRecordingOutcome(null, [], [], undefined), () => validateRecordingOutcome({ type: "recording", action: "stop", recordingId: "r" }, [], [], undefined), "recording.outcome.shape"],
  ];
  for (const [name, broken, whole, rule] of rows) {
    it(`${name}: ${rule}`, () => {
      expect(rules(broken())).toContain(rule);
      expect(rules(whole())).not.toContain(rule);
    });
  }
});

describe("validateRedirectUri", () => {
  it("takes RFC 8252's three fixed forms, and refuses a scheme or host an issuer would", () => {
    const check = (uri: unknown) => rules(validateRedirectUri(uri));
    expect(check("https://agent.example.com/auth/acme-voice")).toEqual([]);
    expect(check("com.example.omni:/auth/acme-voice")).toEqual([]);
    expect(check("http://127.0.0.1:53127/auth/acme-voice")).toEqual([]);
    expect(check("http://[::1]:53127/auth/acme-voice")).toEqual([]);
    // A private-use scheme must be a reverse domain.
    expect(check("omni-agent://auth/acme-voice/auth-42")).toEqual(["redirectUri.scheme"]);
    // Plain http only to a loopback literal.
    expect(check("http://localhost:53127/auth/acme-voice")).toEqual(["redirectUri.http"]);
    expect(check("http://agent.example.com/auth/acme-voice")).toEqual(["redirectUri.http"]);
    expect(check("https://agent.example.com/auth/acme-voice#done")).toEqual(["redirectUri.fragment"]);
    expect(check("com.example.omni:/auth#x")).toEqual(["redirectUri.fragment"]);
    expect(check("/auth/acme-voice")).toEqual(["redirectUri"]);
    expect(check("")).toEqual(["redirectUri"]);
    expect(check(undefined)).toEqual(["redirectUri"]);
  });
});

describe("every screen counts a call from the provider's answer", () => {
  const voice = { channel: "voice", levels: LEVELS };
  const answered = { step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" };
  const check = (over: Record<string, unknown>, context: { channel: string; levels: string[] } = voice) =>
    rules(validateTask(task(over), context));

  it("requires a call under way to carry its answered step, and nothing else to", () => {
    for (const phase of ["in-progress", "paused"]) {
      expect(check({ phase, history: { steps: [answered] } })).toEqual([]);
      expect(check({ phase, history: { steps: [] } })).toEqual(["task.history.answered.required"]);
      expect(check({ phase, history: undefined })).toEqual(["task.history.answered.required"]);
      // Another step does not stand in for the answer.
      expect(check({ phase, history: { steps: [{ step: "queued", at: "2026-08-21T08:59:00Z", seconds: 60 }] } })).toEqual(["task.history.answered.required"]);
    }
    // A call in wrap is over, so no timer runs on it.
    expect(check({ phase: "completing", history: undefined })).toEqual([]);
    // Off voice, the rule is not asked.
    expect(check({ channel: "chat", taskType: "Chat", phase: "in-progress", history: undefined, capabilities: {} }, { channel: "chat", levels: LEVELS })).toEqual([]);
  });

  it("asks for the provider's clock wherever a call under way carries its answer or a leg still running", () => {
    const at = "2026-08-21T09:00:00Z";
    const wrapUp = { phase: "completing", audio: "ended", onCall: [] };
    // A task with no instant to count from needs no clock.
    expect(rules(validateSnapshot(snapshot({ tasks: [task(wrapUp)] }), manifest()))).toEqual([]);
    // An answer on a call in wrap needs no clock.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ ...wrapUp, history: { steps: [answered] } })] }), manifest()))).toEqual([]);
    // The same answer on a call under way does.
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ history: { steps: [answered] } })] }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [task({ history: { steps: [answered] } })], providerTime: CLOCK }), timed()))).toEqual([]);
    // So does a running hold; a closed one does not.
    const holding = (seconds?: number) => task({ phase: "paused", history: { steps: [answered, { step: "held", at: "2026-08-21T09:01:00Z", by: "A-12", ...(seconds === undefined ? {} : { seconds }) }] } });
    expect(rules(validateSnapshot(snapshot({ tasks: [holding()] }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ tasks: [holding()], providerTime: CLOCK }), timed()))).toEqual([]);
    // The same on an event, and on a lead's copy of the member's call.
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: task() }), manifest()))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: task() }), timed()))).toEqual([]);
    const member = { id: "A-2", availability: "on-task", tasks: [{ assignmentId: "alloc-7", title: "Billing call", channel: "voice", taskType: "Billing", phase: "in-progress", history: { steps: [answered] } }] };
    const lead = { capabilities: { lead: EVERY_LEAD_CAPABILITY }, leadFeatures: true };
    expect(rules(validateSnapshot(snapshot({ team: { members: [member] } }), manifest(), "snapshot", lead))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateSnapshot(snapshot({ team: { members: [member] }, providerTime: at }), timed(), "snapshot", lead))).toEqual([]);
  });

  it("lets another system close a task in wrap-up, named as agents know it or not at all", () => {
    const wrap = (over: Record<string, unknown>) =>
      check({ phase: "completing", audio: "ended", onCall: [], completionMode: "agent-command", ...over });
    expect(wrap({ externalClosure: { system: "the CRM" } })).toEqual([]);
    expect(wrap({ externalClosure: {} })).toEqual([]);
    expect(wrap({ externalClosure: { system: "" } })).toEqual(["task.externalClosure.system"]);
    expect(wrap({ externalClosure: { system: "the CRM", inSeconds: 60 } })).toEqual(["task.externalClosure.field"]);
    expect(wrap({ externalClosure: "the CRM" })).toEqual(["task.externalClosure.shape"]);
    // Before the call ends there is nothing for another system to close.
    expect(check({ phase: "in-progress", externalClosure: {} })).toEqual(["task.externalClosure.phase"]);
  });

  it("names the group a borrowed task was lent from, and nothing on work not borrowed", () => {
    const lent = (lentFrom: unknown, channel = "voice") => rules(validateTask(task({ lentFrom, channel }), { levels: LEVELS, channel }));
    expect(lent({ name: "North" })).toEqual([]);
    expect(lent({ name: "North" }, "chat")).toEqual([]);
    expect(lent({ name: "" })).toEqual(["task.lentFrom.name"]);
    expect(lent({})).toEqual(["task.lentFrom.name"]);
    expect(lent({ name: "North", id: "c-2" })).toEqual(["task.lentFrom.field"]);
    expect(lent("North")).toEqual(["task.lentFrom.shape"]);
  });

  it("says when a task entered wrap, once the provider knows it", () => {
    const wrap = (over: Record<string, unknown>) =>
      check({ phase: "completing", audio: "ended", onCall: [], completionMode: "agent-command", ...over });
    expect(wrap({ completingSince: "2026-08-21T09:05:00Z" })).toEqual([]);
    // Not yet known: no time in wrap, and nothing guessed.
    expect(wrap({})).toEqual([]);
    for (const bad of ["09:05", "2026-08-21T09:05:00", 1755767100]) expect(wrap({ completingSince: bad })).toEqual(["task.completingSince"]);
    expect(check({ phase: "in-progress", completingSince: "2026-08-21T09:05:00Z" })).toEqual(["task.completingSince.unexpected"]);
  });

  it("says how far over the expected wrap a task is, once none is left", () => {
    const wrap = (over: Record<string, unknown>) =>
      check({ phase: "completing", audio: "ended", onCall: [], completionMode: "agent-command", wrapAllowance: 60, ...over });
    expect(wrap({ wrapEndsInSeconds: 0, wrapOverSeconds: 0 })).toEqual([]);
    expect(wrap({ wrapEndsInSeconds: 0, wrapOverSeconds: 95 })).toEqual([]);
    expect(wrap({ wrapEndsInSeconds: 0 })).toEqual(["task.completing.wrapOverSeconds.required"]);
    for (const bad of [1.5, -1, "late"]) expect(wrap({ wrapEndsInSeconds: 0, wrapOverSeconds: bad })).toEqual(["task.completing.wrapOverSeconds"]);
    // No overrun while wrap is left, nor under provider-automatic.
    expect(wrap({ wrapEndsInSeconds: 20 })).toEqual([]);
    expect(wrap({ wrapEndsInSeconds: 20, wrapOverSeconds: 5 })).toEqual(["task.completing.wrapOverSeconds.unexpected"]);
    expect(wrap({ completionMode: "provider-automatic", wrapEndsInSeconds: 0 })).toEqual([]);
    expect(wrap({ completionMode: "provider-automatic", wrapEndsInSeconds: 0, wrapOverSeconds: 5 })).toEqual(["task.completing.wrapOverSeconds.unexpected"]);
    expect(check({ phase: "in-progress", wrapOverSeconds: 5 })).toEqual(["task.completing.wrapOverSeconds.unexpected"]);
    // A lead's copy without a mode is not held to the overrun.
    const onTeam = (over: Record<string, unknown>) => rules(validateTeamMembers({ members: [{ id: "A-2", availability: "on-task", tasks: [{
      assignmentId: "alloc-7", title: "Billing call", channel: "voice", taskType: "Billing", phase: "completing", wrapAllowance: 60, wrapEndsInSeconds: 0, ...over,
    }] }] }, "team", { levels: LEVELS }));
    expect(onTeam({ wrapOverSeconds: 30 })).toEqual([]);
    expect(onTeam({})).toEqual([]);
    expect(onTeam({ completionMode: "agent-command" })).toEqual(["task.completing.wrapOverSeconds.required"]);
    expect(onTeam({ wrapOverSeconds: 1.5 })).toEqual(["task.completing.wrapOverSeconds"]);
  });
});

describe("validateCallHistory", () => {
  const request = { since: "2026-12-01T00:00:00Z", limit: 3 };
  const answered = { id: "c-2", direction: "inbound", party: { number: "+14155550100" }, startedAt: "2026-12-03T10:00:00Z", answered: true, talkSeconds: 95 };
  const missed = { id: "c-1", direction: "inbound", party: { number: "+14155550101" }, startedAt: "2026-12-02T09:00:00+05:30", answered: false };
  const page = (calls: unknown[], extra: Record<string, unknown> = {}) => ({ status: "page", calls, ...extra });
  const of = (result: unknown) => rules(validateCallHistory(result, request, LEVELS));

  it("takes a whole page, a last page, an empty one and a failure", () => {
    expect(of(page([answered, missed], { next: "cursor-1" }))).toEqual([]);
    expect(of(page([{ ...answered, direction: "outbound" }, { ...missed, direction: undefined, answered: undefined }]))).toEqual([]);
    expect(of(page([]))).toEqual([]);
    expect(of({ status: "failed", failure: { code: "omni.capability-not-enabled", message: "Call history is off", retryable: false } })).toEqual([]);
    expect(of({ status: "failed", failure: { code: "omni.no-such-code", message: "x", retryable: false } })).toEqual(["failure.code.unknown"]);
  });

  it("names each broken part of a page", () => {
    const cases: [unknown, string][] = [
      ["x", "callHistory.shape"],
      [{ status: "page" }, "callHistory.calls"],
      [page([], { next: "" }), "callHistory.next"],
      [page([answered, missed, { ...missed, id: "c-0" }, { ...missed, id: "c-00" }]), "callHistory.limit"],
      [page(["x"]), "callHistory.call.shape"],
      [page([{ ...answered, id: "" }]), "callHistory.call.id"],
      [page([answered, { ...missed, id: "c-2" }]), "callHistory.call.id.unique"],
      [page([{ ...answered, direction: "in" }]), "callHistory.call.direction"],
      [page([{ ...answered, party: "x" }]), "contact.shape"],
      [page([{ ...missed, answered: "no" }]), "callHistory.call.answered"],
      [page([{ ...answered, direction: "internal" }]), "callHistory.call.direction"],
      [page([{ ...answered, startedAt: "2026-12-03T10:00:00" }]), "callHistory.call.startedAt"],
      [page([{ ...answered, startedAt: "2026-11-30T23:59:59Z" }]), "callHistory.call.since"],
      [page([missed, answered]), "callHistory.order"],
      [page([{ ...missed, talkSeconds: 0 }]), "callHistory.call.talkSeconds.answered"],
      [page([{ ...answered, talkSeconds: 1.5 }]), "callHistory.call.talkSeconds"],
    ];
    for (const [broken, rule] of cases) expect(of(broken), rule).toEqual([rule]);
  });

  it("calls a call missed only when it came in and was not answered", () => {
    expect(isMissedCall({ direction: "inbound", answered: false })).toBe(true);
    expect(isMissedCall({ direction: "inbound", answered: true })).toBe(false);
    expect(isMissedCall({ direction: "outbound", answered: false })).toBe(false);
    expect(isMissedCall({ answered: false })).toBe(false);
    expect(isMissedCall({ direction: "inbound" })).toBe(false);
  });

  it("is a voice capability, declared by presence", () => {
    const voice = { ...manifest(), idleCapabilities: { callHistory: true } };
    expect(rules(validateManifest(voice))).toEqual([]);
    expect(rules(validateManifest({ ...voice, idleCapabilities: { callHistory: false } }))).toEqual(["manifest.idleCapability.value"]);
  });
});

describe("colleague chat", () => {
  const self = "A-1";
  const message = { id: "m-2", from: "A-2", sentAt: "2026-12-03T10:00:00Z", text: "Can you take the Lee callback?" };
  const direct = { id: "dm-1", kind: "direct", members: ["A-2"], unread: 1, lastMessage: message, send: true };
  const team = { id: "team-1", kind: "team", title: "Team North", members: ["A-2", "A-3"], unread: 0 };
  const chat = (over: Record<string, unknown> = {}) => ({ colleagues: ["A-2", "A-3"], conversations: [direct, team], ...over });
  const declaring = manifest({ idleCapabilities: { colleagueChat: {} } });
  const read = (value: unknown, context: Record<string, unknown> = { self }) =>
    rules(validateSnapshot(snapshot({ colleagueChat: value }), declaring, "snapshot", context));

  it("is carried on every snapshot under the capability, and on none without it", () => {
    expect(read(chat())).toEqual([]);
    expect(read({ colleagues: [], conversations: [] })).toEqual([]);
    expect(rules(validateSnapshot(snapshot(), declaring))).toEqual(["snapshot.colleagueChat.required"]);
    expect(rules(validateSnapshot(snapshot(), manifest()))).toEqual([]);
    expect(rules(validateSnapshot(snapshot({ colleagueChat: chat() }), manifest()))).toEqual(["snapshot.colleagueChat.capability"]);
    expect(rules(validateManifest(manifest({ channel: "chat", idleCapabilities: { colleagueChat: {} } })))).toEqual([]);
    expect(rules(validateManifest(manifest({ idleCapabilities: { colleagueChat: { history: true } } })))).toEqual([]);
    expect(rules(validateManifest(manifest({ idleCapabilities: { colleagueChat: true } })))).toEqual(["manifest.colleagueChat.shape"]);
    expect(rules(validateManifest(manifest({ idleCapabilities: { colleagueChat: { history: false } } })))).toEqual(["manifest.colleagueChat.history"]);
  });

  it("names each broken part of the chat", () => {
    const cases: [unknown, string][] = [
      ["x", "colleagueChat.shape"],
      [chat({ colleagues: "A-2" }), "colleagueChat.colleagues"],
      [chat({ conversations: undefined }), "colleagueChat.conversations"],
      [chat({ colleagues: [""] }), "colleagueChat.colleague"],
      [chat({ colleagues: ["A-2", "A-2"] }), "colleagueChat.colleague.unique"],
      [chat({ colleagues: ["A-2", self] }), "colleagueChat.colleague.self"],
      [chat({ conversations: [direct, direct] }), "colleagueChat.conversation.id.unique"],
      [chat({ conversations: ["x"] }), "colleagueChat.conversation.shape"],
      [chat({ conversations: [{ ...direct, id: "" }] }), "colleagueChat.conversation.id"],
      [chat({ conversations: [{ ...direct, kind: "channel" }] }), "colleagueChat.conversation.kind"],
      [chat({ conversations: [{ ...team, members: [] }] }), "colleagueChat.conversation.members"],
      [chat({ conversations: [{ ...team, members: ["A-2", self] }] }), "colleagueChat.conversation.members"],
      [chat({ conversations: [{ ...team, title: "" }] }), "colleagueChat.conversation.title"],
      [chat({ conversations: [{ ...direct, members: ["A-2", "A-3"] }] }), "colleagueChat.conversation.direct"],
      [chat({ conversations: [{ ...direct, title: "Asha" }] }), "colleagueChat.conversation.direct"],
      [chat({ conversations: [{ ...direct, unread: -1 }] }), "colleagueChat.conversation.unread"],
      [chat({ conversations: [{ ...direct, unread: 1.5 }] }), "colleagueChat.conversation.unread"],
      [chat({ conversations: [{ ...direct, send: false }] }), "colleagueChat.conversation.send"],
      [chat({ conversations: [{ ...direct, lastMessage: "x" }] }), "colleagueChat.message.shape"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, id: "" } }] }), "colleagueChat.message.id"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, from: "A-9" } }] }), "colleagueChat.message.from"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, sentAt: "2026-12-03T10:00:00" } }] }), "colleagueChat.message.sentAt"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, text: "" } }] }), "colleagueChat.message.text"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, sendId: "" } }] }), "colleagueChat.message.sendId"],
      [chat({ conversations: [{ ...direct, lastMessage: { ...message, language: "" } }] }), "colleagueChat.message.language"],
    ];
    for (const [broken, rule] of cases) expect(read(broken), rule).toEqual([rule]);
    // The signed-in user's own message is from a member of every conversation they are in.
    expect(read(chat({ conversations: [{ ...direct, lastMessage: { ...message, from: self, sendId: "s-1" } }] }))).toEqual([]);
  });

  it("lets send alone decide who posts, on any kind", () => {
    const posting = chat({ conversations: [{ ...team, send: true }] });
    expect(read(posting, { self, capabilities: {} })).toEqual([]);
  });

  it("carries receipts on the agent's own messages, one per recipient", () => {
    const mine = { ...message, id: "m-3", from: self, receipts: [{ userId: "A-2", state: "read" }, { userId: "A-3", state: "not-delivered", reason: "Expired" }] };
    const at = (lastMessage: unknown) => read(chat({ conversations: [{ ...team, lastMessage }] }));
    expect(at(mine)).toEqual([]);
    expect(at({ ...mine, receipts: [] })).toEqual([]);
    const cases: [unknown, string][] = [
      [{ ...message, receipts: [] }, "colleagueChat.receipt.own"],
      [{ ...mine, receipts: "read" }, "colleagueChat.receipts"],
      [{ ...mine, receipts: ["x"] }, "colleagueChat.receipts"],
      [{ ...mine, receipts: [{ userId: "", state: "read" }] }, "colleagueChat.receipt.userId"],
      [{ ...mine, receipts: [{ userId: "A-9", state: "read" }] }, "colleagueChat.receipt.userId"],
      [{ ...mine, receipts: [{ userId: "A-2", state: "read" }, { userId: "A-2", state: "delivered" }] }, "colleagueChat.receipt.unique"],
      [{ ...mine, receipts: [{ userId: "A-2", state: "seen" }] }, "colleagueChat.receipt.state"],
      [{ ...mine, receipts: [{ userId: "A-2", state: "delivered", reason: "Expired" }] }, "colleagueChat.receipt.reason"],
      [{ ...mine, receipts: [{ userId: "A-2", state: "not-delivered", reason: "" }] }, "colleagueChat.receipt.reason"],
    ];
    for (const [broken, rule] of cases) expect(at(broken), rule).toEqual([rule]);
  });

  it("names the members typing now, never the agent", () => {
    const at = (typing: unknown) => read(chat({ conversations: [{ ...team, typing }] }));
    expect(at(["A-2"])).toEqual([]);
    expect(at([])).toEqual([]);
    expect(at([self])).toEqual(["colleagueChat.conversation.typing.self"]);
    expect(at(["A-9"])).toEqual(["colleagueChat.conversation.typing"]);
    expect(at("A-2")).toEqual(["colleagueChat.conversation.typing"]);
  });

  it("holds a search to its request", () => {
    const of = (result: unknown) => rules(validateColleagueSearch(result, { limit: 2 }, self));
    expect(of({ status: "found", colleagues: ["A-2", "A-7"] })).toEqual([]);
    expect(of({ status: "found", colleagues: [] })).toEqual([]);
    expect(of({ status: "failed", failure: { code: "omni.unavailable", message: "Directory is down", retryable: true } })).toEqual([]);
    expect(of({ status: "people" })).toEqual(["colleagueChat.search.result"]);
    expect(of({ status: "found", colleagues: ["A-2", "A-3", "A-4"] })).toEqual(["colleagueChat.search.limit"]);
    expect(of({ status: "found", colleagues: [self] })).toEqual(["colleagueChat.colleague.self"]);
    expect(of({ status: "found", colleagues: ["A-2", "A-2"] })).toEqual(["colleagueChat.colleague.unique"]);
  });

  it("holds a typing request and its answer", () => {
    const of = (request: unknown, result: unknown) => rules(validateColleagueTyping(request, result));
    expect(of({ conversationId: "dm-1", typing: true }, { status: "applied" })).toEqual([]);
    expect(of({ conversationId: "dm-1", typing: "yes" }, { status: "applied" })).toEqual(["colleagueChat.typing.request"]);
    expect(of({ conversationId: "", typing: false }, { status: "applied" })).toEqual(["colleagueChat.conversation.id"]);
    expect(of({ conversationId: "dm-1", typing: false }, { status: "typed" })).toEqual(["colleagueChat.typing.result"]);
  });

  it("emits its events only under the capability, each checked as the snapshot is", () => {
    const on = (event: unknown, m: unknown) => rules(validateEventEnvelope(envelope(event), m, "event", { self }));
    const events = [
      { type: "colleagues-updated", colleagues: ["A-2"] },
      { type: "conversation-updated", conversation: direct, message },
      { type: "conversation-removed", conversationId: "dm-1" },
    ];
    for (const event of events) {
      expect(on(event, declaring)).toEqual([]);
      expect(on(event, manifest())).toEqual(["event.colleagueChat.capability"]);
    }
    expect(on({ type: "colleagues-updated", colleagues: [self] }, declaring)).toEqual(["colleagueChat.colleague.self"]);
    expect(on({ type: "conversation-updated", conversation: direct, message: { ...message, from: "A-9" } }, declaring)).toEqual(["colleagueChat.message.from"]);
    expect(on({ type: "conversation-removed", conversationId: "" }, declaring)).toEqual(["colleagueChat.conversation.id"]);
  });

  it("holds a send to the chat as published", () => {
    const published = chat();
    const send = (to: unknown, over: Record<string, unknown> = {}) => rules(validateColleagueSend({ sendId: "s-1", to, text: "Hi", ...over }, published, self));
    expect(send({ conversationId: "dm-1" })).toEqual([]);
    expect(send({ userId: "A-3" })).toEqual([]);
    expect(send({ conversationId: "team-1" })).toEqual(["colleagueChat.send.notGranted"]);
    expect(send({ conversationId: "gone" })).toEqual(["colleagueChat.send.notGranted"]);
    expect(send({ userId: "A-9" })).toEqual([]);
    expect(send({ userId: self })).toEqual(["colleagueChat.send.self"]);
    expect(send({ userId: "A-3", conversationId: "dm-1" })).toEqual(["colleagueChat.send.to"]);
    expect(send({ userId: "A-3" }, { sendId: "" })).toEqual(["colleagueChat.send.sendId"]);
    expect(send({ userId: "A-3" }, { text: "" })).toEqual(["colleagueChat.message.text"]);
    expect(rules(validateColleagueSend("x", published, self))).toEqual(["colleagueChat.send.shape"]);
  });

  it("holds a sent result to its request", () => {
    const request = { sendId: "s-1", to: { conversationId: "dm-1" }, text: "Hi" };
    const mine = { id: "m-3", from: self, sentAt: "2026-12-03T10:01:00Z", text: "Hi", sendId: "s-1" };
    const answer = (result: unknown) => rules(validateColleagueSendResult(result, request, self));
    expect(answer({ status: "sent", conversationId: "dm-1", message: mine })).toEqual([]);
    expect(answer({ status: "failed", failure: { code: "omni.unavailable", message: "Chat is down", retryable: true } })).toEqual([]);
    expect(answer("x")).toEqual(["colleagueChat.send.result"]);
    expect(answer({ status: "sent", conversationId: "dm-1", message: { ...mine, sendId: undefined } })).toEqual(["colleagueChat.send.sendId"]);
    expect(answer({ status: "sent", conversationId: "dm-2", message: mine })).toEqual(["colleagueChat.send.conversation"]);
    expect(answer({ status: "sent", conversationId: "dm-1", message: { ...mine, from: "A-2" } })).toEqual(["colleagueChat.message.from"]);
  });

  it("holds a page of messages to its request, newest first", () => {
    const older = { ...message, id: "m-1", sentAt: "2026-12-03T09:00:00Z" };
    const page = (messages: unknown[], extra: Record<string, unknown> = {}) => ({ status: "page", messages, ...extra });
    const of = (result: unknown) => rules(validateColleagueMessages(result, { limit: 2 }, direct, self));
    expect(of(page([message, older], { next: "c-1" }))).toEqual([]);
    expect(of(page([]))).toEqual([]);
    expect(of({ status: "failed", failure: { code: "omni.capability-not-enabled", message: "Chat is off", retryable: false } })).toEqual([]);
    const cases: [unknown, string][] = [
      ["x", "colleagueChat.page.shape"],
      [{ status: "page" }, "colleagueChat.page.messages"],
      [page([], { next: "" }), "colleagueChat.page.next"],
      [page([message, older, { ...older, id: "m-0" }]), "colleagueChat.limit"],
      [page([older, message]), "colleagueChat.page.order"],
      [page([message, { ...older, id: "m-2" }]), "colleagueChat.message.id.unique"],
      [page([{ ...message, from: "A-9" }]), "colleagueChat.message.from"],
    ];
    for (const [broken, rule] of cases) expect(of(broken), rule).toEqual([rule]);
  });

  it("holds a read to what it names and what it answered", () => {
    const of = (request: unknown, result: unknown) => rules(validateColleagueRead(request, result));
    expect(of({ conversationId: "dm-1", upTo: "m-2" }, { status: "marked" })).toEqual([]);
    expect(of({ conversationId: "dm-1", upTo: "" }, { status: "marked" })).toEqual(["colleagueChat.read.upTo"]);
    expect(of({ conversationId: "", upTo: "m-2" }, { status: "marked" })).toEqual(["colleagueChat.conversation.id"]);
    expect(of({ conversationId: "dm-1", upTo: "m-2" }, { status: "read" })).toEqual(["colleagueChat.read.result"]);
  });
});

describe("customer chat", () => {
  const at = "2026-08-21T09:00:00Z";
  const chat = (over: Record<string, unknown> = {}) => task({ channel: "chat", capabilities: {}, ...over });
  const check = (over: Record<string, unknown> = {}) => rules(validateTask(chat(over), { levels: LEVELS, channel: "chat" }));
  const conversation = (over: Record<string, unknown> = {}) => ({ conversation: { ...chatConversation, ...over } });
  const party = { id: "m-1", from: { role: "party" }, sentAt: at, text: "Where is my order?" };

  it("carries the conversation on a chat task and on no other", () => {
    expect(check()).toEqual([]);
    expect(check({ conversation: undefined })).toEqual(["conversation.required"]);
    expect(rules(validateTask(chat({ conversation: undefined }), { levels: LEVELS, channel: "chat", member: true }))).not.toContain("conversation.required");
    expect(rules(validateTask(task({ conversation: chatConversation }), { levels: LEVELS, channel: "voice" }))).toEqual(["conversation.channel"]);
    expect(check({ conversation: "open" })).toEqual(["conversation.shape"]);
  });

  it("states the party's presence, what waits, what is unread, typing and receipts", () => {
    expect(check(conversation({ presence: { state: "away", since: at } }))).toEqual(["chat.presence"]);
    expect(check(conversation({ unread: -1 }))).toEqual(["conversation.unread"]);
    expect(check(conversation({ waitingSince: "soon" }))).toEqual(["conversation.waitingSince"]);
    expect(check(conversation({ waitingSince: at, partyTyping: true, deliveredUpTo: "m-2", readUpTo: "m-2", lastMessage: party }))).toEqual([]);
    expect(check(conversation({ presence: { state: "left", since: at }, partyTyping: true }))).toEqual(["chat.partyTyping"]);
    expect(check(conversation({ readUpTo: "m-2" }))).toEqual(["chat.readUpTo.delivered"]);
    expect(check(conversation({ deliveredUpTo: "" }))).toEqual(["chat.receipt.upTo"]);
  });

  it("names who wrote each message, and lets only an agent write a note", () => {
    const last = (message: Record<string, unknown>) => check(conversation({ lastMessage: { ...party, ...message } }));
    expect(last({ from: { role: "agent", userId: "A-2" }, internal: true })).toEqual([]);
    expect(last({ from: { role: "bot", name: "Helper" } })).toEqual([]);
    expect(last({ from: { role: "system" } })).toEqual([]);
    expect(last({ from: { role: "agent" } })).toEqual(["message.from"]);
    expect(last({ from: { role: "party", name: "Lee" } })).toEqual(["message.from"]);
    expect(last({ from: { role: "customer" } })).toEqual(["message.from"]);
    expect(last({ internal: true })).toEqual(["message.internal"]);
    expect(last({ text: "" })).toEqual(["message.text"]);
    expect(last({ sentAt: "now" })).toEqual(["message.sentAt"]);
    expect(last({ sendId: "" })).toEqual(["message.sendId"]);
    // A message's language is stated where the provider knows it.
    expect(last({ language: "he" })).toEqual([]);
    expect(last({ language: "he_IL" })).toEqual(["message.language"]);
    expect(check(conversation({ lastMessage: "Hello" }))).toEqual(["message.shape"]);
  });

  it("lets a message carry files only on a task that declares attachments", () => {
    const file = { id: "f-1", name: "receipt.png", bytes: 2048, mediaType: "image/png" };
    const last = (message: Record<string, unknown>, capabilities: Record<string, unknown> = { attachments: {} }) =>
      check({ capabilities, ...conversation({ lastMessage: { ...party, ...message } }) });
    expect(last({ text: "", attachments: [file] })).toEqual([]);
    expect(last({ attachments: [file] }, {})).toEqual(["message.attachment.capability"]);
    expect(last({ attachments: [file, file] })).toEqual(["message.attachment.id.unique"]);
    expect(last({ attachments: [{ ...file, bytes: -1 }] })).toEqual(["message.attachment"]);
  });

  it("declares the chat controls, and never locks saved replies", () => {
    const capabilities = (over: Record<string, unknown>) => check({ capabilities: over });
    expect(capabilities({ endChat: true, typing: true, internalNotes: { lockedBy: "team" }, attachments: { send: true, maxBytes: 1000, mediaTypes: ["image/png"] },
      transfer: { contactIds: ["billing"] }, invite: { contactIds: ["A-2"] }, savedReplies: [{ id: "hi", label: "Greeting", text: "Hello!", group: "Openers" }] })).toEqual([]);
    expect(capabilities({ attachments: { maxBytes: 1000 } })).toEqual(["task.attachments.send"]);
    expect(capabilities({ attachments: { send: true, maxBytes: 0 } })).toEqual(["task.attachments.maxBytes"]);
    expect(capabilities({ attachments: { send: true, mediaTypes: [] } })).toEqual(["task.attachments.mediaTypes"]);
    expect(capabilities({ attachments: true })).toEqual(["task.attachments.shape"]);
    expect(capabilities({ transfer: { contactIds: [] } })).toEqual(["task.contacts.contactIds"]);
    expect(capabilities({ invite: { contactIds: ["A-2", "A-2"] } })).toEqual(["task.contacts.contactIds.unique"]);
    expect(capabilities({ savedReplies: [{ id: "hi", label: "Greeting", text: "" }] })).toEqual(["task.savedReplies"]);
    expect(capabilities({ savedReplies: [{ id: "hi", label: "A", text: "a" }, { id: "hi", label: "B", text: "b" }] })).toEqual(["task.savedReplies.id.unique"]);
    expect(capabilities({ savedReplies: { lockedBy: "team" } })).toEqual(["task.capability.locked.unexpected"]);
    expect(rules(validateTask(task({ capabilities: { endChat: true } }), { levels: LEVELS, channel: "voice" }))).toEqual(["task.capability.channel"]);
  });

  it("holds each chat command to its shape, the conversation phase and its capability", () => {
    const capabilities = { internalNotes: true, typing: true, endChat: true, attachments: { send: true }, transfer: { contactIds: ["billing"] }, invite: { contactIds: ["A-2"] },
      savedReplies: [{ id: "hi", label: "Greeting", text: "Hello!" }] };
    const cmd = (command: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      rules(validateTaskCommand(command, chat({ capabilities, ...over }), "command", { levels: LEVELS }));
    expect(cmd({ type: "send", sendId: "s-1", text: "Hello", savedReplyId: "hi" })).toEqual([]);
    expect(cmd({ type: "send", sendId: "s-1", text: "", attachmentIds: ["f-1"] })).toEqual([]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Checked the order", internal: true })).toEqual([]);
    expect(cmd({ type: "send", text: "Hello" })).toEqual(["command.send.sendId"]);
    expect(cmd({ type: "send", sendId: "s-1", text: " " })).toEqual(["command.send.text"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi", attachmentIds: [] })).toEqual(["command.send.attachmentIds"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi", savedReplyId: "bye" })).toEqual(["command.send.savedReply"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi", internal: false })).toEqual(["command.send.internal"]);
    expect(rules(validateTaskCommand({ type: "transfer" }))).toEqual(["command.transfer.contactId"]);
    expect(rules(validateTaskCommand({ type: "invite" }))).toEqual(["command.invite.contactId"]);
    expect(rules(validateTaskCommand({ type: "transfer", contactId: "billing", note: "" }))).toEqual(["command.transfer.note"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi", internal: true }, { capabilities: {} })).toEqual(["command.capability.internalNotes"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi", attachmentIds: ["f-1"] }, { capabilities: { attachments: {} } })).toEqual(["command.send.attachments"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi" }, { phase: "paused" })).toEqual(["command.phase.conversation"]);
    expect(cmd({ type: "send", sendId: "s-1", text: "Hi" }, { phase: "completing" })).toEqual(["command.phase.conversation"]);
    expect(cmd({ type: "typing", typing: true })).toEqual([]);
    expect(cmd({ type: "typing", typing: "yes" })).toEqual(["command.typing.typing"]);
    expect(cmd({ type: "typing", typing: false }, { capabilities: {} })).toEqual(["command.capability.typing"]);
    expect(cmd({ type: "mark-read", upTo: "m-1" }, { phase: "completing" })).toEqual([]);
    expect(cmd({ type: "mark-read" })).toEqual(["command.markRead.upTo"]);
    expect(cmd({ type: "end-chat" })).toEqual([]);
    expect(cmd({ type: "end-chat" }, { capabilities: { endChat: { lockedBy: "team" } } })).toEqual(["command.capability.locked"]);
    expect(cmd({ type: "transfer", contactId: "billing", note: "Refund over limit" })).toEqual([]);
    expect(cmd({ type: "transfer", contactId: "sales" })).toEqual(["command.transfer.contactId.unlisted"]);
    expect(cmd({ type: "invite", contactId: "A-2" })).toEqual([]);
    expect(cmd({ type: "invite", contactId: "A-3" })).toEqual(["command.invite.contactId.unlisted"]);
    expect(cmd({ type: "invite", contactId: "A-2", note: "Help" })).toEqual(["command.field"]);
    expect(cmd({ type: "invite", contactId: "A-2" }, { capabilities: {} })).toEqual(["command.capability.invite"]);
    expect(rules(validateTaskCommand({ type: "send", sendId: "s-1", text: "Hi" }, task(), "command", { levels: LEVELS }))).toEqual(["command.type"]);
  });

  it("answers a send with the message as stored, its sendId and its sender", () => {
    const stored = { status: "sent", message: { id: "m-2", from: { role: "agent", userId: "A-1" }, sentAt: at, text: "Hello", sendId: "s-1" } };
    expect(rules(validateSendResult(stored, { sendId: "s-1" }, "chat", "A-1"))).toEqual([]);
    expect(rules(validateSendResult(stored, { sendId: "s-2" }, "chat", "A-1"))).toEqual(["message.send.sendId"]);
    expect(rules(validateSendResult(stored, { sendId: "s-1" }, "chat", "A-9"))).toEqual(["message.send.from"]);
    expect(rules(validateSendResult(stored, { sendId: "s-1", internal: true }, "chat", "A-1"))).toEqual(["message.send.internal"]);
    expect(rules(validateSendResult({ status: "applied" }, { sendId: "s-1" }, "chat"))).toEqual(["message.send.result"]);
    expect(rules(validateSendResult({ status: "failed", failure: { code: "omni.unavailable", message: "Down", retryable: true } }, { sendId: "s-1" }, "chat"))).toEqual([]);
  });

  it("pages back newest first, within the limit", () => {
    const older = { ...party, id: "m-0", sentAt: "2026-08-21T08:59:00Z" };
    expect(rules(validateTaskMessages({ status: "page", messages: [party, older], next: "c-2" }, { limit: 2 }, "chat"))).toEqual([]);
    expect(rules(validateTaskMessages({ status: "page", messages: [older, party] }, { limit: 2 }, "chat"))).toEqual(["message.page.order"]);
    expect(rules(validateTaskMessages({ status: "page", messages: [party, older] }, { limit: 1 }, "chat"))).toEqual(["message.limit"]);
    expect(rules(validateTaskMessages({ status: "page", messages: [party, party] }, { limit: 2 }, "chat"))).toEqual(["message.id.unique"]);
    expect(rules(validateTaskMessages({ status: "page", messages: [party], next: "" }, { limit: 2 }, "chat"))).toEqual(["message.page.next"]);
    expect(rules(validateTaskMessages({ messages: [] }, { limit: 2 }, "chat"))).toEqual(["message.page.shape"]);
    expect(rules(validateTaskMessages({ status: "page" }, { limit: 2 }, "chat"))).toEqual(["message.page.messages"]);
  });

  it("fetches a file through a short-lived link, and holds an upload to the task", () => {
    expect(rules(validateAttachment({ status: "ready", url: "https://files.example.com/f-1?sig=x", expiresAt: at }))).toEqual([]);
    expect(rules(validateAttachment({ status: "ready", url: "file:///tmp/f-1" }))).toEqual(["message.attachment.url"]);
    expect(rules(validateAttachment({ status: "ready", url: "https://files.example.com/f-1", expiresAt: "later" }))).toEqual(["message.attachment.expiresAt"]);
    expect(rules(validateAttachment({ url: "https://files.example.com/f-1" }))).toEqual(["message.attachment.result"]);
    const sending = chat({ capabilities: { attachments: { send: true, maxBytes: 4, mediaTypes: ["image/png"] } } });
    const upload = (over: Record<string, unknown> = {}) => ({ assignmentId: "alloc-42", name: "receipt.png", mediaType: "image/png", data: new ArrayBuffer(4), ...over });
    expect(rules(validateUpload(upload(), sending, { status: "uploaded", attachmentId: "f-9" }))).toEqual([]);
    expect(rules(validateUpload(upload({ data: new ArrayBuffer(5) }), sending))).toEqual(["message.upload.maxBytes"]);
    expect(rules(validateUpload(upload({ mediaType: "application/pdf" }), sending))).toEqual(["message.upload.mediaType"]);
    expect(rules(validateUpload(upload({ data: "bytes" }), sending))).toEqual(["message.upload.data"]);
    expect(rules(validateUpload(upload({ name: "" }), sending))).toEqual(["message.upload.name"]);
    expect(rules(validateUpload(upload(), chat({ capabilities: { attachments: {} } })))).toEqual(["message.upload.capability"]);
    expect(rules(validateUpload(upload(), sending, { status: "uploaded" }))).toEqual(["message.upload.attachmentId"]);
    expect(rules(validateUpload(upload(), sending, { status: "done" }))).toEqual(["message.upload.result"]);
  });

  it("publishes a message on a task-message event, only on a chat provider, and counts a wait on the provider's clock", () => {
    const chatManifest = manifest({ channel: "chat" });
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", assignmentId: "alloc-42", message: party }), chatManifest))).toEqual([]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", assignmentId: "alloc-42", message: party }), manifest()))).toEqual(["event.taskMessage.channel"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", message: party }), chatManifest))).toEqual(["event.taskMessage.assignmentId"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", assignmentId: "alloc-42", message: { ...party, id: "" } }), chatManifest))).toEqual(["message.id"]);
    const waiting = chat(conversation({ waitingSince: at }));
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: waiting }), chatManifest))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: waiting }), { ...chatManifest, timeCheck: true }))).toEqual([]);
  });

  it("ends a transferred task naming whom to, where the provider knows", () => {
    const ended = (outcome: Record<string, unknown>) => rules(validateEventEnvelope(envelope({ type: "task-ended", assignmentId: "alloc-42", outcome }), manifest({ channel: "chat" })));
    expect(ended({ type: "transferred", contactId: "billing" })).toEqual([]);
    expect(ended({ type: "transferred" })).toEqual([]);
    expect(ended({ type: "transferred", contactId: "" })).toEqual(["event.taskEnded.outcome.transferred"]);
  });
});

describe("customer email", () => {
  const at = "2026-08-21T09:00:00Z";
  const mail = (over: Record<string, unknown> = {}) => task({ channel: "email", capabilities: {}, ...over });
  const check = (over: Record<string, unknown> = {}) => rules(validateTask(mail(over), { levels: LEVELS, channel: "email" }));
  const thread = (over: Record<string, unknown> = {}) => ({ conversation: { ...emailConversation, ...over } });
  const lee = { address: "lee@example.com", name: "Lee" };
  const inbound = { id: "m-1", from: { role: "party" }, sentAt: at, text: "Where is my refund?", envelope: { from: lee, to: [{ address: "help@example.com" }], subject: "Refund" } };
  const last = (message: Record<string, unknown>, capabilities: Record<string, unknown> = { attachments: {} }) =>
    check({ capabilities, ...thread({ lastMessage: { ...inbound, ...message } }) });

  it("carries the thread on an email task: its subject, what is unread, what waits and when it is due", () => {
    expect(check(thread({ waitingSince: at, dueBy: "2026-08-22T09:00:00Z", lastMessage: inbound }))).toEqual([]);
    expect(check({ conversation: undefined })).toEqual(["conversation.required"]);
    expect(check({ conversation: [] })).toEqual(["conversation.shape"]);
    expect(check(thread({ unread: 1.5 }))).toEqual(["conversation.unread"]);
    expect(check(thread({ subject: undefined }))).toEqual(["email.subject"]);
    expect(check(thread({ dueBy: "tomorrow" }))).toEqual(["email.dueBy"]);
    const due = mail({ phase: "pending", acceptance: "consent", ...thread({ dueBy: at }) });
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: due }), manifest({ channel: "email" })))).toEqual(["manifest.timeCheck.required"]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-updated", task: due }), manifest({ channel: "email", timeCheck: true })))).toEqual([]);
  });

  it("holds each message to its envelope, its addresses, its HTML and its inline images", () => {
    expect(last({ html: "<p>Where is my refund?</p>", attachments: [{ id: "f-1", name: "logo.png", contentId: "logo" }] })).toEqual([]);
    expect(last({ envelope: undefined })).toEqual(["email.envelope"]);
    expect(last({ from: { role: "agent", userId: "A-2" }, internal: true })).toEqual(["email.envelope"]);
    expect(last({ from: { role: "agent", userId: "A-2" }, internal: true, envelope: undefined })).toEqual([]);
    expect(last({ envelope: { ...inbound.envelope, to: [] } })).toEqual(["email.envelope.to"]);
    expect(last({ envelope: { ...inbound.envelope, from: { address: "lee" } } })).toEqual(["email.address"]);
    expect(last({ envelope: { ...inbound.envelope, cc: [{ address: "a@example.com", name: "" }] } })).toEqual(["email.address"]);
    expect(last({ envelope: { ...inbound.envelope, subject: 7 } })).toEqual(["email.subject"]);
    expect(last({ html: "" })).toEqual(["email.html"]);
    expect(last({ attachments: [{ id: "f-1", name: "a.png", contentId: "x" }, { id: "f-2", name: "b.png", contentId: "x" }] })).toEqual(["email.attachment.contentId"]);
    expect(last({ text: "" })).toEqual(["message.text"]);
  });

  it("declares the email controls, and none of a chat's or a call's", () => {
    const capabilities = (over: Record<string, unknown>) => check({ capabilities: over });
    expect(capabilities({ replyAll: true, forward: { addresses: [{ address: "billing@example.com" }] }, internalNotes: true, attachments: { send: true },
      transfer: { contactIds: ["billing"] }, savedReplies: [{ id: "thanks", label: "Thanks", text: "Thank you for writing." }] })).toEqual([]);
    expect(capabilities({ forward: {} })).toEqual([]);
    expect(capabilities({ forward: true })).toEqual(["task.forward.shape"]);
    expect(capabilities({ forward: { addresses: [] } })).toEqual(["task.forward.addresses"]);
    expect(capabilities({ forward: { addresses: [{ address: "nobody" }] } })).toEqual(["email.address"]);
    expect(capabilities({ invite: { contactIds: ["A-2"] } })).toEqual(["task.capability.channel"]);
    expect(capabilities({ endChat: true })).toEqual(["task.capability.channel"]);
  });

  it("holds a send to a reply, a reply to all, a forward or a note, while the email is under way", () => {
    const capabilities = { replyAll: true, forward: { addresses: [{ address: "billing@example.com" }] }, internalNotes: true };
    const cmd = (command: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      rules(validateTaskCommand({ type: "send", sendId: "s-1", text: "Hello", ...command }, mail({ capabilities, ...over }), "command", { levels: LEVELS }));
    expect(cmd({ mode: "reply", inReplyTo: "m-1", html: "<p>Hello</p>", cc: [lee] })).toEqual([]);
    expect(cmd({ mode: "reply-all", inReplyTo: "m-1" })).toEqual([]);
    expect(cmd({ mode: "forward", inReplyTo: "m-1", to: [{ address: "Billing@example.com" }] })).toEqual([]);
    expect(cmd({ internal: true })).toEqual([]);
    expect(cmd({})).toEqual(["command.send.mode"]);
    expect(cmd({ internal: true, mode: "reply" })).toEqual(["command.send.mode"]);
    expect(cmd({ internal: true, cc: [lee] })).toEqual(["command.send.mode"]);
    expect(cmd({ mode: "reply" })).toEqual(["command.send.inReplyTo"]);
    expect(cmd({ mode: "forward", inReplyTo: "m-1" })).toEqual(["command.send.forward.to"]);
    expect(cmd({ mode: "reply", inReplyTo: "m-1", to: [lee] })).toEqual(["command.send.forward.to"]);
    expect(cmd({ mode: "reply", inReplyTo: "m-1", cc: [{ address: "x" }] })).toEqual(["email.address"]);
    expect(cmd({ mode: "reply", inReplyTo: "m-1", html: "" })).toEqual(["email.html"]);
    expect(cmd({ mode: "forward", inReplyTo: "m-1", to: [{ address: "sales@example.com" }] })).toEqual(["command.send.forward.unlisted"]);
    expect(cmd({ mode: "reply-all", inReplyTo: "m-1" }, { capabilities: {} })).toEqual(["command.capability.replyAll"]);
    expect(cmd({ mode: "forward", inReplyTo: "m-1", to: [lee] }, { capabilities: {} })).toEqual(["command.capability.forward"]);
    expect(cmd({ mode: "reply", inReplyTo: "m-1" }, { phase: "completing" })).toEqual(["command.phase.conversation"]);
    expect(rules(validateTaskCommand({ type: "send", sendId: "s-1", text: "Hi", html: "<p>Hi</p>" }, task({ channel: "chat", capabilities: {} }), "command", { levels: LEVELS }))).toEqual(["command.field"]);
    const other = (command: Record<string, unknown>) => rules(validateTaskCommand(command, mail({ capabilities: { transfer: { contactIds: ["billing"] } } }), "command", { levels: LEVELS }));
    expect(other({ type: "transfer", contactId: "billing" })).toEqual([]);
    expect(other({ type: "mark-read", upTo: "m-1" })).toEqual([]);
    expect(other({ type: "end-chat" })).toEqual(["command.type"]);
    expect(other({ type: "typing", typing: true })).toEqual(["command.type"]);
  });

  it("answers a send with the email as stored, pages the thread, and carries messages on task-message", () => {
    const stored = { id: "m-2", from: { role: "agent", userId: "A-1" }, sentAt: at, text: "Your refund is on its way.", sendId: "s-1",
      envelope: { from: { address: "help@example.com" }, to: [lee], subject: "Re: Refund" } };
    expect(rules(validateSendResult({ status: "sent", message: stored }, { sendId: "s-1" }, "email", "A-1"))).toEqual([]);
    expect(rules(validateSendResult({ status: "sent", message: { ...stored, envelope: undefined } }, { sendId: "s-1" }, "email", "A-1"))).toEqual(["email.envelope"]);
    expect(rules(validateTaskMessages({ status: "page", messages: [stored, inbound] }, { limit: 2 }, "email"))).toEqual([]);
    expect(rules(validateTaskMessages({ status: "page", messages: [{ ...inbound, envelope: undefined }] }, { limit: 2 }, "email"))).toEqual(["email.envelope"]);
    const emailManifest = manifest({ channel: "email" });
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", assignmentId: "alloc-42", message: inbound }), emailManifest))).toEqual([]);
    expect(rules(validateEventEnvelope(envelope({ type: "task-message", assignmentId: "alloc-42", message: { ...inbound, html: "" } }), emailManifest))).toEqual(["email.html"]);
  });

  it("keeps a call's and a chat's steps off an email's history", () => {
    const steps = (step: string) => check({ history: { steps: [{ step: "answered", at }, { step, at, seconds: 5 }] } });
    expect(steps("transferred")).toEqual([]);
    expect(steps("held")).toEqual(["task.history.email"]);
    expect(steps("callback-requested")).toEqual(["task.history.email"]);
    expect(rules(validateTask(task({ history: { steps: [{ step: "answered", at }, { step: "held", at, seconds: 5 }] } }), { levels: LEVELS, channel: "voice" }))).toEqual([]);
  });
});
