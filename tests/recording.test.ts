import { assertTaskCapabilityWithdrawal } from "../src/testing.js";
import { describe, expect, it } from "vitest";
import { type Task, type Recording, type RecordingAction, type RecordingCommand, type VoiceTaskCommand } from "../src/index.js";
import { validateRecordingOutcome, validateRecordingCommandState, validateRecordings, validateRecordingPolicy, validateRecordingRequest, validateTask, validateTaskCommand, type TaskValidationContext } from "../src/validation.js";

const LEVELS = ["org", "site", "team", "person"];

type Status = Recording["status"];
const recording = (status: Status = "recording", follows: "party" | "agent" = "party", id = "capture-1"): Recording =>
  (status === "paused" ? { id, follows, status, reason: "requested" }
    : status === "unknown" ? { id, follows, status, reason: "recorder-unreachable" }
    : { id, follows, status }) as Recording;
const actions = { start: true, pause: true, resume: true, stop: true, cancel: true } as const;
const task = (recordings: Recording[] = [recording()]): Task<"voice"> => ({
  assignmentId: "assignment-1", channel: "voice", direction: "inbound", title: "Call", taskType: "call",
  phase: "in-progress", audio: "started", capabilitySource: "queue", completionMode: "agent-command", browsers: [],
  capabilities: { recording: actions },
  recordings, history: { steps: [{ step: "answered", at: "2026-08-21T09:00:00Z", by: "A-12" }] },
});
const command = (action: RecordingAction): RecordingCommand => ({
  type: "recording", action,
  ...(action === "start" ? { follows: "party" } : { recordingId: "capture-1" }),
}) as RecordingCommand;
/** A request against a task whose only recording, on the party's side, stands in `status` -- or none at all. */
function check(action: RecordingAction, status: Status | "none", changes: Record<string, unknown> = {}, context: Record<string, unknown> = {}, current?: Task<"voice">) {
  const list = status === "none" ? [] : [recording(status)];
  return validateRecordingRequest({ assignmentId: "assignment-1", command: { ...command(action), ...changes } }, current ?? task(list),
    { taskContext: { levels: LEVELS, ...(context.taskContext as Partial<Omit<TaskValidationContext, "channel">> | undefined) } });
}
const rules = (v: { rule: string }[]) => v.map(i => i.rule);

describe("recordings as published", () => {
  it("takes a list, each with its side, status, and a reason where paused or unknown", () => {
    expect(validateRecordings([])).toEqual([]);
    expect(validateRecordings([recording("recording", "party"), recording("starting", "agent", "capture-2")])).toEqual([]);
    expect(validateRecordings([recording("paused"), recording("not-recording", "party", "capture-0")])).toEqual([]);
    expect(validateRecordings([recording("unknown")])).toEqual([]);
    expect(rules(validateRecordings([{ id: "c", follows: "party", status: "paused" }]))).toEqual(["recording.reason"]);
    expect(rules(validateRecordings([{ id: "c", follows: "party", status: "unknown", reason: "requested" }]))).toEqual(["recording.reason"]);
    expect(rules(validateRecordings([{ id: "c", follows: "party", status: "recording", reason: "requested" }]))).toEqual(["recording.reason.unexpected"]);
    expect(rules(validateRecordings([{ id: "c", follows: "caller", status: "recording" }]))).toEqual(["recording.follows"]);
    expect(rules(validateRecordings([{ id: "c", follows: "party", status: "active" }]))).toEqual(["recording.status"]);
    expect(rules(validateRecordings([{ id: "", follows: "party", status: "recording" }]))).toEqual(["recording.id"]);
    expect(rules(validateRecordings([{ id: "c", follows: "party", status: "recording", validUntil: "2026-09-09T10:00:30.000Z" }]))).toEqual(["recording.field"]);
    expect(rules(validateRecordings({ status: "unknown" }))).toEqual(["recording.list.shape"]);
  });
  it("allows one recording capturing on each side, and finished ones beside it", () => {
    expect(rules(validateRecordings([recording("recording"), recording("paused", "party", "capture-2")]))).toEqual(["recording.follows.live"]);
    // An unknown one may still be capturing.
    expect(rules(validateRecordings([recording("unknown"), recording("starting", "party", "capture-2")]))).toEqual(["recording.follows.live"]);
    expect(validateRecordings([recording("not-recording"), recording("recording", "party", "capture-2")])).toEqual([]);
    expect(rules(validateRecordings([recording("recording"), recording("not-recording")]))).toEqual(["recording.id.unique"]);
  });
  it("sits on a voice task as recordings, and on no other channel", () => {
    expect(validateTask(task(), { levels: LEVELS, channel: "voice" })).toEqual([]);
    expect(rules(validateTask({ ...task(), channel: "chat" }, { levels: LEVELS, channel: "chat" }))).toContain("recording.task.channel");
  });
});

