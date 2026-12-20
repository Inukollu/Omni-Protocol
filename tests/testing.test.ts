import { describe, expect, it, vi } from "vitest";
import { BROWSER_ISOLATION_SCHEMES, browserProfileKey, type AuthenticationState, type BreakStatus, type Manifest, type ProviderEventEnvelope, type Snapshot, type Task, type TaskBrowser, OMNI_PROTOCOL_VERSION, type Adapter, type Connection, type Host, type HostGuarantees, type HostReport, type ConnectContext, type UserCapabilities } from "../src/index.js";
import type { SessionStore, Refusal, PhoneState, SecretStore, AuthenticationContext } from "../src/index.js";
import { validateTask } from "../src/validation.js";
import { memoryStore, assertHistoryAgreesAcrossTasks, assertAuthenticationRestoreAndExpiry, assertBrowserProfileIsolation, assertCapabilityWithdrawal, assertTaskCapabilityWithdrawal, assertCommandRefusedAfterWithdrawal, assertBreakBeginsAfterTask, assertBreakFollowsItsRequests, assertBreakAttemptProviders, assertAudioFollowsTheTask, assertDeniedAndRetriedBreak, assertDuplicateEventDelivery, assertNoBrowserProfileKeyCollisions, assertReconnectWithMissedAssignments, ProtocolConformanceError, testAdapter, assertReached, type ContractSubject, stillHost, TaskStream } from "../src/testing.js";

const EVERY_LEAD_CAPABILITY = { join: true, decline: true, listen: true, coach: true, joinCall: true, takeOverCall: true, decideBreakRequest: true, setBreakPolicy: true, promptBreak: true, ban: true, setPolicy: true } as const;

const LEVELS = ["org", "site", "team", "person"];

const voiceTask = {
  title: "Customer call",
  channel: "voice",
  direction: "inbound",
  taskType: "Customer Support",
  capabilities: { hold: true },
  capabilitySource: "queue",
  assignmentId: "alloc-42",
  phase: "in-progress",
  browsers: [],
  completionMode: "agent-command",
  wrapAllowance: 60,
  history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }] },
} satisfies Task<"voice">;

const statusEvent = {
  id: "event-1", sessionId: "session-1",
  occurredAt: "2026-08-21T01:00:00Z",
  event: { type: "transport-status", status: "active" },
} as const satisfies ProviderEventEnvelope<"voice">;

describe("assertAuthenticationRestoreAndExpiry", () => {
  it("accepts a restored session that refreshes and then expires", () => {
    expect(() => assertAuthenticationRestoreAndExpiry([
      { status: "authenticated", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
      { status: "refreshing", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
      { status: "expired", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, failure: { code: "expired", message: "Sign in again", retryable: true } },
    ], conformingManifest)).not.toThrow();
  });

  it("rejects a sequence that never expires", () => {
    expect(() => assertAuthenticationRestoreAndExpiry([
      { status: "authenticated", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
      { status: "refreshing", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
    ], conformingManifest)).toThrow(/must end in an expired state/);
  });

  it("rejects a sequence that does not start authenticated", () => {
    expect(() => assertAuthenticationRestoreAndExpiry([
      { status: "signed-out" },
      { status: "expired" },
    ], conformingManifest)).toThrow(/restored authenticated state/);
  });

  it("validates every state, not only their order", () => {
    // The same sequence as published, with a state that forgot, and with a refresh that changed it.
    const ada = { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" };
    const sequence = (refreshing: AuthenticationState) => () => assertAuthenticationRestoreAndExpiry([
      { status: "authenticated", identity: ada, capabilities: { breaks: true } },
      refreshing,
      { status: "expired", identity: ada },
    ], conformingManifest);
    expect(sequence({ status: "refreshing", identity: ada, capabilities: { breaks: true } })).not.toThrow();
    expect(sequence({ status: "refreshing", identity: ada } as unknown as AuthenticationState)).toThrow(/capabilities/);
    expect(sequence({ status: "refreshing", identity: ada, capabilities: {} })).toThrow(/refreshing/);
    // A level the manifest does not declare is refused.
    const decidedBy = (setBy: string) => sequence({ status: "refreshing", identity: ada, capabilities: { breaks: true, preferences: [{ id: "hold", label: "Hold", enabled: true, setBy }] } });
    expect(decidedBy("team")).toThrow(/refreshing/);
    expect(decidedBy("teem")).toThrow(/preference.setBy.unknown/);
  });

  it("rejects a refresh reported after expiry", () => {
    expect(() => assertAuthenticationRestoreAndExpiry([
      { status: "authenticated", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
      { status: "expired" },
      { status: "refreshing", identity: { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" }, capabilities: {} },
      { status: "expired" },
    ], conformingManifest)).toThrow(/must occur before expiry/);
  });
});

describe("assertCapabilityWithdrawal", () => {
  const manifest = {
    id: "acme-voice", displayName: "Acme Voice", channel: "voice",
    supportedProtocolVersions: [1], authenticationMethods: ["credentials"], settleMs: 150,
    orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }],
  } satisfies Manifest<"voice">;
  const ada = { id: "A-1", displayName: "Ada", timeZone: "Pacific/Chatham" };
  const lead = { status: "authenticated", identity: ada, capabilities: { breaks: true, lead: EVERY_LEAD_CAPABILITY } } satisfies AuthenticationState;
  const demoted = { status: "authenticated", identity: ada, capabilities: { breaks: true } } satisfies AuthenticationState;
  const bare: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [] };
  const withMembers: Snapshot<"voice"> = { ...bare, team: { members: [{ id: "A-2", availability: "ready" }] } };

  it("accepts a team member list gone with the lead flag that entitled it, and rejects one that stayed", () => {
    expect(() => assertCapabilityWithdrawal([lead, demoted], bare, manifest)).not.toThrow();
    expect(() => assertCapabilityWithdrawal([lead, demoted], withMembers, manifest)).toThrow(/team\.unentitled/);
  });

  it("holds a snapshot to withdrawn breaks", () => {
    // Breaks withdrawn, with nothing on the snapshot depending on them.
    const noBreaks = { ...lead, capabilities: { lead: EVERY_LEAD_CAPABILITY } } satisfies AuthenticationState;
    expect(() => assertCapabilityWithdrawal([lead, noBreaks], withMembers, manifest)).not.toThrow();
  });

  it("passes only through usable states, and refreshing must carry the session over", () => {
    const refreshed = { status: "refreshing", identity: ada, capabilities: lead.capabilities } satisfies AuthenticationState;
    const drifted = { status: "refreshing", identity: ada, capabilities: {} } satisfies AuthenticationState;
    expect(() => assertCapabilityWithdrawal([lead, refreshed, demoted], bare, manifest)).not.toThrow();
    expect(() => assertCapabilityWithdrawal([lead, drifted, demoted], bare, manifest)).toThrow(/refreshing/);
    expect(() => assertCapabilityWithdrawal([lead, { status: "expired", identity: ada }, demoted], bare, manifest)).toThrow(/usable states/);
  });

  it("counts a withdrawn preference as a withdrawal", () => {
    const hold = { id: "hold" as const, label: "Hold", enabled: true, setBy: "team" as const };
    const preferring = { status: "authenticated", identity: ada, capabilities: { preferences: [hold] } } satisfies AuthenticationState;
    const plain = { status: "authenticated", identity: ada, capabilities: {} } satisfies AuthenticationState;
    expect(() => assertCapabilityWithdrawal([preferring, plain], bare, manifest)).not.toThrow();
  });

  it("rejects a sequence that withdraws nothing", () => {
    expect(() => assertCapabilityWithdrawal([lead, lead], bare, manifest)).toThrow(/withdrawn/);
  });

  it("rejects a sequence that does not begin and end signed in", () => {
    const refreshing = { status: "refreshing", identity: lead.identity, capabilities: lead.capabilities } satisfies AuthenticationState;
    expect(() => assertCapabilityWithdrawal([lead, refreshing], bare, manifest)).toThrow(/begin and end/);
    expect(() => assertCapabilityWithdrawal([lead, refreshing, demoted], bare, manifest)).not.toThrow();
  });

  it("rejects a sequence that changes identity", () => {
    const other = { ...demoted, identity: { id: "A-9", displayName: "Bo", timeZone: "Pacific/Chatham" } } satisfies AuthenticationState;
    expect(() => assertCapabilityWithdrawal([lead, other], bare, manifest)).toThrow(/new session/);
  });

  it("validates every state on the way", () => {
    const silent = { status: "authenticated", identity: ada } as unknown as AuthenticationState;
    expect(() => assertCapabilityWithdrawal([lead, silent], bare, manifest)).toThrow(/capabilities/);
    expect(() => assertCapabilityWithdrawal([lead, demoted], bare, manifest)).not.toThrow();
  });
});

describe("assertTaskCapabilityWithdrawal", () => {
  const manifest = {
    id: "acme-voice", displayName: "Acme Voice", channel: "voice",
    supportedProtocolVersions: [1], authenticationMethods: ["credentials"], settleMs: 150,
    orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }],
  } satisfies Manifest<"voice">;
  const withHold = { ...voiceTask, capabilities: { hold: true, endCall: true } } satisfies Task<"voice">;
  const withoutHold = { ...voiceTask, capabilities: { endCall: true } } satisfies Task<"voice">;
  const hold = { type: "hold" };

  it("accepts a control withdrawn by a republish, refusing the command it governed and nothing else", () => {
    expect(() => assertTaskCapabilityWithdrawal([withHold, withoutHold], manifest, hold)).not.toThrow();
    // The control: a command under a capability that stayed is not refused.
    expect(() => assertTaskCapabilityWithdrawal([withHold, withoutHold], manifest, { type: "end-call" })).toThrow(/for want of hold; it was accepted/);
  });

  it("rejects a sequence that withdraws nothing, and does not count a lock as a withdrawal", () => {
    expect(() => assertTaskCapabilityWithdrawal([withHold, withHold], manifest, hold)).toThrow(/withdrawn/);
    const locked = { ...voiceTask, capabilities: { hold: { lockedBy: "team" }, endCall: true } } satisfies Task<"voice">;
    expect(() => assertTaskCapabilityWithdrawal([withHold, locked], manifest, hold)).toThrow(/locked control is present/);
  });

  it("requires the command to have been issuable before the withdrawal", () => {
    const neverHeld = { ...voiceTask, capabilities: { endCall: true } } satisfies Task<"voice">;
    expect(() => assertTaskCapabilityWithdrawal([{ ...neverHeld, capabilities: { endCall: true, decline: true } }, neverHeld], manifest, hold)).toThrow(/issuable against the task as offered/);
  });

  it("refuses a republish that changes more than the withdrawal", () => {
    const dials = { ...manifest, dialOutcomes: ["answered", "no-answer"] } satisfies Manifest<"voice">;
    const wrappingUp = { ...voiceTask, phase: "completing", wrapEndsInSeconds: 60, capabilities: { connectBack: true, endCall: true } } satisfies Task<"voice">;
    const backOnTheCall = { ...voiceTask, phase: "in-progress", capabilities: { endCall: true } } satisfies Task<"voice">;
    const connectBack = { type: "connect-back", dialId: "dial-1" };
    expect(() => assertTaskCapabilityWithdrawal([wrappingUp, backOnTheCall], dials, connectBack)).toThrow(/more than the withdrawal/);
    expect(() => assertTaskCapabilityWithdrawal([wrappingUp, { ...wrappingUp, capabilities: { endCall: true } }], dials, connectBack)).not.toThrow();
  });

  it("keeps the task, and validates every task on the way", () => {
    expect(() => assertTaskCapabilityWithdrawal([withHold, { ...withoutHold, assignmentId: "call-43" }], manifest, hold)).toThrow(/keep the task/);
    expect(() => assertTaskCapabilityWithdrawal([withHold, { ...withoutHold, phase: "ringing" } as unknown as Task<"voice">], manifest, hold)).toThrow(/tasks\[1\] must be a task/);
    expect(() => assertTaskCapabilityWithdrawal([withHold], manifest, hold)).toThrow(/at least one republish/);
  });
});

describe("assertCommandRefusedAfterWithdrawal", () => {
  it("accepts the named refusal and rejects anything else", () => {
    const refused = { status: "failed", failure: { code: "omni.capability-not-enabled", message: "No longer a lead", retryable: false } };
    expect(() => assertCommandRefusedAfterWithdrawal(refused)).not.toThrow();
    expect(() => assertCommandRefusedAfterWithdrawal({ status: "applied" })).toThrow(/must fail/);
    expect(() => assertCommandRefusedAfterWithdrawal({ status: "failed", failure: { code: "omni.unavailable" } })).toThrow(/omni\.capability-not-enabled/);
  });
});

describe("assertDuplicateEventDelivery", () => {
  it("applies a repeated event id exactly once", () => {
    expect(assertDuplicateEventDelivery([statusEvent, statusEvent])).toEqual([statusEvent]);
  });

  it("rejects a scenario with no duplicate to test", () => {
    expect(() => assertDuplicateEventDelivery([statusEvent])).toThrow(/requires a repeated event ID/);
  });

  it("rejects a reused id whose payload changed", () => {
    const mutated = { ...statusEvent, event: { type: "transport-status", status: "error" } } as ProviderEventEnvelope<"voice">;
    expect(() => assertDuplicateEventDelivery([statusEvent, mutated])).toThrow(/changed its payload/);
  });
});

describe("assertReconnectWithMissedAssignments", () => {
  const before: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [] };
  const reconnect = {
    id: "event-2", sessionId: "session-1",
    occurredAt: "2026-08-21T01:01:00Z",
    event: { type: "snapshot", reason: "reconnected", snapshot: { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [voiceTask] } },
  } as const satisfies ProviderEventEnvelope<"voice">;

  it("accepts a reconnect snapshot carrying the missed assignment", () => {
    expect(() => assertReconnectWithMissedAssignments(before, reconnect, [voiceTask.assignmentId])).not.toThrow();
  });

  it("rejects a reconnect snapshot that lost the missed assignment", () => {
    const empty = { ...reconnect, event: { ...reconnect.event, snapshot: before } } as ProviderEventEnvelope<"voice">;
    expect(() => assertReconnectWithMissedAssignments(before, empty, [voiceTask.assignmentId])).toThrow(/missing task/);
  });

  it("rejects a task that was already present and therefore never missed", () => {
    const populated: Snapshot<"voice"> = { ...before, tasks: [voiceTask] };
    expect(() => assertReconnectWithMissedAssignments(populated, reconnect, [voiceTask.assignmentId])).toThrow(/was not missed/);
  });

  it("rejects an event that is not a reconnect snapshot", () => {
    expect(() => assertReconnectWithMissedAssignments(before, statusEvent, [])).toThrow(/requires a reconnected snapshot/);
  });
});

describe("assertBreakFollowsItsRequests", () => {
  const at = "2026-08-21T09:00:00Z";
  const state = (status: BreakStatus, over: Record<string, unknown> = {}, id: string = status): ProviderEventEnvelope<"voice"> =>
    ({ id, sessionId: "session-1", occurredAt: at, event: { type: "break-state", break: { status, canRequestBreak: true, ...(status === "on-break" || status === "starting-after-task" ? { type: "break" } : {}), ...over } } }) as ProviderEventEnvelope<"voice">;
  const rulesOf = (run: () => void): string[] => { try { run(); return []; } catch (error) { return (error as { violations?: { rule: string }[] }).violations?.map(v => v.rule) ?? [String(error)]; } };
  const idle: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [] };

  it("accepts every move the guide describes", () => {
    // Asked, decided, committed while working, begun when the work ended, ended.
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("awaiting-approval"), state("granted"), state("starting-after-task"), state("on-break"), state("not-requested")], idle))).toEqual([]);
    // Granted at once and committed with nothing outstanding; denied; cancelled after a grant.
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("granted"), state("on-break"), state("not-requested")], idle))).toEqual([]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("awaiting-approval"), state("not-requested")], idle))).toEqual([]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("granted"), state("not-requested")], idle))).toEqual([]);
    // The platform's own break: in effect with nobody asking, on a providerOnly reason, and ended by the agent.
    const own = { reasons: [{ id: "no-answer", label: "No answer", providerOnly: true }], activeReasonId: "no-answer" };
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("on-break", own), state("not-requested", { reasons: own.reasons })], idle))).toEqual([]);
    // A lead's prompt, accepted: it is a grant, committed as any grant is.
    const ask = { id: "prompt-1", by: "M-1", since: at };
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("not-requested", { pendingPrompt: ask }), state("granted"), state("on-break"), state("not-requested", {}, "ended")], idle))).toEqual([]);
    // A reconnect snapshot resets where the break stands; the same state twice is nothing.
    const reconnect: ProviderEventEnvelope<"voice"> = { id: "r", sessionId: "session-1", occurredAt: at, event: { type: "snapshot", reason: "reconnected", snapshot: { ...idle, break: { status: "granted", canRequestBreak: true } } } };
    expect(rulesOf(() => assertBreakFollowsItsRequests([reconnect, state("starting-after-task"), state("starting-after-task", {}, "again")], idle))).toEqual([]);
    // A first delta has no baseline.
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("on-break")]))).toEqual(["stream.breakState.baseline"]);
  });

  it("refuses a commit's states with no grant behind them", () => {
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("starting-after-task")], idle))).toEqual(["stream.breakState.commitBeforeGrant"]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("on-break")], idle))).toEqual(["stream.breakState.commitBeforeGrant"]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("awaiting-approval"), state("on-break")], idle))).toEqual(["stream.breakState.commitBeforeGrant"]);
  });

  it("refuses a break that goes backwards", () => {
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("granted"), state("on-break"), state("granted", {}, "g2")], idle))).toEqual(["stream.breakState.backwards"]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("granted"), state("starting-after-task"), state("awaiting-approval")], idle))).toEqual(["stream.breakState.backwards"]);
    expect(rulesOf(() => assertBreakFollowsItsRequests([state("granted"), state("awaiting-approval")], idle))).toEqual(["stream.breakState.backwards"]);
  });
});

describe("assertAudioFollowsTheTask", () => {
  const at = "2026-08-21T09:00:00Z";
  const call = (phase: Task<"voice">["phase"]): Task<"voice"> => ({ ...voiceTask, phase });
  const offered = (): ProviderEventEnvelope<"voice"> => ({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "task-offered", task: { ...call("pending"), acceptance: "consent" } } });
  const updated = (phase: Task<"voice">["phase"], id = "e2"): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: call(phase) } });
  // A connect-back returns a completing task, with the party ringing on the host's dial.
  const connectingBack = (id: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at,
    event: { type: "task-updated", task: { ...call("in-progress"), onCall: [{ role: "party", dialId: "dial-9", stage: "ringing", since: at }] } } });
  const audioReady = (id = "e2b"): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-audio-started", assignmentId: voiceTask.assignmentId } });
  const audioEnded: ProviderEventEnvelope<"voice"> = { id: "e3", sessionId: "session-1", occurredAt: at, event: { type: "task-audio-ended", assignmentId: voiceTask.assignmentId } };
  const ended: ProviderEventEnvelope<"voice"> = { id: "e4", sessionId: "session-1", occurredAt: at, event: { type: "task-ended", assignmentId: voiceTask.assignmentId, outcome: { type: "completed", by: "agent" } } };
  const rulesOf = (run: () => void): string[] => { try { run(); return []; } catch (error) { return (error as { violations?: { rule: string }[] }).violations?.map(v => v.rule) ?? [String(error)]; } };

  it("rejects audio events on non-voice tasks without changing their state", () => {
    for (const channel of ["chat", "email"] as const) {
      const work: Task = { ...voiceTask, channel, capabilities: {}, browsers: [], phase: "in-progress" };
      const initial: Snapshot = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [work] };
      expect(rulesOf(() => assertAudioFollowsTheTask([audioReady(), audioEnded, ended], initial))).toEqual([
        "stream.taskAudio.channel", "stream.taskAudio.channel",
      ]);
    }
  });

  it("accepts a call offered, started, made ready, whose audio ends, completing, then ending", () => {
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, updated("completing", "e5"), ended]))).toEqual([]);
    // A snapshot may carry the task in with its audio ready; connecting back puts audio back and it ends again.
    expect(rulesOf(() => assertAudioFollowsTheTask([audioEnded, updated("completing"), connectingBack("e5"), audioReady("e5b"), { ...audioEnded, id: "e6" }, updated("completing", "e7"), ended], { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [{ ...call("in-progress"), audio: "started" }] }))).toEqual([]);
  });

  it("refuses a task that completes around its audio: completing while the audio the stream holds is still started", () => {
    // An update that omits audio and moves to completing is caught too.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), updated("completing", "e5")]))).toEqual(["stream.taskUpdated.audioOpen", "stream.taskUpdated.audio"]);
    // The control: audio ended first, and a task that never had audio.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, updated("completing", "e5"), ended]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), updated("completing", "e5"), ended]))).toEqual([]);
  });

  it("holds a conversation the provider completes itself to publishing completing first, where it stated an allowance to run", () => {
    const chat = (over: Record<string, unknown>) => {
      const { onCall: _room, audio: _media, ...rest } = voiceTask as Record<string, unknown>;
      return { ...rest, assignmentId: "alloc-c7", channel: "chat", capabilities: {}, completionMode: "provider-automatic", wrapAllowance: 60, ...over };
    };
    const env = (id: string, event: Record<string, unknown>) => ({ id, sessionId: "session-1", occurredAt: at, event }) as unknown as ProviderEventEnvelope;
    const chatOffered = (over: Record<string, unknown> = {}) => env("c1", { type: "task-offered", task: chat({ phase: "pending", acceptance: "consent", ...over }) });
    const chatUpdated = (phase: string, over: Record<string, unknown> = {}, id = "c2") => env(id, { type: "task-updated", task: chat({ phase, ...(phase === "completing" ? { wrapEndsInSeconds: 60 } : {}), ...over }) });
    const chatEnded = (outcome: Record<string, unknown>) => env("c9", { type: "task-ended", assignmentId: "alloc-c7", outcome });
    const completed = { type: "completed", by: "provider" };
    // Completed straight from in-progress, the sixty seconds it stated were never given.
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), chatUpdated("in-progress"), chatEnded(completed)]))).toEqual(["stream.taskEnded.unwrapped"]);
    // The controls: completing published first; nothing to wrap; the agent completes; the ending is not a completion.
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), chatUpdated("in-progress"), chatUpdated("completing", {}, "c3"), chatEnded(completed)]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered({ wrapAllowance: 0 }), chatUpdated("in-progress", { wrapAllowance: 0 }), chatEnded(completed)]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered({ completionMode: "agent-command" }), chatUpdated("in-progress", { completionMode: "agent-command" }), chatEnded({ type: "completed", by: "agent" })]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), chatUpdated("in-progress"), chatEnded({ type: "cancelled", by: "party" })]))).toEqual([]);
    // A message lands on the chat it names: one open, never one ended or never seen.
    const message = (id: string, assignmentId: string) => env(id, { type: "task-message", assignmentId, message: { id: "m-1", from: { role: "party" }, sentAt: at, text: "Hello" } });
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), chatUpdated("in-progress"), message("c4", "alloc-c7"), chatUpdated("completing", {}, "c5"), chatEnded(completed)]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), message("c4", "alloc-c8"), chatUpdated("in-progress"), chatUpdated("completing", {}, "c5"), chatEnded(completed)]))).toEqual(["stream.assignment.unknown"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([chatOffered(), chatUpdated("in-progress"), chatUpdated("completing", {}, "c5"), chatEnded(completed), message("c10", "alloc-c7")]))).toEqual(["stream.assignment.ended"]);
  });

  it("refuses a voice ending with the audio still started, whatever the outcome: the audio ends first", () => {
    const takenOver: ProviderEventEnvelope<"voice"> = { id: "e9", sessionId: "session-1", occurredAt: at, event: { type: "task-ended", assignmentId: voiceTask.assignmentId, outcome: { type: "taken-over", leadId: "L-9" } } };
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), ended]))).toEqual(["stream.taskEnded.audioOpen"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), takenOver]))).toEqual(["stream.taskEnded.audioOpen"]);
    // The controls: the audio ended first, and a task that never had audio.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, takenOver]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), ended]))).toEqual([]);
  });

  it("gives a host-placed dial audio from dialling: audio on a task whose party the host is ringing, and on no other task not at work", () => {
    const dialled = (id: string, phase: Task<"voice">["phase"]): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at,
      event: { type: "task-offered", task: { ...call(phase), acceptance: "automatic", onCall: [{ role: "party", dialId: "dial-3", stage: "ringing", since: at }] } } });
    expect(rulesOf(() => assertAudioFollowsTheTask([dialled("d1", "pending"), audioReady("d2")]))).toEqual([]);
    // The control: an offered task nobody is dialling has no audio yet.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), audioReady()]))).toEqual(["stream.taskAudioStarted.beforeWork"]);
  });

  it("holds the party's stage to its life: joined once after the answered outcome, then no stage, and only a dial it saw brings a completing task back", () => {
    const outcome = (id: string, dialId: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "dial-outcome", dialId, assignmentId: voiceTask.assignmentId, outcome: "answered" } });
    const party = (id: string, entry: Record<string, unknown>): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...call("in-progress"), onCall: [{ role: "party", since: at, ...entry }] } } });
    const joined = { stage: "joined", dialId: "dial-9" };
    const back = [offered(), updated("in-progress"), audioReady(), audioEnded, updated("completing", "e5"), connectingBack("e6"), outcome("e7", "dial-9")];
    // joined is stated once, after the answered outcome; a party with no stage is on the call.
    expect(rulesOf(() => assertAudioFollowsTheTask([...back, party("e8", joined), party("e9", {})]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([...back, party("e8", joined), party("e9", joined)]))).toEqual(["stream.taskUpdated.stage.lingering"]);
    // A completing task comes back on a party ringing, or joined by a dial the stream saw answered.
    expect(rulesOf(() => assertAudioFollowsTheTask([...back, party("e8", joined)]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, updated("completing", "e5"), party("e6", { stage: "joined", dialId: "dial-old" })])))
      .toEqual(["stream.taskUpdated.phase"]);
  });

  it("lets a connect-back release ended audio on the way back: the follow rule keeps the same exception as the phase rule", () => {
    const completingEnded: ProviderEventEnvelope<"voice"> = { id: "e5", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...call("completing"), audio: "ended" } } };
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, completingEnded, connectingBack("e6")]))).toEqual([]);
    // The control: after ended audio, a phase that is not completing and not a connect-back is still refused.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, completingEnded, updated("in-progress", "e6")]))).toEqual(["stream.taskUpdated.phase", "stream.taskAudioEnded.follow"]);
  });

  it("holds a resync snapshot to what the stream knew: no phase backwards, and no audio forgotten on a task still at work", () => {
    const resync = (task: Record<string, unknown>, id = "s1") => ({ id, sessionId: "session-1", occurredAt: at,
      event: { type: "snapshot", reason: "reconnected", snapshot: { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [task] } } }) as unknown as ProviderEventEnvelope<"voice">;
    // A snapshot that carries the task at work without its audio lost state.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), resync(call("in-progress"))]))).toEqual(["stream.snapshot.audio"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), resync({ ...call("paused") })]))).toEqual(["stream.snapshot.audio"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), resync({ ...call("in-progress"), audio: "started" })]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), resync({ ...call("completing"), audio: "ended" })]))).toEqual([]);
    // A task does not go backwards on a resync either; the same phase, or a later one, stands.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), resync(call("confirmed"))]))).toEqual(["stream.snapshot.phase"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), resync(call("in-progress"))]))).toEqual([]);
    // A task under another assignment is a new task.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), resync({ ...call("pending"), assignmentId: "alloc-43" })]))).toEqual([]);
  });

  it("refuses audio that moves before the work began, arrives twice, or ends where none arrived", () => {
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), audioReady()]))).toEqual(["stream.taskAudioStarted.beforeWork"]);
    // A connect-back returns a completing task to in-progress before any audio arrives.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, updated("completing", "e5"), audioReady("e6")]))).toEqual(["stream.taskAudioStarted.beforeWork"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), audioEnded]))).toEqual(["stream.taskAudioEnded.beforeWork", "stream.taskAudioEnded.silent"]);
    // A live call whose provider said nothing about its audio.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioEnded]))).toEqual(["stream.taskAudioEnded.silent"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioReady("e2c")]))).toEqual(["stream.taskAudioStarted.duplicate"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([audioReady()]))).toEqual(["stream.assignment.unknown"]);
  });

  it("lets an update re-state audio, and refuses one that moves it", () => {
    const restated = (id: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...call("paused"), audio: "started" } } });
    const arrives = (id: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...call("in-progress"), audio: "started" } } });
    // Republishing ready on a hold is a statement, not a second arrival.
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), restated("e2c")]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), arrives("e2c")]))).toEqual(["stream.taskUpdated.audio"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), { id: "e2d", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...call("in-progress"), audio: "ended" } } }]))).toEqual(["stream.taskUpdated.audio"]);
  });

  it("refuses audio that decides what follows", () => {
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), updated("in-progress"), audioReady(), audioEnded, updated("paused", "e5")]))).toEqual(["stream.taskAudioEnded.follow"]);
  });

  it("refuses a stream that speaks of a task it never introduced, or introduces one twice", () => {
    expect(rulesOf(() => assertAudioFollowsTheTask([updated("in-progress")]))).toEqual(["stream.taskUpdated.unknown"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([audioEnded]))).toEqual(["stream.assignment.unknown"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([ended]))).toEqual(["stream.assignment.unknown"]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), { ...offered(), id: "e9" }]))).toEqual(["stream.taskOffered.duplicate"]);
    // A call that comes back is a new assignment; the same assignment offered again after it ended is not.
    const again: ProviderEventEnvelope<"voice"> = { ...offered(), id: "e9", event: { type: "task-offered", task: { ...call("pending"), assignmentId: "alloc-43", acceptance: "consent" } } };
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), ended, again]))).toEqual([]);
    expect(rulesOf(() => assertAudioFollowsTheTask([offered(), ended, { ...offered(), id: "e9" }]))).toEqual(["stream.taskOffered.duplicate"]);
  });
});