describe("recording controls", () => {
  it("checks the complete action/state matrix", () => {
    const allowed: Record<RecordingAction, (Status | "none")[]> = {
      start: ["none", "not-recording"], pause: ["recording"], resume: ["paused"], stop: ["recording", "paused"], cancel: ["recording", "paused"],
    };
    for (const action of Object.keys(allowed) as RecordingAction[]) {
      for (const status of ["none", "starting", "recording", "paused", "not-recording", "unknown"] as const) {
        expect(check(action, status).length === 0, `${action}/${status}`).toBe(allowed[action].includes(status));
      }
    }
  });
  it("starts on the side named, and only where that side has nothing capturing", () => {
    expect(check("start", "recording", { follows: "agent" })).toEqual([]);
    expect(rules(check("start", "recording", { follows: "party" }))).toContain("recording.command.state");
    expect(rules(check("start", "none", { follows: undefined }))).toContain("recording.command.follows");
  });
  it("names the recording by its id, and refuses one the task does not carry", () => {
    expect(rules(check("stop", "recording", { recordingId: "replacement" }))).toContain("recording.command.recordingId");
    expect(rules(check("stop", "recording", { recordingId: undefined }))).toContain("recording.command.identity");
  });
  it("allows a task already recording without controls, even on arrival", () => {
    const current = { ...task(), phase: "pending", audio: undefined, capabilities: {} };
    expect(validateTask(current, { levels: LEVELS, channel: "voice" })).toEqual([]);
    expect(rules(check("stop", "recording", {}, {}, current as Task<"voice">))).toContain("recording.command.permission");
  });
  it("holds a start or resume sent through validateTaskCommand to live audio, as dispatch does", () => {
    const silent = { ...task([]), audio: undefined } as Task<"voice">;
    expect(rules(validateTaskCommand(command("start"), silent, "command", { levels: LEVELS }))).toContain("recording.request.phase");
    expect(validateTaskCommand(command("start"), task([]), "command", { levels: LEVELS })).toEqual([]);
    const paused = [recording("paused")];
    expect(rules(validateTaskCommand(command("resume"), { ...task(paused), audio: undefined } as Task<"voice">, "command", { levels: LEVELS }))).toContain("recording.request.phase");
    expect(validateTaskCommand(command("resume"), task(paused), "command", { levels: LEVELS })).toEqual([]);
  });
  it("has one recorder, the provider's: a command names no source", () => {
    expect(validateTaskCommand(command("pause"), task(), "command", { levels: LEVELS })).toEqual([]);
    expect(rules(validateTaskCommand({ ...command("pause"), source: "host" }, task(), "command", { levels: LEVELS }))).toContain("recording.field");
    expect(validateTaskCommand({ type: "recording", action: "start" })).not.toEqual([]);
    expect(check("pause", "recording", {}, {}, task([]))).not.toEqual([]);
  });
  it("refuses changed task permissions", () => {
    const locked = { ...task(), capabilities: { recording: { lockedBy: "team" } } } as Task<"voice">;
    expect(check("stop", "recording", {}, {}, locked)).not.toEqual([]);
    const restricted = { ...task(), capabilities: { recording: { stop: true } } } as Task<"voice">;
    expect(check("pause", "recording", {}, {}, restricted)).not.toEqual([]);
    expect(check("stop", "recording", {}, {}, restricted)).toEqual([]);
    expect(rules(check("stop", "recording", {}, {}, { ...task(), assignmentId: "next" }))).toContain("recording.request.scope");
  });
  it("offers cancel as a permission flag", () => {
    expect(check("cancel", "recording")).toEqual([]);
    expect(validateRecordingPolicy({ cancel: true })).toEqual([]);
    expect(rules(validateRecordingPolicy({ cancel: false }))).toEqual(["recording.policy.action"]);
    expect(rules(validateRecordingPolicy({}))).toEqual(["recording.policy.empty"]);
    // The policy is the actions themselves: no recorder named, and no storage.
    expect(rules(validateRecordingPolicy({ provider: { start: true } }))).toContain("recording.field");
    expect(rules(validateRecordingPolicy({ start: true, storageId: "recordings" }))).toEqual(["recording.field"]);
  });
  it("permits terminal actions during wrap-up but cannot resume or start ended audio", () => {
    const wrapping = { ...task(), phase: "completing", audio: "ended" } as Task<"voice">;
    expect(check("stop", "recording", {}, {}, wrapping)).toEqual([]);
    expect(check("cancel", "recording", {}, {}, wrapping)).toEqual([]);
    expect(check("resume", "paused", {}, {}, { ...wrapping, recordings: [recording("paused")] } as Task<"voice">)).not.toEqual([]);
    expect(check("start", "none", {}, {}, { ...task([]), audio: "ended" })).not.toEqual([]);
  });
});

describe("malformed recording inputs", () => {
  it("reports them without throwing", () => {
    for (const bad of [null, false, [], "x", 1, {}, { toString: null }]) {
      expect(() => validateRecordingRequest(bad, task(), { taskContext: { levels: LEVELS } })).not.toThrow();
      expect(() => validateRecordingPolicy(bad)).not.toThrow();
      expect(() => validateRecordings(bad)).not.toThrow();
    }
  });
});

// @ts-expect-error A recording command names no recorder: there is only the provider's.
const wrongExecutor: VoiceTaskCommand = { ...command("stop"), source: "host" };
// @ts-expect-error Stop names the recording it acts on.
const missingIdentity: RecordingCommand = { type: "recording", action: "stop" };
// @ts-expect-error A start names the side to record.
const sidelessStart: RecordingCommand = { type: "recording", action: "start" };
// @ts-expect-error A paused recording says why.
const silentPause: Recording = { id: "r", follows: "party", status: "paused" };
void [wrongExecutor, missingIdentity, sidelessStart, silentPause];

describe("recording outcomes", () => {
  const applied = { status: "applied" };
  const failed = { status: "failed", failure: { code: "recorder.refused", message: "Refused", retryable: false } };
  it("requires the confirmed transition on the same recording, and a new recording for a start", () => {
    for (const [action, before, after] of [["pause", "recording", "paused"], ["resume", "paused", "recording"], ["stop", "paused", "not-recording"], ["cancel", "recording", "not-recording"]] as const) {
      expect(validateRecordingOutcome(command(action), [recording(before)], [recording(after)], applied), action).toEqual([]);
    }
    expect(validateRecordingOutcome(command("start"), [], [recording("recording", "party", "capture-9")], applied)).toEqual([]);
    expect(validateRecordingOutcome(command("start"), [recording("not-recording")], [recording("not-recording"), recording("recording", "party", "capture-9")], applied)).toEqual([]);
    expect(validateRecordingOutcome(command("start"), [], [recording("starting", "party", "capture-9")], applied)).not.toEqual([]);
    expect(validateRecordingOutcome(command("pause"), [recording()], [recording("paused", "party", "other")], applied)).not.toEqual([]);
    expect(validateRecordingOutcome(command("pause"), [recording()], [recording()], applied)).not.toEqual([]);
    expect(validateRecordingOutcome(command("stop"), [recording()], [recording("not-recording")], { status: "dialling", dialId: "d" })).not.toEqual([]);
  });
  it("does not misrepresent partial effects or timeouts as confirmed failure", () => {
    expect(validateRecordingOutcome(command("stop"), [recording()], [recording()], failed)).toEqual([]);
    expect(validateRecordingOutcome(command("stop"), [recording()], [recording("not-recording")], failed)).not.toEqual([]);
    expect(validateRecordingOutcome(command("start"), [], [recording("recording", "party", "capture-9")], failed)).not.toEqual([]);
    expect(validateRecordingOutcome(command("stop"), [recording()], [recording("not-recording")], undefined)).toEqual([]);
    expect(validateRecordingOutcome(command("stop"), [recording()], [recording("unknown")], undefined)).toEqual([]);
  });
});

describe("recording validation context and direct permission checks", () => {
  it("never treats explicit false or malformed standalone inputs as permission", () => {
    expect(validateRecordingCommandState(command("pause"), { pause: false }, [recording()])).not.toEqual([]);
    expect(validateRecordingCommandState(null, actions, [recording()])).not.toEqual([]);
    expect(validateRecordingCommandState({ ...command("pause"), action: "rewind" }, { rewind: true }, [recording()])).not.toEqual([]);
  });

  it("honours the provider's organisation levels at dispatch and static command validation", () => {
    const current = task();
    current.capabilities.hold = { lockedBy: "region" };
    const taskContext = { levels: ["region", "person"] };
    expect(validateTask(current, { ...taskContext, channel: "voice" })).toEqual([]);
    expect(validateTaskCommand(command("pause"), current, "command", taskContext)).toEqual([]);
    expect(check("pause", "recording", {}, { taskContext }, current)).toEqual([]);
    const teamOnly = { levels: ["team", "person"] };
    expect(validateTaskCommand(command("pause"), current, "command", teamOnly)).not.toEqual([]);
    expect(check("pause", "recording", {}, { taskContext: teamOnly }, current)).not.toEqual([]);
  });

  it("carries known task restrictions through to recording dispatch", () => {
    const current = task();
    current.capabilities.addToCall = { destinations: "contacts-only" };
    expect(check("pause", "recording", {}, { taskContext: { dialOutcomesDeclared: false } }, current)).not.toEqual([]);
    expect(check("pause", "recording", {}, { taskContext: { dialOutcomesDeclared: true } }, current)).toEqual([]);
  });
});

it("keeps recording capability withdrawal conformance scoped to the provider's levels", () => {
  const first = task();
  first.capabilities.decline = { lockedBy: "region" };
  const last = { ...first, capabilities: { decline: { lockedBy: "region" } } };
  const manifest = {
    id: "voice", displayName: "Voice", channel: "voice" as const,
    supportedProtocolVersions: [1], authenticationMethods: ["credentials" as const], settleMs: 150,
    orgLevels: [{ id: "region", label: { en: "Region" } }, { id: "person", label: { en: "Person" } }],
  };
  expect(() => assertTaskCapabilityWithdrawal([first, last], manifest, command("pause"))).not.toThrow();
});