describe("TaskStream names a task by its assignment alone", () => {
  const at = "2026-08-21T09:00:00Z";
  const rulesOf = (violations: { rule: string }[]) => violations.map(v => v.rule);
  const life = (assignmentId: string, over: Record<string, unknown> = {}): Task<"voice"> => ({ ...voiceTask, assignmentId, ...over }) as unknown as Task<"voice">;
  const env = (id: string, event: unknown): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event } as ProviderEventEnvelope<"voice">);
  const offered = (assignmentId: string, id = "o1") => env(id, { type: "task-offered", task: life(assignmentId, { phase: "pending", acceptance: "consent" }) });
  const ended = (assignmentId: string, id = "x1") => env(id, { type: "task-ended", assignmentId, outcome: { type: "completed", by: "agent" } });
  const audioEnded = (assignmentId: string, id = "m1") => env(id, { type: "task-audio-ended", assignmentId });
  const outcome = (assignmentId: string | undefined, id = "d1") => env(id, { type: "dial-outcome", dialId: "dial-1a0", outcome: "no-answer", assignmentId: voiceTask.assignmentId, ...(assignmentId === undefined ? {} : { assignmentId }) });
  const seeded = (assignmentId: string, over: Record<string, unknown> = {}) => { const s = new TaskStream(); s.seed({ tasks: [life(assignmentId, over)] }); return s; };

  it("lets a call come back as a new assignment, and refuses an assignment offered twice", () => {
    const s = new TaskStream(); s.seed({ tasks: [] });
    expect(rulesOf(s.apply(offered("alloc-1")))).toEqual([]);
    expect(rulesOf(s.apply(ended("alloc-1")))).toEqual([]);
    expect(rulesOf(s.apply(offered("alloc-2", "o2")))).toEqual([]);
    expect(rulesOf(s.apply(ended("alloc-2", "x2")))).toEqual([]);
    expect(rulesOf(s.apply(offered("alloc-1", "o3")))).toEqual(["stream.taskOffered.duplicate"]);
  });

  it("refuses an update naming an assignment that is not open", () => {
    const s = seeded("alloc-1");
    expect(rulesOf(s.apply(env("u1", { type: "task-updated", task: life("alloc-1") })))).toEqual([]);
    expect(rulesOf(s.apply(env("u2", { type: "task-updated", task: life("alloc-0") })))).toEqual(["stream.taskUpdated.unknown"]);
  });

  it("does not let a late ending or audio event for a life that ended land on the life now open, and names a life nobody saw", () => {
    const s = new TaskStream(); s.seed({ tasks: [] });
    s.apply(offered("alloc-1")); s.apply(ended("alloc-1")); s.apply(offered("alloc-2", "o2"));
    s.apply(env("u", { type: "task-updated", task: life("alloc-2", { phase: "in-progress", audio: "started" }) }));
    // The first customer's late ending must not end the second customer's call.
    expect(rulesOf(s.apply(ended("alloc-1", "x9")))).toEqual(["stream.assignment.ended"]);
    expect(rulesOf(s.apply(audioEnded("alloc-1", "m9")))).toEqual(["stream.assignment.ended"]);
    expect(rulesOf(s.apply(audioEnded("alloc-7", "m8")))).toEqual(["stream.assignment.unknown"]);
    // The control: the open life's own events stand, and the task is still open after the refused ending.
    expect(rulesOf(s.apply(audioEnded("alloc-2", "m2")))).toEqual([]);
    expect(rulesOf(s.apply(ended("alloc-2", "x2")))).toEqual([]);
  });

  it("lets a dial outcome name a life that has ended, since a dial placed late outlives its call", () => {
    const s = seeded("alloc-1", { onCall: [{ role: "party", since: at }, { role: "added", contactId: "tier2", dialId: "dial-1a0", stage: "ringing", since: at }] });
    s.apply(ended("alloc-1"));
    expect(rulesOf(s.apply(outcome("alloc-1")))).toEqual([]);
    const room = { onCall: [{ role: "party", since: at }, { role: "added", contactId: "tier2", dialId: "dial-1a0", stage: "ringing", since: at }] };
    expect(rulesOf(seeded("alloc-1", room).apply(outcome("alloc-9")))).toEqual(["stream.assignment.unknown"]);
    expect(rulesOf(seeded("alloc-1", room).apply(outcome("alloc-1")))).toEqual([]);
  });
});

describe("TaskStream holds a task to the table: it does not go backwards", () => {
  const at = "2026-08-21T09:00:00Z";
  const rulesOf = (violations: { rule: string }[]) => violations.map(v => v.rule);
  const room = [{ role: "party" as const, since: at }, { role: "agent" as const, userId: "1042", since: at }];
  const inPhase = (phase: Task["phase"], over: Record<string, unknown> = {}): Task<"voice"> =>
    ({ ...voiceTask, phase, onCall: phase === "completing" ? [] : room, ...over }) as unknown as Task<"voice">;
  const seeded = (phase: Task["phase"]) => { const s = new TaskStream(); s.seed({ tasks: [inPhase(phase)] }); return s; };
  const update = (phase: Task["phase"], over: Record<string, unknown> = {}): ProviderEventEnvelope<"voice"> =>
    ({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: inPhase(phase, over) } });

  it("lets a task move forward by any number of steps, and stand where it is", () => {
    for (const [from, to] of [["pending", "confirmed"], ["pending", "in-progress"], ["pending", "completing"], ["confirmed", "preview"], ["confirmed", "in-progress"],
      ["preview", "in-progress"], ["preview", "completing"], ["in-progress", "paused"], ["paused", "in-progress"], ["in-progress", "completing"], ["paused", "completing"],
      ["in-progress", "in-progress"], ["completing", "completing"]] as const) {
      expect(rulesOf(seeded(from).apply(update(to))), `${from} -> ${to}`).toEqual([]);
    }
  });

  it("refuses a phase unreachable from the one last read", () => {
    for (const [from, to] of [["confirmed", "pending"], ["in-progress", "pending"], ["in-progress", "confirmed"], ["in-progress", "preview"], ["paused", "pending"],
      ["paused", "confirmed"], ["completing", "pending"], ["completing", "confirmed"], ["completing", "preview"], ["completing", "in-progress"], ["completing", "paused"]] as const) {
      expect(rulesOf(seeded(from).apply(update(to))), `${from} -> ${to}`).toContain("stream.taskUpdated.phase");
    }
  });

  it("lets a completing task come back through a connect-back, which the update shows on the party", () => {
    // The party being dialled back, ringing with the host's dial, is what brings a completing task to in-progress.
    const dialled = [{ role: "party" as const, dialId: "dial-9", stage: "ringing" as const, since: at }, { role: "agent" as const, userId: "1042", since: at }];
    expect(rulesOf(seeded("completing").apply(update("in-progress", { onCall: dialled })))).toEqual([]);
    // A callback the platform places on the same task shows the same thing without a host dial.
    const callingBack = [{ role: "party" as const, stage: "ringing" as const, since: at }, { role: "agent" as const, userId: "1042", since: at }];
    expect(rulesOf(seeded("completing").apply(update("in-progress", { onCall: callingBack })))).toEqual([]);
    // The control: the same move with nobody being dialled is refused.
    expect(rulesOf(seeded("completing").apply(update("in-progress")))).toEqual(["stream.taskUpdated.phase"]);
    // The party joins only on an answered outcome for that dial.
    const ringing = new TaskStream(); ringing.seed({ tasks: [inPhase("in-progress", { onCall: dialled })] });
    const joined = [{ ...dialled[0]!, stage: "joined" as const }, dialled[1]!];
    expect(rulesOf(ringing.apply(update("in-progress", { onCall: joined })))).toEqual(["stream.taskUpdated.stage"]);
    const answered = new TaskStream(); answered.seed({ tasks: [inPhase("in-progress", { onCall: dialled })] });
    answered.apply({ id: "d1", sessionId: "session-1", occurredAt: at, event: { type: "dial-outcome", dialId: "dial-9", outcome: "answered" } } as ProviderEventEnvelope<"voice">);
    expect(rulesOf(answered.apply(update("in-progress", { onCall: joined })))).toEqual([]);
  });
});

describe("TaskStream holds a record once read", () => {
  const at = "2026-08-21T09:00:00Z";
  const rulesOf = (violations: { rule: string }[]) => violations.map(v => v.rule);
  const answered = { step: "answered" as const, at: "2026-08-21T08:59:41Z", by: "a-17" };
  const held = { step: "held" as const, at: "2026-08-21T09:02:10Z", seconds: 35, by: "a-17" };
  const muted = { step: "muted" as const, at: "2026-08-21T09:04:00Z", seconds: 4, by: "a-17", mutedBy: "host" as const };
  const withRecord = (steps: unknown[] | undefined): Task<"voice"> =>
    ({ ...voiceTask, history: steps === undefined ? undefined : { steps } }) as unknown as Task<"voice">;
  const seeded = (steps: unknown[] | undefined) => { const s = new TaskStream(); s.seed({ tasks: [withRecord(steps)] }); return s; };
  const update = (steps: unknown[] | undefined): ProviderEventEnvelope<"voice"> =>
    ({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: withRecord(steps) } });
  const resync = (steps: unknown[] | undefined): ProviderEventEnvelope<"voice"> =>
    ({ id: "s1", sessionId: "session-1", occurredAt: at, event: { type: "snapshot", reason: "reconnected", snapshot: { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [withRecord(steps)] } } });

  it("lets a record grow or stand, and refuses its loss on an update", () => {
    expect(rulesOf(seeded([answered]).apply(update([answered, held])))).toEqual([]);
    expect(rulesOf(seeded([answered, held]).apply(update([answered, held])))).toEqual([]);
    expect(rulesOf(seeded([answered, held]).apply(update([answered, held, muted])))).toEqual([]);
    // A record that arrives where there was none is a record arriving.
    expect(rulesOf(seeded(undefined).apply(update([answered])))).toEqual([]);
    // Lost: an entry the host read is gone, or the whole record is.
    expect(rulesOf(seeded([answered, held]).apply(update([answered])))).toEqual(["stream.taskUpdated.history"]);
    expect(rulesOf(seeded([answered, held]).apply(update(undefined)))).toEqual(["stream.taskUpdated.history"]);
    // An entry is known by its step and instant.
    expect(rulesOf(seeded([answered, { ...held, seconds: undefined }]).apply(update([answered, held])))).toEqual([]);
  });

  it("holds a resync snapshot to the same rule", () => {
    expect(rulesOf(seeded([answered, held]).apply(resync([answered])))).toEqual(["stream.snapshot.history"]);
    expect(rulesOf(seeded([answered, held]).apply(resync(undefined)))).toEqual(["stream.snapshot.history"]);
    // The control: a snapshot may restate the record or add to it.
    expect(rulesOf(seeded([answered, held]).apply(resync([answered, held])))).toEqual([]);
    expect(rulesOf(seeded([answered]).apply(resync([answered, held, muted])))).toEqual([]);
    // After a snapshot, the shorter record is the one held.
    const stream = seeded([answered]); stream.apply(resync([answered, held]));
    expect(rulesOf(stream.apply(update([answered])))).toEqual(["stream.taskUpdated.history"]);
  });
});

describe("TaskStream holds terms once read", () => {
  const at = "2026-08-21T09:00:00Z";
  const rulesOf = (violations: { rule: string }[]) => violations.map(v => v.rule);
  const under = (capabilitySource: Task["capabilitySource"], id = "e1"): ProviderEventEnvelope<"voice"> =>
    ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...voiceTask, capabilitySource } } });
  const seeded = (capabilitySource: Task["capabilitySource"]) => { const s = new TaskStream(); s.seed({ tasks: [{ ...voiceTask, capabilitySource }] }); return s; };

  it("lets terms arrive, and refuses their loss", () => {
    // Arriving: the terms were unread and now are read, under either kind of governance.
    expect(rulesOf(seeded("not-yet-read").apply(under("queue")))).toEqual([]);
    expect(rulesOf(seeded("not-yet-read").apply(under("nobody")))).toEqual([]);
    expect(rulesOf(seeded("not-yet-read").apply(under("not-yet-read")))).toEqual([]);
    // Moving queues, or into one: a fact replacing a fact.
    expect(rulesOf(seeded("nobody").apply(under("queue")))).toEqual([]);
    expect(rulesOf(seeded("queue").apply(under("queue")))).toEqual([]);
    // Lost: a task that had its terms cannot say it never did.
    expect(rulesOf(seeded("queue").apply(under("not-yet-read")))).toEqual(["stream.taskUpdated.capabilitySource"]);
    expect(rulesOf(seeded("nobody").apply(under("not-yet-read")))).toEqual(["stream.taskUpdated.capabilitySource"]);
  });

  it("keeps a call's direction for the task's life", () => {
    const going = (direction: string) => ({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task: { ...voiceTask, direction } } }) as ProviderEventEnvelope<"voice">;
    const fresh = () => { const s = new TaskStream(); s.seed({ tasks: [voiceTask] }); return s; };
    expect(rulesOf(fresh().apply(going("inbound")))).toEqual([]);
    expect(rulesOf(fresh().apply(going("outbound")))).toEqual(["stream.taskUpdated.direction"]);
  });

  it("holds a snapshot to the same rule: a resync may not say a task lost the terms it had", () => {
    const resync = (capabilitySource: Task["capabilitySource"]): ProviderEventEnvelope<"voice"> =>
      ({ id: "s1", sessionId: "session-1", occurredAt: at, event: { type: "snapshot", reason: "reconnected", snapshot: { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [{ ...voiceTask, capabilitySource }] } } });
    expect(rulesOf(seeded("queue").apply(resync("not-yet-read")))).toEqual(["stream.snapshot.capabilitySource"]);
    expect(rulesOf(seeded("nobody").apply(resync("not-yet-read")))).toEqual(["stream.snapshot.capabilitySource"]);
    // The control: a snapshot may bring or restate the terms.
    expect(rulesOf(seeded("not-yet-read").apply(resync("queue")))).toEqual([]);
    expect(rulesOf(seeded("queue").apply(resync("queue")))).toEqual([]);
    // And a task the stream never knew arrives under whatever terms it has.
    const fresh = new TaskStream(); fresh.seed({ tasks: [] });
    expect(rulesOf(fresh.apply(resync("not-yet-read")))).toEqual([]);
  });

  it("holds an offer to the same rule once it is on the stream", () => {
    const s = new TaskStream(); s.seed({ tasks: [] });
    const offered: ProviderEventEnvelope<"voice"> = { id: "e0", sessionId: "session-1", occurredAt: at, event: { type: "task-offered", task: { ...voiceTask, phase: "pending", acceptance: "consent", capabilitySource: "queue" } } };
    expect(rulesOf(s.apply(offered))).toEqual([]);
    expect(rulesOf(s.apply(under("not-yet-read", "e1")))).toEqual(["stream.taskUpdated.capabilitySource"]);
    expect(rulesOf(s.apply(under("queue", "e2")))).toEqual([]);
  });
});

describe("TaskStream places a dial outcome", () => {
  const at = "2026-08-21T09:00:00Z";
  const stream = () => { const s = new TaskStream(); s.seed({ tasks: [] }); return s; };
  const outcome = (dialId: string, id = "e1"): ProviderEventEnvelope<"voice"> =>
    ({ id, sessionId: "session-1", occurredAt: at, event: { type: "dial-outcome", dialId, outcome: "answered" } });
  const rulesOf = (violations: { rule: string }[]) => violations.map(v => v.rule);

  it("accepts an outcome for a dial the host placed, once, and refuses one for a dial nobody made", () => {
    const s = stream();
    s.dialled("dial-7f2");
    expect(rulesOf(s.apply(outcome("dial-7f2")))).toEqual([]);
    // A dial has one outcome.
    expect(rulesOf(s.apply(outcome("dial-7f2", "e2")))).toEqual(["stream.dialOutcome.duplicate"]);
    expect(rulesOf(stream().apply(outcome("dial-9")))).toEqual(["stream.dialOutcome.unknown"]);
  });

  it("holds a seconds-left value to the provider's own clock: between two publications it loses at least the seconds that passed", () => {
    const s = new TaskStream();
    const wrap = (id: string, occurredAt: string, wrapEndsInSeconds: number): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt,
      event: { type: "task-updated", task: { ...voiceTask, phase: "completing", audio: "ended", onCall: [], wrapAllowance: 60, wrapEndsInSeconds } } });
    s.seed({ tasks: [{ ...voiceTask, phase: "completing", audio: "ended", onCall: [], wrapAllowance: 60, wrapEndsInSeconds: 60 }] });
    expect(rulesOf(s.apply(wrap("w1", "2026-08-21T09:00:00Z", 60)))).toEqual([]);
    // Forty seconds later on the provider's clock, a copied 60 is named; 20 is what is left; 21 is rounding.
    expect(rulesOf(s.apply(wrap("w2", "2026-08-21T09:00:40Z", 60)))).toEqual(["stream.countdown.copied"]);
    expect(rulesOf(s.apply(wrap("w3", "2026-08-21T09:00:40Z", 20)))).toEqual([]);
    expect(rulesOf(s.apply(wrap("w4", "2026-08-21T09:01:00Z", 1)))).toEqual([]);
    // A resync from a provider with a clock is held the same way; one without a clock is not.
    expect(rulesOf(s.resync({ providerTime: "2026-08-21T09:01:30Z", tasks: [{ ...voiceTask, phase: "completing", audio: "ended", onCall: [], wrapAllowance: 60, wrapEndsInSeconds: 60 }] }, "snapshot"))).toEqual(["stream.countdown.copied"]);
    expect(rulesOf(s.resync({ tasks: [{ ...voiceTask, phase: "completing", audio: "ended", onCall: [], wrapAllowance: 60, wrapEndsInSeconds: 60 }] }, "snapshot"))).toEqual([]);
  });

  it("holds how far over the expected wrap to the provider's own clock: between two publications it gains at least the seconds that passed", () => {
    const s = new TaskStream();
    const over = (wrapOverSeconds: number) => ({ ...voiceTask, phase: "completing" as const, audio: "ended" as const, onCall: [], wrapAllowance: 60, wrapEndsInSeconds: 0, wrapOverSeconds });
    const wrap = (id: string, occurredAt: string, wrapOverSeconds: number): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt,
      event: { type: "task-updated", task: over(wrapOverSeconds) } });
    s.seed({ tasks: [over(0)] });
    expect(rulesOf(s.apply(wrap("o1", "2026-08-21T09:00:00Z", 10)))).toEqual([]);
    // Forty seconds later on the provider's clock, a copied 10 is named; 50 is how far over; 49 is rounding.
    expect(rulesOf(s.apply(wrap("o2", "2026-08-21T09:00:40Z", 10)))).toEqual(["stream.overrun.copied"]);
    expect(rulesOf(s.apply(wrap("o3", "2026-08-21T09:00:40Z", 50)))).toEqual([]);
    expect(rulesOf(s.apply(wrap("o4", "2026-08-21T09:01:00Z", 69)))).toEqual([]);
    // A resync from a provider with a clock is held the same way; one without a clock is not.
    expect(rulesOf(s.resync({ providerTime: "2026-08-21T09:01:30Z", tasks: [over(69)] }, "snapshot"))).toEqual(["stream.overrun.copied"]);
    expect(rulesOf(s.resync({ tasks: [over(69)] }, "snapshot"))).toEqual([]);
  });

  it("knows a dial from the record or from who is on the call, which is how a dial made before a take-over is placed", () => {
    const inherited: Task<"voice"> = { ...voiceTask, onCall: [{ role: "added", contactId: "tier2", dialId: "dial-3c9", stage: "joined", since: at }],
      history: { steps: [{ step: "added", at, by: "A-1", dialId: "dial-1a0", contactId: "tier3", outcome: "answered" }] } };
    const s = new TaskStream();
    s.seed({ tasks: [inherited] });
    expect(rulesOf(s.apply(outcome("dial-3c9")))).toEqual([]);
    expect(rulesOf(s.apply(outcome("dial-1a0", "e2")))).toEqual([]);
    // The control: the same stream, a dial neither carried.
    expect(rulesOf(s.apply(outcome("dial-000", "e3")))).toEqual(["stream.dialOutcome.unknown"]);
    // And a dial arriving on an offer or an update counts the same way.
    const offered: ProviderEventEnvelope<"voice"> = { id: "e4", sessionId: "session-1", occurredAt: at, event: { type: "task-offered", task: { ...inherited, assignmentId: "alloc-99", phase: "pending", acceptance: "consent", onCall: [{ role: "added", contactId: "tier2", dialId: "dial-off", stage: "ringing", since: at }] } } };
    expect(rulesOf(s.apply(offered))).toEqual([]);
    expect(rulesOf(s.apply(outcome("dial-off", "e5")))).toEqual([]);
  });

  it("holds the record's outcome to the dial-outcome, whichever comes first", () => {
    const back = (outcome: string): Task<"voice"> => ({ ...voiceTask, phase: "completing",
      history: { steps: [...voiceTask.history!.steps, { step: "connected-back", at, by: "A-1", dialId: "dial-5e1", contactId: "c-17", outcome }] } } as unknown as Task<"voice">);
    const updated = (task: Task<"voice">, id: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task } });
    // The event first, then the record.
    const first = new TaskStream();
    first.seed({ tasks: [{ ...voiceTask, phase: "completing" }] });
    first.dialled("dial-5e1");
    expect(rulesOf(first.apply(outcome("dial-5e1")))).toEqual([]);
    expect(rulesOf(first.apply(updated(back("answered"), "e2")))).toEqual([]);
    expect(rulesOf(first.apply(updated(back("busy"), "e3")))).toEqual(["stream.history.outcome"]);
    // The record first, then the event.
    const later = new TaskStream();
    later.seed({ tasks: [back("busy")] });
    expect(rulesOf(later.apply(outcome("dial-5e1")))).toEqual(["stream.history.outcome"]);
    const agreeing = new TaskStream();
    agreeing.seed({ tasks: [back("answered")] });
    expect(rulesOf(agreeing.apply(outcome("dial-5e1")))).toEqual([]);
  });

  it("lets an update restate a joined entry after its answered outcome, and refuses one that joins it alone", () => {
    const ringing: Task<"voice"> = { ...voiceTask, onCall: [{ role: "added", contactId: "tier2", dialId: "dial-7f2", stage: "ringing", since: at }] };
    const joined: Task<"voice"> = { ...voiceTask, onCall: [{ role: "added", contactId: "tier2", dialId: "dial-7f2", stage: "joined", since: at }] };
    const update = (task: Task<"voice">, id: string): ProviderEventEnvelope<"voice"> => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task } });
    // The outcome comes first, then the room restated.
    const s = new TaskStream();
    s.seed({ tasks: [ringing] });
    expect(rulesOf(s.apply(outcome("dial-7f2")))).toEqual([]);
    expect(rulesOf(s.apply(update(joined, "e2")))).toEqual([]);
    // Alone, the update is moving what only an answered outcome moves.
    const alone = new TaskStream();
    alone.seed({ tasks: [ringing] });
    expect(rulesOf(alone.apply(update(joined, "e2")))).toEqual(["stream.taskUpdated.stage"]);
    // And a busy outcome does not join anyone either.
    const busy = new TaskStream();
    busy.seed({ tasks: [ringing] });
    expect(rulesOf(busy.apply({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "dial-outcome", dialId: "dial-7f2", outcome: "busy", assignmentId: voiceTask.assignmentId } }))).toEqual([]);
    expect(rulesOf(busy.apply(update(joined, "e2")))).toEqual(["stream.taskUpdated.stage"]);
    // Restating ringing, or a joined entry that was already joined, moves nothing.
    expect(rulesOf(alone.apply(update(ringing, "e3")))).toEqual([]);
  });

  it("places an outcome against a task that has already ended", () => {
    // A dial may outlive its call and still owes an outcome.
    const s = new TaskStream();
    s.seed({ tasks: [voiceTask] });
    s.dialled("dial-late");
    expect(rulesOf(s.apply({ id: "e1", sessionId: "session-1", occurredAt: at, event: { type: "task-ended", assignmentId: voiceTask.assignmentId, outcome: { type: "completed", by: "agent" } } }))).toEqual([]);
    expect(rulesOf(s.apply(outcome("dial-late", "e2")))).toEqual([]);
  });
});

describe("assertBreakAttemptProviders", () => {
  const voice = { id: "voice", authentication: "authenticated", holdsCapacity: true } as const;
  const chat = { id: "chat", authentication: "refreshing", holdsCapacity: true } as const;
  const email = { id: "email", authentication: "expired", holdsCapacity: true } as const;
  const idle = { id: "idle", authentication: "authenticated", holdsCapacity: false } as const;

  it("keeps a usable provider holding capacity in, refreshing included, and leaves an expired one out", () => {
    expect(() => assertBreakAttemptProviders([voice, chat, email, idle], ["voice", "chat"])).not.toThrow();
    // The stall: waiting on a provider whose session is dead.
    expect(() => assertBreakAttemptProviders([voice, chat, email, idle], ["voice", "chat", "email"])).toThrow(/email is expired and is not asked/);
    // And the other way: a provider that can give work cannot be skipped.
    expect(() => assertBreakAttemptProviders([voice, chat, email, idle], ["voice"])).toThrow(/chat can give the agent work/);
    expect(() => assertBreakAttemptProviders([voice, chat, email, idle], ["voice", "chat", "idle"])).toThrow(/idle holds no capacity/);
    expect(() => assertBreakAttemptProviders([voice], ["voice", "ghost"])).toThrow(/ghost is not a provider/);
  });
});

describe("assertBreakBeginsAfterTask", () => {
  const on = (approval: "not-requested" | "awaiting-approval" | "granted" | "starting-after-task" | "on-break", outstanding: number) => ({ approval, outstanding });

  it("accepts a break asked for on a task that begins when the task ends, decided or granted at once", () => {
    expect(() => assertBreakBeginsAfterTask([on("not-requested", 1), on("awaiting-approval", 1), on("granted", 1), on("starting-after-task", 1), on("on-break", 0)])).not.toThrow();
    expect(() => assertBreakBeginsAfterTask([on("granted", 2), on("starting-after-task", 2), on("starting-after-task", 1), on("on-break", 0)])).not.toThrow();
  });

  it("rejects a break that begins beside a task, or waits after the work is gone", () => {
    expect(() => assertBreakBeginsAfterTask([on("granted", 1), on("starting-after-task", 1), on("on-break", 1)])).toThrow(/begins when the work ends/);
    expect(() => assertBreakBeginsAfterTask([on("granted", 1), on("starting-after-task", 0), on("on-break", 0)])).toThrow(/should have begun/);
  });

  it("rejects a request that was not made on a task, or a commit not reported as starting-after-task", () => {
    expect(() => assertBreakBeginsAfterTask([on("granted", 0), on("on-break", 0)])).toThrow(/while a task is outstanding/);
    expect(() => assertBreakBeginsAfterTask([on("granted", 1), on("on-break", 0)])).toThrow(/starting-after-task while the work remains/);
    expect(() => assertBreakBeginsAfterTask([on("not-requested", 1)])).toThrow(/requires a request/);
    expect(() => assertBreakBeginsAfterTask([on("granted", 1), on("starting-after-task", 1)])).toThrow(/must end in effect/);
  });
});

describe("assertDeniedAndRetriedBreak", () => {
  it("accepts a refusal that returns to not-requested and a later grant", () => {
    // A refusal leaves nothing pending.
    expect(() => assertDeniedAndRetriedBreak(["awaiting-approval", "not-requested", "awaiting-approval", "granted"])).not.toThrow();
    expect(() => assertDeniedAndRetriedBreak(["awaiting-approval", "not-requested", "awaiting-approval", "on-break"])).not.toThrow();
  });

  it("accepts a provider that decides alone: granted at once, refused, granted again", () => {
    // With no approver, a request is granted at once; a refusal still returns to not-requested first.
    expect(() => assertDeniedAndRetriedBreak(["granted", "not-requested", "granted"])).not.toThrow();
    expect(() => assertDeniedAndRetriedBreak(["granted", "not-requested", "granted", "on-break"])).not.toThrow();
  });

  it("rejects a sequence that was never asked for", () => {
    expect(() => assertDeniedAndRetriedBreak(["not-requested"])).toThrow(/requires an initial request/);
    expect(() => assertDeniedAndRetriedBreak([])).toThrow(/requires an initial request/);
  });

  it("rejects a grant that was never refused, however the request was made", () => {
    expect(() => assertDeniedAndRetriedBreak(["granted"])).toThrow(/leaving nothing pending/);
    expect(() => assertDeniedAndRetriedBreak(["granted", "on-break"])).toThrow(/leaving nothing pending/);
  });

  it("rejects a refusal that leaves the request pending", () => {
    expect(() => assertDeniedAndRetriedBreak(["awaiting-approval", "granted"])).toThrow(/leaving nothing pending/);
  });

  it("rejects a sequence that never grants after the refusal", () => {
    expect(() => assertDeniedAndRetriedBreak(["awaiting-approval", "not-requested"])).toThrow(/must grant a later request/);
  });

  it("rejects a sequence that ends back at not-requested", () => {
    expect(() => assertDeniedAndRetriedBreak(["awaiting-approval", "not-requested", "granted", "not-requested"]))
      .toThrow(/must end granted or in effect/);
  });
});

describe("browser isolation", () => {
  const browser = {
    id: "crm",
    name: "CRM",
    purpose: "Customer record",
    url: "https://crm.example.test/customer/42",
    sharedProfile: true,
    isolationScheme: BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME,
  } as const satisfies TaskBrowser;
  const isolated = { ...browser, sharedProfile: false, isolationScheme: undefined } as const satisfies TaskBrowser;

  it("shares one profile across tasks under a task-type scheme", () => {
    expect(() => assertBrowserProfileIsolation(
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser },
      { providerId: "voiceco", assignmentId: "call-2-a", taskType: "Support", browser: { ...browser, id: "crm-copy" } },
      true,
    )).not.toThrow();
  });

  it("never shares a profile when sharedProfile is false", () => {
    expect(() => assertBrowserProfileIsolation(
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser },
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser: isolated },
      false,
    )).not.toThrow();
    // Two isolated browsers do not share either.
    expect(() => assertBrowserProfileIsolation(
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser: isolated },
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser: isolated },
      false,
    )).not.toThrow();
    expect(browserProfileKey({ providerId: "voiceco", assignmentId: "c-a", taskType: "Support", browser: isolated })).toBeUndefined();
  });

  it("reports a mismatch between expected and derived sharing", () => {
    expect(() => assertBrowserProfileIsolation(
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser },
      { providerId: "otherco", assignmentId: "call-1-a", taskType: "Support", browser },
      true,
    )).toThrow(/Browser profile sharing mismatch/);
    // And in the other direction.
    expect(() => assertBrowserProfileIsolation(
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser },
      { providerId: "voiceco", assignmentId: "call-2-a", taskType: "Support", browser },
      false,
    )).toThrow(/Browser profile sharing mismatch/);
  });

  it("keeps every adversarial naming variant in its own session", () => {
    const variants = ["Acme.Voice", "Acme", "acme", "Acme Voice", "Acme-Voice", "Acme%2EVoice"];
    expect(() => assertNoBrowserProfileKeyCollisions(
      variants.flatMap(providerId => ["Support", "Voice.Support", "support"].map(taskType => ({
        providerId, assignmentId: "t1-a", taskType, browser,
      }))),
    )).not.toThrow();
  });

  it("detects a genuine collision when one exists", () => {
    expect(() => assertNoBrowserProfileKeyCollisions([
      { providerId: "voiceco", assignmentId: "call-1-a", taskType: "Support", browser },
      { providerId: "voiceco", assignmentId: "call-2-a", taskType: "Support", browser },
    ])).toThrow(/collision/);
  });
});

// testAdapter: the conformance harness.

/** A voice host with everything working: the microphone captured and flowing, a speaker present. */
const speaking: HostReport = { online: true, audio: { input: { status: "available", localAudio: {} as MediaStream, flowing: true }, output: { status: "available" } } };
const context = { protocolVersion: OMNI_PROTOCOL_VERSION, sessionId: "session-1", timeZone: "Pacific/Chatham", languages: ["hi-IN", "en"], autoAcceptTasks: true, phone: "softphone" as const, host: stillHost(speaking, { muteUnavailableOnHold: true }, "stream"), store: memoryStore() };
/** The host a connection on this manifest's channel gets: audio for voice, none for the rest. */

const conformingManifest = {
  id: "acme-voice",
  displayName: "Acme Voice",
  channel: "voice",
  supportedProtocolVersions: [OMNI_PROTOCOL_VERSION],
  authenticationMethods: ["browser-sso"],
  settleMs: 150,
  orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }],
  timeCheck: true,
  idleCapabilities: {
    dial: { destinations: "any-number" },
    contacts: true,
    calendar: true,
    personalBrowser: { access: { mode: "block-all", allowList: ["https://*.example.com/*"], blockList: [] }, accessAppliesTo: "all-navigation" },
  },
  dialOutcomes: ["answered", "no-answer"],
  phones: ["softphone", "hardphone"],
} satisfies Manifest<"voice">;

// Declares breaks and publishes a UserId, so the connection needs the four break methods and getUserDetails().
const conformingSnapshot = {
  transport: "active",
  sessionId: "session-1",
  textLanguage: "en",
  providerTime: "2026-08-21T09:00:00Z",
  break: { status: "not-requested", canRequestBreak: true },
  shift: { signedInAt: "2026-08-21T08:58:12Z", talkSeconds: 4210, holdSeconds: 305, breakSeconds: 900, tasksHandled: 12 },
  skills: { waiting: 4, skills: [{ id: "billing", name: "Billing", waiting: 4, longestWaitSeconds: 192 }] },
  tasks: [{
    title: "Customer call",
    channel: "voice",
    direction: "inbound",
    taskType: "Customer Support",
    capabilities: {
      browsers: true,
      hold: true,
      outcomes: { required: true, notes: "optional", codes: [{ id: "resolved", label: "Resolved" }, { id: "callback", label: "Callback needed" }] },
      addToCall: { destinations: "contacts-only" },
      custom: [{ id: "request-supervisor", ui: { control: "button", label: "Request supervisor", placement: "secondary", render: "inline" } }],
    },
    capabilitySource: "queue",
    assignmentId: "alloc-42",
    phase: "in-progress",
    audio: "started",
    completionMode: "agent-command",
    wrapAllowance: 60,
    party: { name: "Maya Rao", number: "+919876543210" },
    browsers: [
      { id: "crm", name: "CRM", purpose: "Customer record", url: "https://crm.example.com/42", sharedProfile: true, isolationScheme: "ProviderName.TaskTypeName.TabName" },
      { id: "kb", name: "Knowledge", purpose: "Article lookup", url: "https://kb.example.com/", sharedProfile: false },
    ],
    history: { steps: [
        { step: "queued", at: "2026-08-21T08:59:19Z", seconds: 41 },
        { step: "answered", at: "2026-08-21T09:00:00Z", by: "A-1" },
    ] },
  }],
  contacts: [{ id: "c-1", name: "Asha Rao", number: "+919876543210", email: "asha@example.com", attributes: [{ key: "Category", value: "High priority" }] }],
  calendar: [{ id: "cb-1", title: "Callback", startsAt: "2026-08-21T10:00:00Z", endsAt: "2026-08-21T10:15:00Z" }],
} satisfies Snapshot<"voice">;

/** Declares nothing optional, so no optional method is required of it. */
const minimalSnapshot = {
  transport: "active",
  sessionId: "session-1",
  textLanguage: "en",
  providerTime: "2026-08-21T09:00:00Z",
  break: { status: "not-requested", canRequestBreak: true },
  tasks: [],
} satisfies Snapshot<"voice">;

/** Declares no idle capability, so the minimal snapshot owes it no contribution. */
const plainManifest = { ...conformingManifest, idleCapabilities: undefined } satisfies Manifest<"voice">;

interface AdapterOverrides {
  manifest?: unknown;
  snapshot?: unknown;
  emit?: (listener: (envelope: ProviderEventEnvelope<"voice">) => void) => void;
  /** Replaces connect() entirely, for an adapter that cannot connect. */
  connect?: () => Promise<never>;
  /** An adapter that never asks the host anything. */
  ignoresHost?: boolean;
  /** An adapter that does one half of consulting the host: reads the report and never subscribes, or subscribes and never reads. */
  consultsHost?: "report-only" | "subscribe-only";
  /** Sees the context connect() was handed. */
  onConnect?: (connectContext: ConnectContext) => void;
  /** Publishes once the host has stated capacity. */
  emitOnCapacity?: (listener: (envelope: ProviderEventEnvelope<"voice">) => void) => void;
  /** Publishes once the host has stated count 0, host-stopped. */
  emitOnStop?: (listener: (envelope: ProviderEventEnvelope<"voice">) => void) => void;
  /** Publishes once the application switches the team feature on. Absent, the conforming adapter answers with an empty team. */
  emitOnLeadFeatures?: (listener: (envelope: ProviderEventEnvelope<"voice">) => void) => void;
  /** Told when the host unsubscribes. */
  onUnsubscribe?: () => void;
  /** Publishes authentication states to the harness once it subscribes to the session. */
  emitAuthentication?: (listener: (state: AuthenticationState) => void, secrets: SecretStore) => void;
  /** A token the adapter stores in the secrets when its session is created. */
  storesSecret?: boolean;
  /** Methods to replace, or to remove by passing `undefined`. */
  connection?: Partial<Record<keyof Connection<"voice">, unknown>>;
  authenticated?: boolean;
  /** What the session declares. Breaks by default, so the conforming connection needs the four methods. */
  capabilities?: UserCapabilities;
  /** The zone the identity republishes; `false` for a provider that never stored it. */
  identityTimeZone?: string | false;
  disconnect?: () => Promise<void>;
  close?: () => Promise<void>;
}

function makeAdapter(overrides: AdapterOverrides = {}) {
  const disconnect = vi.fn(overrides.disconnect ?? (async () => undefined));
  const close = vi.fn(overrides.close ?? (async () => undefined));
  const unsubscribe = vi.fn(() => undefined);
  const unsubscribeAuthentication = vi.fn(() => undefined);
  const adapter = {
    manifest: (overrides.manifest ?? conformingManifest) as Manifest<"voice">,
    async createAuthenticationSession(authenticationContext: AuthenticationContext) {
      if (overrides.storesSecret) await authenticationContext.secrets.set("refresh-token", "rt-1");
      return {
        state: () => overrides.authenticated === false
          ? { status: "signed-out" as const }
          : { status: "authenticated" as const, identity: { id: "1042", displayName: "Asha Rao", timeZone: (overrides.identityTimeZone === false ? undefined : overrides.identityTimeZone ?? "Pacific/Chatham") as string }, capabilities: overrides.capabilities ?? { breaks: true }, expiresAt: "2026-08-21T12:00:00Z" },
        subscribe: (listener: (state: AuthenticationState) => void) => {
          overrides.emitAuthentication?.(listener, authenticationContext.secrets);
          return unsubscribeAuthentication;
        },
        start: async () => ({ status: "rejected" as const, failure: { code: "already-authenticated", message: "Already authenticated", retryable: false } }),
        complete: async () => ({ status: "rejected" as const, failure: { code: "no-flow", message: "No authentication flow", retryable: false } }),
        cancelAuthentication: async () => ({ status: "applied" as const }),
        signOut: async () => ({ status: "applied" as const }),
        close,
      };
    },
    async connect(connectContext) {
      connectContext.signal?.throwIfAborted();
      if (overrides.connect !== undefined) return overrides.connect();
      let subscribed: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      let emittedOnCapacity = false;
      // A voice adapter reads the host's report and subscribes before it declares the agent ready.
      if (overrides.ignoresHost !== true && overrides.consultsHost !== "subscribe-only") connectContext.host.report();
      if (overrides.ignoresHost !== true && overrides.consultsHost !== "report-only") connectContext.host.subscribe(() => undefined);
      overrides.onConnect?.(connectContext);
      const connection: Connection<"voice"> = {
        snapshot: async () => {
          // Give any queued asynchronous emission a chance to land before shutdown.
          await Promise.resolve();
          await Promise.resolve();
          return (overrides.snapshot ?? conformingSnapshot) as Snapshot<"voice">;
        },
        subscribe: listener => {
          subscribed = listener;
          overrides.emit?.(listener);
          return () => { overrides.onUnsubscribe?.(); unsubscribe(); };
        },
        setCapacity: async ({ count }) => {
          if (count > 0 && subscribed !== undefined && !emittedOnCapacity) { emittedOnCapacity = true; overrides.emitOnCapacity?.(subscribed); }
          if (count === 0 && subscribed !== undefined) overrides.emitOnStop?.(subscribed);
          return { status: "applied" };
        },
        refused: () => undefined,
        execute: async () => ({ status: "applied" }),
        disconnect,
        getUserDetails: async ids => ids.map(id => ({ id, displayName: `User ${id}`, timeZone: "Pacific/Chatham" })),
        getTaskMessages: async () => ({ status: "page", messages: [] }),
        dial: async ({ dialId }) => ({ status: "dialling", dialId }),
        requestBreak: async () => ({ status: "requested" }),
        commitBreak: async () => ({ status: "committed" }),
        cancelBreak: async () => ({ status: "cancelled" }),
        endBreak: async () => ({ status: "ended" }),
        answerPrompt: async () => ({ status: "answered" }),
        requestNextCall: async () => ({ status: "requested" }),
        cancelNextCall: async () => ({ status: "cancelled" }),
        releaseLinedUp: async () => ({ status: "released" }),
        executeTeam: async ({ command }) => {
          if (command.type === "lead-features" && command.enabled && subscribed !== undefined) {
            if (overrides.emitOnLeadFeatures !== undefined) overrides.emitOnLeadFeatures(subscribed);
            else subscribed({ id: "evt-team-whole", sessionId: "session-1", occurredAt: "2026-08-21T09:03:00Z", event: { type: "team-updated", team: { members: [] } } });
          }
          return { status: "applied" };
        },
        setPreference: async () => ({ status: "applied" }),
        checkTime: async ({ requestId }) => ({ requestId, sessionId: "session-1", clockId: "clock-1", providerTime: "2026-08-21T09:00:00Z" }),
        recordStep: async (report: { at: string }) => ({ status: "recorded", at: report.at }),
        openAudio: async () => ({ status: "unavailable", failure: { code: "test", message: "No audio in a test", retryable: false } }),
      };
      return { ...connection, ...overrides.connection } as Connection<"voice">;
    },
  } satisfies Adapter<"voice">;
  return { adapter, disconnect, close, unsubscribe, unsubscribeAuthentication };
}

/** The context a manifest's channel gets: a softphone on voice, no phone at all elsewhere. */
const contextFor = (manifest: unknown): ConnectContext =>
  (manifest as { channel?: string } | undefined)?.channel === "voice"
    ? { ...context, phone: "softphone", host: stillHost(speaking, { muteUnavailableOnHold: true }, "stream") }
    : { ...context, phone: undefined, host: stillHost({ online: true }) };
const rules = async (overrides: AdapterOverrides, options: { timeoutMs?: number } = {}) =>
  (await testAdapter(makeAdapter(overrides).adapter, contextFor(overrides.manifest ?? conformingManifest), { collectOnly: true, ...options })).violations.map(violation => violation.rule);
const teamEvent = (id: string, event: ProviderEventEnvelope<"voice">["event"]): ProviderEventEnvelope<"voice"> =>
  ({ id, sessionId: "session-1", occurredAt: "2026-08-21T09:05:00Z", event });

const badEnvelope = { id: "", sessionId: "session-1", occurredAt: "not-a-time", event: { type: "transport-status", status: "active" } } as unknown as ProviderEventEnvelope<"voice">;

describe("testAdapter", () => {
  it("accepts a rich conforming adapter and releases its resources", async () => {
    const { adapter, disconnect, close, unsubscribe, unsubscribeAuthentication } = makeAdapter();
    const result = await testAdapter(adapter, context);
    expect(result.violations).toEqual([]);
    expect(result.disconnectWasClean).toBe(true);
    expect(result.authenticationState.status).toBe("authenticated");
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(unsubscribeAuthentication).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("holds the host's phone to the manifest, and lets a hardphone own no audio", async () => {
    const on = async (phone: unknown, overrides: AdapterOverrides = {}, host: Host = stillHost(speaking, { muteUnavailableOnHold: true }, "stream")) =>
      (await testAdapter(makeAdapter(overrides).adapter, { ...context, phone: phone as "softphone", host } as ConnectContext, { collectOnly: true })).violations.map(v => v.rule);
    // A softphone session: the host reports audio and the adapter opens audio.
    expect(await on("softphone")).toEqual([]);
    expect(await on("softphone", { connection: { openAudio: undefined } })).toContain("connection.openAudio.required");
    expect(await on("softphone", {}, stillHost({ online: true }, { muteUnavailableOnHold: true }, "stream"))).toEqual(["context.host.audio.required"]);
    // What the host's Mute does is stated on a softphone, in one of two words, and nowhere else.
    expect(await on("softphone", {}, stillHost(speaking, { muteUnavailableOnHold: true }, "station"))).toEqual([]);
    // The softphone host promises its Mute is unavailable on hold.
    expect(await on("softphone", {}, stillHost(speaking, {}, "stream"))).toEqual(["host.guarantee.muteUnavailableOnHold.required"]);
    expect(await on("hardphone", { connection: { openAudio: undefined, recordStep: undefined } }, stillHost({ online: true }, { muteUnavailableOnHold: true }))).toEqual(["host.guarantee.muteUnavailableOnHold.unexpected"]);
    expect(await on("softphone", {}, stillHost(speaking, { muteUnavailableOnHold: true }))).toEqual(["host.mute.required"]);
    expect(await on("softphone", {}, stillHost(speaking, { muteUnavailableOnHold: true }, "soft" as "stream"))).toEqual(["host.mute"]);
    expect(await on("hardphone", { connection: { openAudio: undefined, recordStep: undefined } }, stillHost({ online: true }, {}, "stream"))).toEqual(["host.mute.unexpected"]);
    // A hardphone session: the host has no audio to report and nothing to open.
    expect(await on("hardphone", { connection: { openAudio: undefined, recordStep: undefined } }, stillHost({ online: true }))).toEqual([]);
    // A softphone's host handed to a hardphone session is wrong three times.
    expect(await on("hardphone")).toEqual(["host.guarantee.muteUnavailableOnHold.unexpected", "context.host.audio.unexpected", "host.mute.unexpected"]);
    // The choice is held to the manifest, and required on voice.
    expect(await on("hardphone", { manifest: { ...conformingManifest, phones: ["softphone"] } })).toContain("context.phone.unsupported");
    expect(await on("handset")).toContain("context.phone");
    expect(await on(undefined)).toContain("context.phone.required");
  });

  it("fails a run whose platform could not determine a task's terms, and passes one that states them", async () => {
    const [carried] = (conformingSnapshot as { tasks: Record<string, unknown>[] }).tasks;
    const under = (capabilitySource: string) => ({ ...conformingSnapshot, tasks: [{ ...carried, capabilitySource }] });
    expect(await rules({ snapshot: under("queue") })).toEqual([]);
    expect(await rules({ snapshot: under("nobody") })).toEqual([]);
    expect(await rules({ snapshot: under("not-yet-read") })).toEqual(["capabilitySource.notYetRead"]);
    // And on the wire after the snapshot: an offer under not-yet-read terms is the same fault.
    const offer = (capabilitySource: string): ProviderEventEnvelope<"voice"> => ({ id: "offer-1", sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z",
      event: { type: "task-offered", task: { ...voiceTask, assignmentId: "call-77", phase: "pending", acceptance: "consent", capabilitySource: capabilitySource as "queue" } } });
    const idle = { ...conformingSnapshot, tasks: [] };
    expect(await rules({ snapshot: idle, emitOnCapacity: listener => listener(offer("queue")) })).toEqual([]);
    expect(await rules({ snapshot: idle, emitOnCapacity: listener => listener(offer("not-yet-read")) })).toEqual(["capabilitySource.notYetRead"]);
  });

  it("requires the host to state a time zone, and the provider to keep it on the identity", async () => {
    // Both directions: the host's word is validated, and the provider is held to storing it.
    expect(await rules({})).toEqual([]);
    const without = await testAdapter(makeAdapter({}).adapter, { ...context, timeZone: undefined as unknown as string }, { collectOnly: true });
    expect(without.violations.map(v => v.rule)).toContain("context.timeZone");
    const offset = await testAdapter(makeAdapter({}).adapter, { ...context, timeZone: "+05:30" }, { collectOnly: true });
    expect(offset.violations.map(v => v.rule)).toContain("context.timeZone");
    // A zone is judged by what it denotes: Asia/Calcutta is Asia/Kolkata.
    const sameZone = await testAdapter(makeAdapter({ identityTimeZone: "Asia/Calcutta" }).adapter, { ...context, timeZone: "Asia/Kolkata" }, { collectOnly: true });
    expect(sameZone.violations.map(v => v.rule)).toEqual([]);
    // An identity without a zone, or with another zone, is named.
    expect(await rules({ identityTimeZone: false })).toContain("authentication.identity.timeZone");
    expect(await rules({ identityTimeZone: "America/Chicago" })).toEqual(["authentication.identity.timeZone.republished"]);
  });

  it("requires the host to state the agent's languages, and passes them to the adapter", async () => {
    let seen: unknown;
    const { adapter } = makeAdapter();
    const observing = { ...adapter, connect: async (connectContext: ConnectContext) => { seen = connectContext.languages; return adapter.connect(connectContext); } } as typeof adapter;
    expect((await testAdapter(observing, context, { collectOnly: true })).violations).toEqual([]);
    expect(seen).toEqual(["hi-IN", "en"]);
    const run = async (languages: unknown) =>
      (await testAdapter(makeAdapter().adapter, { ...context, languages } as unknown as ConnectContext, { collectOnly: true })).violations.map(v => v.rule);
    expect(await run(undefined)).toEqual(["context.languages"]);
    expect(await run([])).toEqual(["context.languages"]);
    expect(await run(["hi_IN"])).toEqual(["context.languages.tag"]);
  });

  it("catches a preview task that leaves preview still carrying its deadline, through the full run", async () => {
    // A task past preview cannot keep its deadline.
    const previewed = { ...conformingSnapshot.tasks[0]!, assignmentId: "call-77", capabilities: {}, browsers: [], phase: "preview" as const, direction: "outbound" as const, audio: undefined, history: undefined,
      previewEndsInSeconds: 120, atDeadline: "provider-dials" as const };
    const withPreview = { ...conformingSnapshot, tasks: [previewed] } satisfies Snapshot<"voice">;
    const update = (task: Task<"voice">): ProviderEventEnvelope<"voice"> =>
      ({ id: "evt-spread", sessionId: "session-1", occurredAt: "2026-08-21T09:01:30Z", event: { type: "task-updated", task } });
    // A call under way carries its answered step.
    const history = { steps: [{ step: "answered" as const, at: "2026-08-21T09:01:30Z" }] };
    const spread = await rules({ snapshot: withPreview, emit: listener => listener(update({ ...previewed, phase: "in-progress", history })) });
    expect(spread).toEqual(["task.preview.deadline.unexpected"]);
    // The control: the same move with both fields dropped.
    const dropped = await rules({ snapshot: withPreview, emit: listener => listener(update({ ...previewed, phase: "in-progress", history, previewEndsInSeconds: undefined, atDeadline: undefined })) });
    expect(dropped).toEqual([]);
  });

  it("says what the run never reached, so a clean result is read for what it covers", async () => {
    // The rich fixture lacks a team member list, break reasons, a prompt, a ban and events; the bare one reaches nothing.
    const run = async (overrides: AdapterOverrides) =>
      (await testAdapter(makeAdapter(overrides).adapter, context, { collectOnly: true })).notTested;
    const state = (subjects: readonly ContractSubject[]) => subjects.filter(subject => !subject.startsWith("event."));
    const events = (subjects: readonly ContractSubject[]) => subjects.filter(subject => subject.startsWith("event."));
    const everyEvent: ContractSubject[] = [
      "event.snapshot", "event.transport-status", "event.break-state", "event.task-offered", "event.task-updated",
      "event.task-audio-started", "event.task-audio-ended", "event.task-ended", "event.dial-outcome", "event.announcement", "event.queue-summary",
      "event.diagnostic", "event.team-updated", "event.team-member-updated", "event.team-member-removed", "event.team-policies-updated",
      "event.contacts-updated", "event.calendar-updated", "event.shift-updated", "event.skills-updated", "event.demand-updated", "event.phone-updated", "event.phone-changed", "event.next-call", "event.lined-up",
      "event.labels-updated", "event.task-message", "event.colleagues-updated", "event.conversation-updated", "event.conversation-removed",
    ];
    // The rich task lacks attributes, people on the call, a lead request and assistance.
    const rich = await run({});
    expect(state(rich)).toEqual(["task.attributes", "task.onCall", "task.leadAssist", "task.takenOver", "task.externalClosure", "task.acceptance", "task.locked", "break.reasons", "break.pendingPrompt", "ban", "ban.signIn", "toolsNotReady", "team.members", "team.request", "team.tasks", "team.listening", "team.shift", "team.phone", "team.nextCall", "team.linedUp", "team.pendingPrompt", "team.ban", "team.toolsNotReady", "demand", "phone", "nextCall", "linedUp", "labels", "colleagueChat", "team.policies"]);
    expect(events(rich)).toEqual(everyEvent);
    const bare = await run({ manifest: plainManifest, snapshot: minimalSnapshot });
    expect(state(bare)).toEqual([
      "tasks", "task.browsers", "task.attributes", "task.history", "task.onCall", "task.leadAssist", "task.takenOver", "task.externalClosure",
      "task.audio", "task.acceptance", "task.outcomes", "task.destinations", "task.custom", "task.locked", "break.reasons", "break.pendingPrompt", "ban", "ban.signIn", "toolsNotReady", "team.members", "team.request", "team.tasks", "team.listening", "team.shift", "team.phone", "team.nextCall", "team.linedUp", "team.pendingPrompt", "team.ban", "team.toolsNotReady",
      "shift", "skills", "demand", "phone", "nextCall", "linedUp", "labels", "contacts", "calendar", "colleagueChat", "team.policies",
    ]);
    // A call's own dialling terms count as destinations, from newCall as from addToCall.
    const { addToCall: _added, ...withoutAdd } = conformingSnapshot.tasks[0]!.capabilities;
    const newCallOnly = { ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, capabilities: { ...withoutAdd, newCall: { destinations: "contacts-only" } } }] } satisfies Snapshot<"voice">;
    expect(await run({ snapshot: newCallOnly })).not.toContain("task.destinations");
    expect(await run({ snapshot: { ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, capabilities: withoutAdd }] } })).toContain("task.destinations");
    // Each subject drops out when the run meets it.
    const reached = {
      ...conformingSnapshot,
      break: { status: "not-requested", canRequestBreak: true, reasons: [{ id: "lunch", label: "Lunch" }], pendingPrompt: { id: "prompt-1", by: "M-1", reasonId: "lunch", since: "2026-08-21T09:04:00Z" } },
    } satisfies Snapshot<"voice">;
    const asking = teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "on-task", request: { assignmentId: "alloc-42", since: "2026-08-21T09:04:00Z" } }] } });
    expect(state(await run({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: reached, emitOnLeadFeatures: listener => listener(asking) })))
      .toEqual(["task.attributes", "task.onCall", "task.leadAssist", "task.takenOver", "task.externalClosure", "task.acceptance", "task.locked", "ban", "ban.signIn", "toolsNotReady", "team.tasks", "team.listening", "team.shift", "team.phone", "team.nextCall", "team.linedUp", "team.pendingPrompt", "team.ban", "team.toolsNotReady", "demand", "phone", "nextCall", "linedUp", "labels", "colleagueChat", "team.policies"]);
    const withTeam = await run({ capabilities: { lead: EVERY_LEAD_CAPABILITY } });
    expect(state(withTeam)).toEqual(["task.attributes", "task.onCall", "task.leadAssist", "task.takenOver", "task.externalClosure", "task.acceptance", "task.locked", "break.reasons", "break.pendingPrompt", "ban", "ban.signIn", "toolsNotReady", "team.members", "team.request", "team.tasks", "team.listening", "team.shift", "team.phone", "team.nextCall", "team.linedUp", "team.pendingPrompt", "team.ban", "team.toolsNotReady", "demand", "phone", "nextCall", "linedUp", "labels", "colleagueChat", "team.policies"]);
    expect(events(withTeam)).toEqual(everyEvent.filter(subject => subject !== "event.team-updated"));
    const oneByOne = await run({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, emitOnLeadFeatures: listener => {
      listener(teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "ready" }] } }));
      listener(teamEvent("evt-member", { type: "team-member-updated", member: { id: "A-2", availability: "on-task" } }));
      listener(teamEvent("evt-gone", { type: "team-member-removed", memberId: "A-2" }));
      listener(teamEvent("evt-policies", { type: "team-policies-updated", policies: { hold: { setting: "off", setBy: "team" } } }));
    } });
    expect(state(oneByOne)).toEqual(["task.attributes", "task.onCall", "task.leadAssist", "task.takenOver", "task.externalClosure", "task.acceptance", "task.locked", "break.reasons", "break.pendingPrompt", "ban", "ban.signIn", "toolsNotReady", "team.request", "team.tasks", "team.listening", "team.shift", "team.phone", "team.nextCall", "team.linedUp", "team.pendingPrompt", "team.ban", "team.toolsNotReady", "demand", "phone", "nextCall", "linedUp", "labels", "colleagueChat"]);
    expect(events(oneByOne)).toEqual(everyEvent.filter(subject => !subject.startsWith("event.team-")));
  });

  it("assertReached names every subject a run never met, and passes those it did", async () => {
    const result = await testAdapter(makeAdapter().adapter, context, { collectOnly: true });
    expect(() => assertReached(result, ["tasks", "task.browsers", "contacts"])).not.toThrow();
    expect(() => assertReached(result, ["tasks", "team.members", "event.task-ended"])).toThrow(/never reached team\.members, event\.task-ended/);
  });

  it("requires each contribution the manifest declares, [] included", async () => {
    // Contacts and calendar are required only where the manifest declares them.
    const { contacts: _contacts, calendar: _activities, ...neither } = conformingSnapshot;
    expect(await rules({ snapshot: neither })).toEqual(expect.arrayContaining(["snapshot.contacts.required", "snapshot.calendar.required"]));
    expect(await rules({ snapshot: { ...neither, contacts: [], calendar: [] } })).toEqual([]);
    expect(await rules({ manifest: plainManifest, snapshot: neither })).toEqual([]);
  });

  it("reads its connect snapshot as a host does: drops what the snapshot restates, applies what it cannot carry, and holds it to account", async () => {
    const at = "2026-08-21T01:00:00Z";
    const ringing = { ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0], onCall: [{ role: "party", dialId: "dial-9", stage: "ringing", since: at }] }] };
    const outcome = (id: string) => ({ id, sessionId: "session-1", occurredAt: at, event: { type: "dial-outcome", dialId: "dial-9", assignmentId: "alloc-42", outcome: "no-answer" } }) as ProviderEventEnvelope<"voice">;
    // An outcome delivered during the read counts once.
    expect(await rules({ snapshot: ringing, emit: l => l(outcome("o1")), emitOnCapacity: l => l(outcome("o2")) })).toEqual(["stream.dialOutcome.duplicate"]);
    expect(await rules({ snapshot: ringing, emit: l => l(outcome("o1")) })).toEqual([]);
    // A task event during the read must be reflected in the snapshot.
    const updated = (task: Record<string, unknown>) => ({ id: "u1", sessionId: "session-1", occurredAt: at, event: { type: "task-updated", task } }) as ProviderEventEnvelope<"voice">;
    const ended = (assignmentId: string) => ({ id: "x1", sessionId: "session-1", occurredAt: at, event: { type: "task-ended", assignmentId, outcome: { type: "completed", by: "agent" } } }) as ProviderEventEnvelope<"voice">;
    expect(await rules({ emit: l => l(updated({ ...voiceTask, phase: "paused" })) })).toEqual([]);
    expect(await rules({ emit: l => l(updated({ ...voiceTask, assignmentId: "alloc-77" })) })).toEqual(["snapshot.accounts.task"]);
    expect(await rules({ emit: l => l(ended("alloc-42")) })).toEqual(["snapshot.accounts.ended"]);
    expect(await rules({ emit: l => l(ended("alloc-77")) })).toEqual([]);
  });

  it("holds a locked party's value to appearing nowhere else on the task, and refuses to run without the values once a task locks one", async () => {
    const lockedTask = { ...conformingSnapshot.tasks[0]!, party: { name: "Asha", number: { lockedBy: "team" } } };
    const leaking = { ...conformingSnapshot, tasks: [{ ...lockedTask, title: "Call from +91 98765 43210" }] };
    const kept = { ...conformingSnapshot, tasks: [lockedTask] };
    const run = (snapshot: unknown, lockedValues?: readonly string[]) =>
      testAdapter(makeAdapter({ snapshot }).adapter, context, { collectOnly: true, lockedValues });
    expect((await run(leaking, ["+919876543210"])).violations.map(v => v.rule)).toEqual(["task.locked.leak"]);
    expect((await run(kept, ["+919876543210"])).violations).toEqual([]);
    // A run that cannot ask the question does not pass: it says what it was not told.
    await expect(run(kept)).rejects.toThrow(/lockedValues/);
    // And a run whose tasks lock nothing needs no values.
    expect((await run(conformingSnapshot)).violations).toEqual([]);
  });

  it("collects delivered events and deduplicates repeated ids", async () => {
    const good = { id: "event-1", sessionId: "session-1", occurredAt: "2026-08-21T01:00:00Z", event: { type: "transport-status", status: "active" } } as ProviderEventEnvelope<"voice">;
    const { adapter } = makeAdapter({ emit: listener => { listener(good); listener(good); } });
    const result = await testAdapter(adapter, context);
    expect(result.events).toEqual([good]);
  });

  it("reports a non-conforming adapter as a ProtocolConformanceError", async () => {
    const { adapter } = makeAdapter({ manifest: { ...conformingManifest, id: "" } });
    await expect(testAdapter(adapter, context)).rejects.toBeInstanceOf(ProtocolConformanceError);
  });

  it("returns violations instead of throwing under collectOnly", async () => {
    expect(await rules({ manifest: { ...conformingManifest, id: "" } })).toContain("manifest.id");
  });

  it("still releases resources when the adapter does not conform", async () => {
    const { adapter, disconnect, close } = makeAdapter({ manifest: { ...conformingManifest, id: "" } });
    await expect(testAdapter(adapter, context)).rejects.toThrow();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("still releases resources when authentication is not usable", async () => {
    const { adapter, close } = makeAdapter({ authenticated: false });
    await expect(testAdapter(adapter, context)).rejects.toThrow(/requires authenticated test state/);
    expect(close).toHaveBeenCalledOnce();
  });

  it("catches a bad event from a synchronous emitter without unwinding the provider", async () => {
    const emit = vi.fn((listener: (envelope: ProviderEventEnvelope<"voice">) => void) => {
      listener(badEnvelope);
      // Reached only if the listener did not throw back into provider dispatch.
      listener({ id: "event-2", sessionId: "session-1", occurredAt: "2026-08-21T01:00:00Z", event: { type: "transport-status", status: "active" } });
    });
    const { adapter } = makeAdapter({ emit });
    const result = await testAdapter(adapter, context, { collectOnly: true });
    const found = result.violations.map(violation => violation.rule);
    expect(found).toContain("event.id");
    expect(found).toContain("event.occurredAt");
    expect(result.events.map(envelope => envelope.id)).toContain("event-2");
  });

  it("catches a bad event from an asynchronous emitter", async () => {
    // A listener that throws here must not let the run pass.
    const { adapter } = makeAdapter({ emit: listener => { queueMicrotask(() => listener(badEnvelope)); } });
    const result = await testAdapter(adapter, context, { collectOnly: true });
    expect(result.violations.map(violation => violation.rule)).toContain("event.occurredAt");
  });

  it("reports an unclean shutdown rather than hiding it", async () => {
    const { adapter } = makeAdapter({ disconnect: async () => { throw new Error("socket already gone"); } });
    const result = await testAdapter(adapter, context, { collectOnly: true });
    expect(result.disconnectWasClean).toBe(false);
    expect(result.violations.map(violation => violation.rule)).toContain("connection.disconnect.clean");
  });

  it("validates the capacity result as it does a snapshot", async () => {
    // An adapter compiled against another version may answer a shape the host does not know.
    expect(await rules({ connection: { setCapacity: async () => ({ status: "ok" }) } })).toContain("result.status");
    // failed is not a status setCapacity gives.
    expect(await rules({ connection: { setCapacity: async () => ({ status: "failed" }) } })).toContain("result.status");
    expect(await rules({})).not.toContain("result.status");
  });

  it("holds a capacity to being taken: failed is a status setCapacity does not give", async () => {
    // A statement is not refused; an answer of failed is.
    const failed = { status: "failed", failure: { code: "omni.unavailable", message: "down", retryable: true } };
    let statements = 0;
    expect(await rules({ connection: { setCapacity: async () => (statements++ === 0 ? failed : { status: "applied" }) } })).toEqual(["result.status"]);
  });
});

describe("testAdapter tests one call", () => {
  const at = "2026-08-21T09:00:00Z";
  type Listener = (envelope: ProviderEventEnvelope<"voice">) => void;
  interface Script { skipAudioStart?: boolean; keepRoomOnEnd?: boolean; refuseHold?: boolean; holdAfterEnd?: boolean; confirmFirst?: boolean; holdBeforeStart?: boolean; noEndCall?: boolean; badCapability?: boolean; refuseRecordStep?: boolean; restateHistory?: "with-mute" | "with-mute-by-station" | "without-mute";
    /** A platform shared between instances of the adapter, as on a host reload. */
    platform?: { open: boolean; firstListener?: (envelope: ProviderEventEnvelope<"voice">) => void; firstTaken?: boolean; secondStated?: number };
    /** A session that leads; the fixture counts the lead-features switches. */
    lead?: { switched: number };
    /** A first offer with a deadline, left to lapse; the value says how the platform ends it. */
    lapse?: { seconds: number; honour: "expired" | "never" | "cancelled" };
    /** The offer is a preview with a deadline; the value says whether the platform keeps it. */
    preview?: { atDeadline: "provider-dials" | "host-dials" | "waits"; seconds: number; honoured: boolean };
    /** Where this adapter keeps the host's legs: in its own closure, or in the session's store handed to it. */
    legsIn?: "memory" | "store";
    /** How a second instance misbehaves: another provider's manifest, a record whose answer moved, a snapshot that miscounts. */
    reloadAs?: "another-provider" | "answer-moved" | "signed-out" | "reminted" | "without-audio" | "gone-backwards" | "audio-unavailable" | "audio-throws" | "without-refused";
    /** A provider that takes the host's late closing report as the leg's duration. */
    overwritesLateClose?: boolean;
    /** A provider whose store keys never name the task in a way the harness can see. */
    keyShape?: "unrelated" | "run-on";
    /** The platform pushes the open task to every client of the session. */
    reofferOnReload?: boolean;
    /** The reloaded client raises a diagnostic once it stands. */
    shoutsAfterReload?: boolean;
    /** An adapter that ends the task and leaves its key in the store, for the next offer of the id to inherit. */
    leavesKeys?: boolean;
    /** An adapter whose persist runs off a timer and writes about the task after its end was published. */
    writesLate?: boolean;
    /** A provider that writes the hold into its record and never closes it on resume. */
    leavesHoldOpen?: boolean;
    endsFromHold?: boolean;
    recordsMuteOnHold?: boolean;
    onHoldCode?: string;
    withholdsDialOutcome?: boolean;
    /** A provider that restates the host's muted leg without its duration after the call is over. */
    leavesMuteOpen?: boolean;
    /** End-call moves the task to completing and never ends the audio. */
    completesAroundAudio?: boolean;
    /** Complete is answered applied and no task-ended follows. */
    neverEnds?: "held" | "dropped";
    /** A provider that says applied to a schedule and never shows the follow-up on its calendar. */
    neverSchedules?: boolean;
    /** A provider that ends the audio and leaves the host's still-open leg as it found it, for the host to close. */
    leavesHostLegOpen?: boolean;
    /** A provider that will not record the host's closing report once the call is over. */
    refusesLateClose?: boolean;
    /** Where the adapter throws instead of answering. */
    providerTime?: boolean;
    throwsOn?: "execute" | "end-call-on-hold" | "disconnect" | "recordStep" | "setMuted" | "close" | "rebuild";
    /** A task with no wrap: provider-automatic, wrapAllowance 0, ended by the provider once the call ends. */
    noWrap?: boolean }
  /** A provider whose platform answers every command with the events a host is owed, or misbehaves on request. */
  let drvSeq = 0;
  const testable = (script: Script = {}) => {
    let listener: Listener | undefined;
    // Whether this instance is the reloaded second: built while the platform already holds the open task.
    const isSecond = script.platform?.open === true;
    // The store key the legs live under.
    const legKey = script.keyShape === "unrelated" ? "legs:other-77" : script.keyShape === "run-on" ? "legs:alloc-771" : "legs:alloc-77";
    // The assignment this instance publishes and answers to.
    const myAssignment = script.reloadAs === "reminted" && script.platform?.open === true ? "alloc-77.2" : "alloc-77";
    // Envelope ids are unique across every client of the session.
    const id = () => `drv-${drvSeq += 1}`;
    const base: Record<string, unknown> = {
      ...conformingSnapshot.tasks[0]!, assignmentId: myAssignment, capabilities: { hold: script.badCapability ? "yes" : true, ...(script.noEndCall ? {} : { endCall: true }), schedule: true, outcomes: { required: true, codes: [{ id: "resolved", label: "Resolved" }] } },
      browsers: [], history: undefined, audio: undefined, party: { name: "Maya Rao", number: "+919876543210" },

      ...(script.noWrap ? { completionMode: "provider-automatic", wrapAllowance: 0 } : {}),
    };
    // A task with no wrap has nothing to record an outcome against.
    if (script.noWrap) delete (base.capabilities as Record<string, unknown>).outcomes;
    let phase = "pending";
    let offeredOnce = false;
    let muted: { at: string; seconds: number; mutedBy: "host" | "station" } | undefined;
    // The host's leg still open when the audio ends, and the same leg as the provider closed it at that instant.
    let openLeg: { at: string; mutedBy: "host" | "station" } | undefined;
    let closedAtEnd: { at: string; seconds?: number; mutedBy: "host" | "station" } | undefined;
    // The store as the host handed it on connect.
    let given: SessionStore | undefined;
    const legEntry = (leg: { at: string; seconds: number; mutedBy: "host" | "station" }) =>
      ({ step: "muted" as const, ...leg, ...(script.leavesMuteOpen && phase === "completing" ? { seconds: undefined } : {}), by: "1042", mutedBy: script.restateHistory === "with-mute-by-station" ? "station" as const : leg.mutedBy });
    // The hold as the record carries it.
    let held: { at: string; seconds?: number } | undefined;
    // A call under way carries its record, answered step first.
    const answeredAt = isSecond && script.reloadAs === "answer-moved" ? "2026-08-21T08:59:59Z" : at;
    const history = () => ({ steps: [{ step: "answered" as const, at: answeredAt }, ...(held === undefined ? [] : [{ step: "held" as const, ...held, by: "1042" }]), ...(muted !== undefined && script.restateHistory !== "without-mute" ? [legEntry(muted)] : []),
        ...(closedAtEnd !== undefined && script.restateHistory !== "without-mute" ? [{ step: "muted" as const, ...closedAtEnd, by: "1042" }] : [])] });
    // What a second instance knows: the platform's open task and the legs it can reach.
    let disposed = false;
    // Whether the call's audio is up on this instance's account.
    let audioUp = false;
    const endAudio = () => {
      // A hold still open when the audio ends is closed then.
      if (held !== undefined && held.seconds === undefined) held = { ...held, seconds: 5 };
      if (openLeg !== undefined) { closedAtEnd = { ...openLeg, seconds: script.leavesHostLegOpen ? undefined : 1 }; openLeg = undefined; }
      emit({ type: "task-audio-ended", assignmentId: myAssignment });
      audioUp = false;
    };
    const reloaded = async () => {
      if (script.platform?.open !== true) return { ...conformingSnapshot, tasks: [] };
      if (script.reofferOnReload) script.platform!.firstListener?.({ id: `diag-${Date.now()}`, sessionId: "session-1", occurredAt: at,
        event: { type: "diagnostic", expected: "a task-offered introduces a task once", observed: "call-77 was offered again while the agent held it", assignmentId: myAssignment } });
      if (script.shoutsAfterReload) listener?.({ id: `diag-live-${Date.now()}`, sessionId: "session-1", occurredAt: at,
        event: { type: "diagnostic", expected: "a state read answers with the agent's tasks", observed: "the read answered late" } });
      offeredOnce = true;
      const kept = script.legsIn === "store" && given !== undefined ? await given.get(legKey) : undefined;
      if (kept !== undefined) muted = JSON.parse(kept) as { at: string; seconds: number; mutedBy: "host" | "station" };
      const legs = muted === undefined ? [] : [legEntry(muted)];
      // A call under way always carries its answer.
      const steps = [{ step: "answered" as const, at: answeredAt }, ...legs];
      // A reloaded instance that forgot the audio, or reads the task as not begun, lost state.
      const audio = script.reloadAs === "without-audio" ? {} : { audio: "started" };
      const phase = script.reloadAs === "gone-backwards" ? "confirmed" : "in-progress";
      // A reloaded client is switched on again after its capacity.
      return { ...conformingSnapshot, ...(script.lead === undefined ? {} : { team: { members: [] } }), tasks: [t({ phase, ...audio, onCall: room, history: { steps }, assignmentId: myAssignment })] };
    };
    // A provider that restates its record does so on every publication once work has begun.
    const t = (over: Record<string, unknown>) => {
      if (typeof over.phase === "string") phase = over.phase;
      const begun = over.phase !== "pending" && over.phase !== "confirmed";
      // A completing task says how much of its wrap is left; the fixture's wrap has just begun.
      const wrap = over.phase === "completing" ? { wrapEndsInSeconds: base.wrapAllowance } : {};
      // A preview is a call going out, from its offer on.
      const direction = script.preview !== undefined ? { direction: "outbound" } : {};
      return { ...base, ...direction, ...(begun ? { history: history() } : {}), ...wrap, ...over } as unknown as Task<"voice">;
    };
    const emit = (event: ProviderEventEnvelope<"voice">["event"]) => listener?.({ id: id(), sessionId: "session-1", occurredAt: at, event });
    const room = [{ role: "party" as const, since: at }, { role: "agent" as const, userId: "1042", since: at }];
    // Nothing is offered until a capacity is stated.
    const { adapter } = makeAdapter({
      snapshot: { ...conformingSnapshot, tasks: [] },
      ...(script.reloadAs === "another-provider" && script.platform?.open === true ? { manifest: { ...conformingManifest, id: "acme-voice-2" } } : {}),
      ...(script.reloadAs === "signed-out" && script.platform?.open === true ? { authenticated: false } : {}),
      ...(script.throwsOn === "disconnect" ? { disconnect: async () => { throw new Error("socket already gone"); } } : {}),
      // Only the first client is the first, even once it is gone.
      emit: l => { listener = l; if (script.platform !== undefined && script.platform.firstTaken !== true) { script.platform.firstTaken = true; script.platform.firstListener = l; } },
      // A client that is gone hears nothing.
      onUnsubscribe: () => { listener = undefined; if (script.platform !== undefined) script.platform.firstListener = undefined; },
      onConnect: connectContext => { given = connectContext.store; },
      ...(script.lead === undefined ? {} : { capabilities: { lead: EVERY_LEAD_CAPABILITY }, emitOnLeadFeatures: (l: (envelope: ProviderEventEnvelope<"voice">) => void) => {
        script.lead!.switched += 1;
        l({ id: `evt-team-${script.lead!.switched}`, sessionId: "session-1", occurredAt: at, event: { type: "team-updated", team: { members: [] } } });
      } }),
      connection: {
        ...(script.platform === undefined ? {} : { snapshot: reloaded }),
        // A second instance built without a method is held to the connect obligations too.
        ...(script.reloadAs === "without-refused" && isSecond ? { refused: undefined } : {}),
        ...(script.neverEnds === undefined ? {} : { snapshot: async () => disposed && script.neverEnds === "held"
          ? { ...conformingSnapshot, tasks: [t({ phase: "completing", audio: "ended", onCall: [] })] }
          : { ...conformingSnapshot, tasks: [] } }),
        setCapacity: async ({ count }: { count: number }) => {
          // One call, offered on the first positive count while nothing is open; every count is answered applied.
          if (isSecond && script.platform !== undefined && script.platform.secondStated === undefined) script.platform.secondStated = count;
          if (count === 0 || offeredOnce || script.platform?.open === true) return { status: "applied" };
          offeredOnce = true;
          if (script.platform !== undefined) script.platform.open = true;
          const offer = () => emit({ type: "task-offered", task: t({ phase: "pending", acceptance: "consent" }) });
          if (script.lapse === undefined) { offer(); return { status: "applied" }; }
          // A first offer with a deadline, left to lapse.
          emit({ type: "task-offered", task: { ...base, assignmentId: "alloc-76", phase: "pending", acceptance: "consent", expiresInSeconds: script.lapse.seconds } as unknown as Task<"voice"> });
          setTimeout(() => {
            if (script.lapse!.honour === "never") return;
            emit({ type: "task-ended", assignmentId: "alloc-76", outcome: script.lapse!.honour === "expired" ? { type: "expired", phase: "pending" } : { type: "cancelled", by: "provider" } });
            offer();
          }, script.lapse.seconds * 1000);
          return { status: "applied" };
        },
        execute: async ({ command, assignmentId }: { command: { type: string }; assignmentId?: string }) => {
          if (assignmentId !== myAssignment) return { status: "failed", failure: { code: "omni.assignment-not-found", message: `no assignment ${String(assignmentId)}`, retryable: false } };
          if (script.throwsOn === "execute" && command.type === "hold") throw new Error("hub unreachable");
          if (script.throwsOn === "end-call-on-hold" && command.type === "end-call" && phase === "paused") throw new Error("hub unreachable");
          switch (command.type) {
            case "accept":
              // The phase moves first and the audio follows on its own event; a provider that acknowledges first is confirmed first.
              if (script.confirmFirst) { emit({ type: "task-updated", task: t({ phase: "confirmed" }) }); return { status: "applied" }; }
              // An accepted preview, with its deadline kept or not as the script says.
              if (script.preview !== undefined) {
                const preview = script.preview;
                emit({ type: "task-updated", task: t({ phase: "preview", previewEndsInSeconds: preview.seconds, atDeadline: preview.atDeadline }) });
                setTimeout(() => {
                  if (preview.atDeadline === "provider-dials" && preview.honoured) {
                    emit({ type: "task-updated", task: t({ phase: "preview", previewEndsInSeconds: 0, atDeadline: "provider-dials", onCall: [{ role: "party", stage: "ringing", since: at }] }) });
                    emit({ type: "task-audio-started", assignmentId: myAssignment }); audioUp = true;
                    emit({ type: "task-updated", task: t({ phase: "in-progress", audio: "started", onCall: room }) });
                  }
                  if (preview.atDeadline !== "provider-dials" && !preview.honoured) {
                    emit({ type: "task-updated", task: t({ phase: "in-progress", onCall: room }) });
                    emit({ type: "task-audio-started", assignmentId: myAssignment }); audioUp = true;
                  }
                }, 0);
                return { status: "applied" };
              }
              emit({ type: "task-updated", task: t({ phase: "in-progress", onCall: room }) });
              if (!script.skipAudioStart) { emit({ type: "task-audio-started", assignmentId: myAssignment }); audioUp = true; }
              return { status: "applied" };
            case "dial": {
              // Call from a preview: a dial, answered dialling, with the party ringing and then the call up.
              const dialId = (command as unknown as { dialId: string }).dialId;
              emit({ type: "task-updated", task: t({ phase: "preview", previewEndsInSeconds: 0, atDeadline: script.preview?.atDeadline ?? "waits", onCall: [{ role: "party", stage: "ringing", dialId, since: at }] }) });
              if (!script.withholdsDialOutcome) emit({ type: "dial-outcome", dialId, outcome: "answered", assignmentId: myAssignment });
              emit({ type: "task-updated", task: t({ phase: "in-progress", onCall: room }) });
              emit({ type: "task-audio-started", assignmentId: myAssignment }); audioUp = true;
              return { status: "dialling", dialId };
            }
            case "hold":
              if (script.refuseHold) return { status: "failed", failure: { code: "provider.busy", message: "No hold today", retryable: false } };
              // A conforming adapter refuses a control on a call that is over.
              if (phase === "completing") {
                return script.holdAfterEnd ? { status: "applied" } : { status: "failed", failure: { code: "provider.call-ended", message: "Nothing to hold", retryable: false } };
              }
              if (phase === "confirmed") {
                // Work begins once the probe has been answered.
                const answer = script.holdBeforeStart ? { status: "applied" as const } : { status: "failed" as const, failure: { code: "provider.not-started", message: "Nothing to hold yet", retryable: false } };
                emit({ type: "task-updated", task: t({ phase: "in-progress", onCall: room }) });
                emit({ type: "task-audio-started", assignmentId: myAssignment }); audioUp = true;
                return answer;
              }
              held = { at: "2026-08-21T09:01:00Z" };
              emit({ type: "task-updated", task: t({ phase: "paused", audio: "started", onCall: room }) }); return { status: "applied" };
            case "resume":
              if (held !== undefined && !script.leavesHoldOpen) held = { ...held, seconds: 5 };
              emit({ type: "task-updated", task: t({ phase: "in-progress", audio: "started", onCall: room }) }); return { status: "applied" };
            case "end-call":
              // A conforming adapter refuses to end the agent's part with the caller on hold.
              if (phase === "paused" && !script.endsFromHold) return { status: "failed", failure: { code: script.onHoldCode ?? "omni.on-hold", message: "Resume before ending", retryable: false } };
              if (script.completesAroundAudio) {
                emit({ type: "task-updated", task: t({ phase: "completing", audio: "started", onCall: room }) });
                return { status: "applied" };
              }
              // The audio ends, and the provider closes the host's open leg at that instant.
              endAudio();
              // t() restates the record after it has taken the phase.
              emit({ type: "task-updated", task: t({ phase: "completing", audio: "ended", onCall: script.keepRoomOnEnd ? room : [] }) });
              // With no wrap there is nothing for the agent to complete: the provider ends the task itself.
              if (script.noWrap) setTimeout(() => {
                if (script.platform !== undefined) script.platform.open = false;
                emit({ type: "task-ended", assignmentId: myAssignment, outcome: { type: "completed", by: "provider" } });
              }, 0);
              return { status: "applied" };
            case "schedule": {
              // Applied says the follow-up is on the calendar, and the calendar restated whole shows it.
              const at = (command as unknown as { at: string }).at;
              if (!script.neverSchedules) emit({ type: "calendar-updated", calendar: [{ id: "cb-1", title: "Follow-up", startsAt: at, endsAt: at, party: { name: "Maya Rao", number: "+919876543210" } }] });
              return { status: "applied" };
            }
            case "complete":
              if (script.neverEnds !== undefined) { disposed = true; return { status: "applied" }; }
              if (script.platform !== undefined) script.platform.open = false;
              // A call completed from in-progress ends its audio first.
              if (audioUp) endAudio();
              // A task's keys go with the task, before its end is published.
              if (script.legsIn === "store" && given !== undefined && !script.leavesKeys) await given.delete(legKey);
              emit({ type: "task-ended", assignmentId: myAssignment, outcome: { type: "completed", by: "agent" } });
              // A persist hung off a timer sees the task as it was and writes it back after the end.
              if (script.writesLate && given !== undefined) setTimeout(() => { void given!.set(legKey, JSON.stringify(muted)); }, 0);
              return { status: "applied" };
            default: return { status: "failed", failure: { code: "omni.capability-not-enabled", message: command.type, retryable: false } };
          }
        },
        openAudio: async () => script.reloadAs === "audio-throws" && isSecond ? (() => { throw new Error("media server gone"); })() : script.reloadAs === "audio-unavailable" && isSecond
          ? { status: "unavailable" as const, failure: { code: "provider.audio", message: "No audio on this instance", retryable: false } }
          : ({ status: "opened", audio: { remoteAudio: {} as MediaStream,
          setMuted: () => { if (script.throwsOn === "setMuted") throw new Error("no mixer"); },
          close: () => { if (script.throwsOn === "close") throw new Error("already closed"); } } }),
        recordStep: async (report: { step: string; at: string; seconds?: number; ended?: boolean; mutedBy?: "host" | "station"; assignmentId?: string }) => {
          if (script.providerTime) report = { ...report, at: new Date(Date.parse(report.at) + 60000).toISOString() };
          if (script.throwsOn === "recordStep") throw new Error("record store down");
          if (report.assignmentId !== myAssignment) return { status: "failed", failure: { code: "omni.assignment-not-found", message: `no assignment ${String(report.assignmentId)}`, retryable: false } };
          if (script.refuseRecordStep) return { status: "failed", failure: { code: "provider.unavailable", message: "No record today", retryable: true } };
          // A conforming adapter refuses the host's mute begun with the caller on hold.
          if (report.step === "muted" && report.mutedBy === "host" && report.ended === undefined && report.seconds === undefined && phase === "paused" && !script.recordsMuteOnHold) {
            return { status: "failed", failure: { code: script.onHoldCode ?? "omni.on-hold", message: "Resume before muting", retryable: false } };
          }
          // A closing report for a leg the provider already closed at audio end is answered recorded and changes nothing.
          if (report.step === "muted" && closedAtEnd !== undefined && report.at === closedAtEnd.at) {
            if (script.refusesLateClose) return { status: "failed", failure: { code: "provider.call-ended", message: "The call is over", retryable: false } };
            // One that takes the host's word overwrites the duration and restates the record.
            if (script.overwritesLateClose && report.seconds !== undefined) {
              closedAtEnd = { ...closedAtEnd, seconds: report.seconds + 5 };
              emit({ type: "task-updated", task: t({ phase: "completing", audio: "ended", onCall: [] }) });
            }
            return { status: "recorded", at: report.at };
          }
          if (report.step === "muted" && report.ended !== true && report.mutedBy !== undefined) { openLeg = { at: report.at, mutedBy: report.mutedBy }; return { status: "recorded", at: report.at }; }
          if (report.step === "muted" && report.ended === true && report.seconds !== undefined && report.mutedBy !== undefined) {
            openLeg = undefined;
            muted = { at: report.at, seconds: report.seconds, mutedBy: report.mutedBy };
            // What the platform cannot hold goes to the store first.
            if (script.legsIn === "store" && given !== undefined) await given.set(legKey, JSON.stringify(muted));
          }
          return { status: "recorded", at: report.at };
        },
      },
    });
    return adapter;
  };
  const viaCall = async (adapter: Adapter<"voice">) => testAdapter(adapter, context, { collectOnly: true, withCall: true, timeoutMs: 200 });

  it("refuses malformed audio sessions before invoking their controls", async () => {
    const setMuted = vi.fn();
    const close = vi.fn();
    for (const session of [null, { setMuted, close }]) {
      const adapter = testable();
      const connect = adapter.connect.bind(adapter);
      adapter.connect = async given => {
        const connection = await connect(given);
        connection.openAudio = async () => ({ status: "opened", audio: session } as unknown as Awaited<ReturnType<NonNullable<Connection<"voice">["openAudio"]>>>);
        return connection;
      };
      const result = await viaCall(adapter);
      expect(result.violations.map(violation => violation.rule)).toEqual([session === null ? "result.audio" : "result.audio.remoteAudio"]);
    }
    expect(setMuted).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("takes the first offer through answer, audio, hold, resume, end-call and complete, reaching what a static run never does", async () => {
    const result = await viaCall(testable());
    expect(result.violations).toEqual([]);
    // The subjects a run without a test lists as never reached are now reached.
    for (const subject of ["tasks", "task.onCall", "task.audio", "task.acceptance", "task.outcomes", "event.task-offered", "event.task-updated", "event.task-audio-started", "event.task-audio-ended", "event.task-ended"] as const) {
      expect(result.notTested).not.toContain(subject);
    }
    // The control: without the test the same adapter reaches none of the call.
    const still = await testAdapter(testable(), context, { collectOnly: true });
    expect(still.violations).toEqual([]);
    expect(still.notTested).toContain("task.audio");
  });

  it("names what the provider owed and never sent, and a refusal of a control the task offered", async () => {
    // An offer the test could not see through is still owed its ending.
    expect((await viaCall(testable({ skipAudioStart: true }))).violations.map(v => v.rule)).toEqual(["test.timeout", "stream.taskOffered.unended"]);
    expect((await viaCall(testable({ refuseHold: true }))).violations.map(v => v.rule)).toEqual(["test.command.failed"]);
    // A command is never sent against a task that does not stand.
    const bad = (await viaCall(testable({ badCapability: true }))).violations.map(v => v.rule);
    expect(bad).toContain("task.capability.value");
    expect(bad).toContain("command.task");
  });

  it("reaches the rules about a live call: a room left full after end-call is refused at the boundary", async () => {
    expect((await viaCall(testable({ keepRoomOnEnd: true }))).violations.map(v => v.rule)).toContain("task.onCall.ended");
  });

  it("accepts provider-selected history instants instead of host report timestamps", async () => {
    expect((await viaCall(testable({ restateHistory: "with-mute", providerTime: true }))).violations).toEqual([]);
  });

  it("mutes the open audio for a moment and reports the leg, expecting it recorded and, where the record is restated, present", async () => {
    // The test reports two legs; the mute probed on hold is refused for the store being down.
    expect((await viaCall(testable({ refuseRecordStep: true }))).violations.map(v => v.rule)).toEqual(["test.recordStep.failed", "test.recordStep.failed", "test.recordStep.held", "test.recordStep.failed", "test.recordStep.failed"]);
    expect((await viaCall(testable({ restateHistory: "with-mute" }))).violations).toEqual([]);
    expect((await viaCall(testable({ restateHistory: "without-mute" }))).violations.map(v => v.rule)).toEqual(["test.recordStep.history", "test.recordStep.history"]);
    // The record keeps the host's word on whose the silence was.
    expect((await viaCall(testable({ restateHistory: "with-mute-by-station" }))).violations.map(v => v.rule)).toEqual(["test.recordStep.history"]);
  });

  it("ends the call with the microphone muted, and holds the provider to closing that leg at audio end and taking the late report", async () => {
    // A provider must close the leg at audio end and take the late report as recorded.
    const open = (await viaCall(testable({ restateHistory: "with-mute", leavesHostLegOpen: true }))).violations.map(v => v.rule);
    expect(open).toEqual(["task.history.muted.open", "command.task", "stream.taskOffered.unended"]);
    const refused = (await viaCall(testable({ refusesLateClose: true }))).violations.map(v => v.rule);
    expect(refused).toEqual(["test.recordStep.failed"]);
  });

  it("names a provider that overwrites the leg it closed at audio end with the host's late report", async () => {
    // This one takes the host's word over its own and restates the record.
    expect((await viaCall(testable({ restateHistory: "with-mute", overwritesLateClose: true }))).violations.map(v => v.rule)).toEqual(["test.recordStep.overwritten"]);
  });

  it("evaluates the store rule only where the store was seen to hold a key naming the task, and says so otherwise", async () => {
    // Keys the harness cannot tell are the task's leave the rule untested.
    const store = memoryStore();
    const unseen = await testAdapter(testable({ restateHistory: "with-mute", legsIn: "store", leavesKeys: true, keyShape: "unrelated" }), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200 });
    expect(unseen.violations).toEqual([]);
    expect(unseen.rulesTested).not.toContain("test.store.retained");
    // A key naming the task only as a run of characters inside another id is not the task's key either.
    const runOn = await testAdapter(testable({ restateHistory: "with-mute", legsIn: "store", leavesKeys: true, keyShape: "run-on" }), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200 });
    expect(runOn.violations).toEqual([]);
    expect(runOn.rulesTested).not.toContain("test.store.retained");
    const seen = await testAdapter(testable({ restateHistory: "with-mute", legsIn: "store" }), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200 });
    expect(seen.violations).toEqual([]);
    expect(seen.rulesTested).toContain("test.store.retained");
  });

  it("marks a rule evaluated only where its predicate ran: a rebuild that throws has looked at nothing after it", async () => {
    const thrown = await testAdapter(testable({ restateHistory: "with-mute" }), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => { throw new Error("no second"); } });
    expect(thrown.violations.map(v => v.rule)).toEqual(["test.reload.rejected"]);
    expect(thrown.rulesTested).toContain("test.reload.rejected");
    expect(thrown.rulesTested).not.toContain("test.reload.history");
    expect(thrown.rulesTested).not.toContain("test.reload.session");
  });

  it("builds the adapter again as a host reload does, and names one whose record died with it", async () => {
    // Two instances share the platform and the store, as a reloaded host's do; the first's closure is gone.
    const run = async (legsIn: "memory" | "store", sharesPlatform = true) => {
      const store = memoryStore();
      const script = { restateHistory: "with-mute" as const, legsIn, platform: sharesPlatform ? { open: false } : undefined };
      return (await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(script) })).violations.map(v => v.rule);
    };
    expect(await run("store")).toEqual([]);
    // Composed in memory, the leg is gone on the reload.
    expect(await run("memory")).toEqual(["test.reload.history", "test.recordStep.history"]);
    // A second instance that does not carry the open task, or has no platform behind it, is named for that first.
    expect(await run("store", false)).toContain("test.reload.snapshot");
    // The control: the same adapters without a rebuild pass.
    const store = memoryStore();
    expect((await testAdapter(testable({ restateHistory: "with-mute", legsIn: "memory", platform: { open: false } }), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200 })).violations).toEqual([]);
  }, 20000);

  it("holds a deadline stated to a deadline kept: an offer left to lapse ends expired, and a preview's deadline moves as atDeadline says", async () => {
    // The platform that ends the offer expired and offers the next is clean.
    expect((await viaCall(testable({ lapse: { seconds: 0, honour: "expired" } }))).violations).toEqual([]);
    expect((await viaCall(testable({ lapse: { seconds: 0, honour: "never" } }))).violations.map(v => v.rule)).toEqual(["test.offer.expired", "stream.taskOffered.unended"]);
    expect((await viaCall(testable({ lapse: { seconds: 0, honour: "cancelled" } }))).violations.map(v => v.rule)).toEqual(["test.offer.expired"]);
    // A deadline the test would not wait for leaves the rule unreached.
    const long = await viaCall(testable({ lapse: { seconds: 5, honour: "never" } }));
    expect(long.rulesTested).not.toContain("test.offer.expired");
  }, 15_000);

  it("holds a preview's deadline to its atDeadline: the provider dials under provider-dials, and the preview stands under waits and host-dials", async () => {
    // Under provider-dials, a platform that never dials is named.
    expect((await viaCall(testable({ preview: { atDeadline: "provider-dials", seconds: 0, honoured: true } }))).violations).toEqual([]);
    // Call pressed in a preview is owed exactly one outcome.
    expect((await viaCall(testable({ preview: { atDeadline: "waits", seconds: 0, honoured: true } }))).violations).toEqual([]);
    expect((await viaCall(testable({ preview: { atDeadline: "waits", seconds: 0, honoured: true }, withholdsDialOutcome: true }))).violations.map(v => v.rule)).toEqual(["stream.dialOutcome.missing"]);
    expect((await viaCall(testable({ preview: { atDeadline: "provider-dials", seconds: 0, honoured: false } }))).violations.map(v => v.rule)).toEqual(["test.preview.deadline", "stream.taskOffered.unended"]);
    // Under waits and host-dials, a platform that moves the preview early is named.
    for (const atDeadline of ["waits", "host-dials"] as const) {
      expect((await viaCall(testable({ preview: { atDeadline, seconds: 0, honoured: true } }))).violations, atDeadline).toEqual([]);
      expect((await viaCall(testable({ preview: { atDeadline, seconds: 0, honoured: false } }))).violations.map(v => v.rule), atDeadline).toContain("test.preview.deadline");
    }
  }, 15_000);

  it("tells a reloaded lead's client the team feature is on again, after its capacity: the switch is per connection", async () => {
    // A reloaded client is switched on again and owed the whole team again.
    const store = memoryStore();
    const lead = { switched: 0 };
    const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false }, lead };
    const result = await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(script) });
    expect(result.violations).toEqual([]);
    expect(lead.switched).toBe(2);
    // The control: a session that does not lead is switched on neither client.
    const plain = { switched: 0 };
    const unled = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false } };
    expect((await testAdapter(testable(unled), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(unled) })).violations).toEqual([]);
    expect(plain.switched).toBe(0);
  });

  it("holds the second adapter to what the first was: the same provider, a snapshot that stands, a record that lost nothing", async () => {
    const misbehaving = async (reloadAs: "another-provider" | "answer-moved" | "signed-out" | "reminted" | "without-audio" | "gone-backwards" | "audio-unavailable" | "without-refused") => {
      const store = memoryStore();
      const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false }, reloadAs };
      return (await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(script) })).violations.map(v => v.rule);
    };
    expect(await misbehaving("another-provider")).toEqual(["test.reload.manifest"]);
    // A record that shrank across the reload is named.
    expect(await misbehaving("answer-moved")).toEqual(["stream.snapshot.history", "test.reload.history"]);
    // A second adapter that does not come up signed in as this session is named first.
    expect(await misbehaving("signed-out")).toEqual(["test.reload.session", "stream.taskOffered.unended"]);
    // A rebuilt adapter that mints a new assignment no longer carries the task.
    expect((await misbehaving("reminted")).slice(0, 1)).toEqual(["test.reload.snapshot"]);
    // The stream's rules hold across the reload.
    expect(await misbehaving("without-audio")).toContain("stream.snapshot.audio");
    expect(await misbehaving("gone-backwards")).toContain("stream.snapshot.phase");
    // The second opens the audio again on a task its snapshot carries started.
    expect(await misbehaving("audio-unavailable")).toEqual(["test.reload.openAudio"]);
    // A second built without refused is named as the first would be.
    expect(await misbehaving("without-refused")).toEqual(["connection.refused.required"]);
    // The second is told the capacity in force.
    const platform = { open: false } as { open: boolean; secondStated?: number };
    const stating = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform };
    expect((await testAdapter(testable(stating), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(stating) })).violations).toEqual([]);
    expect(platform.secondStated).toBe(1);
    // A reload is the first client dying, so a re-offer reaches no client.
    const store = memoryStore();
    const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false } as { open: boolean; firstListener?: (envelope: ProviderEventEnvelope<"voice">) => void; firstTaken?: boolean }, reofferOnReload: true };
    expect((await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(script) })).violations).toEqual([]);
    // The control: a shout from the client that stands, the reloaded one, is a diagnostic and counted.
    const loud = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false }, shoutsAfterReload: true };
    expect((await testAdapter(testable(loud), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(loud) })).violations.map(v => v.rule)).toEqual(["diagnostic.raised"]);
  }, 20000);

  it("names an adapter that throws where it should answer, at every catch in the test", async () => {
    // Each catch names the throw, and the same adapter answering is clean.
    expect((await viaCall(testable({ throwsOn: "execute" }))).violations.map(v => v.rule)).toEqual(["test.command.rejected", "test.command.rejected"]);
    // Two legs, each begun and ended, are four reports and four turns of the microphone; the mute probed on hold is a fifth report.
    expect((await viaCall(testable({ throwsOn: "recordStep" }))).violations.map(v => v.rule)).toEqual(["test.recordStep.rejected", "test.recordStep.rejected", "test.recordStep.rejected", "test.recordStep.rejected", "test.recordStep.rejected"]);
    expect((await viaCall(testable({ throwsOn: "setMuted" }))).violations.map(v => v.rule)).toEqual(["test.openAudio.setMuted", "test.openAudio.setMuted", "test.openAudio.setMuted", "test.openAudio.setMuted"]);
    expect((await viaCall(testable({ throwsOn: "close" }))).violations.map(v => v.rule)).toEqual(["test.openAudio.close"]);
    const store = memoryStore();
    const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false } };
    expect((await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => { throw new Error("no factory"); } })).violations.map(v => v.rule)).toEqual(["test.reload.rejected"]);
    expect((await viaCall(testable({}))).violations).toEqual([]);
  }, 20000);

  it("applies a re-delivered envelope once, and names an id reused for a different event", async () => {
    const at = "2026-08-21T09:00:00Z";
    const first: ProviderEventEnvelope<"voice"> = { id: "evt-1", sessionId: "session-1", occurredAt: at, event: { type: "transport-status", status: "active" } };
    const again: ProviderEventEnvelope<"voice"> = { id: "evt-1", sessionId: "session-1", occurredAt: at, event: { type: "transport-status", status: "error", recovery: "reconnect", message: "session gone" } };
    const run = async (...envelopes: ProviderEventEnvelope<"voice">[]) =>
      await testAdapter(makeAdapter({ emit: listener => { for (const envelope of envelopes) listener(envelope); } }).adapter, context, { collectOnly: true });
    const harmless = await run(first, first);
    expect(harmless.violations).toEqual([]);
    expect(harmless.events.filter(e => e.id === "evt-1")).toHaveLength(1);
    expect((await run(first, again)).violations.map(v => v.rule)).toEqual(["event.id.reused"]);
  });

  it("names a task's key still in the store after the task has ended, and passes one that went with the task", async () => {
    // This one leaves its key after publishing the end.
    const store = memoryStore();
    const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, leavesKeys: true };
    expect((await testAdapter(testable(script), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200 })).violations.map(v => v.rule)).toEqual(["test.store.retained"]);
    // The control: the same adapter deleting its key is clean.
    const kept = memoryStore();
    expect((await testAdapter(testable({ ...script, leavesKeys: false }), { ...context, store: kept }, { collectOnly: true, withCall: true, timeoutMs: 200 })).violations).toEqual([]);
    expect(await kept.get("legs:alloc-77")).toBeUndefined();
    expect(await store.get("legs:alloc-77")).toBeDefined();
  });

  it("tells the adapter what it refused, snapshot or event, with the rules, and names one that will not be told", async () => {
    const told: Refusal[] = [];
    const listening = { refused: (report: Refusal) => { told.push(report); } };
    // A snapshot the harness would not take: the adapter hears the artefact and every rule.
    const broken = { ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, wrapAllowance: -5 }] };
    expect((await testAdapter(makeAdapter({ snapshot: broken, connection: listening }).adapter, context, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["task.wrapAllowance"]);
    expect(told).toEqual([{ artefact: "snapshot", violations: [expect.objectContaining({ rule: "task.wrapAllowance" })] }]);
    // An event it dropped: told with the envelope id.
    told.length = 0;
    const bad: ProviderEventEnvelope<"voice"> = { id: "evt-bad", sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z", event: { type: "task-audio-ended", assignmentId: "" } };
    const result = await testAdapter(makeAdapter({ emitOnCapacity: listener => listener(bad), connection: listening }).adapter, context, { collectOnly: true });
    expect(result.violations.map(v => v.rule)).toContain("event.taskAudioEnded.assignmentId");
    expect(told.map(r => [r.artefact, r.envelopeId])).toEqual([["event", "evt-bad"]]);
    // The control: a clean run tells nothing, and a conforming adapter with the method is clean.
    told.length = 0;
    expect((await testAdapter(makeAdapter({ connection: listening }).adapter, context, { collectOnly: true })).violations).toEqual([]);
    expect(told).toEqual([]);
    // Without the method, or throwing when told, the adapter is named.
    expect((await testAdapter(makeAdapter({ connection: { refused: undefined } }).adapter, context, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["connection.refused.required"]);
    expect((await testAdapter(makeAdapter({ snapshot: broken, connection: { refused: () => { throw new Error("no logger"); } } }).adapter, context, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["task.wrapAllowance", "connection.refused.rejected"]);
  });

  it("states a capacity of zero after the run, host-stopped, and names a provider that will not take it", async () => {
    const stated: number[] = [];
    const counting = { setCapacity: async ({ count }: { count: number }) => { stated.push(count); return { status: "applied" as const }; } };
    expect((await testAdapter(makeAdapter({ connection: counting }).adapter, context, { collectOnly: true })).violations).toEqual([]);
    // Raised, lowered, taken away: the axis moves both ways.
    expect(stated).toEqual([1, 2, 1, 0]);
    let highest = 0;
    const accumulating = { setCapacity: async ({ count }: { count: number }) => { if (count < highest) return { status: "failed" as const, failure: { code: "provider.capacity", message: "Capacity can only rise", retryable: false } }; highest = Math.max(highest, count); return { status: "applied" as const }; } };
    // A capacity is taken, never refused.
    expect((await testAdapter(makeAdapter({ connection: accumulating }).adapter, context, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["result.status", "result.status"]);
    const refusing = { setCapacity: async ({ count }: { count: number }) => count === 0
      ? { status: "failed" as const, failure: { code: "provider.capacity", message: "Capacity must be at least one", retryable: false } }
      : { status: "applied" as const } };
    expect((await testAdapter(makeAdapter({ connection: refusing }).adapter, context, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["result.status"]);
  });

  it("says which rules it evaluated, so a rule never looked at is a visible gap rather than a pass", async () => {
    const result = await testAdapter(makeAdapter().adapter, context, { collectOnly: true });
    expect(result.violations).toEqual([]);
    // The validators' rules as each was applied: the manifest's, the snapshot's, the task's.
    expect(result.rulesTested).toContain("manifest.id");
    expect(result.rulesTested).toContain("task.phase");
    // A rule whose predicate never ran is not in the set.
    expect(result.rulesTested).not.toContain("task.history.held.open");
    // With the test, the stream's rules are considered on every update.
    const tested = await viaCall(testable({ restateHistory: "with-mute" }));
    expect(tested.rulesTested).toContain("stream.taskUpdated.phase");
    expect(tested.rulesTested).toContain("task.history.held.open");
    // The test's own rules are in it too, so a collectOnly run can say whether the test ran at all.
    expect(tested.rulesTested).toContain("test.timeout");
    expect(tested.rulesTested).toContain("test.command.failed");
    expect(result.rulesTested).not.toContain("test.timeout");
    // The observer is released with the run: nothing after it is counted.
    expect(validateTask({ ...conformingSnapshot.tasks[0]!, onCall: [{ role: "party", dialId: "dial-9", since: "2026-08-21T09:05:00Z" }] } as unknown as Task, { levels: LEVELS, channel: "voice" }).map(v => v.rule)).toEqual(["task.onCall.party.dial"]);
    expect(result.rulesTested).not.toContain("task.onCall.party.dial");
  });

  it("names a provider that writes the hold into its record and never closes it on resume, or the mute once the call is over", async () => {
    // The record carries the hold open while paused, and closed on resume.
    expect((await viaCall(testable({ restateHistory: "with-mute" }))).violations).toEqual([]);
    const openHold = (await viaCall(testable({ restateHistory: "with-mute", leavesHoldOpen: true }))).violations.map(v => v.rule);
    expect(openHold).toContain("task.history.held.open");
    expect(openHold).not.toContain("task.history.muted.open");
    const openMute = (await viaCall(testable({ restateHistory: "with-mute", leavesMuteOpen: true }))).violations.map(v => v.rule);
    expect(openMute).toContain("task.history.muted.open");
    expect(openMute).not.toContain("task.history.held.open");
  });

  it("names a key written about the task after it had ended, when its keys had gone with it", async () => {
    // The store lists nothing, so the harness sees only writes through the store it handed over.
    const store = memoryStore();
    const late = (await testAdapter(testable({ restateHistory: "with-mute", legsIn: "store", writesLate: true }), { ...context, store }, { collectOnly: true, withCall: true, timeoutMs: 200 })).violations.map(v => v.rule);
    expect(late).toEqual(["test.store.late"]);
    // The control: the same adapter on a clean store, writing nothing late, is clean (the test above holds it).
    const clean = memoryStore();
    expect((await testAdapter(testable({ restateHistory: "with-mute", legsIn: "store" }), { ...context, store: clean }, { collectOnly: true, withCall: true, timeoutMs: 200 })).violations).toEqual([]);
  });

  it("holds an applied schedule to the manifest's bound: the calendar-updated carrying the follow-up follows within it", async () => {
    // This one says applied and never shows the follow-up.
    const silent = (await viaCall(testable({ neverSchedules: true }))).violations;
    expect(silent.map(v => v.rule)).toEqual(["test.schedule.unsettled"]);
    expect(silent[0]!.message).toContain("applied says the follow-up is on the calendar");
  });

  it("holds an applied completion to the manifest's bound: the task-ended follows within it, or the resync says what the provider did", async () => {
    // These two say applied to complete and never end the task.
    const held = (await viaCall(testable({ neverEnds: "held" }))).violations;
    expect(held.map(v => v.rule)).toEqual(["test.completion.unsettled", "stream.taskOffered.unended"]);
    expect(held[0]!.message).toContain("a snapshot still carries alloc-77");
    const dropped = (await viaCall(testable({ neverEnds: "dropped" }))).violations;
    expect(dropped.map(v => v.rule)).toEqual(["test.completion.unsettled", "stream.taskOffered.unended"]);
    expect(dropped[0]!.message).toContain("a snapshot no longer carries alloc-77");
  });

  it("sends the host's mute begun on hold, past the validator, and names an adapter that records it", async () => {
    // The conforming fixture refuses it: the control in the same run.
    expect((await viaCall(testable({}))).violations).toEqual([]);
    expect((await viaCall(testable({ recordsMuteOnHold: true }))).violations.map(v => v.rule)).toEqual(["test.recordStep.held"]);
    // A refusal under another code is named too: on hold, the code is omni.on-hold.
    const general = (await viaCall(testable({ onHoldCode: "omni.command-not-permitted" }))).violations;
    expect(general.map(v => v.rule)).toEqual(["test.recordStep.held", "test.command.held"]);
    expect(general[0]!.message).toContain("omni.on-hold");
  });

  it("names a first client that throws while a reload takes it down, and passes the same reload when it goes down cleanly", async () => {
    const run = async (throwsOn?: "disconnect") => {
      const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false }, ...(throwsOn === undefined ? {} : { throwsOn }) };
      return (await testAdapter(testable(script), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable({ ...script, throwsOn: undefined }) })).violations.map(v => v.rule);
    };
    expect(await run()).toEqual([]);
    expect(await run("disconnect")).toContain("test.reload.handover");
  });

  it("names a reloaded record whose muted leg says another source, and passes the one that kept host", async () => {
    const run = async (restateHistory: "with-mute" | "with-mute-by-station", second: "with-mute" | "with-mute-by-station") => {
      const script = { restateHistory, legsIn: "store" as const, platform: { open: false } };
      const result = await testAdapter(testable(script), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable({ ...script, restateHistory: second }) });
      return result.violations;
    };
    expect(await run("with-mute", "with-mute")).toEqual([]);
    const changed = await run("with-mute", "with-mute-by-station");
    expect(changed.map(v => v.rule)).toContain("test.reload.history");
    expect(changed.find(v => v.rule === "test.reload.history")!.message).toContain("mutedBy");
  });

  it("names a second adapter that throws while the reload reopens its audio, and passes the one that answers", async () => {
    const run = async (reloadAs?: "audio-throws") => {
      const script = { restateHistory: "with-mute" as const, legsIn: "store" as const, platform: { open: false }, ...(reloadAs === undefined ? {} : { reloadAs }) };
      return (await testAdapter(testable(script), { ...context, store: memoryStore() }, { collectOnly: true, withCall: true, timeoutMs: 200, rebuild: () => testable(script) })).violations.map(v => v.rule);
    };
    expect(await run()).toEqual([]);
    expect(await run("audio-throws")).toContain("test.reload.rejected");
  });

  it("names an adapter whose execute throws on the end-call probed on hold, and passes the one that answers", async () => {
    expect((await viaCall(testable({}))).violations).toEqual([]);
    expect((await viaCall(testable({ throwsOn: "end-call-on-hold" }))).violations.map(v => v.rule)).toEqual(["test.command.rejected"]);
  });

  it("waits for the provider to end a task with no wrap, and completes nothing itself", async () => {
    const result = await viaCall(testable({ noWrap: true }));
    expect(result.violations).toEqual([]);
    // The ending the run saw is the provider's, since the test sent no complete.
    const ending = result.events.map(e => e.event).find(e => e.type === "task-ended");
    expect(ending).toMatchObject({ outcome: { type: "completed", by: "provider" } });
    // The control: the same fixture with a wrap is completed by the test, which is the other arm of the same step.
    expect((await viaCall(testable({}))).violations).toEqual([]);
  });

  it("sends end-call while the caller is on hold, past the validator, and names an adapter that ends the agent's part from there", async () => {
    // The conforming fixture refuses it, resumes and ends from in-progress: the control.
    expect((await viaCall(testable({}))).violations).toEqual([]);
    // This one ends from hold, and the test names it.
    const rules = (await viaCall(testable({ endsFromHold: true }))).violations.map(v => v.rule);
    expect(rules).toEqual(["test.command.held"]);
  });

  it("sends hold once more after the call has ended, past the validator, and names an adapter that applies it", async () => {
    // This one applies it.
    expect((await viaCall(testable({ holdAfterEnd: true }))).violations.map(v => v.rule)).toEqual(["test.command.interaction"]);
  });

  it("names an adapter whose end-call moves the task to completing with the audio still up, by the rule and not by the clock", async () => {
    // This one never ends the audio before completing.
    const rules = (await viaCall(testable({ completesAroundAudio: true }))).violations.map(v => v.rule);
    // Its record on the completing task also lacks the host's muted leg.
    expect(rules).toEqual(["task.audio.completing", "task.onCall.ended", "stream.taskUpdated.audioOpen", "command.task", "test.recordStep.history", "stream.taskOffered.unended"]);
  });

  it("sends hold in confirmed too, where the provider publishes it, and names an adapter that applies it there", async () => {
    // The test sees the fixture's confirmed while the task is in it.
    const confirming = testable({ confirmFirst: true });
    const clean = await testAdapter(confirming, context, { collectOnly: true, withCall: true, timeoutMs: 200 });
    expect(clean.violations).toEqual([]);
    expect((await viaCall(testable({ confirmFirst: true, holdBeforeStart: true }))).violations.map(v => v.rule)).toEqual(["test.command.interaction"]);
    // The control: without confirmed on the way, the misbehaviour has nowhere to show.
    expect((await viaCall(testable({ holdBeforeStart: true }))).violations).toEqual([]);
  });

  it("completes a task from where it stands when there is no call to end, and says what it could not reach", async () => {
    // A voice task with no end-call is completed from in-progress.
    const result = await viaCall(testable({ noEndCall: true }));
    expect(result.violations).toEqual([]);
    // The provider ends the audio before it publishes the ending.
    expect(result.notTested).not.toContain("event.task-audio-ended");
    expect(result.notTested).not.toContain("event.task-ended");
  });
});

describe("testAdapter requires each method the declarations call for", () => {
  // Every refusal has a control: the same adapter with the declaration withdrawn is clean.
  const chatManifest = { ...conformingManifest, id: "acme-chat", channel: "chat", dialOutcomes: undefined, phones: undefined, idleCapabilities: { contacts: true } } satisfies Manifest<"chat">;
  const chatSnapshot = { ...minimalSnapshot, contacts: [] } satisfies Snapshot<"chat">;

  it("dial(), when the manifest declares dial", async () => {
    expect(await rules({ connection: { dial: undefined } })).toContain("connection.dial.required");
    expect(await rules({ manifest: { ...conformingManifest, idleCapabilities: { contacts: true, calendar: true } }, connection: { dial: undefined } }))
      .not.toContain("connection.dial.required");
  });

  it("scheduleCall(), when the manifest declares it, and books one call the calendar then shows within settleMs", async () => {
    const declaring = { ...conformingManifest, idleCapabilities: { ...conformingManifest.idleCapabilities, scheduleCall: { destinations: "contacts-only" } } } satisfies Manifest<"voice">;
    expect(await rules({ manifest: declaring, connection: { scheduleCall: undefined } })).toEqual(["connection.scheduleCall.required"]);
    // A provider whose calendar shows the booking is clean.
    const asked: unknown[] = [];
    let booked: unknown[] = [];
    const books = {
      scheduleCall: async (request: { destination: string; at: string }) => {
        asked.push(request);
        booked = [{ id: "cb-2", title: "Call back", startsAt: request.at, party: { number: request.destination } }];
        return { status: "applied" as const };
      },
      snapshot: async () => ({ ...conformingSnapshot, calendar: [...conformingSnapshot.calendar, ...booked] }),
    };
    expect(await rules({ manifest: declaring, connection: books })).toEqual([]);
    expect(asked).toEqual([{ destination: "+919876543210", at: "2026-08-22T09:00:00.000Z", note: "Conformance check" }]);
    // Applied and never shown, answered wrongly, or thrown.
    expect(await rules({ manifest: declaring, connection: { scheduleCall: async () => ({ status: "applied" }) } })).toEqual(["test.scheduleCall.unsettled"]);
    expect(await rules({ manifest: declaring, connection: { scheduleCall: async () => ({ status: "booked" }) } })).toEqual(["result.status"]);
    expect(await rules({ manifest: declaring, connection: { scheduleCall: async () => { throw new Error("calendar down"); } } })).toEqual(["connection.scheduleCall.rejected"]);
    // Refused, nothing is booked and nothing is owed.
    const refused = { status: "failed" as const, failure: { code: "omni.destination-not-permitted", message: "Not a contact", retryable: false } };
    expect(await rules({ manifest: declaring, connection: { scheduleCall: async () => refused } })).toEqual([]);
  });

  it("cancelScheduledCall() and rescheduleCall(), when declared, and moves then cancels the call it booked where the provider lets the agent", async () => {
    const declaring = { ...conformingManifest, idleCapabilities: { ...conformingManifest.idleCapabilities, scheduleCall: { destinations: "contacts-only" }, cancelScheduledCall: true, rescheduleCall: true } } satisfies Manifest<"voice">;
    const books = () => {
      const asked: unknown[] = [];
      let booked: Record<string, unknown>[] = [];
      return {
        asked,
        connection: {
          scheduleCall: async (request: { at: string }) => {
            booked = [{ id: "cb-2", title: "Call back", startsAt: request.at, canCancel: true, canReschedule: true }];
            return { status: "applied" as const };
          },
          rescheduleCall: async (request: { activityId: string; at: string }) => {
            asked.push(["reschedule", request]);
            booked = booked.map(activity => (activity.id === request.activityId ? { ...activity, startsAt: request.at } : activity));
            return { status: "applied" as const };
          },
          cancelScheduledCall: async (request: { activityId: string }) => {
            asked.push(["cancel", request]);
            booked = booked.filter(activity => activity.id !== request.activityId);
            return { status: "applied" as const };
          },
          snapshot: async () => ({ ...conformingSnapshot, calendar: [...conformingSnapshot.calendar, ...booked] }),
        },
      };
    };
    const clean = books();
    expect(await rules({ manifest: declaring, connection: clean.connection })).toEqual([]);
    expect(clean.asked).toEqual([
      ["reschedule", { activityId: "cb-2", at: "2026-08-22T10:00:00.000Z" }],
      ["cancel", { activityId: "cb-2" }],
    ]);
    // Each method is owed where declared.
    expect(await rules({ manifest: declaring, connection: { ...books().connection, cancelScheduledCall: undefined } })).toEqual(["connection.cancelScheduledCall.required"]);
    expect(await rules({ manifest: declaring, connection: { ...books().connection, rescheduleCall: undefined } })).toEqual(["connection.rescheduleCall.required"]);
    // Applied and never shown, answered wrongly, or thrown.
    const applied = async () => ({ status: "applied" as const });
    expect(await rules({ manifest: declaring, connection: { ...books().connection, rescheduleCall: applied } })).toEqual(["test.rescheduleCall.unsettled"]);
    expect(await rules({ manifest: declaring, connection: { ...books().connection, cancelScheduledCall: applied } })).toEqual(["test.cancelScheduledCall.unsettled"]);
    expect(await rules({ manifest: declaring, connection: { ...books().connection, cancelScheduledCall: async () => ({ status: "gone" }) } })).toEqual(["result.status"]);
    expect(await rules({ manifest: declaring, connection: { ...books().connection, rescheduleCall: async () => { throw new Error("calendar down"); } } })).toEqual(["connection.rescheduleCall.rejected"]);
    // Refused, nothing changed and nothing is owed.
    const refused = async () => ({ status: "failed" as const, failure: { code: "omni.activity-not-found", message: "Already called", retryable: false } });
    expect(await rules({ manifest: declaring, connection: { ...books().connection, cancelScheduledCall: refused, rescheduleCall: refused } })).toEqual([]);
  });

  it("getCallHistory(), when the manifest declares callHistory, and reads it a page at a time", async () => {
    const declaring = { ...conformingManifest, idleCapabilities: { ...conformingManifest.idleCapabilities, callHistory: true } } satisfies Manifest<"voice">;
    expect(await rules({ manifest: declaring })).toEqual(["connection.getCallHistory.required"]);
    expect(await rules({ connection: { getCallHistory: undefined } })).not.toContain("connection.getCallHistory.required");
    const recent = new Date(Date.now() - 3600 * 1000).toISOString();
    const call = { id: "c-1", direction: "inbound", party: { number: "+14155550100" }, startedAt: recent, answered: false } as const;
    const asked: unknown[] = [];
    const paged = async (request: { before?: string }) => {
      asked.push(request.before);
      return request.before === undefined ? { status: "page" as const, calls: [call], next: "older" } : { status: "page" as const, calls: [] };
    };
    expect(await rules({ manifest: declaring, connection: { getCallHistory: paged } })).toEqual([]);
    expect(asked).toEqual([undefined, "older"]);
    expect(await rules({ manifest: declaring, connection: { getCallHistory: async () => ({ status: "page", calls: [{ ...call, answered: "no" }] }) } }))
      .toEqual(["callHistory.call.answered"]);
    expect(await rules({ manifest: declaring, connection: { getCallHistory: async () => { throw new Error("history down"); } } }))
      .toEqual(["connection.getCallHistory.rejected"]);
  });

  it("the colleague-chat methods, when the manifest declares colleagueChat, and sends, pages and reads once", async () => {
    const declaring = { ...conformingManifest, idleCapabilities: { ...conformingManifest.idleCapabilities, colleagueChat: { history: true } } } satisfies Manifest<"voice">;
    const message = { id: "m-1", from: "A-2", sentAt: "2026-12-03T10:00:00Z", text: "Free for the Lee callback?" };
    const colleagueChat = { colleagues: ["A-2"], conversations: [{ id: "dm-1", kind: "direct" as const, members: ["A-2"], unread: 1, lastMessage: message, send: true as const }] };
    const snapshot = { ...conformingSnapshot, colleagueChat } satisfies Snapshot<"voice">;
    expect(await rules({ manifest: declaring, snapshot })).toEqual(["connection.findColleagues.required", "connection.sendColleagueMessage.required", "connection.markColleagueRead.required", "connection.setColleagueTyping.required", "connection.getColleagueMessages.required"]);
    expect(await rules({ snapshot: { ...conformingSnapshot } })).not.toContain("connection.sendColleagueMessage.required");
    const calls: string[] = [];
    const methods = {
      sendColleagueMessage: async (request: { sendId: string; text: string }) => {
        calls.push("send");
        return { status: "sent" as const, conversationId: "dm-1", message: { id: "m-2", from: "1042", sentAt: "2026-12-03T10:01:00Z", text: request.text, sendId: request.sendId } };
      },
      getColleagueMessages: async () => { calls.push("page"); return { status: "page" as const, messages: [message] }; },
      markColleagueRead: async (request: { upTo: string }) => { calls.push(`read ${request.upTo}`); return { status: "marked" as const }; },
      setColleagueTyping: async (request: { typing: boolean }) => { calls.push(`typing ${request.typing}`); return { status: "applied" as const }; },
      findColleagues: async () => ({ status: "found" as const, colleagues: [] }),
      getUserDetails: async (ids: string[]) => ids.map(id => ({ id, displayName: id })),
    };
    expect(await rules({ manifest: declaring, snapshot, connection: methods })).toEqual([]);
    expect(calls).toEqual(["send", "typing false", "page", "read m-1"]);
    // Without history nothing is paged: the read goes up to the last message the snapshot carried.
    const withoutHistory = { ...declaring, idleCapabilities: { ...declaring.idleCapabilities, colleagueChat: {} } } satisfies Manifest<"voice">;
    calls.length = 0;
    expect(await rules({ manifest: withoutHistory, snapshot, connection: methods })).toEqual([]);
    expect(calls).toEqual(["send", "typing false", "read m-1"]);
    const unechoed = { ...methods, sendColleagueMessage: async () => ({ status: "sent" as const, conversationId: "dm-1", message: { id: "m-2", from: "1042", sentAt: "2026-12-03T10:01:00Z", text: "x" } }) };
    expect(await rules({ manifest: declaring, snapshot, connection: unechoed })).toEqual(["colleagueChat.send.sendId"]);
    const misread = { ...methods, markColleagueRead: async () => ({ status: "read" }) } as unknown as typeof methods;
    expect(await rules({ manifest: declaring, snapshot, connection: misread })).toEqual(["colleagueChat.read.result"]);
    const failing = { ...methods, getColleagueMessages: async () => { throw new Error("chat down"); } };
    expect(await rules({ manifest: declaring, snapshot, connection: failing })).toEqual(["connection.getColleagueMessages.rejected"]);
  });

  it("getTaskMessages() of every chat adapter, and on a chat call one reply, one page back and a read", async () => {
    expect(await rules({ manifest: chatManifest, snapshot: chatSnapshot, connection: { getTaskMessages: undefined } })).toEqual(["connection.getTaskMessages.required"]);
    expect(await rules({ connection: { getTaskMessages: undefined } })).not.toContain("connection.getTaskMessages.required");
    const party = { id: "m-1", from: { role: "party" as const }, sentAt: "2026-08-21T09:01:00Z", text: "Where is my order?" };
    const chatTask = {
      assignmentId: "chat-7", title: "Order question", channel: "chat" as const, taskType: "Web chat", capabilities: {}, capabilitySource: "queue" as const,
      browsers: [], phase: "in-progress" as const, completionMode: "agent-command" as const,
      conversation: { presence: { state: "present" as const, since: "2026-08-21T09:00:00Z" }, unread: 1, lastMessage: party },
    };
    const run = async (sent: (command: { sendId: string; text: string }) => unknown, page: () => Promise<unknown> = async () => ({ status: "page", messages: [party] })) => {
      const commands: string[] = [];
      let listener: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      const { adapter } = makeAdapter({
        manifest: chatManifest, snapshot: { ...chatSnapshot, tasks: [chatTask] } as unknown as Snapshot<"voice">, emit: on => { listener = on; },
        connection: {
          getTaskMessages: page as never,
          execute: (async ({ command }: { command: { type: string; sendId: string; text: string; upTo?: string } }) => {
            commands.push(command.upTo === undefined ? command.type : `${command.type} ${command.upTo}`);
            if (command.type === "send") return sent(command);
            if (command.type === "complete") setTimeout(() => listener?.({ id: "end-7", sessionId: "session-1", occurredAt: "2026-08-21T09:05:00Z", event: { type: "task-ended", assignmentId: "chat-7", outcome: { type: "completed", by: "agent" } } }), 0);
            return { status: "applied" };
          }) as never,
        },
      });
      const result = await testAdapter(adapter, contextFor(chatManifest), { collectOnly: true, withCall: true, timeoutMs: 200 });
      return { rules: result.violations.map(violation => violation.rule), commands };
    };
    const stored = (command: { sendId: string; text: string }) => ({ status: "sent", message: { id: "m-2", from: { role: "agent", userId: "1042" }, sentAt: "2026-08-21T09:02:00Z", text: command.text, sendId: command.sendId } });
    expect(await run(stored)).toEqual({ rules: [], commands: ["send", "mark-read m-1", "complete"] });
    // The message sent comes back without its sendId, from someone else, or as a note nobody asked for.
    expect((await run(command => ({ ...stored(command), message: { ...stored(command).message, sendId: undefined } }))).rules).toEqual(["message.send.sendId"]);
    expect((await run(command => ({ ...stored(command), message: { ...stored(command).message, from: { role: "agent", userId: "A-9" } } }))).rules).toEqual(["message.send.from"]);
    expect((await run(command => ({ ...stored(command), message: { ...stored(command).message, internal: true } }))).rules).toEqual(["message.send.internal"]);
    expect((await run(() => ({ status: "applied" }))).rules).toEqual(["message.send.result"]);
    // A page that is not newest first, and one that rejects.
    const older = { ...party, id: "m-0", sentAt: "2026-08-21T08:59:00Z" };
    expect((await run(stored, async () => ({ status: "page", messages: [older, party] }))).rules).toEqual(["message.page.order"]);
    expect((await run(stored, async () => { throw new Error("chat down"); })).rules).toEqual(["connection.getTaskMessages.rejected"]);
    // A chat with files owes the methods that fetch and send them.
    chatTask.capabilities = { attachments: { send: true } } as never;
    expect((await run(stored)).rules).toEqual(["connection.getAttachment.required", "connection.uploadAttachment.required"]);
  });

  it("getTaskMessages() of every email adapter, and on an email under way one reply that moves it to completing, one page back and a read", async () => {
    const emailManifest = { ...conformingManifest, id: "acme-mail", channel: "email", dialOutcomes: undefined, phones: undefined, idleCapabilities: { contacts: true } } satisfies Manifest<"email">;
    expect(await rules({ manifest: emailManifest, snapshot: chatSnapshot, connection: { getTaskMessages: undefined } })).toEqual(["connection.getTaskMessages.required"]);
    const lee = { address: "lee@example.com" };
    const inbound = { id: "m-1", from: { role: "party" as const }, sentAt: "2026-08-21T09:01:00Z", text: "Where is my refund?", envelope: { from: lee, to: [{ address: "help@example.com" }], subject: "Refund" } };
    const emailTask = {
      assignmentId: "mail-7", title: "Refund", channel: "email" as const, taskType: "Support inbox", capabilities: {}, capabilitySource: "queue" as const,
      browsers: [], phase: "in-progress" as const, completionMode: "agent-command" as const, conversation: { subject: "Refund", unread: 1, lastMessage: inbound },
    };
    const run = async (completes: boolean, sent: (command: { sendId: string; text: string }) => unknown) => {
      const commands: string[] = [];
      let listener: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      const emit = (id: string, event: unknown) => setTimeout(() => listener?.({ id, sessionId: "session-1", occurredAt: "2026-08-21T09:05:00Z", event } as ProviderEventEnvelope<"voice">), 0);
      const { adapter } = makeAdapter({
        manifest: emailManifest as unknown as Manifest<"voice">, snapshot: { ...chatSnapshot, tasks: [emailTask] } as unknown as Snapshot<"voice">, emit: on => { listener = on; },
        connection: {
          getTaskMessages: (async () => ({ status: "page", messages: [inbound] })) as never,
          execute: (async ({ command }: { command: { type: string; sendId: string; text: string; mode?: string; inReplyTo?: string; upTo?: string } }) => {
            commands.push([command.type, command.mode, command.inReplyTo ?? command.upTo].filter(part => part !== undefined).join(" "));
            if (command.type === "send") {
              if (completes) emit("mail-done", { type: "task-updated", task: { ...emailTask, phase: "completing", conversation: { ...emailTask.conversation, unread: 0 } } });
              return sent(command);
            }
            if (command.type === "complete") emit("mail-end", { type: "task-ended", assignmentId: "mail-7", outcome: { type: "completed", by: "agent" } });
            return { status: "applied" };
          }) as never,
        },
      });
      const result = await testAdapter(adapter as unknown as Adapter<"email">, contextFor(emailManifest), { collectOnly: true, withCall: true, timeoutMs: 400 });
      return { rules: result.violations.map(violation => violation.rule), commands };
    };
    const stored = (command: { sendId: string; text: string }) => ({ status: "sent", message: { id: "m-2", from: { role: "agent", userId: "1042" }, sentAt: "2026-08-21T09:02:00Z", text: command.text, sendId: command.sendId,
      envelope: { from: { address: "help@example.com" }, to: [lee], subject: "Re: Refund" } } });
    expect(await run(true, stored)).toEqual({ rules: [], commands: ["send reply m-1", "mark-read m-1", "complete"] });
    // A reply the platform took that leaves the email under way, and a reply stored with no envelope.
    expect((await run(false, stored)).rules).toEqual(["test.email.reply.completing"]);
    expect((await run(true, command => ({ ...stored(command), message: { ...stored(command).message, envelope: undefined } }))).rules).toEqual(["email.envelope"]);
  });

  it("openAudio(), of every voice adapter", async () => {
    expect(await rules({ connection: { openAudio: undefined } })).toContain("connection.openAudio.required");
    expect(await rules({ manifest: chatManifest, snapshot: chatSnapshot, connection: { openAudio: undefined, dial: undefined } }))
      .not.toContain("connection.openAudio.required");
  });

  it("all five break methods together, when the session declares breaks", async () => {
    // Each of the five break methods is required on its own.
    for (const method of ["requestBreak", "commitBreak", "cancelBreak", "endBreak", "answerPrompt"] as const) {
      expect(await rules({ connection: { [method]: undefined } })).toContain(`connection.${method}.required`);
      expect(await rules({ capabilities: {}, connection: { [method]: undefined } })).not.toContain(`connection.${method}.required`);
    }
  });

  it("executeTeam(), when the session declares lead", async () => {
    const leading = { lead: EVERY_LEAD_CAPABILITY };
    expect(await rules({ capabilities: leading, connection: { executeTeam: undefined } })).toContain("connection.executeTeam.required");
    expect(await rules({ capabilities: leading })).toEqual([]);
    // The control: an agent who does not lead owes no method.
    expect(await rules({ capabilities: {}, connection: { executeTeam: undefined } })).not.toContain("connection.executeTeam.required");
  });

  it("switches the team feature on after capacity, and holds the provider to the whole team once, then one member at a time", async () => {
    const leading = { lead: EVERY_LEAD_CAPABILITY };
    // A team on the connect snapshot is refused; the whole team is owed once the application switches on.
    expect(await rules({ capabilities: leading, snapshot: { ...minimalSnapshot, team: { members: [] } } })).toContain("team.unexpected");
    expect(await rules({ capabilities: leading, emitOnLeadFeatures: () => undefined }, { timeoutMs: 50 })).toEqual(["team.required"]);
    expect(await rules({ capabilities: leading })).toEqual([]);
    // A switch the provider refuses is named; a switch answered with anything but applied is malformed.
    expect(await rules({ capabilities: leading, connection: { executeTeam: async () => { throw new Error("no"); } } })).toEqual(["team.switch.rejected"]);
    expect(await rules({ capabilities: leading, connection: { executeTeam: async () => ({ status: "failed", failure: { code: "omni.unavailable", message: "Later", retryable: true } }) } }, { timeoutMs: 50 }))
      .toEqual(["team.required"]);
    // After the whole team, members change one at a time.
    const whole = teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "ready" }] } });
    const changed = teamEvent("evt-member", { type: "team-member-updated", member: { id: "A-2", availability: "on-task" } });
    const joined = teamEvent("evt-joined", { type: "team-member-updated", member: { id: "A-3", availability: "ready" } });
    const gone = teamEvent("evt-gone", { type: "team-member-removed", memberId: "A-3" });
    const policies = teamEvent("evt-policies", { type: "team-policies-updated", policies: { hold: { setting: "off", setBy: "team" } } });
    expect(await rules({ capabilities: leading, emitOnLeadFeatures: l => { l(whole); l(changed); l(changed); l(joined); l(gone); l(policies); } })).toEqual([]);
    // A member change before the whole team is refused, as is removing a stranger.
    expect(await rules({ capabilities: leading, emitOnLeadFeatures: l => { l(changed); l(whole); } })).toEqual(["stream.team.baseline"]);
    expect(await rules({ capabilities: leading, emitOnLeadFeatures: l => { l(policies); l(whole); } })).toEqual(["stream.team.baseline"]);
    expect(await rules({ capabilities: leading, emitOnLeadFeatures: l => { l(whole); l(gone); } })).toEqual(["stream.teamMember.unknown"]);
    // A whole team sent on capacity, before the switch, is refused.
    expect(await rules({ capabilities: leading, emitOnCapacity: l => l(whole) })).toContain("event.team.features");
  });

  it("validates every authentication state the session publishes during the run", async () => {
    const asha = { id: "1042", displayName: "Asha Rao", timeZone: "Pacific/Chatham" };
    const forgetful = { status: "refreshing", identity: asha } as unknown as AuthenticationState;
    const careful = { status: "refreshing", identity: asha, capabilities: { breaks: true } } satisfies AuthenticationState;
    expect(await rules({ emitAuthentication: publish => publish(forgetful) })).toContain("authentication.capabilities.shape");
    expect(await rules({ emitAuthentication: publish => publish(careful) })).not.toContain("authentication.capabilities.shape");
  });

  it("keeps the session it could trust when the session publishes a broken state", async () => {
    // A state with no identity is reported and not adopted.
    const broken = { status: "authenticated" } as unknown as AuthenticationState;
    const found = await rules({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: minimalSnapshot, emitAuthentication: publish => publish(broken) });
    expect(found).toContain("authentication.identity");
    expect(found).not.toContain("team.unentitled");
    expect(await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: minimalSnapshot })).toEqual([]);
  });

  it("holds refreshing to the session it refreshes", async () => {
    const asha = { id: "1042", displayName: "Asha Rao", timeZone: "Pacific/Chatham" };
    const same = { status: "refreshing", identity: asha, capabilities: { lead: EVERY_LEAD_CAPABILITY } } satisfies AuthenticationState;
    const fewer = { status: "refreshing", identity: asha, capabilities: {} } satisfies AuthenticationState;
    const other = { status: "refreshing", identity: { id: "A-9", displayName: "Bo", timeZone: "Pacific/Chatham" }, capabilities: { lead: EVERY_LEAD_CAPABILITY } } satisfies AuthenticationState;
    const lead = { lead: EVERY_LEAD_CAPABILITY };
    expect(await rules({ manifest: plainManifest, capabilities: lead, snapshot: minimalSnapshot, emitAuthentication: publish => publish(same) })).toEqual([]);
    expect(await rules({ manifest: plainManifest, capabilities: lead, snapshot: minimalSnapshot, emitAuthentication: publish => publish(fewer) })).toEqual(["authentication.refreshing.capabilities"]);
    expect(await rules({ manifest: plainManifest, capabilities: lead, snapshot: minimalSnapshot, emitAuthentication: publish => publish(other) })).toEqual(["authentication.refreshing.identity"]);
  });

  it("requires the methods a later session grants, and reports the latest session", async () => {
    // Breaks granted after the snapshot still require the four methods; the paired republish grants nothing.
    const asha = { id: "1042", displayName: "Asha Rao", timeZone: "Pacific/Chatham" };
    const granted = { status: "authenticated", identity: asha, capabilities: { breaks: true } } satisfies AuthenticationState;
    const unchanged = { status: "authenticated", identity: asha, capabilities: {} } satisfies AuthenticationState;
    const later = (state: AuthenticationState): AdapterOverrides => {
      let publish: ((state: AuthenticationState) => void) | undefined;
      return {
        capabilities: {},
        connection: {
          requestBreak: undefined,
          setCapacity: async () => { publish?.(state); return { status: "applied" as const }; },
        },
        emitAuthentication: listener => { publish = listener; },
      };
    };
    expect(await rules(later(granted))).toContain("connection.requestBreak.required");
    expect(await rules(later(unchanged))).not.toContain("connection.requestBreak.required");
    const overrides = later(granted);
    const { adapter } = makeAdapter({ ...overrides, connection: { setCapacity: overrides.connection?.setCapacity } });
    const result = await testAdapter(adapter, context, { collectOnly: true });
    expect(result.authenticationState).toMatchObject({ capabilities: {} });
    expect(result.signedIn).toMatchObject({ capabilities: { breaks: true } });
  });

  it("requires the three queue methods of a session that declares nextCall, and reaches the agent's own queue where it is published", async () => {
    const lining = { nextCall: true as const };
    for (const method of ["requestNextCall", "cancelNextCall", "releaseLinedUp"] as const) {
      expect(await rules({ capabilities: lining, connection: { [method]: undefined } })).toContain(`connection.${method}.required`);
    }
    expect(await rules({ capabilities: lining })).toEqual([]);
    expect(await rules({ capabilities: {}, connection: { requestNextCall: undefined } })).not.toContain("connection.requestNextCall.required");
    // The ask on a snapshot with the conforming task at work; the lined-up call on its own event.
    const asked = { ...conformingSnapshot, nextCall: { since: "2026-08-21T09:04:00Z" } };
    const lined = teamEvent("evt-lined", { type: "lined-up", linedUp: { party: { name: "Priya S" }, queue: "Billing", queuedSince: "2026-08-21T09:02:00Z", since: "2026-08-21T09:04:30Z", release: true } });
    const run = await testAdapter(makeAdapter({ capabilities: lining, snapshot: asked, emitOnCapacity: l => l(lined) }).adapter, context, { collectOnly: true });
    expect(run.violations).toEqual([]);
    expect(run.notTested).not.toContain("nextCall");
    expect(run.notTested).not.toContain("linedUp");
    expect((await testAdapter(makeAdapter().adapter, context, { collectOnly: true })).notTested).toContain("linedUp");
    // An ask with nothing at work is one the provider should have cleared.
    expect(await rules({ manifest: plainManifest, capabilities: lining, snapshot: { ...minimalSnapshot, nextCall: { since: "2026-08-21T09:04:00Z" } } })).toEqual(["snapshot.nextCall.idle"]);
    // Told count 0, an entry published after that is refused.
    const stopped = teamEvent("evt-stopped", { type: "lined-up", linedUp: { since: "2026-08-21T09:06:00Z" } });
    const askedLate = teamEvent("evt-asked-late", { type: "next-call", nextCall: { since: "2026-08-21T09:06:00Z" } });
    expect(await rules({ capabilities: lining, emitOnStop: l => { l(stopped); l(askedLate); } })).toEqual(["stream.linedUp.stopped", "stream.nextCall.stopped"]);
    const cleared = teamEvent("evt-cleared", { type: "lined-up" });
    expect(await rules({ capabilities: lining, emitOnStop: l => l(cleared) })).toEqual([]);
  });

  it("takes the phone's own view from a provider that declares it can see the phone, held to the session's phone", async () => {
    const seeing = { ...conformingManifest, phoneStatus: true as const } satisfies Manifest<"voice">;
    const idle: PhoneState = { phone: "softphone", status: "ready", channels: [{ state: "active", since: "2026-08-21T09:00:00Z", assignmentId: "alloc-42" }] };
    expect(await rules({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: idle } })).toEqual([]);
    expect(await rules({ manifest: seeing })).toEqual(["snapshot.phone.required"]);
    expect(await rules({ snapshot: { ...conformingSnapshot, phone: idle } })).toEqual(["snapshot.phone.unexpected"]);
    // On a softphone session, a hardphone reported is the wrong phone.
    expect(await rules({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: { ...idle, phone: "hardphone" } } })).toEqual(["phone.phone.mismatch"]);
    expect(await rules({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: { ...idle, muted: true } } })).toEqual(["phone.muted.softphone"]);
    // The conforming task has its audio started.
    expect(await rules({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: { ...idle, channels: [] } } })).toEqual(["phone.channel.missing"]);
    const later = teamEvent("evt-phone", { type: "phone-updated", phone: { ...idle, status: "do-not-disturb", since: "2026-08-21T09:05:00Z" } });
    expect(await rules({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: idle }, emitOnCapacity: l => l(later) })).toEqual([]);
    expect((await testAdapter(makeAdapter({ manifest: seeing, snapshot: { ...conformingSnapshot, phone: idle } }).adapter, context, { collectOnly: true })).notTested).not.toContain("phone");
    expect((await testAdapter(makeAdapter().adapter, context, { collectOnly: true })).notTested).toContain("phone");
  });

  it("reaches the customer's words on the snapshot or on labels-updated, and checks them there", async () => {
    const words = { historySteps: { arrived: { en: "New call", hi: "नई कॉल" } } };
    const notTested = async (overrides: AdapterOverrides) => (await testAdapter(makeAdapter(overrides).adapter, context, { collectOnly: true })).notTested;
    expect(await notTested({})).toContain("labels");
    expect(await notTested({ snapshot: { ...conformingSnapshot, labels: words } })).not.toContain("labels");
    const relabelled = teamEvent("evt-words", { type: "labels-updated", labels: words });
    expect(await notTested({ emitOnCapacity: l => l(relabelled) })).not.toContain("labels");
    expect(await rules({ emitOnCapacity: l => l(relabelled) })).toEqual([]);
    expect(await rules({ snapshot: { ...conformingSnapshot, labels: { historySteps: { arrived: "New call" } } } })).toEqual(["labels.historySteps.label"]);
  });

  it("takes a lead's overall demand from the snapshot, and refuses it to anyone else", async () => {
    const demand = { queues: [{ id: "billing", name: "Billing", waiting: 6, longestWaitSeconds: 240, staffing: { ready: 0, "on-task": 7 } }] };
    const asLead = { capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: { ...conformingSnapshot, demand } };
    expect(await rules(asLead)).toEqual([]);
    expect((await testAdapter(makeAdapter(asLead).adapter, context, { collectOnly: true })).notTested).not.toContain("demand");
    expect((await testAdapter(makeAdapter({ capabilities: { lead: EVERY_LEAD_CAPABILITY } }).adapter, context, { collectOnly: true })).notTested).toContain("demand");
    expect(await rules({ snapshot: { ...conformingSnapshot, demand } })).toContain("demand.unentitled");
  });

  it("takes the agent's skills from the snapshot or from skills-updated", async () => {
    const moved = teamEvent("evt-skills", { type: "skills-updated", skills: { waiting: 2, skills: [{ id: "billing", name: "Billing", waiting: 2, longestWaitSeconds: 30 }] } });
    expect(await rules({ emitOnCapacity: l => l(moved) })).toEqual([]);
    const withoutSkills = { ...conformingSnapshot, skills: undefined };
    expect((await testAdapter(makeAdapter({ snapshot: withoutSkills }).adapter, context, { collectOnly: true })).notTested).toContain("skills");
    expect((await testAdapter(makeAdapter({ snapshot: withoutSkills, emitOnCapacity: l => l(moved) }).adapter, context, { collectOnly: true })).notTested).not.toContain("skills");
    const wrong = teamEvent("evt-skills", { type: "skills-updated", skills: { waiting: 1, skills: [{ id: "billing", name: "Billing", waiting: -2 }] } });
    expect(await rules({ emitOnCapacity: l => l(wrong) })).toEqual(["skills.skill.waiting"]);
  });

  it("takes the agent's day from the wire, and holds a running instant to a provider with a clock", async () => {
    // The conforming run carries the day on the snapshot and reaches it; a shift-updated reaches it too.
    const moved = teamEvent("evt-day", { type: "shift-updated", shift: { signedInAt: "2026-08-21T08:58:12Z", talkSeconds: 4482, tasksHandled: 13 } });
    expect(await rules({ emitOnCapacity: l => l(moved) })).toEqual([]);
    const withoutDay = { ...conformingSnapshot, shift: undefined };
    expect((await testAdapter(makeAdapter({ snapshot: withoutDay }).adapter, context, { collectOnly: true })).notTested).toContain("shift");
    expect((await testAdapter(makeAdapter({ snapshot: withoutDay, emitOnCapacity: l => l(moved) }).adapter, context, { collectOnly: true })).notTested).not.toContain("shift");
    // A provider with no clock publishes no running instant and no providerTime.
    const clockless = { ...plainManifest, timeCheck: undefined } satisfies Manifest<"voice">;
    const bare = { ...minimalSnapshot, providerTime: undefined };
    expect(await rules({ manifest: clockless, snapshot: bare, connection: { checkTime: undefined } })).toEqual([]);
    expect(await rules({ manifest: clockless, snapshot: { ...bare, shift: { signedInAt: "2026-08-21T08:58:12Z" } } })).toEqual(["manifest.timeCheck.required"]);
    expect(await rules({ manifest: clockless, snapshot: minimalSnapshot })).toEqual(["snapshot.providerTime.unexpected"]);
    expect(await rules({ manifest: plainManifest, snapshot: bare })).toEqual(["snapshot.providerTime"]);
    expect(await rules({ connection: { checkTime: undefined } })).toEqual(["connection.checkTime.required"]);
  });

  it("carries a member's request on the member, and nothing where nobody is asking", async () => {
    const request = { assignmentId: "call-42-a", since: "2026-08-21T09:04:00Z" };
    const team = (member: Record<string, unknown>) => teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "on-task", ...member }] } });
    const plain = { manifest: plainManifest, snapshot: minimalSnapshot, capabilities: { lead: EVERY_LEAD_CAPABILITY } };
    expect(await rules({ ...plain, emitOnLeadFeatures: l => l(team({ request })) })).toEqual([]);
    expect(await rules({ ...plain, emitOnLeadFeatures: l => l(team({})) })).toEqual([]);
    expect(await rules({ ...plain, emitOnLeadFeatures: l => l(team({ request: { ...request, assignmentId: "" } })) })).toEqual(["team.member.request.assignmentId"]);
  });

  it("holds what follows to the latest session, not the one captured at sign-in", async () => {
    // Demoted before the snapshot, a team member list on it is refused; the paired run stays clean.
    const asha = { id: "1042", displayName: "Asha Rao", timeZone: "Pacific/Chatham" };
    const whole = teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "ready" }] } });
    const demoted = { status: "authenticated", identity: asha, capabilities: {} } satisfies AuthenticationState;
    const unchanged = { status: "authenticated", identity: asha, capabilities: { lead: EVERY_LEAD_CAPABILITY } } satisfies AuthenticationState;
    expect(await rules({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, emitOnCapacity: l => l(whole), emitAuthentication: publish => publish(demoted) })).toContain("team.unentitled");
    expect(await rules({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, emitOnCapacity: l => l(whole), emitAuthentication: publish => publish(unchanged) })).not.toContain("team.unentitled");
  });

  it("a session that leads is owed the team once switched on, and one that does not is never sent one", async () => {
    // The case a fixture cannot hide: the session says lead, the switch went on, and the run never saw a team.
    expect(await rules({ capabilities: { lead: EVERY_LEAD_CAPABILITY }, emitOnLeadFeatures: () => undefined }, { timeoutMs: 50 })).toContain("team.required");
    expect(await rules({ capabilities: { lead: EVERY_LEAD_CAPABILITY } })).not.toContain("team.required");
    const whole = teamEvent("evt-team", { type: "team-updated", team: { members: [] } });
    expect(await rules({ capabilities: {}, emitOnCapacity: l => l(whole) })).toContain("team.unentitled");
    expect(await rules({ capabilities: {}, snapshot: minimalSnapshot })).not.toContain("team.unentitled");
  });

  it("nothing published to the signed-in agent may list them, on the snapshot or on a team-updated", async () => {
    // The stub authenticates as 1042: a colleague passes, the reader beside them fails.
    const colleague = { id: "A-2", availability: "ready" } as const;
    const reader = { id: "1042", availability: "on-task" } as const;
    const whole = (members: unknown[]) => teamEvent("evt-team", { type: "team-updated", team: { members } as never });
    const leads = { lead: EVERY_LEAD_CAPABILITY };
    expect(await rules({ capabilities: leads, emitOnLeadFeatures: l => l(whole([colleague])) })).not.toContain("team.member.self");
    expect(await rules({ capabilities: leads, emitOnLeadFeatures: l => l(whole([colleague, reader])) })).toContain("team.member.self");
    const later = teamEvent("evt-member", { type: "team-member-updated", member: reader });
    expect(await rules({ capabilities: leads, emitOnLeadFeatures: l => { l(whole([colleague])); l(later); } })).toContain("team.member.self");
  });

  it("holds the event stream to what came before it, from the connect snapshot on", async () => {
    // Audio may end only on a task the stream introduced.
    const at = "2026-08-21T09:05:00Z";
    const ended = (name: string): ProviderEventEnvelope<"voice"> => ({ id: `evt-${name}`, sessionId: "session-1", occurredAt: at, event: { type: "task-audio-ended", assignmentId: name === "call-42" ? "alloc-42" : `${name}-a` } });
    // Delivered from setCapacity, after the snapshot.
    const after = (envelope: ProviderEventEnvelope<"voice">): AdapterOverrides => {
      let deliver: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      return {
        emit: listener => { deliver = listener; },
        connection: { setCapacity: async () => { deliver?.(envelope); return { status: "applied" as const }; } },
      };
    };
    expect(await rules(after(ended("call-42")))).toEqual([]);
    expect(await rules(after(ended("call-99")))).toEqual(["stream.assignment.unknown"]);
    expect(await rules({ emit: listener => listener(ended("call-99")) })).toEqual([]);
  });

  it("fails a run in which the provider reports a diagnostic, and says what it reported", async () => {
    // A diagnostic here fails the run.
    const diagnostic: ProviderEventEnvelope<"voice"> = { id: "evt-diag", sessionId: "session-1", occurredAt: "2026-08-21T09:05:00Z",
      event: { type: "diagnostic", expected: "a task-ended names the task the agent holds", observed: "task-ended named call-99 while call-42 was held", assignmentId: "alloc-99" } };
    const result = await testAdapter(makeAdapter({ emit: listener => listener(diagnostic) }).adapter, context, { collectOnly: true });
    expect(result.violations.map(v => v.rule)).toEqual(["diagnostic.raised"]);
    expect(result.violations[0]?.message).toContain("task-ended named call-99");
    expect(result.notTested).not.toContain("event.diagnostic");
  });

  it("holds an ended session to its secrets: gone before the ending is published, kept only for a retryable expiry", async () => {
    const reason = { code: "provider.session-terminated", message: "Your session was ended by Ravi Kumar", retryable: false as const };
    const ending = (state: AuthenticationState, deletes: boolean) => rules({ storesSecret: true, emitAuthentication: (publish, secrets) => {
      if (deletes) void secrets.delete("refresh-token");
      publish(state);
    } });
    // Each ending with the token still held is named; the same ending after the delete is clean.
    for (const state of [{ status: "terminated", by: "u-77", failure: reason }, { status: "signed-out" }, { status: "expired" },
      { status: "expired", failure: { ...reason, code: "provider.refresh-refused" } }] as AuthenticationState[]) {
      expect(await ending(state, false), state.status).toContain("authentication.secrets.retained");
      expect(await ending(state, true), state.status).not.toContain("authentication.secrets.retained");
    }
    // A refresh failing for a passing reason keeps the token for the retry.
    expect(await ending({ status: "expired", failure: { code: "network", message: "Offline", retryable: true } }, false)).not.toContain("authentication.secrets.retained");
  });

  it("validates the guarantees of the host a test hands the adapter, and passes them through to it", async () => {
    // A false guarantee is named; a true one reaches the adapter.
    const promising: Host = { guarantees: { personConsent: true, muteUnavailableOnHold: true }, mute: "stream", report: () => ({ online: true }), subscribe: () => () => undefined };
    let seen: HostGuarantees | undefined;
    const { adapter } = makeAdapter();
    const observing = { ...adapter, connect: async (connectContext: ConnectContext) => { seen = connectContext.host.guarantees; return adapter.connect(connectContext); } } as typeof adapter;
    expect((await testAdapter(observing, { ...context, host: { ...promising, report: () => speaking } } as ConnectContext, { collectOnly: true })).violations.map(v => v.rule)).toEqual([]);
    expect(seen).toEqual({ personConsent: true, muteUnavailableOnHold: true });
    const lying: Host = { ...promising, guarantees: { personConsent: false, muteUnavailableOnHold: true } as unknown as HostGuarantees, report: () => speaking };
    expect((await testAdapter(makeAdapter().adapter, { ...context, host: lying } as ConnectContext, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["host.guarantee.value"]);
  });

  it("validates the host report a test hands the adapter, first and later, and lets go of it", async () => {
    // A malformed host report is named.
    const microphone = { id: "mic" } as unknown as MediaStream;
    const failure = { code: "host.permission-denied", message: "Microphone access was refused", retryable: true };
    const unsubscribe = vi.fn(() => undefined);
    const host = (first: unknown, later?: unknown): Host => ({
      guarantees: { muteUnavailableOnHold: true },
      mute: "stream",
      report: () => first as HostReport,
      subscribe: listener => { if (later !== undefined) listener(later as HostReport); return unsubscribe; },
    });
    const run = async (h: Host) =>
      (await testAdapter(makeAdapter().adapter, { ...context, host: h } as ConnectContext, { collectOnly: true })).violations.map(violation => violation.rule);
    const speaking = { online: true, audio: { input: { status: "available", localAudio: microphone, flowing: true }, output: { status: "available" } } };
    expect(await run(host(speaking))).toEqual([]);
    expect(await run(host({ online: true, audio: { input: { status: "unavailable", reason: "denied", failure }, output: { status: "available" } } }))).toEqual([]);
    expect(await run(host({ online: true, audio: { input: { status: "available", flowing: true }, output: { status: "available" } } }))).toEqual(["host.audio.input.localAudio"]);
    expect(await run(host(speaking, { online: "yes" }))).toEqual(["host.online"]);
    expect(unsubscribe).toHaveBeenCalledTimes(4);
    expect(await rules({})).toEqual([]);
  });

  it("hands the host's transportStatus to a pending connect, and names a report the connecting arm does not allow", async () => {
    const message = "Every agent licence on this site is in use. You will be signed in as soon as one is free.";
    const reporting = (update: unknown) => {
      const { adapter } = makeAdapter();
      return { ...adapter, connect: async (connectContext: ConnectContext) => {
        connectContext.transportStatus?.(update as { status: "connecting"; message?: string });
        return adapter.connect(connectContext);
      } } as typeof adapter;
    };
    const run = async (update: unknown) => {
      const heard: unknown[] = [];
      const result = await testAdapter(reporting(update), { ...context, transportStatus: u => { heard.push(u); } }, { collectOnly: true });
      return { rules: result.violations.map(v => v.rule), heard };
    };
    // A report while connect() is pending reaches the host as sent, and is clean.
    expect(await run({ status: "connecting", message })).toEqual({ rules: [], heard: [{ status: "connecting", message }] });
    expect(await run({ status: "connecting" })).toEqual({ rules: [], heard: [{ status: "connecting" }] });
    // Only connecting exists before a connection, and a message is never empty.
    expect((await run({ status: "active" })).rules).toEqual(["connect.transportStatus.status"]);
    expect((await run({ status: "connecting", message: " " })).rules).toEqual(["connect.transportStatus.message"]);
    // A host without the field is fine: the adapter reports only where it is present.
    expect((await testAdapter(reporting({ status: "connecting", message }), context, { collectOnly: true })).violations).toEqual([]);
  });

  it("requires a cancelled sign-in to fail with the signal's reason, and passes one that does", async () => {
    const answering = (onCancelled: "reason" | "connect" | "other") => {
      const { adapter } = makeAdapter();
      return { ...adapter, connect: async (connectContext: ConnectContext) => {
        if (connectContext.signal?.aborted === true && onCancelled === "other") throw new Error("socket closed");
        if (onCancelled === "connect") return adapter.connect({ ...connectContext, signal: undefined } as ConnectContext);
        return adapter.connect(connectContext);
      } } as typeof adapter;
    };
    const rules = async (onCancelled: "reason" | "connect" | "other") =>
      (await testAdapter(answering(onCancelled), context, { collectOnly: true })).violations.map(v => v.rule);
    expect(await rules("reason")).toEqual([]);
    expect(await rules("connect")).toEqual(["connect.signal.aborted"]);
    expect(await rules("other")).toEqual(["connect.signal.reason"]);
  });

  it("names a transportStatus report made after connect() settled, and not the same report made before", async () => {
    const reporting = (late: boolean) => {
      const { adapter } = makeAdapter();
      return { ...adapter, connect: async (connectContext: ConnectContext) => {
        const report = () => connectContext.transportStatus?.({ status: "connecting" });
        if (!late) report();
        const connection = await adapter.connect(connectContext);
        // Late: on the harness's first read, by when connect() has long settled.
        return late ? { ...connection, snapshot: () => { report(); return connection.snapshot(); } } : connection;
      } } as typeof adapter;
    };
    const rules = async (late: boolean) =>
      (await testAdapter(reporting(late), { ...context, transportStatus: () => {} }, { collectOnly: true })).violations.map(v => v.rule);
    expect(await rules(false)).toEqual([]);
    expect(await rules(true)).toEqual(["connect.transportStatus.late"]);
  });

  it("requires the session's store of every connection, and passes it through", async () => {
    // A store the test hands the harness reaches the adapter; one missing or malformed is named before connect.
    let seen: unknown;
    const { adapter } = makeAdapter();
    const observing = { ...adapter, connect: async (connectContext: ConnectContext) => { seen = connectContext.store; return adapter.connect(connectContext); } } as typeof adapter;
    const store = memoryStore();
    expect((await testAdapter(observing, { ...context, store }, { collectOnly: true })).violations).toEqual([]);
    // The adapter's store writes land in the host's, and it reads what the host holds.
    const handed = seen as SessionStore;
    await handed.set("k", "v");
    expect(await store.get("k")).toBe("v");
    await store.set("host", "wrote");
    expect(await handed.get("host")).toBe("wrote");
    await handed.delete("k");
    expect(await store.get("k")).toBeUndefined();
    expect((await testAdapter(makeAdapter().adapter, { ...context, store: undefined } as unknown as ConnectContext, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["store.shape"]);
    expect((await testAdapter(makeAdapter().adapter, { ...context, store: { get: store.get, set: store.set } } as unknown as ConnectContext, { collectOnly: true })).violations.map(v => v.rule)).toEqual(["store.delete"]);
    // The store keeps what it is given, by key, until it is deleted.
    await store.set("legs:call-42", "[]");
    expect(await store.get("legs:call-42")).toBe("[]");
    await store.delete("legs:call-42");
    expect(await store.get("legs:call-42")).toBeUndefined();
  });

  it("gives a voice connection a host with audio and no other, and refuses an adapter that never asked", async () => {
    const chatManifest = { ...conformingManifest, id: "acme-chat", channel: "chat", dialOutcomes: undefined, phones: undefined, idleCapabilities: { contacts: true } } satisfies Manifest<"chat">;
    const chatSnapshot = { ...minimalSnapshot, contacts: [] } satisfies Snapshot<"chat">;
    const run = async (overrides: AdapterOverrides, host: Host) =>
      (await testAdapter(makeAdapter(overrides).adapter, { ...contextFor(overrides.manifest ?? conformingManifest), host } as ConnectContext, { collectOnly: true })).violations.map(violation => violation.rule);
    expect(await run({}, stillHost(speaking, { muteUnavailableOnHold: true }, "stream"))).toEqual([]);
    expect(await run({}, stillHost({ online: true }, { muteUnavailableOnHold: true }, "stream"))).toEqual(["context.host.audio.required"]);
    const chat = { manifest: chatManifest, snapshot: chatSnapshot, connection: { openAudio: undefined, dial: undefined } };
    expect(await run(chat, stillHost({ online: true }))).toEqual([]);
    expect(await run(chat, stillHost(speaking, { muteUnavailableOnHold: true }, "stream"))).toEqual(["context.host.audio.unexpected", "host.mute.unexpected"]);
    // A voice adapter must ask; a chat adapter need not.
    expect(await rules({ ignoresHost: true })).toEqual(["connection.host.consulted", "connection.host.subscribed"]);
    // Each half of the obligation is held on its own.
    expect(await rules({ consultsHost: "report-only" })).toEqual(["connection.host.subscribed"]);
    expect(await rules({ consultsHost: "subscribe-only" })).toEqual(["connection.host.consulted"]);
    expect(await rules({ ...chat, ignoresHost: true })).toEqual([]);
  });

  it("releases the host subscription when connect itself throws", async () => {
    const unsubscribe = vi.fn(() => undefined);
    const host: Host = { guarantees: { muteUnavailableOnHold: true }, mute: "stream", report: () => speaking, subscribe: () => unsubscribe };
    await expect(testAdapter(makeAdapter({ connect: async () => { throw new Error("no transport"); } }).adapter, { ...context, host } as ConnectContext, { collectOnly: true })).rejects.toThrow(/no transport/);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("holds the break's moves to where it stood, from the connect snapshot on", async () => {
    // The conforming snapshot stands at not-requested: a grant may follow, a commit's state may not.
    const at = "2026-08-21T09:05:00Z";
    const moved = (status: string): ProviderEventEnvelope<"voice"> => ({ id: `evt-${status}`, sessionId: "session-1", occurredAt: at, event: { type: "break-state", break: { status, canRequestBreak: true, ...(status === "on-break" ? { type: "break" } : {}) } } }) as ProviderEventEnvelope<"voice">;
    const after = (envelope: ProviderEventEnvelope<"voice">): AdapterOverrides => {
      let deliver: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      return { emit: listener => { deliver = listener; }, connection: { setCapacity: async () => { deliver?.(envelope); return { status: "applied" as const }; } } };
    };
    expect(await rules(after(moved("granted")))).toEqual([]);
    expect(await rules(after(moved("on-break")))).toEqual(["stream.breakState.commitBeforeGrant"]);
    // And backwards, through the harness: granted, in effect, then granted again.
    const both = (...envelopes: ProviderEventEnvelope<"voice">[]): AdapterOverrides => {
      let deliver: ((envelope: ProviderEventEnvelope<"voice">) => void) | undefined;
      return { emit: listener => { deliver = listener; }, connection: { setCapacity: async () => { envelopes.forEach(envelope => deliver?.(envelope)); return { status: "applied" as const }; } } };
    };
    expect(await rules(both(moved("granted"), moved("on-break"), { ...moved("granted"), id: "evt-again" }))).toEqual(["stream.breakState.backwards"]);
  });

  it("holds the snapshot and every event to the session's session", async () => {
    const elsewhere = { ...minimalSnapshot, sessionId: "session-0" } satisfies Snapshot<"voice">;
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot })).not.toContain("snapshot.sessionId.mismatch");
    expect(await rules({ manifest: plainManifest, snapshot: elsewhere })).toContain("snapshot.sessionId.mismatch");
    const stray: ProviderEventEnvelope<"voice"> = { id: "evt-1", sessionId: "session-0", occurredAt: "2026-08-21T09:00:00Z", event: { type: "transport-status", status: "active" } };
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, emit: listener => listener(stray) })).toContain("event.sessionId.mismatch");
  });

  it("passes autoAcceptTasks through as the host stated it, and infers nothing from a caller that states none", async () => {
    const offered = (acceptance?: "consent"): ProviderEventEnvelope<"voice"> => ({
      id: "evt-offer", sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z",
      event: { type: "task-offered", task: { ...conformingSnapshot.tasks[0]!, phase: "pending", audio: undefined, ...(acceptance ? { acceptance } : {}) } },
    });
    const run = async (autoAcceptTasks: boolean, envelope: ProviderEventEnvelope<"voice">) =>
      (await testAdapter(makeAdapter({ snapshot: { ...conformingSnapshot, tasks: [] }, emitOnCapacity: listener => listener(envelope) }).adapter, { ...context, autoAcceptTasks }, { collectOnly: true }))
        .violations.map(violation => violation.rule);
    expect(await run(true, offered("consent"))).toEqual([]);
    expect(await run(true, offered())).toContain("task.acceptance.required");
    // A validator called without the host's word checks neither way: absence is not a value.
    const pending = { ...conformingSnapshot.tasks[0]!, phase: "pending" as const, audio: undefined };
    expect(validateTask(pending, { levels: LEVELS, channel: "voice" }).map(v => v.rule)).not.toContain("task.acceptance.required");
    expect(validateTask({ ...pending, acceptance: "consent" }, { levels: LEVELS, channel: "voice" }).map(v => v.rule)).not.toContain("task.acceptance.unexpected");
    expect(await run(false, offered())).toEqual([]);
    expect(await run(false, offered("consent"))).toContain("task.acceptance.unexpected");
    // A reconnect snapshot carrying a pending task without the word is refused too.
    const carried = { ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, phase: "pending" as const, audio: undefined }] };
    expect(await rules({ snapshot: carried })).toContain("task.acceptance.required");
    expect(await rules({ snapshot: { ...carried, tasks: [{ ...carried.tasks[0]!, acceptance: "consent" as const }] } })).toEqual([]);
  });

  it("waits for a team-updated that arrives after the switch, and names one that never comes", async () => {
    const team = teamEvent("evt-team", { type: "team-updated", team: { members: [] } });
    expect(await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: minimalSnapshot, emitOnLeadFeatures: listener => { setTimeout(() => listener(team), 20); } })).not.toContain("team.required");
    expect(await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: minimalSnapshot, emitOnLeadFeatures: () => undefined }, { timeoutMs: 100 })).toContain("team.required");
  });

  it("asks getUserDetails() about the people a team member's own tasks name, not only the members", async () => {
    const asked: string[][] = [];
    const getUserDetails = async (ids: string[]) => { asked.push([...ids]); return ids.map(id => ({ id, displayName: `User ${id}`, timeZone: "Pacific/Chatham" })); };
    const memberTask = (steps: unknown[]) => {
      const { browsers: _b, capabilities: _c, capabilitySource: _s, ...rest } = conformingSnapshot.tasks[0]!;
      return { ...rest, assignmentId: "alloc-88", history: { steps } };
    };
    const led = (steps: unknown[]) => ({ ...minimalSnapshot, team: { members: [{ id: "A-2", availability: "on-task", tasks: [memberTask(steps)] }] } });
    await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: led([{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-31" }]), connection: { getUserDetails } });
    expect(asked.flat()).toContain("A-31");
    asked.length = 0;
    await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: led([]), connection: { getUserDetails } });
    expect(asked.flat()).not.toContain("A-31");
  });

  it("getUserDetails(), when a UserId arrives on an event, on a task's lead, or on a call taken over", async () => {
    const at = "2026-08-21T09:05:00Z";
    const bare = { ...minimalSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, history: { steps: [] } }] } satisfies Snapshot<"voice">;
    const joined = { ...bare, tasks: [{ ...bare.tasks[0]!, capabilities: { ...bare.tasks[0]!.capabilities, leadAssist: true }, leadAssist: { stage: "joined", leadId: "L-9", since: at } }] } satisfies Snapshot<"voice">;
    const assisting = { ...bare, tasks: [{ ...bare.tasks[0]!, takenOver: { memberId: "A-1", since: at } }] } satisfies Snapshot<"voice">;
    expect(await rules({ manifest: plainManifest, snapshot: bare, connection: { getUserDetails: undefined } })).not.toContain("connection.getUserDetails.required");
    expect(await rules({ manifest: plainManifest, snapshot: joined, connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    expect(await rules({ manifest: plainManifest, snapshot: assisting, connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    const later = teamEvent("evt-team", { type: "team-updated", team: { members: [{ id: "A-2", availability: "ready" }] } });
    expect(await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: bare, connection: { getUserDetails: undefined }, emitOnLeadFeatures: listener => listener(later) })).toContain("connection.getUserDetails.required");
    const member = teamEvent("evt-member", { type: "team-member-updated", member: { id: "A-2", availability: "ready" } });
    expect(await rules({ manifest: plainManifest, capabilities: { lead: EVERY_LEAD_CAPABILITY }, snapshot: bare, connection: { getUserDetails: undefined }, emitOnLeadFeatures: listener => { listener(teamEvent("evt-team", { type: "team-updated", team: { members: [] } })); listener(member); } })).toContain("connection.getUserDetails.required");
  });

  it("setPreference() when the session declares preferences, and policies on a lead's team member list where the provider offers them", async () => {
    const choosing = { preferences: [{ id: "hold" as const, label: "Hold", enabled: true, setBy: "team" as const }] };
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, capabilities: choosing, connection: { setPreference: undefined } })).toContain("connection.setPreference.required");
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, capabilities: {}, connection: { setPreference: undefined } })).not.toContain("connection.setPreference.required");
    const setting = { lead: EVERY_LEAD_CAPABILITY };
    const withPolicies = teamEvent("evt-team", { type: "team-updated", team: { members: [], policies: { hold: { setting: "off", setBy: "team" } } } });
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, capabilities: setting, connection: { executeTeam: undefined } })).toContain("connection.executeTeam.required");
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, capabilities: setting, emitOnLeadFeatures: l => l(withPolicies) })).toEqual([]);
    // Policies appear only where the provider offers them.
    expect(await rules({ manifest: plainManifest, snapshot: minimalSnapshot, capabilities: setting })).toEqual([]);
  });

  it("holds who-decided to the manifest's declared ladder, on the session and on the snapshot", async () => {
    const laddered = { ...conformingManifest, orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "region", label: { en: "Your region" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }] } satisfies Manifest<"voice">;
    const of = (setBy: string) => ({ preferences: [{ id: "hold" as const, label: "Hold", enabled: true, setBy }] });
    expect(await rules({ manifest: laddered, capabilities: of("region") })).toEqual([]);
    // The ladder is the whole ladder: the default the manifest left out is refused.
    expect(await rules({ manifest: laddered, capabilities: of("site") })).toEqual(["preference.setBy.unknown"]);
    const lockedTask = (lockedBy: string) => ({ ...conformingSnapshot, tasks: [{ ...conformingSnapshot.tasks[0]!, capabilities: { ...conformingSnapshot.tasks[0]!.capabilities, recording: { lockedBy } } }] });
    expect(await rules({ manifest: laddered, snapshot: lockedTask("region") })).toEqual([]);
    expect(await rules({ manifest: laddered, snapshot: lockedTask("site") })).toEqual(["task.capability.locked.lockedBy.unknown"]);
  });

  it("recordStep(), of every softphone session: the host mutes its microphone, and the record is the provider's", async () => {
    expect(await rules({ connection: { recordStep: undefined } })).toContain("connection.recordStep.required");
    // A chat provider has no microphone in play; a hardphone's is the phone's own, and the host mutes nothing.
    expect(await rules({ manifest: chatManifest, snapshot: chatSnapshot, connection: { recordStep: undefined, dial: undefined, openAudio: undefined } }))
      .not.toContain("connection.recordStep.required");
    const hardphone = await testAdapter(makeAdapter({ connection: { recordStep: undefined, openAudio: undefined } }).adapter,
      { ...context, phone: "hardphone", host: stillHost({ online: true }) }, { collectOnly: true });
    expect(hardphone.violations.map(v => v.rule)).not.toContain("connection.recordStep.required");
  });

  it("getUserDetails(), when the snapshot publishes a UserId anywhere", async () => {
    // The conforming snapshot names A-1 in a history step; a team member list, a lead's prompt and a lead's ban count too.
    expect(await rules({ connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    const teamMembers = { ...minimalSnapshot, team: { members: [{ id: "A-2", availability: "on-task" }] } } satisfies Snapshot<"voice">;
    expect(await rules({ snapshot: teamMembers, connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    const asked = { ...minimalSnapshot, break: { status: "not-requested", canRequestBreak: true, pendingPrompt: { id: "prompt-1", by: "M-1", since: "2026-08-21T09:04:00Z" } } } satisfies Snapshot<"voice">;
    expect(await rules({ snapshot: asked, connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    const banned = { ...minimalSnapshot, break: { status: "on-break", canRequestBreak: false, type: "ban", ban: { by: "M-1" } } } satisfies Snapshot<"voice">;
    expect(await rules({ snapshot: banned, connection: { getUserDetails: undefined } })).toContain("connection.getUserDetails.required");
    // A ban the platform placed names no person, so there is nobody to look up.
    const byProvider = { ...minimalSnapshot, break: { status: "on-break", canRequestBreak: false, type: "ban", ban: { by: "provider" } } } satisfies Snapshot<"voice">;
    expect(await rules({ snapshot: byProvider, connection: { getUserDetails: undefined } })).not.toContain("connection.getUserDetails.required");
    expect(await rules({ snapshot: minimalSnapshot, connection: { getUserDetails: undefined } })).not.toContain("connection.getUserDetails.required");
    // The names the snapshot published are looked up, and the answer is held to the shape.
    expect(await rules({})).toEqual([]);
    expect(await rules({ connection: { getUserDetails: async () => [] } })).toEqual(["connection.getUserDetails.empty"]);
    expect(await rules({ connection: { getUserDetails: async () => [{ id: "Z-9", displayName: "Nobody asked", timeZone: "Pacific/Chatham" }] } })).toEqual(["getUserDetails.unasked"]);
    expect(await rules({ connection: { getUserDetails: async (ids: string[]) => ids.map(id => ({ id, displayName: "" })) } })).toEqual(["getUserDetails.user.displayName"]);
    // A colleague's zone is optional, and an IANA name when stated.
    expect(await rules({ connection: { getUserDetails: async (ids: string[]) => ids.map(id => ({ id, displayName: "Asha" })) } })).toEqual([]);
    expect(await rules({ connection: { getUserDetails: async (ids: string[]) => ids.map(id => ({ id, displayName: "Asha", timeZone: "+05:30" })) } })).toEqual(["getUserDetails.user.timeZone"]);
    expect(await rules({ connection: { getUserDetails: async () => { throw new Error("directory down"); } } })).toEqual(["connection.getUserDetails.rejected"]);
  });

  it("holds work to being pulled: no offer before capacity is stated, none beyond it, the host's own dial excepted", async () => {
    const idle = { ...conformingSnapshot, tasks: [] };
    const offer = (id: string, over: Record<string, unknown> = {}): ProviderEventEnvelope<"voice"> => ({ id: `offer-${id}`, sessionId: "session-1", occurredAt: "2026-08-21T09:00:00Z",
      event: { type: "task-offered", task: { ...voiceTask, assignmentId: `${id}-a`, phase: "pending", acceptance: "consent", ...over } } });
    expect(await rules({ snapshot: idle, emitOnCapacity: listener => listener(offer("call-77")) })).toEqual([]);
    // An offer emitted at subscribe lands during the connect read too.
    expect(await rules({ snapshot: idle, emit: listener => listener(offer("call-77")) })).toEqual(["stream.taskOffered.beforeCapacity", "snapshot.accounts.task"]);
    expect(await rules({ snapshot: idle, emitOnCapacity: listener => { listener(offer("call-77")); listener(offer("call-78")); } })).toEqual(["stream.taskOffered.overCapacity"]);
    // A second task over a capacity of one is refused, unless it is the host's own dial.
    expect(await rules({ emitOnCapacity: listener => listener(offer("call-78")) })).toEqual(["stream.taskOffered.overCapacity"]);
    const dialled = { acceptance: "automatic", direction: "outbound", party: { number: "+919876543210" }, onCall: [{ role: "party", dialId: "dial-1a0", stage: "ringing", since: "2026-08-21T09:00:00Z" }] };
    expect(await rules({ emitOnCapacity: listener => listener(offer("call-78", dialled)) })).toEqual([]);
  });

  it("nothing optional of an adapter that declares nothing optional", async () => {
    const bare = { ...conformingManifest, id: "acme-chat", channel: "chat", dialOutcomes: undefined, phones: undefined, idleCapabilities: undefined } satisfies Manifest<"chat">;
    const found = await rules({
      manifest: bare,
      capabilities: {},
      snapshot: minimalSnapshot,
      connection: {
        getUserDetails: undefined, dial: undefined, requestBreak: undefined, commitBreak: undefined,
        cancelBreak: undefined, endBreak: undefined, answerPrompt: undefined, executeTeam: undefined, openAudio: undefined,
      },
    });
    expect(found).toEqual([]);
  });
});


describe("assertHistoryAgreesAcrossTasks", () => {
  const first = { step: "queued" as const, at: "2026-08-21T09:00:00Z", seconds: 41 };
  const answered = { step: "answered" as const, at: "2026-08-21T09:00:41Z", by: "a-17" };
  const handed = { step: "transferred" as const, at: "2026-08-21T09:05:53Z", by: "a-17" };
  const withSteps = (assignmentId: string, steps: unknown[]) => ({ ...voiceTask, assignmentId, history: { steps } }) as unknown as Task;
  it("accepts a later task that restates every earlier step, closing a leg the earlier one had open", () => {
    expect(() => assertHistoryAgreesAcrossTasks(withSteps("a-1", [first, answered]), withSteps("a-2", [first, { ...answered, seconds: 312 }, handed]))).not.toThrow();
  });
  it("names a step restated differently, a duration changed, a step dropped, and a task with no history", () => {
    expect(() => assertHistoryAgreesAcrossTasks(withSteps("a-1", [first, answered]), withSteps("a-2", [first, { ...answered, by: "a-99" }]))).toThrow(/steps\[1\]\.by/);
    expect(() => assertHistoryAgreesAcrossTasks(withSteps("a-1", [first]), withSteps("a-2", [{ ...first, seconds: 40 }]))).toThrow(/does not change/);
    expect(() => assertHistoryAgreesAcrossTasks(withSteps("a-1", [first, answered]), withSteps("a-2", [first]))).toThrow(/carries every earlier step/);
    expect(() => assertHistoryAgreesAcrossTasks({ ...voiceTask, assignmentId: "a-1", history: undefined } as unknown as Task, withSteps("a-2", [first]))).toThrow(/no history/);
  });
});

describe("testAdapter signs out under a ban and in again", () => {
  const bannedBy = (ban: Record<string, unknown> | undefined) =>
    ({ ...minimalSnapshot, ...(ban === undefined ? {} : { break: { status: "on-break", canRequestBreak: false, type: "ban", ban } }) }) as Snapshot<"voice">;
  const run = async (before: Snapshot<"voice">, after: Snapshot<"voice"> | undefined, overrides: AdapterOverrides = {}) =>
    testAdapter(makeAdapter({ manifest: plainManifest, snapshot: before, ...overrides }).adapter, contextFor(plainManifest),
      { collectOnly: true, ...(after === undefined ? {} : { signInAgain: () => makeAdapter({ manifest: plainManifest, snapshot: after, ...overrides }).adapter }) });
  const rulesOf = async (...args: Parameters<typeof run>) => (await run(...args)).violations.map(v => v.rule);
  const ban = { by: "M-1", reason: "Compliance review", endsInSeconds: 600 };

  it("carries a ban into the next session, its time having run on and never grown", async () => {
    const result = await run(bannedBy(ban), bannedBy(ban));
    expect(result.violations).toEqual([]);
    expect(result.rulesTested.has("test.signIn.ban")).toBe(true);
    expect(result.notTested).not.toContain("ban.signIn");
    expect(await rulesOf(bannedBy(ban), bannedBy(undefined))).toEqual(["test.signIn.ban"]);
    expect(await rulesOf(bannedBy(ban), bannedBy({ ...ban, by: "provider" }))).toEqual(["test.signIn.ban"]);
    expect(await rulesOf(bannedBy(ban), bannedBy({ ...ban, endsInSeconds: 700 }))).toEqual(["test.signIn.ban"]);
    expect(await rulesOf(bannedBy(ban), bannedBy({ by: "M-1" }))).toEqual(["test.signIn.ban"]);
    expect(await rulesOf(bannedBy({ by: "provider" }), bannedBy({ by: "provider" }))).toEqual([]);
    // A ban that could have run out while the agent was away may rightly be gone.
    expect(await rulesOf(bannedBy({ ...ban, endsInSeconds: 1 }), bannedBy(undefined))).toEqual([]);
  });

  it("lists the step as not tested without a ban or a way to sign in again", async () => {
    expect((await run(bannedBy(ban), undefined)).notTested).toContain("ban.signIn");
    const none = await run(bannedBy(undefined), bannedBy(undefined));
    expect(none.notTested).toContain("ban.signIn");
    expect(none.rulesTested.has("test.signIn.ban")).toBe(false);
  });

  it("names a sign-in that does not come back as the same agent", async () => {
    const result = await testAdapter(makeAdapter({ manifest: plainManifest, snapshot: bannedBy(ban) }).adapter, contextFor(plainManifest),
      { collectOnly: true, signInAgain: () => makeAdapter({ manifest: plainManifest, snapshot: bannedBy(ban), authenticated: false }).adapter });
    expect(result.violations.map(v => v.rule)).toEqual(["test.signIn.session"]);
  });
});
