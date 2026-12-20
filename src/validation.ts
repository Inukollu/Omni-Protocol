// Runtime validation for the protocol. Adapter output is untrusted, so every validator takes
// `unknown` and returns every violation it finds rather than throwing on the first.

import {
  CALL_DIRECTIONS,
  type ChatPresence,
  type MessageSender,
  RECORDING_ACTIONS,
  LEAD_COMMAND_CAPABILITY,
  SHIFT_EVENT_KINDS,
  SHIFT_FIGURES,
  type RecordingAction,
  type RecordingStatus,
  RECORDING_SIDES,
  RECORDING_STATUSES,
  RECORDING_PAUSED_REASONS,
  RECORDING_UNKNOWN_REASONS,
  ALLOWED_BROWSER_URL_SCHEMES,
  BREAK_KINDS,
  BREAK_TYPES,
  BROWSER_ISOLATION_SCHEMES,
  HISTORY_STEPS_THAT_DIAL,
  HISTORY_STEPS_WITH_OUTCOME,
  IDLE_CAPABILITIES,
  OMNI_FAILURE_CODES,
  OMNI_SUPPORTED_PROTOCOL_VERSIONS,
  TASK_COMMAND_NAMES,
  negotiateProtocolVersion,
  type AcceptanceMode,
  type AuthenticationMethod,
  type AuthenticationChallenge,
  type AuthenticationState,
  type BreakStatus,
  type BrowserAccess,
  type HostAudioUnavailableReason,
  type UrlVisibility,
  type TeamPolicySetting,
  type TaskAudioState,
  type TransportRecovery,
  type HostGuarantees,
  type HostMute,
  type MutedBy,
  type CredentialField,
  type HostOutputUnavailableReason,
  type Channel,
  type CompletionMode,
  type TransportStatus,
  type CustomCapability,
  type DialDestinations,
  type DialOutcome,
  type CapabilitySource,
  type OnCallRole,
  type OnCallStage,
  type PreviewDeadline,
  type Phone,
  type PhoneStatus,
  type PhoneChannelState,
  type ListeningMode,
  type OutcomeRules,
  type HistoryStep,
  type IdleCapabilities,
  type IdleCapability,
  type PersonalBrowserCapability,
  type ProtocolViolation,
  type ProviderEvent,
  type UserCapabilities,
  type TaskCapabilities,
  type TaskLeadAssist,
  type TaskOutcome,
  type TaskPhase,
  type TeamMemberAvailability,
  type UserId,
} from "./index.js";

export type { ProtocolViolation } from "./index.js";

export class ProtocolConformanceError extends Error {
  readonly violations: readonly ProtocolViolation[];

  constructor(violations: readonly ProtocolViolation[], summary = "Adapter violates the Omni protocol") {
    const detail = violations.map(violation => `  ${violation.rule} at ${violation.path}: ${violation.message}`).join("\n");
    super(`${summary} (${violations.length} violation${violations.length === 1 ? "" : "s"}):\n${detail}`);
    this.name = "ProtocolConformanceError";
    this.violations = violations;
  }
}

/** Throws `ProtocolConformanceError` when any violation is present. */
export function assertNoViolations(violations: readonly ProtocolViolation[], summary?: string): void {
  if (violations.length > 0) throw new ProtocolConformanceError(violations, summary);
}

// ---------------------------------------------------------------------------
// The contract's closed sets, as runtime lists pinned to their types.
// ---------------------------------------------------------------------------

/** Every member of a contract union, as a list. `Record<U, true>` makes a missing or extra member a compile error. */
const membersOf = <U extends string>(members: Record<U, true>): readonly U[] =>
  Object.keys(members) as U[];

const CHANNELS = membersOf<Channel>({ voice: true, chat: true, email: true });
const TRANSPORT_RECOVERIES = membersOf<TransportRecovery>({ reconnect: true, reauthenticate: true, displaced: true });
const TASK_PHASES = membersOf<TaskPhase>({
  pending: true, confirmed: true, preview: true, "in-progress": true, paused: true, completing: true,
});
const COMPLETION_MODES = membersOf<CompletionMode>({ "agent-command": true, "provider-automatic": true });
const CAPABILITY_SOURCES = membersOf<CapabilitySource>({ queue: true, dialer: true, nobody: true, "not-yet-read": true });
const ACCEPTANCE_MODES = membersOf<AcceptanceMode>({
  "no-preference": true, "consent": true, "automatic": true, "device": true,
});
const TRANSPORT_STATUSES = membersOf<TransportStatus>({ connecting: true, active: true, error: true });
const AUTHENTICATION_METHODS = membersOf<AuthenticationMethod>({ "browser-sso": true, credentials: true });
const AUTHENTICATION_BROWSERS = membersOf<Extract<AuthenticationChallenge, { method: "browser-sso" }>["browser"]>({ system: true, omni: true });
const AUTHENTICATION_STATUSES = membersOf<AuthenticationState["status"]>({
  "signed-out": true, authenticating: true, authenticated: true, refreshing: true, expired: true, terminated: true,
});
const BREAK_APPROVALS = membersOf<BreakStatus>({
  "not-requested": true, "awaiting-approval": true, granted: true, "starting-after-task": true, "on-break": true,
});
const TEAM_AVAILABILITIES = membersOf<TeamMemberAvailability>({
  ready: true, "on-task": true, "on-break": true, elsewhere: true, banned: true, "tools-not-ready": true, "signed-out": true,
});
const HISTORY_STEPS = membersOf<HistoryStep>({
  arrived: true, "self-service": true, queued: true, offered: true, answered: true, held: true, muted: true, transferred: true, added: true, unanswered: true,
  "connected-back": true, "callback-requested": true,
});
const CUSTOM_UI_CONTROLS = membersOf<CustomCapability["ui"]["control"]>({ button: true, toggle: true, "menu-item": true });
const CUSTOM_UI_PLACEMENTS = membersOf<CustomCapability["ui"]["placement"]>({ primary: true, secondary: true, overflow: true });
const NOTES_RULES = membersOf<NonNullable<OutcomeRules["notes"]>>({ required: true, optional: true, none: true });
const ACCESS_MODES = membersOf<BrowserAccess["mode"]>({ "allow-all": true, "block-all": true });
const ACCESS_APPLIES_TO = membersOf<NonNullable<PersonalBrowserCapability["accessAppliesTo"]>>({
  "initial-url": true, "all-navigation": true,
});
const DIAL_DESTINATION_POLICIES = membersOf<DialDestinations>({ "contacts-only": true, "any-number": true });
const DIAL_OUTCOMES = membersOf<DialOutcome>({ answered: true, busy: true, "no-answer": true, unreachable: true, rejected: true, cancelled: true, unexplained: true });
/** The outcomes that name a cause. `unexplained` is declarable only beside one of these. */
const EXPLAINED_FAILURES: readonly DialOutcome[] = ["busy", "no-answer", "unreachable", "rejected", "cancelled"];
const ON_CALL_ROLES = membersOf<OnCallRole>({ party: true, agent: true, added: true });
const ON_CALL_STAGES = membersOf<OnCallStage>({ ringing: true, joined: true });
/** The task capabilities under which a command dials, and so need the manifest to say how a dial ends. */
const DIALLING_CAPABILITIES = ["connectBack", "addToCall", "newCall"] as const;
const SNAPSHOT_REASONS = membersOf<Extract<ProviderEvent, { type: "snapshot" }>["reason"]>({
  reconnected: true, "provider-requested": true,
});
const SESSION_CAPABILITIES = membersOf<keyof UserCapabilities>({ breaks: true, lead: true, preferences: true, nextCall: true });
const LEAD_CAPABILITY_NAMES: readonly string[] = Object.values(LEAD_COMMAND_CAPABILITY);
const MEMBER_BREAKS = membersOf<Extract<BreakStatus, "awaiting-approval" | "granted" | "starting-after-task">>({
  "awaiting-approval": true, granted: true, "starting-after-task": true,
});
const OFFERABLE_PHASES = membersOf<Extract<TaskPhase, "pending">>({
  pending: true,
});
const PREVIEW_DEADLINES = membersOf<PreviewDeadline>({ "provider-dials": true, "host-dials": true, waits: true });
const PHONES = membersOf<Phone>({ softphone: true, hardphone: true });
const PHONE_STATUSES = membersOf<PhoneStatus>({ ready: true, unregistered: true, "do-not-disturb": true, "off-hook": true });
const PHONE_CHANNEL_STATES = membersOf<PhoneChannelState>({ ringing: true, active: true, held: true });
const LISTENING_MODES = membersOf<ListeningMode>({ listen: true, coach: true, "join-call": true });
const COMPLETED_BY = membersOf<Extract<TaskOutcome, { type: "completed" }>["by"]>({ agent: true, provider: true });
const CANCELLED_BY = membersOf<Extract<TaskOutcome, { type: "cancelled" }>["by"]>({ agent: true, provider: true, party: true });
const EXPIRABLE_PHASES = membersOf<Extract<TaskOutcome, { type: "expired" }>["phase"]>({
  pending: true, confirmed: true,
});

const ISOLATION_SCHEME_VALUES: readonly string[] = Object.values(BROWSER_ISOLATION_SCHEMES);

/** The capabilities each channel arm of `TaskCapabilities` declares, keyed off the type itself. */
const TASK_CAPABILITIES: Readonly<Record<Channel, readonly string[]>> = {
  voice: membersOf<keyof TaskCapabilities<"voice">>({
    browsers: true, outcomes: true, custom: true, decline: true, hold: true,
    endCall: true, terminateCall: true, connectBack: true, schedule: true, leadAssist: true, addToCall: true, removeFromCall: true, newCall: true, recording: true,
  }),
  chat: membersOf<keyof TaskCapabilities<"chat">>({
    browsers: true, outcomes: true, custom: true, decline: true, hold: true, schedule: true,
    endChat: true, typing: true, internalNotes: true, attachments: true, transfer: true, invite: true, savedReplies: true,
  }),
  email: membersOf<keyof TaskCapabilities<"email">>({
    browsers: true, outcomes: true, custom: true, decline: true, schedule: true,
    replyAll: true, forward: true, internalNotes: true, attachments: true, transfer: true, savedReplies: true,
  }),
};

// The published list and the type's keys must be the same set.
true satisfies [keyof IdleCapabilities<"voice">] extends [IdleCapability]
  ? ([IdleCapability] extends [keyof IdleCapabilities<"voice">] ? true : false)
  : false;

const VOICE_ONLY_IDLE: readonly string[] = ["dial", "scheduleCall", "cancelScheduledCall", "rescheduleCall", "callHistory"];

/** Idle capabilities each channel may declare. Only voice may dial. */
const IDLE_CAPABILITIES_BY_CHANNEL: Readonly<Record<Channel, readonly string[]>> = {
  voice: IDLE_CAPABILITIES,
  chat: IDLE_CAPABILITIES.filter(name => !VOICE_ONLY_IDLE.includes(name)),
  email: IDLE_CAPABILITIES.filter(name => !VOICE_ONLY_IDLE.includes(name)),
};

const isChannel = (value: string): value is Channel => (CHANNELS as readonly string[]).includes(value);

// ---------------------------------------------------------------------------
// Semantic types. Each is a primitive on the wire with its own validation rule.
// ---------------------------------------------------------------------------

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFilled = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

/** Error text must not invoke conversion methods supplied by an untrusted object or array. */
function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "object") return Array.isArray(value) ? "an array" : "an object";
  if (typeof value === "function") return "a function";
  return String(value);
}

/** An RFC-3339 timestamp carrying a zone; a zoneless string is invalid. */
const isIsoTimestamp = (value: unknown): boolean => {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Date.parse normalizes February 30 and 24:00, so day and hour ranges are checked (RFC 3339 5.6-5.7).
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return daysInMonth !== undefined && day >= 1 && day <= daysInMonth
    && Number(match[4]) < 24 && !Number.isNaN(Date.parse(value));
};

/** A non-negative integer count of seconds. */
const isDurationSeconds = (value: unknown): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Opaque, non-empty, provider-issued. Never parsed and never compared across providers. */
const isUserId = isFilled;
const isAssignmentId = isFilled;

const ruleListeners = new Set<(rule: string) => void>();

/** Hears every rule a validator evaluates, pass or fail, until the returned function is called. */
export function observeRules(listener: (rule: string) => void): () => void {
  ruleListeners.add(listener);
  return () => { ruleListeners.delete(listener); };
}

/** Says a rule was evaluated, for code that decides outside a collector: the stream, the test. */
export function ruleTested(...rules: readonly string[]): void {
  for (const rule of rules) for (const listener of ruleListeners) listener(rule);
}

class Collector {
  readonly violations: ProtocolViolation[] = [];

  add(rule: string, path: string, message: string): void {
    ruleTested(rule);
    this.violations.push({ rule, path, message });
  }

  require(condition: unknown, rule: string, path: string, message: string): boolean {
    ruleTested(rule);
    if (!condition) this.violations.push({ rule, path, message });
    return Boolean(condition);
  }

  filled(value: unknown, rule: string, path: string, message: string): boolean {
    return this.require(isFilled(value), rule, path, message);
  }

  timestamp(value: unknown, rule: string, path: string): boolean {
    return this.require(isIsoTimestamp(value), rule, path,
      "must be an RFC-3339 timestamp carrying a zone, such as 2026-08-21T09:00:00Z");
  }

  oneOf(value: unknown, allowed: readonly string[], rule: string, path: string): boolean {
    return this.require(typeof value === "string" && allowed.includes(value), rule, path,
      `must be one of ${allowed.join(", ")}; received ${describeValue(value)}`);
  }
}

// ---------------------------------------------------------------------------
// Shared shapes.
// ---------------------------------------------------------------------------

function validateAttributes(value: unknown, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    into.add("attributes.shape", path, "attributes must be an array when present");
    return;
  }
  value.forEach((attribute: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(attribute)) {
      into.add("attribute.shape", at, "each attribute must be an object");
      return;
    }
    into.filled(attribute.key, "attribute.key", `${at}.key`, "an attribute needs a non-empty key");
    into.require(typeof attribute.value === "string", "attribute.value", `${at}.value`, "an attribute value must be a string");
  });
}

/** Every field is optional, so this checks what is present rather than what is missing. */
export function validateContact(contact: unknown, levels: readonly string[], path = "contact"): ProtocolViolation[] {
  const into = new Collector();
  validateContactInto(contact, path, into, levels);
  return into.violations;
}

function validateContactInto(contact: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!isPlainObject(contact)) {
    into.add("contact.shape", path, "a contact must be an object");
    return;
  }
  for (const field of ["name", "number", "email"] as const) {
    if (contact[field] === undefined) continue;
    if ((field === "number" || field === "email") && isLocked(contact[field])) {
      const locked = contact[field] as Record<string, unknown>;
      validateLockedInto(locked, `contact.${field}.locked`, `${path}.${field}`, levels, into);
      if (locked.lastDigits !== undefined) {
        into.require(field === "number" && typeof locked.lastDigits === "string" && /^\p{Nd}{1,4}$/u.test(locked.lastDigits),
          `contact.${field}.locked.lastDigits`, `${path}.${field}.lastDigits`,
          "lastDigits shows the end of a locked number: one to four digits and nothing else, never on an email");
      }
      continue;
    }
    into.filled(contact[field], `contact.${field}`, `${path}.${field}`, `${field} must not be empty when present`);
  }
  if (contact.numberMask !== undefined) {
    into.require(typeof contact.number === "string", "contact.numberMask.number", `${path}.numberMask`,
      "a mask hides a number the agent may see: it stands beside a shown number, never a locked or missing one");
    const mask = contact.numberMask;
    into.require(isPlainObject(mask) && Number.isSafeInteger(mask.visibleDigits) && (mask.visibleDigits as number) >= 0, "contact.numberMask.visibleDigits",
      `${path}.numberMask.visibleDigits`, "visibleDigits is how many trailing digits stay shown: a whole number, 0 or more");
  }
  validateAttributes(contact.attributes, `${path}.attributes`, into);
}

export function validateScheduledActivity(activity: unknown, levels: readonly string[], path = "scheduledActivity"): ProtocolViolation[] {
  const into = new Collector();
  validateScheduledActivityInto(activity, path, into, levels);
  return into.violations;
}

function validateScheduledActivityInto(activity: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!isPlainObject(activity)) {
    into.add("activity.shape", path, "a scheduled activity must be an object");
    return;
  }
  into.filled(activity.id, "activity.id", `${path}.id`, "a scheduled activity needs an id");
  into.filled(activity.title, "activity.title", `${path}.title`, "a scheduled activity needs a title");
  const startValid = into.timestamp(activity.startsAt, "activity.startsAt", `${path}.startsAt`);
  if (activity.endsAt !== undefined) {
    const endValid = into.timestamp(activity.endsAt, "activity.endsAt", `${path}.endsAt`);
    if (startValid && endValid) {
      into.require(
        Date.parse(activity.endsAt as string) >= Date.parse(activity.startsAt as string),
        "activity.endsAt.order", `${path}.endsAt`, "endsAt must not precede startsAt",
      );
    }
  }
  if (activity.party !== undefined) validateContactInto(activity.party, `${path}.party`, into, levels);
  validateAttributes(activity.attributes, `${path}.attributes`, into);
  for (const flag of ["canCancel", "canReschedule"] as const) {
    if (activity[flag] !== undefined) {
      into.require(activity[flag] === true, `activity.${flag}`, `${path}.${flag}`, `${flag} is declared by presence: send true or omit it`);
    }
  }
}

/** What an activity offers the agent, held to what the manifest declares. */
function validateActivityChangesInto(activity: unknown, idle: Record<string, unknown>, path: string, into: Collector): void {
  if (!isPlainObject(activity)) return;
  if (activity.canCancel !== undefined) {
    into.require(idle.cancelScheduledCall === true, "activity.canCancel.capability", `${path}.canCancel`,
      "an activity the agent may cancel needs the cancelScheduledCall idle capability");
  }
  if (activity.canReschedule !== undefined) {
    into.require(idle.rescheduleCall === true, "activity.canReschedule.capability", `${path}.canReschedule`,
      "an activity the agent may move needs the rescheduleCall idle capability");
  }
}

// ---------------------------------------------------------------------------
// Manifest.
// ---------------------------------------------------------------------------

function validateBrowserAccess(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("manifest.personalBrowser.access.shape", path, "an access policy must be an object");
    return;
  }
  into.oneOf(value.mode, ACCESS_MODES, "manifest.personalBrowser.access.mode", `${path}.mode`);
  for (const list of ["allowList", "blockList"] as const) {
    if (value[list] === undefined) continue;
    if (!Array.isArray(value[list])) {
      into.add("manifest.personalBrowser.access.list", `${path}.${list}`, `${list} must be an array when present`);
      continue;
    }
    (value[list] as unknown[]).forEach((entry, index) => {
      into.filled(entry, "manifest.personalBrowser.access.host", `${path}.${list}[${index}]`, "a host pattern must not be empty");
    });
  }
}

function validateIdleCapabilities(value: unknown, channel: string, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!isPlainObject(value)) {
    into.add("manifest.idleCapabilities.shape", path, "idleCapabilities must be an object when present");
    return;
  }
  const allowed = isChannel(channel) ? IDLE_CAPABILITIES_BY_CHANNEL[channel] : IDLE_CAPABILITIES_BY_CHANNEL.voice;
  for (const [name, declared] of Object.entries(value)) {
    if (declared === undefined) continue;
    // Only voice may dial, as the channel types already say at compile time.
    into.require(allowed.includes(name), "manifest.idleCapability.channel", `${path}.${name}`,
      `${channel} providers may not declare ${name}`);
  }
  if (value.personalBrowser !== undefined) {
    const browser = value.personalBrowser;
    if (!isPlainObject(browser)) {
      into.add("manifest.personalBrowser.shape", `${path}.personalBrowser`, "personalBrowser must be an object when present");
    } else {
      validateBrowserAccess(browser.access, `${path}.personalBrowser.access`, into);
      into.oneOf(browser.accessAppliesTo, ACCESS_APPLIES_TO,
        "manifest.personalBrowser.accessAppliesTo", `${path}.personalBrowser.accessAppliesTo`);
    }
  }
  if (value.dial !== undefined) {
    if (!isPlainObject(value.dial)) {
      into.add("manifest.dial.shape", `${path}.dial`, "dial must be an object when present");
    } else {
      into.oneOf(value.dial.destinations, DIAL_DESTINATION_POLICIES,
        "manifest.dial.destinations", `${path}.dial.destinations`);
    }
  }
  if (value.scheduleCall !== undefined) {
    if (!isPlainObject(value.scheduleCall)) {
      into.add("manifest.scheduleCall.shape", `${path}.scheduleCall`, "scheduleCall must be an object when present");
    } else {
      into.oneOf(value.scheduleCall.destinations, DIAL_DESTINATION_POLICIES,
        "manifest.scheduleCall.destinations", `${path}.scheduleCall.destinations`);
    }
    into.require(value.calendar === true, "manifest.scheduleCall.calendar", `${path}.scheduleCall`,
      "a booked call lands on the calendar: declare calendar with it");
  }
  for (const change of ["cancelScheduledCall", "rescheduleCall"] as const) {
    if (value[change] === undefined) continue;
    into.require(value[change] === true, `manifest.${change}.shape`, `${path}.${change}`, `${change} is declared by presence: send true or omit it`);
    into.require(value.calendar === true, `manifest.${change}.calendar`, `${path}.${change}`,
      "the agent changes a call on the calendar: declare calendar with it");
  }
  if (value.colleagueChat !== undefined) {
    if (!isPlainObject(value.colleagueChat)) {
      into.add("manifest.colleagueChat.shape", `${path}.colleagueChat`, "colleagueChat is declared by presence as an object: {} or { history: true }");
    } else if (value.colleagueChat.history !== undefined) {
      into.require(value.colleagueChat.history === true, "manifest.colleagueChat.history", `${path}.colleagueChat.history`,
        "history is declared by presence: send true or omit it");
    }
  }
  for (const flag of ["calendar", "contacts", "callHistory"] as const) {
    if (value[flag] !== undefined) {
      into.require(value[flag] === true, `manifest.idleCapability.value`, `${path}.${flag}`,
        `${flag} is declared by presence: send true or omit it`);
    }
  }
}

/** A provider that dials declares `answered` and at least one way a dial fails. */
function validateDialOutcomes(manifest: Record<string, unknown>, path: string, into: Collector): void {
  const declared = manifest.dialOutcomes;
  const dials = isPlainObject(manifest.idleCapabilities) && manifest.idleCapabilities.dial !== undefined;
  if (declared === undefined) {
    into.require(!dials, "manifest.dialOutcomes.required", path,
      "a manifest that declares dial says how a dial ends: dialOutcomes with answered and at least one way of not reaching");
    return;
  }
  if (!into.require(manifest.channel === "voice", "manifest.dialOutcomes.channel", path,
    `a ${describeValue(manifest.channel)} provider dials nothing and declares no dial outcomes`)) return;
  if (!Array.isArray(declared) || declared.length === 0) {
    into.add("manifest.dialOutcomes.shape", path, "dialOutcomes is a non-empty array of the outcomes the platform distinguishes");
    return;
  }
  declared.forEach((outcome: unknown, index: number) => {
    if (into.oneOf(outcome, DIAL_OUTCOMES, "manifest.dialOutcome", `${path}[${index}]`) && declared.indexOf(outcome) !== index) {
      into.add("manifest.dialOutcome.unique", `${path}[${index}]`, `duplicate dial outcome: ${describeValue(outcome)}`);
    }
  });
  into.require(declared.includes("answered"), "manifest.dialOutcomes.answered", path,
    "a dial that reached its destination is stated, never inferred: dialOutcomes includes answered");
  into.require(declared.some((outcome: unknown) => outcome !== "answered"), "manifest.dialOutcomes.failure", path,
    "a provider that can only say answered can never say a destination was not reached: declare at least one other outcome");
  if (declared.includes("unexplained")) {
    into.require(declared.some((outcome: unknown) => (EXPLAINED_FAILURES as readonly unknown[]).includes(outcome)),
      "manifest.dialOutcomes.unexplained.alone", path,
      "unexplained says the switch gave no cause, which is a claim only a provider that reports causes can make: declare at least one of busy, no-answer, unreachable, rejected, cancelled beside it");
  }
}

/** A voice platform lists the phones it can put an agent on; nothing off voice does. */
function validatePhones(manifest: Record<string, unknown>, path: string, into: Collector): void {
  const declared = manifest.phones;
  if (manifest.channel !== "voice") {
    into.require(declared === undefined, "manifest.phones.channel", path, `a ${describeValue(manifest.channel)} provider has no call to hear and declares no phones`);
    return;
  }
  if (!Array.isArray(declared) || declared.length === 0) {
    into.add("manifest.phones.required", path, "a voice manifest lists the phones its platform can put an agent on: softphone, hardphone, or both");
    return;
  }
  declared.forEach((phone: unknown, index: number) => {
    if (into.oneOf(phone, PHONES, "manifest.phone", `${path}[${index}]`) && declared.indexOf(phone) !== index) {
      into.add("manifest.phone.unique", `${path}[${index}]`, `duplicate phone: ${describeValue(phone)}`);
    }
  });
  if (manifest.phoneStatus !== undefined) {
    into.require(manifest.phoneStatus === true, "manifest.phoneStatus", `${path.replace(/phones$/, "phoneStatus")}`, "phoneStatus is declared by presence, as true; a platform that cannot see the phone omits it");
  }
}

/** The host's choice of phone for a session: one the platform listed, required on voice, absent elsewhere. */
export function validatePhone(value: unknown, manifest: unknown, path = "context.phone"): ProtocolViolation[] {
  const into = new Collector();
  const channel = isPlainObject(manifest) ? manifest.channel : undefined;
  const phones = isPlainObject(manifest) && Array.isArray(manifest.phones) ? manifest.phones : [];
  if (channel !== "voice") {
    into.require(value === undefined, "context.phone.unexpected", path, `a ${describeValue(channel)} session has no call to hear and chooses no phone`);
    return into.violations;
  }
  if (!into.require(value !== undefined, "context.phone.required", path, "a voice session says how the agent hears the call: one of the manifest's phones")) return into.violations;
  if (into.oneOf(value, PHONES, "context.phone", path)) {
    into.require(phones.includes(value), "context.phone.unsupported", path,
      `the host chose ${describeValue(value)} and the manifest lists ${phones.length === 0 ? "no phones" : phones.map(describeValue).join(", ")}`);
  }
  return into.violations;
}

/** Whether a manifest says how a dial ends, and so may publish tasks that dial. `undefined` where there is no manifest to ask. */
function manifestDials(manifest: unknown): boolean | undefined {
  return isPlainObject(manifest) ? Array.isArray(manifest.dialOutcomes) : undefined;
}

/** Whether a manifest declares a calendar, and so may publish tasks that schedule onto it. `undefined` where there is no manifest to ask. */
function manifestCalendar(manifest: unknown): boolean | undefined {
  return isPlainObject(manifest) ? isPlainObject(manifest.idleCapabilities) && manifest.idleCapabilities.calendar === true : undefined;
}

export function validateProviderTimeCheckRequest(value: unknown, path = "request"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(value)) { into.add("timeCheck.request.shape", path, "expected a clock-check request"); return into.violations; }
  into.filled(value.requestId, "timeCheck.request.id", `${path}.requestId`, "a check needs a fresh request ID");
  for (const key of Object.keys(value)) into.require(key === "requestId", "timeCheck.request.field", `${path}.${key}`, "unsupported request field");
  return into.violations;
}

/** Checks response shape/correlation, not source-clock accuracy, round-trip delay or freshness. */
export function validateProviderTimeCheckResult(value: unknown, request: unknown, sessionId: string, path = "result"): ProtocolViolation[] {
  const into = new Collector();
  into.violations.push(...validateProviderTimeCheckRequest(request));
  into.filled(sessionId, "timeCheck.session", "sessionId", "current authenticated session is required");
  if (!isPlainObject(value)) { into.add("timeCheck.result.shape", path, "expected a clock-check response"); return into.violations; }
  into.filled(value.requestId, "timeCheck.result.id", `${path}.requestId`, "response must identify its request");
  into.require(isPlainObject(request) && value.requestId === request.requestId, "timeCheck.result.request", `${path}.requestId`, "response must match the outstanding check");
  into.require(value.sessionId === sessionId, "timeCheck.result.session", `${path}.sessionId`, "response belongs to the current session");
  into.filled(value.clockId, "timeCheck.result.clock", `${path}.clockId`, "provider clock domain/incarnation is required");
  into.timestamp(value.providerTime, "timeCheck.result.time", `${path}.providerTime`);
  for (const key of Object.keys(value)) into.require(["requestId", "sessionId", "clockId", "providerTime"].includes(key), "timeCheck.result.field", `${path}.${key}`, "unsupported response field");
  return into.violations;
}

export function validateManifest(manifest: unknown, path = "manifest"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(manifest)) {
    into.add("manifest.shape", path, "a manifest must be an object");
    return into.violations;
  }
  into.filled(manifest.id, "manifest.id", `${path}.id`, "a manifest needs a stable id");
  into.filled(manifest.displayName, "manifest.displayName", `${path}.displayName`, "a manifest needs a display name");
  const channelValid = into.oneOf(manifest.channel, CHANNELS, "manifest.channel", `${path}.channel`);

  const versions = manifest.supportedProtocolVersions;
  if (!Array.isArray(versions) || versions.length === 0) {
    into.add("manifest.supportedProtocolVersions", `${path}.supportedProtocolVersions`,
      "an adapter must declare every protocol version it can speak");
  } else {
    versions.forEach((version, index) => {
      into.require(typeof version === "number" && Number.isInteger(version) && version > 0,
        "manifest.supportedProtocolVersions.value", `${path}.supportedProtocolVersions[${index}]`,
        "a protocol version must be a positive integer");
    });
    const declared = versions.filter((version): version is number => typeof version === "number");
    into.require(negotiateProtocolVersion(declared) !== undefined,
      "manifest.supportedProtocolVersions.interoperable", `${path}.supportedProtocolVersions`,
      `this host speaks protocol version${OMNI_SUPPORTED_PROTOCOL_VERSIONS.length === 1 ? "" : "s"} ${OMNI_SUPPORTED_PROTOCOL_VERSIONS.join(", ")}; the adapter declares none of them`);
  }

  const methods = manifest.authenticationMethods;
  if (!Array.isArray(methods) || methods.length === 0) {
    into.add("manifest.authenticationMethods", `${path}.authenticationMethods`,
      "an adapter must declare at least one authentication method");
  } else {
    methods.forEach((method, index) => {
      if (into.oneOf(method, AUTHENTICATION_METHODS, "manifest.authenticationMethod",
        `${path}.authenticationMethods[${index}]`) && methods.indexOf(method) !== index) {
        into.add("manifest.authenticationMethod.unique", `${path}.authenticationMethods[${index}]`,
          `duplicate authentication method: ${describeValue(method)}`);
      }
    });
  }

  if (channelValid) validateIdleCapabilities(manifest.idleCapabilities, manifest.channel as string, `${path}.idleCapabilities`, into);
  if (manifest.timeCheck !== undefined) into.require(manifest.timeCheck === true, "manifest.timeCheck", `${path}.timeCheck`, "declare true or omit unsupported clock checks");
  validateDialOutcomes(manifest, `${path}.dialOutcomes`, into);
  validatePhones(manifest, `${path}.phones`, into);

  if (manifest.runningStepReports !== undefined) {
    into.require(manifest.runningStepReports === true, "manifest.runningStepReports", `${path}.runningStepReports`,
      "runningStepReports is declared by presence, as true; a provider that takes begin and end only omits it");
  }
  into.require(typeof manifest.settleMs === "number" && Number.isInteger(manifest.settleMs) && manifest.settleMs > 0,
    "manifest.settleMs", `${path}.settleMs`,
    "settleMs is how long after applied the wire shows what the provider did -- the task-ended after a complete, the calendar-updated after a schedule -- a positive whole number of milliseconds, stated by every provider");
  if (manifest.orgLevels === undefined) {
    into.add("manifest.orgLevels.required", `${path}.orgLevels`, "orgLevels is required: the organisation's whole ladder, person included, each level labelled in the languages its agents read");
  } else {
    if (!Array.isArray(manifest.orgLevels)) {
      into.add("manifest.orgLevels.shape", `${path}.orgLevels`, "orgLevels must be an array");
    } else {
      const ids = new Set<string>();
      let wellFormed = true;
      manifest.orgLevels.forEach((level: unknown, index: number) => {
        const at = `${path}.orgLevels[${index}]`;
        if (!isPlainObject(level)) {
          into.add("manifest.orgLevel.shape", at, "each level must be an object with an id and a label");
          wellFormed = false;
          return;
        }
        if (into.filled(level.id, "manifest.orgLevel.id", `${at}.id`, "a level needs an id")) {
          if (ids.has(level.id as string)) {
            into.add("manifest.orgLevel.unique", `${at}.id`, `duplicate level: ${level.id}`);
            wellFormed = false;
          }
          ids.add(level.id as string);
        } else wellFormed = false;
        const before = into.violations.length;
        validateLocalizedText(level.label, "manifest.orgLevel.label", `${at}.label`, into);
        if (into.violations.length !== before) wellFormed = false;
      });
      if (wellFormed && !ids.has("person")) {
        into.add("manifest.orgLevels.person", `${path}.orgLevels`,
          "a declared ladder states the whole ladder and must include person, the subject of every resolution");
      }
    }
  }

  return into.violations;
}

/** A well-formed BCP 47 tag, judged by its spelling rather than by installed locale data. */
function isLanguageTag(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

/** The agent's languages: BCP 47 tags, most preferred first, at least one. */
export function validateLanguages(value: unknown, path = "context.languages"): ProtocolViolation[] {
  const into = new Collector();
  if (!Array.isArray(value) || value.length === 0) {
    into.add("context.languages", path, "the host states the languages the agent reads: at least one BCP 47 tag, most preferred first");
    return into.violations;
  }
  const seen = new Set<string>();
  value.forEach((tag: unknown, index) => {
    if (!isLanguageTag(tag)) {
      into.add("context.languages.tag", `${path}[${index}]`, `${describeValue(tag)} is not a BCP 47 language tag`);
      return;
    }
    const key = tag.toLowerCase();
    into.require(!seen.has(key), "context.languages.unique", `${path}[${index}]`, `${tag} is listed twice`);
    seen.add(key);
  });
  return into.violations;
}

/** The customer's own words, as `Snapshot.labels` and `labels-updated` carry them. */
export function validateLabels(value: unknown, path = "labels"): ProtocolViolation[] {
  const into = new Collector();
  validateLabelsInto(value, path, into);
  return into.violations;
}

function validateLabelsInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("labels.shape", path, "labels are an object, empty when the customer set none");
    return;
  }
  for (const [field, rule, allowed] of [["phases", "phase", TASK_PHASES], ["historySteps", "step", HISTORY_STEPS]] as const) {
    if (value[field] === undefined) continue;
    if (!isPlainObject(value[field])) {
      into.add(`labels.${field}.shape`, `${path}.${field}`, `${field} must be an object when present`);
      continue;
    }
    for (const [key, label] of Object.entries(value[field])) {
      // A label may only rename a phase or step the protocol has.
      into.oneOf(key, allowed, `labels.${field}.${rule}`, `${path}.${field}.${key}`);
      validateLocalizedText(label, `labels.${field}.label`, `${path}.${field}.${key}`, into);
    }
  }
  if (value.taskTypes !== undefined) {
    if (!isPlainObject(value.taskTypes)) {
      into.add("labels.taskTypes.shape", `${path}.taskTypes`, "taskTypes must be an object when present");
      return;
    }
    for (const [taskType, presentation] of Object.entries(value.taskTypes)) {
      const at = `${path}.taskTypes.${taskType}`;
      if (!isPlainObject(presentation)) {
        into.add("labels.taskTypes.entry", at, "each task type's names must be an object");
        continue;
      }
      validateLocalizedText(presentation.singular, "labels.taskTypes.singular", `${at}.singular`, into);
      validateLocalizedText(presentation.plural, "labels.taskTypes.plural", `${at}.plural`, into);
      if (presentation.referenceLabel !== undefined) {
        validateLocalizedText(presentation.referenceLabel, "labels.taskTypes.referenceLabel", `${at}.referenceLabel`, into);
      }
    }
  }
}

/** One text per language: at least one, each tag well-formed and stated once, each text filled. */
function validateLocalizedText(value: unknown, rule: string, path: string, into: Collector): void {
  if (!isPlainObject(value) || Object.keys(value).length === 0) {
    into.add(rule, path, `a label is one text per language, keyed by language tag, as { en: "On Call" }; received ${describeValue(value)}`);
    return;
  }
  const seen = new Set<string>();
  for (const [tag, text] of Object.entries(value)) {
    if (!into.require(isLanguageTag(tag), `${rule}.language`, `${path}.${tag}`, `${describeValue(tag)} is not a language tag such as en, hi or en-IN`)) continue;
    into.require(!seen.has(tag.toLowerCase()), `${rule}.language.unique`, `${path}.${tag}`, "language tags are case-insensitive, and each language is stated once");
    seen.add(tag.toLowerCase());
    into.filled(text, `${rule}.text`, `${path}.${tag}`, "a label must not be empty in any language it is given in");
  }
}

// ---------------------------------------------------------------------------
// Task.
// ---------------------------------------------------------------------------

function validateAddToCallCapability(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("task.addToCall.shape", path, "addToCall says whom the agent may add to the call, as the dialpad does: { destinations: \"contacts-only\" | \"any-number\" }");
    return;
  }
  into.oneOf(value.destinations, DIAL_DESTINATION_POLICIES, "task.addToCall.destinations", `${path}.destinations`);
  if (value.contactIds === undefined) return;
  if (!Array.isArray(value.contactIds) || value.contactIds.length === 0) {
    into.add("task.addToCall.contactIds", `${path}.contactIds`, "contactIds narrows the contacts offered: a non-empty list of ids, or omitted for every contact");
    return;
  }
  const seen = new Set<string>();
  value.contactIds.forEach((id: unknown, index: number) => {
    if (into.filled(id, "task.addToCall.contactIds", `${path}.contactIds[${index}]`, "each contact id is a non-empty string")) {
      into.require(!seen.has(id as string), "task.addToCall.contactIds.unique", `${path}.contactIds[${index}]`, `${describeValue(id)} is listed twice`);
      seen.add(id as string);
    }
  });
}

function validateNewCallCapability(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("task.newCall.shape", path, "newCall says whom the agent may call from this call, as the dialpad does: { destinations: \"contacts-only\" | \"any-number\" }");
    return;
  }
  into.oneOf(value.destinations, DIAL_DESTINATION_POLICIES, "task.newCall.destinations", `${path}.destinations`);
}

/** The provider's contacts, the agent computer's directory: each entry a contact with a unique id. */
function validateContactEntriesInto(value: unknown[], path: string, into: Collector, levels: readonly string[]): void {
  const seen = new Set<string>();
  value.forEach((contact: unknown, index: number) => {
    const at = `${path}[${index}]`;
    validateContactInto(contact, at, into, levels);
    if (!isPlainObject(contact)) return;
    if (into.filled(contact.id, "contact.id", `${at}.id`, "a contacts entry carries the unique id the wire names it by")) {
      into.require(!seen.has(contact.id as string), "contact.id.unique", `${at}.id`, `duplicate contact id: ${contact.id}`);
      seen.add(contact.id as string);
    }
  });
}

function validateOutcomes(value: unknown, path: string, into: Collector): void {
  if (value === true) return;
  if (!isPlainObject(value)) {
    into.add("task.outcomes.shape", path, "must be true or an outcome policy");
    return;
  }
  if (value.required !== undefined) {
    into.require(typeof value.required === "boolean", "task.outcomes.required", `${path}.required`,
      "required must be a boolean when present");
  }
  if (value.required === true && !(Array.isArray(value.codes) && value.codes.length > 0)) {
    into.add("task.outcomes.required.codes", `${path}.codes`, "a required outcome policy must publish at least one code");
  }
  if (value.notes !== undefined) into.oneOf(value.notes, NOTES_RULES, "task.outcomes.notes", `${path}.notes`);
  if (value.codes === undefined) return;
  if (!Array.isArray(value.codes)) {
    into.add("task.outcomes.codes", `${path}.codes`, "codes must be an array when present");
    return;
  }
  const seen = new Set<string>();
  value.codes.forEach((code: unknown, index: number) => {
    const at = `${path}.codes[${index}]`;
    if (!isPlainObject(code)) {
      into.add("task.outcome.shape", at, "each outcome code must be an object");
      return;
    }
    if (into.filled(code.id, "task.outcome.id", `${at}.id`, "an outcome code needs an id")) {
      if (seen.has(code.id as string)) into.add("task.outcome.unique", `${at}.id`, `duplicate outcome code: ${code.id}`);
      seen.add(code.id as string);
    }
    into.filled(code.label, "task.outcome.label", `${at}.label`, "an outcome code needs a label");
  });
}

function validateCustomCapabilities(value: unknown, path: string, into: Collector): void {
  if (!Array.isArray(value)) {
    into.add("task.custom.shape", path, "custom must be an array when present");
    return;
  }
  const seen = new Set<string>();
  value.forEach((custom: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(custom)) {
      into.add("task.custom.entry", at, "each custom capability must be an object");
      return;
    }
    if (into.filled(custom.id, "task.custom.id", `${at}.id`, "a custom capability needs an id")) {
      if (seen.has(custom.id as string)) into.add("task.custom.unique", `${at}.id`, `duplicate custom capability: ${custom.id}`);
      seen.add(custom.id as string);
    }
    if (!isPlainObject(custom.ui)) {
      into.add("task.custom.ui", `${at}.ui`, "a custom capability needs a ui description");
      return;
    }
    into.oneOf(custom.ui.control, CUSTOM_UI_CONTROLS, "task.custom.ui.control", `${at}.ui.control`);
    into.filled(custom.ui.label, "task.custom.ui.label", `${at}.ui.label`, "a custom control needs a label");
    into.oneOf(custom.ui.placement, CUSTOM_UI_PLACEMENTS, "task.custom.ui.placement", `${at}.ui.placement`);
    into.oneOf(custom.ui.render, CUSTOM_RENDERS, "task.custom.ui.render", `${at}.ui.render`);
    if (custom.prompt !== undefined) {
      if (!isPlainObject(custom.prompt) || !Array.isArray(custom.prompt.fields)) {
        into.add("task.custom.prompt.shape", `${at}.prompt`, "a prompt is an object with the fields the agent fills");
      } else {
        into.require(custom.prompt.fields.length > 0, "task.custom.prompt.fields", `${at}.prompt.fields`, "a prompt with no fields asks for nothing; omit it");
        custom.prompt.fields.forEach((field: unknown, fieldIndex: number) => {
          const where = `${at}.prompt.fields[${fieldIndex}]`;
          if (!isPlainObject(field)) {
            into.add("task.custom.prompt.field.shape", where, "each prompt field must be an object");
            return;
          }
          into.filled(field.name, "task.custom.prompt.field.name", `${where}.name`, "a prompt field needs a name");
          into.filled(field.label, "task.custom.prompt.field.label", `${where}.label`, "a prompt field needs a label");
          into.oneOf(field.type, CREDENTIAL_FIELD_TYPES, "task.custom.prompt.field.type", `${where}.type`);
          if (field.required !== undefined) into.require(typeof field.required === "boolean", "task.custom.prompt.field.required", `${where}.required`, "required must be a boolean when present");
          if (field.autocomplete !== undefined) into.require(typeof field.autocomplete === "string", "task.custom.prompt.field.autocomplete", `${where}.autocomplete`, "autocomplete must be a string when present");
        });
      }
    }
  });
}

/** What the queue provides rather than permits: content, never locked and never a policy. */
const PROVIDED_CAPABILITIES = ["browsers", "outcomes", "custom", "savedReplies"] as const;
const POLICY_SETTINGS = membersOf<TeamPolicySetting>({ on: true, off: true, person: true });
const POLICY_KEYS = new Set<string>([
  ...TASK_CAPABILITIES.voice, ...TASK_CAPABILITIES.chat, ...TASK_CAPABILITIES.email, "dial",
].filter(name => !(PROVIDED_CAPABILITIES as readonly string[]).includes(name)));
const PERSON_SETTABLE = /^(hold|skill:.+)$/;
const isLocked = (value: unknown): value is Record<string, unknown> => isPlainObject(value) && value.lockedBy !== undefined;

/**
 * Checks that no field an agent reads carries a value the queue locked. Numbers compare by digits,
 * other values by text, case aside.
 */
function validateNothingLeaksInto(task: Record<string, unknown>, locked: readonly string[], path: string, into: Collector): void {
  ruleTested("task.locked.leak");
  const carries = (text: unknown, value: string): boolean => {
    if (typeof text !== "string") return false;
    const digits = value.replace(/[\s+().-]/g, "");
    if (/^\d+$/.test(digits)) return text.replace(/\D/g, "").includes(digits);
    return text.toLowerCase().includes(value.trim().toLowerCase());
  };
  const hold = (text: unknown, at: string) => {
    for (const value of locked) {
      if (carries(text, value)) into.add("task.locked.leak", at, "carries a value the queue locked: what the queue locks is locked on the whole task, and appears nowhere the agent reads");
    }
  };
  hold(task.title, `${path}.title`);
  hold(task.reference, `${path}.reference`);
  if (Array.isArray(task.attributes)) {
    task.attributes.forEach((attribute, index) => {
      if (!isPlainObject(attribute)) return;
      hold(attribute.label, `${path}.attributes[${index}].label`);
      hold(attribute.value, `${path}.attributes[${index}].value`);
      if (isPlainObject(attribute.party)) {
        hold(attribute.party.number, `${path}.attributes[${index}].party.number`);
        hold(attribute.party.email, `${path}.attributes[${index}].party.email`);
      }
    });
  }
  const custom = isPlainObject(task.capabilities) ? task.capabilities.custom : undefined;
  if (Array.isArray(custom)) custom.forEach((control, index) => { if (isPlainObject(control)) hold(control.label, `${path}.capabilities.custom[${index}].label`); });
  if (Array.isArray(task.browsers)) {
    task.browsers.forEach((browser, index) => {
      if (isPlainObject(browser) && browser.urlVisibility !== "hidden") hold(browser.url, `${path}.browsers[${index}].url`);
    });
  }
}

/** `lockedBy`: a declared level other than `person`, who never locks their own value. */
function validateLockedByInto(value: unknown, rule: string, path: string, levels: readonly string[], into: Collector): void {
  if (!into.filled(value, rule, path, "lockedBy names the level that locked it")) return;
  into.require(value !== "person", `${rule}.person`, path, "a person never locks their own value");
  into.require(levels.includes(value as string), `${rule}.unknown`, path,
    `${describeValue(value)} is not a level this manifest declares: ${inForce(levels)}`);
}

/** `{ lockedBy, reason? }` standing in for a value: who locked it, and a reason if given. */
function validateLockedInto(value: Record<string, unknown>, rule: string, path: string, levels: readonly string[], into: Collector): void {
  validateLockedByInto(value.lockedBy, `${rule}.lockedBy`, `${path}.lockedBy`, levels, into);
  if (value.reason !== undefined) into.filled(value.reason, `${rule}.reason`, `${path}.reason`, "a reason must not be empty when present");
}

/** What every resolved value carries: who set it, and who locked it if anyone. */
function validateResolvedInto(value: Record<string, unknown>, rule: string, path: string, levels: readonly string[], into: Collector): void {
  if (into.filled(value.setBy, `${rule}.setBy`, `${path}.setBy`, "setBy names who stated the value: a level, or provider")) {
    into.require(value.setBy === "provider" || levels.includes(value.setBy as string), `${rule}.setBy.unknown`, `${path}.setBy`,
      `${describeValue(value.setBy)} is neither provider nor a level this manifest declares: ${inForce(levels)}`);
  }
  if (value.lockedBy !== undefined) validateLockedByInto(value.lockedBy, `${rule}.lockedBy`, `${path}.lockedBy`, levels, into);
  if (value.reason !== undefined) {
    into.filled(value.reason, `${rule}.reason`, `${path}.reason`, "a reason must not be empty when present");
    into.require(value.lockedBy !== undefined, `${rule}.reason.unexpected`, `${path}.reason`, "a reason goes with lockedBy: it says why it was locked");
  }
}

/** A command context's `levels`, the manifest's level ids the session is validated against. */
function contextLevels(context: Record<string, unknown>, rule: string, path: string, into: Collector): readonly string[] {
  const levels = context.levels;
  if (Array.isArray(levels) && levels.every(level => typeof level === "string")) return levels;
  into.add(rule, `${path}.levels`, "the context carries levels, the ids of the manifest's orgLevels, to validate the session against");
  return [];
}

const inForce = (levels: readonly string[]): string =>
  levels.length === 0 ? "it declares no ladder" : `in force are ${levels.join(", ")}`;

/** The level ids a manifest declares; none when it has no ladder. */
function manifestLevels(manifest: unknown): readonly string[] {
  if (!isPlainObject(manifest) || !Array.isArray(manifest.orgLevels)) return [];
  return manifest.orgLevels
    .filter((level: unknown): level is { id: string } => isPlainObject(level) && typeof level.id === "string")
    .map(level => level.id);
}
const CUSTOM_RENDERS = membersOf<NonNullable<CustomCapability["ui"]["render"]>>({ inline: true, page: true });
const CREDENTIAL_FIELD_TYPES = membersOf<CredentialField["type"]>({ text: true, password: true });

function validateBrowsers(value: unknown, path: string, into: Collector): void {
  if (!Array.isArray(value)) {
    into.add("task.browsers.shape", path, "browsers must be an array");
    return;
  }
  const seen = new Set<string>();
  const names = new Set<string>();
  value.forEach((browser: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(browser)) {
      into.add("task.browser.shape", at, "each browser must be an object");
      return;
    }
    if (into.filled(browser.id, "task.browser.id", `${at}.id`, "a browser needs an id")) {
      if (seen.has(browser.id as string)) into.add("task.browser.unique", `${at}.id`, `duplicate browser id: ${browser.id}`);
      seen.add(browser.id as string);
    }
    // Two tabs with one name would share a profile under `TAB_NAME` isolation.
    if (into.filled(browser.name, "task.browser.name", `${at}.name`, "a browser needs a name")) {
      if (names.has(browser.name as string)) into.add("task.browser.name.unique", `${at}.name`, `duplicate browser name: ${browser.name}`);
      names.add(browser.name as string);
    }
    into.filled(browser.purpose, "task.browser.purpose", `${at}.purpose`, "a browser needs a purpose");
    if (browser.urlVisibility !== undefined) {
      into.oneOf(browser.urlVisibility, URL_VISIBILITIES, "task.browser.urlVisibility", `${at}.urlVisibility`);
    }

    if (into.filled(browser.url, "task.browser.url", `${at}.url`, "a browser needs a url")) {
      let scheme: string | undefined;
      try { scheme = new URL(browser.url as string).protocol; } catch { scheme = undefined; }
      into.require(scheme !== undefined && ALLOWED_BROWSER_URL_SCHEMES.includes(scheme as "http:" | "https:"),
        "task.browser.url.scheme", `${at}.url`,
        `a browser url must use ${ALLOWED_BROWSER_URL_SCHEMES.join(" or ")}`);
    }

    if (browser.sharedProfile === true) {
      if (browser.isolationScheme === undefined) {
        into.add("task.browser.isolationScheme.required", `${at}.isolationScheme`,
          `a reusing browser must declare one of: ${ISOLATION_SCHEME_VALUES.join(", ")}`);
      } else {
        into.require(ISOLATION_SCHEME_VALUES.includes(browser.isolationScheme as string),
          "task.browser.isolationScheme", `${at}.isolationScheme`,
          `an isolation scheme must be one of: ${ISOLATION_SCHEME_VALUES.join(", ")}`);
      }
    } else if (browser.sharedProfile === false) {
      into.require(browser.isolationScheme === undefined, "task.browser.isolationScheme.unexpected",
        `${at}.isolationScheme`, "a browser that does not share its session must not declare an isolation scheme");
    } else {
      into.add("task.browser.sharedProfile", `${at}.sharedProfile`, "a browser must say whether its profile is shared across tasks");
    }
  });
}

function validateTaskAttributes(value: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    into.add("task.attributes.shape", path, "attributes must be an array when present");
    return;
  }
  const keys = new Set<string>();
  value.forEach((attribute: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(attribute)) {
      into.add("task.attribute.shape", at, "each task attribute must be an object");
      return;
    }
    if (into.filled(attribute.key, "task.attribute.key", `${at}.key`, "a task attribute needs a key")) {
      if (keys.has(attribute.key as string)) into.add("task.attribute.unique", `${at}.key`, `duplicate attribute key: ${attribute.key}`);
      keys.add(attribute.key as string);
    }
    if (attribute.label !== undefined) {
      into.filled(attribute.label, "task.attribute.label", `${at}.label`, "a label must not be empty when present");
    }
    switch (attribute.type) {
      case "text":
        into.require(typeof attribute.value === "string", "task.attribute.text", `${at}.value`, "a text attribute needs a string value");
        break;
      case "contact":
        validateContactInto(attribute.party, `${at}.party`, into, levels);
        break;
      case "timestamp":
        into.timestamp(attribute.at, "task.attribute.timestamp", `${at}.at`);
        break;
      default:
        into.add("task.attribute.type", `${at}.type`, `unsupported attribute type: ${describeValue(attribute.type)}`);
    }
  });
}

/** Steps that belong to a call or a chat, and never to an email. */
const NOT_EMAIL_STEPS: readonly HistoryStep[] = ["held", "muted", "added", "unanswered", "connected-back", "callback-requested"];

function validateHistory(value: unknown, path: string, into: Collector, task: { phase?: unknown; audio?: unknown; channel?: string; onCall?: unknown; direction?: unknown } = {}): void {
  if (value === undefined) return;
  if (!isPlainObject(value)) {
    into.add("task.history.shape", path, "history must be an object with its steps when present");
    return;
  }
  for (const field of ["interactionSeconds", "holdSeconds", "queueSeconds"] as const) {
    if (value[field] !== undefined) {
      into.require(isDurationSeconds(value[field]), `task.history.${field}`, `${path}.${field}`,
        `${field} must be a whole number of seconds, zero or more, or omitted when unknown`);
    }
  }
  if (value.transfers !== undefined) {
    into.require(typeof value.transfers === "number" && Number.isInteger(value.transfers) && value.transfers >= 0,
      "task.history.transfers", `${path}.transfers`, "transfers must be a whole number, zero or more, or omitted when unknown");
  }
  if (!Array.isArray(value.steps)) {
    into.add("task.history.steps.shape", `${path}.steps`, "history carries its steps as an array, empty when the task has had none");
    return;
  }
  let previous: number | undefined;
  const outcomes = new Map<unknown, unknown>();
  value.steps.forEach((entry: unknown, index: number) => {
    const at = `${path}.steps[${index}]`;
    if (!isPlainObject(entry)) {
      into.add("task.history.entry", at, "each history step must be an object");
      return;
    }
    into.oneOf(entry.step, HISTORY_STEPS, "task.history.step", `${at}.step`);
    if (task.channel === "email") into.require(!(NOT_EMAIL_STEPS as readonly unknown[]).includes(entry.step), "task.history.email", `${at}.step`,
      `${describeValue(entry.step)} belongs to a call or a chat; an email is never held, muted, dialled or called back`);
    if (entry.step === "arrived") {
      into.require(index === 0, "task.history.arrived.first", `${at}.step`,
        "arrived is when the call reached the provider: the first step, and only once");
      into.require(task.direction !== "outbound", "task.history.arrived.outbound", `${at}.step`,
        "arrived is a call coming in, shown as Incoming call: an outbound call has no such step");
    }
    if (into.timestamp(entry.at, "task.history.at", `${at}.at`)) {
      const instant = Date.parse(entry.at as string);
      if (previous !== undefined && instant < previous) {
        into.add("task.history.order", `${at}.at`, "history steps are oldest first; this entry is earlier than the one before it");
      }
      previous = instant;
    }
    if (entry.seconds !== undefined) {
      into.require(isDurationSeconds(entry.seconds) && (entry.seconds as number) > 0,
        "task.history.seconds", `${at}.seconds`,
        "seconds must be a positive whole number; omit it while the step is still running");
    } else {
      if (entry.step === "held") {
        into.require(task.phase === "paused", "task.history.held.open", `${at}.seconds`,
          `a held entry without seconds is a hold still running, and the task is ${describeValue(task.phase)}: the hold has ended, and its duration is stated`);
      }
      if (entry.step === "muted") {
        into.require(task.audio !== "ended" && task.phase !== "completing", "task.history.muted.open", `${at}.seconds`,
          "a muted entry without seconds is still running, but this interaction's audio has ended: the provider closes its open leg and states the duration; other channels may continue");
      }
    }
    if (entry.step === "muted") {
      into.oneOf(entry.mutedBy, MUTED_BY, "task.history.mutedBy", `${at}.mutedBy`);
      into.require(entry.by !== undefined, "task.history.muted.by", `${at}.by`,
        "a muted leg is attributed to the session's agent: the host reported it, and the provider knows who the host's agent is");
    }
    else if ((HISTORY_STEPS as readonly unknown[]).includes(entry.step)) {
      into.require(entry.mutedBy === undefined, "task.history.mutedBy.unexpected", `${at}.mutedBy`, "only a muted step says who silenced the microphone");
    }
    if (entry.by !== undefined) {
      into.require(isUserId(entry.by), "task.history.by", `${at}.by`,
        "by must be a non-empty user id; omit it when the person cannot be identified");
      into.require(entry.step !== "arrived" && entry.step !== "self-service" && entry.step !== "queued" && entry.step !== "callback-requested", "task.history.by.unexpected", `${at}.by`,
        `${describeValue(entry.step)} names nobody`);
    }
    const dialled = typeof entry.step === "string" && (HISTORY_STEPS_THAT_DIAL as readonly string[]).includes(entry.step);
    for (const field of ["dialId", "contactId"] as const) {
      if (entry[field] === undefined) continue;
      if (into.filled(entry[field], `task.history.${field}`, `${at}.${field}`, `${field} must not be empty when present`)) {
        into.require(dialled, `task.history.${field}.unexpected`, `${at}.${field}`,
          `${describeValue(entry.step)} dialled nothing; ${field} belongs on transferred, added, or unanswered`);
      }
    }
    validateStepOutcome(entry, at, into, task.onCall, outcomes);
  });
}

/** How a dialling step's dial ended: stated once it ended, never while a reconnect still rings. */
function validateStepOutcome(entry: Record<string, unknown>, at: string, into: Collector, onCall: unknown, outcomes: Map<unknown, unknown>): void {
  const ends = (HISTORY_STEPS_WITH_OUTCOME as readonly unknown[]).includes(entry.step);
  if (entry.outcome !== undefined) {
    if (!into.oneOf(entry.outcome, DIAL_OUTCOMES, "task.history.outcome", `${at}.outcome`)) return;
    if (!into.require(ends, "task.history.outcome.unexpected", `${at}.outcome`,
      `${describeValue(entry.step)} ends no dial; outcome belongs on added, unanswered, or connected-back`)) return;
  }
  if (!ends) return;
  const ringing = entry.step === "connected-back" && isFilled(entry.dialId) && Array.isArray(onCall) && onCall.some(person =>
    isPlainObject(person) && person.role === "party" && person.stage === "ringing" && person.dialId === entry.dialId);
  if (ringing) {
    into.require(entry.outcome === undefined, "task.history.outcome.ringing", `${at}.outcome`,
      "the reconnect still rings on onCall, so its dial has not ended: outcome is stated once it has");
    return;
  }
  if (!into.require(entry.outcome !== undefined, "task.history.outcome.required", `${at}.outcome`,
    `${describeValue(entry.step)} ends a dial, so it says how: the outcome its dial-outcome stated`)) return;
  if (entry.step === "added") {
    into.require(entry.outcome === "answered", "task.history.outcome.added", `${at}.outcome`,
      "added is somebody brought onto the call: their dial was answered");
  }
  if (entry.step === "unanswered") {
    into.require(entry.outcome !== "answered", "task.history.outcome.unanswered", `${at}.outcome`,
      "unanswered is a dial that reached nobody: its outcome is any but answered");
  }
  if (isFilled(entry.dialId)) {
    const stated = outcomes.get(entry.dialId);
    into.require(stated === undefined || stated === entry.outcome, "task.history.outcome.agrees", `${at}.outcome`,
      `${String(entry.dialId)} ended once, as ${describeValue(stated)}: every step of that dial says the same`);
    outcomes.set(entry.dialId, entry.outcome);
  }
}

/** Present only while consulting, and only on voice: elsewhere there is nobody to consult. */
const TASK_MEDIA_STATES = membersOf<TaskAudioState>({ started: true, ended: true });

/** Real-time audio is a voice affair, and its state is one of two words. */
/** A host dial, or explicitly provider-triggered preview dial, is ringing the party. */
function partyRingingBeforeWork(task: Record<string, unknown>): boolean {
  return Array.isArray(task.onCall) && task.onCall.some(entry =>
    isPlainObject(entry) && entry.role === "party" && entry.stage === "ringing" && (isFilled(entry.dialId) || (task.phase === "preview" && task.atDeadline === "provider-dials" && entry.dialId === undefined)));
}

function validateTaskAudio(task: Record<string, unknown>, value: unknown, channel: string, phase: unknown, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!into.require(channel === "voice", "task.audio.channel", path,
    `a ${channel} task carries no real-time audio state`)) return;
  if (into.oneOf(value, TASK_MEDIA_STATES, "task.audio", path)) {
    into.require(!(WORK_NOT_BEGUN as readonly unknown[]).includes(phase) || partyRingingBeforeWork(task), "task.audio.beforeWork", path,
      `a ${describeValue(phase)} task has no audio: audio arrives once its work has begun, or once an evidenced host/provider preview dial is ringing its party`);
  }
}
const WORK_NOT_BEGUN = ["pending", "confirmed", "preview"] as const;

/** Who is on the call, as the provider states it. Voice only. */
function validateOnCall(value: unknown, channel: string, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!into.require(channel === "voice", "task.onCall.channel", path, `a ${channel} task has nobody on a call`)) return;
  if (!Array.isArray(value)) {
    into.add("task.onCall.shape", path, "onCall is an array of who is on the call, when the provider knows");
    return;
  }
  let parties = 0;
  let consulting = 0;
  value.forEach((entry: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(entry)) {
      into.add("task.onCall.entry", at, "each entry on the call must be an object");
      return;
    }
    if (!into.oneOf(entry.role, ON_CALL_ROLES, "task.onCall.role", `${at}.role`)) return;
    const role = entry.role as OnCallRole;
    into.timestamp(entry.since, "task.onCall.since", `${at}.since`);
    if (entry.held !== undefined) {
      into.require(entry.held === true, "task.onCall.held", `${at}.held`, "held is stated by presence: send true or omit it");
    }
    if (role === "party") parties += 1;
    if (entry.coaching !== undefined) {
      into.require(entry.coaching === true, "task.onCall.coaching", `${at}.coaching`, "coaching is stated by presence: send true or omit it");
      into.require(role === "agent", "task.onCall.coaching.unexpected", `${at}.coaching`, "only a lead, on the call as an agent, coaches");
    }
    if (entry.consulting !== undefined) {
      into.require(entry.consulting === true, "task.onCall.consulting", `${at}.consulting`, "consulting is stated by presence: send true or omit it");
      into.require(role === "added", "task.onCall.consulting.unexpected", `${at}.consulting`, "only somebody a new call dialled is consulted");
      if (role === "added") consulting += 1;
    }
    if (role === "agent") {
      into.require(isUserId(entry.userId), "task.onCall.userId", `${at}.userId`, "an agent on the call is named by their user id");
    } else {
      into.require(entry.userId === undefined, "task.onCall.userId.unexpected", `${at}.userId`, `a ${role} is not named by a user id`);
    }
    if (role === "added") {
      into.filled(entry.contactId, "task.onCall.contactId", `${at}.contactId`, `a ${role} entry names the contact that was dialled, by its id in the provider's contacts`);
      if (into.oneOf(entry.stage, ON_CALL_STAGES, "task.onCall.stage", `${at}.stage`)) {
        into.require(!(entry.stage === "ringing" && entry.held === true), "task.onCall.held.ringing", `${at}.held`,
          "nobody ringing is held; held belongs to somebody who has joined");
      }
      if (entry.dialId !== undefined) into.filled(entry.dialId, "task.onCall.dialId", `${at}.dialId`, "dialId must not be empty when present");
      if (entry.label !== undefined) into.filled(entry.label, "task.onCall.label", `${at}.label`, "a label must not be empty when present");
    } else if (role === "party" && (entry.dialId !== undefined || entry.stage !== undefined)) {
      into.require(entry.stage !== undefined, "task.onCall.party.dial", at,
        "a party being dialled again carries the stage the dial has reached; the host's dialId beside it where a host placed the dial");
      if (entry.dialId !== undefined) into.filled(entry.dialId, "task.onCall.dialId", `${at}.dialId`, "dialId must not be empty when present");
      if (entry.stage !== undefined && into.oneOf(entry.stage, ON_CALL_STAGES, "task.onCall.stage", `${at}.stage`)) {
        into.require(!(entry.stage === "ringing" && entry.held === true), "task.onCall.held.ringing", `${at}.held`,
          "nobody ringing is held; held belongs to somebody who has joined");
      }
      for (const field of ["contactId", "label"] as const) {
        into.require(entry[field] === undefined, `task.onCall.${field}.unexpected`, `${at}.${field}`,
          `a party is not a directory item; ${field} belongs on added`);
      }
    } else {
      for (const field of ["contactId", "dialId", "label", "stage"] as const) {
        into.require(entry[field] === undefined, `task.onCall.${field}.unexpected`, `${at}.${field}`,
          role === "party" ? `a party carries ${field} on a connect-back alone, with its dial and stage together` : `a ${role} was dialled from nowhere; ${field} belongs on added`);
      }
    }
  });
  into.require(parties <= 1, "task.onCall.party.single", path, "a call has one party; a second is somebody else's role");
  into.require(consulting <= 1, "task.onCall.consulting.single", path, "one new call at a time");
  if (consulting > 0) {
    into.require(value.every(entry => !isPlainObject(entry) || entry.role !== "party" || entry.held === true), "task.onCall.consulting.held", path,
      "the party waits on hold while the agent consults: the new call ends before they are resumed");
  }
}

const LEAD_STAGES = membersOf<TaskLeadAssist["stage"]>({ requested: true, joined: true });

/** The agent's request for a lead. Voice only; `joined` names the lead, `requested` cannot. */
function validateLeadAssist(value: unknown, channel: string, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!into.require(channel === "voice", "task.leadAssist.channel", path, `a ${channel} task cannot carry a lead request`)) return;
  if (!isPlainObject(value)) {
    into.add("task.leadAssist.shape", path, "lead must be an object when present");
    return;
  }
  if (into.oneOf(value.stage, LEAD_STAGES, "task.leadAssist.stage", `${path}.stage`)) {
    if (value.stage === "joined") {
      into.require(isUserId(value.leadId), "task.leadAssist.leadId", `${path}.leadId`, "a joined lead is named by their user id");
    } else {
      into.require(value.leadId === undefined, "task.leadAssist.leadId.unexpected", `${path}.leadId`,
        "nobody has joined a requested lead, so there is no lead to name");
    }
  }
  if (value.note !== undefined) into.filled(value.note, "task.leadAssist.note", `${path}.note`, "a note must not be empty when present");
  into.timestamp(value.since, "task.leadAssist.since", `${path}.since`);
}

/** A call a lead took over: which member it came from, and when. Voice only. */
function validateTakenOver(value: unknown, channel: string, path: string, into: Collector): void {
  if (value === undefined) return;
  if (!into.require(channel === "voice", "task.takenOver.channel", path, `a ${channel} task has no call to take over`)) return;
  if (!isPlainObject(value)) {
    into.add("task.takenOver.shape", path, "takenOver must be an object when present");
    return;
  }
  into.require(isUserId(value.memberId), "task.takenOver.memberId", `${path}.memberId`, "a taken-over call names the member it was taken from");
  into.timestamp(value.since, "task.takenOver.since", `${path}.since`);
}

export interface TaskValidationContext {
  /** The provider's channel, from its manifest. A task must agree with it. */
  channel: string;
  /** The level ids the manifest declares, `Manifest.orgLevels`: a level the task names must be one of them. */
  levels: readonly string[];
  /** `ConnectContext.autoAcceptTasks` as sent: whether a pending task states its `acceptance`. Unknown to a caller without the context, and then unchecked. */
  autoAcceptTasks?: boolean;
  /** Whether the manifest declares `dialOutcomes`. A task that may dial needs it to; absent, the question is not asked. */
  dialOutcomesDeclared?: boolean;
  /** Whether the manifest declares the `calendar` idle capability. A task that may schedule needs it to; absent, the question is not asked. */
  calendarDeclared?: boolean;
  /** Values the queue locked on this session's tasks, which no other field of a locked party's task may carry. Absent, unchecked. */
  locked?: readonly string[];
  /** A member's task on the team member list: workspace fields may be absent, and what is present follows the usual rules. */
  member?: true;
  /** The phone the agent application chose at connect. A `device` offer needs a hardphone. Absent, unchecked. */
  phone?: Phone;
}

/** Whether a task is the agent's own doing: a dial the host placed on its onCall, or a call a lead took over. */
function validateTaskDirection(task: Record<string, unknown>, context: TaskValidationContext, path: string, into: Collector): void {
  if (context.channel !== "voice") {
    into.require(task.direction === undefined, "task.direction.channel", `${path}.direction`, `a ${context.channel} task is not a call and has no direction`);
    return;
  }
  if (task.direction === undefined && context.member === true) return;
  if (!into.oneOf(task.direction, CALL_DIRECTIONS, "task.direction", `${path}.direction`)) return;
  const dialpad = task.phase === "pending" && Array.isArray(task.onCall)
    && task.onCall.some(entry => isPlainObject(entry) && entry.role === "party" && typeof entry.dialId === "string");
  const dialled = task.phase === "preview" || dialpad;
  into.require(!dialled || task.direction === "outbound", "task.direction.outbound", `${path}.direction`,
    "a call placed to the party -- a preview, a dialpad call -- went out: it is outbound, and an agent application must not show it as incoming");
  into.require(!dialpad || (isPlainObject(task.party) && (typeof task.party.number === "string" || isLocked(task.party.number))), "task.party.dialpad", `${path}.party.number`,
    "a dialpad call carries its party's number: as the agent typed it, or as the past call or contact they picked shows it");
}

function originatedByTheAgent(task: Record<string, unknown>): boolean {
  if (Array.isArray(task.onCall) && task.onCall.some(entry => isPlainObject(entry) && typeof entry.dialId === "string")) return true;
  return task.takenOver !== undefined;
}

export function validateTask(task: unknown, context: TaskValidationContext, path = "task"): ProtocolViolation[] {
  const into = new Collector();
  validateTaskInto(task, context, path, into);
  return into.violations;
}

function validateTaskInto(task: unknown, context: TaskValidationContext, path: string, into: Collector): void {
  if (!isPlainObject(task)) {
    into.add("task.shape", path, "a task must be an object");
    return;
  }
  into.require(isAssignmentId(task.assignmentId), "task.assignmentId", `${path}.assignmentId`,
    "a task names the assignment it is the record of: the provider's name for it, unique within the provider and never reused");
  into.filled(task.title, "task.title", `${path}.title`, "a task needs a title");
  into.filled(task.taskType, "task.taskType", `${path}.taskType`, "a task needs a task type");
  if (into.oneOf(task.phase, TASK_PHASES, "task.phase", `${path}.phase`) && task.phase === "preview") {
    into.require(context.channel === "voice", "task.phase.channel", `${path}.phase`, `a ${context.channel} task has no call to preview`);
    into.require(context.dialOutcomesDeclared !== false, "task.preview.dialOutcomes.required", `${path}.phase`,
      "a preview ends in the agent pressing Call, which dials, and the manifest declares no dialOutcomes to say how a dial ends");
  }
  if (task.expiresInSeconds !== undefined) {
    into.require(task.phase === "pending", "task.pending.expiresInSeconds.unexpected", `${path}.expiresInSeconds`,
      "expiresInSeconds is how long an offer has left, and belongs to a pending task; accepted, there is no offer to run out");
    into.require(isDurationSeconds(task.expiresInSeconds), "task.pending.expiresInSeconds", `${path}.expiresInSeconds`,
      "expiresInSeconds is how long the offer has left: a whole number of seconds, zero or more, counted from this publication");
  }
  if (task.previewEndsInSeconds !== undefined || task.atDeadline !== undefined) {
    into.require(task.phase === "preview", "task.preview.deadline.unexpected", `${path}.previewEndsInSeconds`,
      "previewEndsInSeconds and atDeadline belong to a task in preview; past it there is nothing to wait for");
    if (task.previewEndsInSeconds === undefined) {
      into.add("task.preview.previewEndsInSeconds.required", `${path}.previewEndsInSeconds`, "atDeadline says what happens at a deadline, so there has to be one");
    } else {
      into.require(isDurationSeconds(task.previewEndsInSeconds), "task.preview.previewEndsInSeconds", `${path}.previewEndsInSeconds`,
        "previewEndsInSeconds is how long the preview has left: a whole number of seconds, zero or more, counted from this publication");
    }
    if (task.atDeadline === undefined) {
      into.add("task.preview.atDeadline.required", `${path}.atDeadline`,
        "a preview with a deadline says what happens at it: provider dials, host dials, or waits for the agent -- an agent counting down has to know which");
    } else {
      into.oneOf(task.atDeadline, PREVIEW_DEADLINES, "task.preview.atDeadline", `${path}.atDeadline`);
    }
  }
  const originated = task.phase === "pending" && originatedByTheAgent(task);
  ruleTested("task.acceptance.originated");
  if (task.acceptance !== undefined) {
    into.oneOf(task.acceptance, ACCEPTANCE_MODES, "task.acceptance", `${path}.acceptance`);
    if (task.phase !== "pending") {
      into.add("task.acceptance.unexpected", `${path}.acceptance`, "acceptance is an offer's word; a task past pending has been accepted");
    } else if (originated) {
      into.require(task.acceptance === "automatic", "task.acceptance.originated", `${path}.acceptance`,
        "work the agent originated -- a dial, a connect-back, a call taken over -- was accepted by the command that created it, and says automatic whatever the provisioning");
    } else if (task.acceptance === "device") {
      into.require(task.channel === "voice", "task.acceptance.device.channel", `${path}.acceptance`,
        "device acceptance is a call answered on the handset: voice only");
      into.require(context.phone === undefined || context.phone === "hardphone", "task.acceptance.device.phone", `${path}.acceptance`,
        "device acceptance is the handset answering: a softphone session's agent application sends accept");
    } else if (context.autoAcceptTasks === false) {
      into.add("task.acceptance.unexpected", `${path}.acceptance`,
        "autoAcceptTasks is off, so every task the queue routes requires agent acceptance and a pending task carries no acceptance, unless the handset takes it (device)");
    }
  } else if (originated) {
    into.add("task.acceptance.originated", `${path}.acceptance`,
      "work the agent originated -- a dial, a connect-back, a call taken over -- says acceptance: automatic whatever the provisioning: the command that created it accepted it");
  } else if (task.phase === "pending" && context.autoAcceptTasks === true) {
    into.add("task.acceptance.required", `${path}.acceptance`, "autoAcceptTasks is on, so a pending task states how it is accepted");
  }
  validateTaskDirection(task, context, path, into);
  if (context.member !== true || task.completionMode !== undefined) into.oneOf(task.completionMode, COMPLETION_MODES, "task.completionMode", `${path}.completionMode`);
  if (task.wrapAllowance === undefined) {
    if (context.member !== true) into.require(task.completionMode !== "provider-automatic", "task.wrapAllowance.required",
      `${path}.wrapAllowance`, "provider-automatic completion needs an allowance to act on");
  } else {
    into.require(isDurationSeconds(task.wrapAllowance), "task.wrapAllowance", `${path}.wrapAllowance`,
      "wrapAllowance must be a whole number of seconds, zero or more, or omitted under agent-command");
  }
  if (task.phase === "completing" && task.wrapAllowance !== undefined) {
    if (task.wrapEndsInSeconds === undefined) {
      into.add("task.completing.wrapEndsInSeconds.required", `${path}.wrapEndsInSeconds`,
        "a completing task with a wrap allowance says how much of it is left, so a reloaded agent computer and a lead's screen count down the same number");
    } else {
      into.require(isDurationSeconds(task.wrapEndsInSeconds), "task.completing.wrapEndsInSeconds", `${path}.wrapEndsInSeconds`,
        "wrapEndsInSeconds is how much wrap is left: a whole number of seconds, zero or more, counted from this publication");
    }
  } else if (task.wrapEndsInSeconds !== undefined) {
    into.add("task.completing.wrapEndsInSeconds.unexpected", `${path}.wrapEndsInSeconds`,
      task.phase === "completing" ? "no wrap allowance was stated, so there is nothing to count down" : "wrapEndsInSeconds belongs to a completing task; before the wrap there is nothing to count");
  }
  const overrun = task.phase === "completing" && task.completionMode !== "provider-automatic" && task.wrapEndsInSeconds === 0;
  if (overrun) {
    if (task.wrapOverSeconds === undefined) {
      // A lead's copy may leave the mode out.
      if (task.completionMode === "agent-command") {
        into.add("task.completing.wrapOverSeconds.required", `${path}.wrapOverSeconds`,
          "the expected wrap has run out, so the task says how far over it is: a reloaded agent computer and a lead's screen count on from the same number");
      }
    } else {
      into.require(isDurationSeconds(task.wrapOverSeconds), "task.completing.wrapOverSeconds", `${path}.wrapOverSeconds`,
        "wrapOverSeconds is how far past the expected wrap the task is: a whole number of seconds, zero or more, counted at this publication");
    }
  } else if (task.wrapOverSeconds !== undefined) {
    into.add("task.completing.wrapOverSeconds.unexpected", `${path}.wrapOverSeconds`,
      "wrapOverSeconds belongs to a completing agent-command task whose wrapEndsInSeconds is 0; before the wrap runs out there is nothing over");
  }
  if (task.completingSince !== undefined && task.phase === "completing") {
    into.timestamp(task.completingSince, "task.completingSince", `${path}.completingSince`);
  } else if (task.completingSince !== undefined) {
    into.add("task.completingSince.unexpected", `${path}.completingSince`, "completingSince belongs to a completing task; before the wrap there is nothing to count");
  }
  if (task.externalClosure !== undefined) {
    const closure = task.externalClosure;
    into.require(task.phase === "completing", "task.externalClosure.phase", `${path}.externalClosure`,
      "externalClosure belongs to a task in wrap-up: before the call ends there is nothing for another system to close");
    if (!isPlainObject(closure)) {
      into.add("task.externalClosure.shape", `${path}.externalClosure`, "externalClosure is an object, {} where the system has no name to show");
    } else {
      if (closure.system !== undefined) into.filled(closure.system, "task.externalClosure.system", `${path}.externalClosure.system`,
        "system is the name agents know the closing system by; omit it rather than send it empty");
      for (const key of Object.keys(closure)) into.require(key === "system", "task.externalClosure.field", `${path}.externalClosure.${key}`,
        "unsupported field on externalClosure: the time limit and what happens after it are the provider's own");
    }
  }

  into.require(task.channel === context.channel, "task.channel", `${path}.channel`,
    `a ${context.channel} provider may not publish a ${describeValue(task.channel)} task`);

  if (task.reference !== undefined) {
    into.filled(task.reference, "task.reference", `${path}.reference`, "a reference must not be empty when present");
  }
  if (task.lentFrom !== undefined) {
    if (!isPlainObject(task.lentFrom)) {
      into.add("task.lentFrom.shape", `${path}.lentFrom`, "lentFrom is an object naming the group that lent the work; work not borrowed sends none");
    } else {
      into.filled(task.lentFrom.name, "task.lentFrom.name", `${path}.lentFrom.name`,
        "lentFrom names the group as agents know it; work not borrowed sends no lentFrom");
      for (const key of Object.keys(task.lentFrom)) into.require(key === "name", "task.lentFrom.field", `${path}.lentFrom.${key}`,
        "unsupported field on lentFrom");
    }
  }
  if (task.party !== undefined) validateContactInto(task.party, `${path}.party`, into, context.levels);
  if (context.locked !== undefined && isPlainObject(task.party) && (isLocked(task.party.number) || isLocked(task.party.email))) {
    validateNothingLeaksInto(task, context.locked, path, into);
  }

  if (task.recordings !== undefined) {
    into.require(context.channel === "voice", "recording.task.channel", `${path}.recordings`, "recording is voice-only");
    into.violations.push(...validateRecordings(task.recordings, `${path}.recordings`));
  }
  if (context.member !== true) validateBrowsers(task.browsers, `${path}.browsers`, into);
  validateTaskAttributes(task.attributes, `${path}.attributes`, into, context.levels);
  validateHistory(task.history, `${path}.history`, into, { phase: task.phase, audio: task.audio, channel: context.channel, onCall: task.onCall, direction: task.direction });
  if (context.channel === "voice" && (task.phase === "in-progress" || task.phase === "paused")) {
    into.require(isPlainObject(task.history) && Array.isArray(task.history.steps)
      && task.history.steps.some((entry: unknown) => isPlainObject(entry) && entry.step === "answered"),
    "task.history.answered.required", `${path}.history`,
    "a call under way carries its answered step: the call timer counts from the provider's answer on the provider's clock, and no screen times the call itself");
  }
  validateOnCall(task.onCall, context.channel, `${path}.onCall`, into);
  if (task.phase === "completing" && task.audio === "started") {
    into.add("task.audio.completing", `${path}.audio`,
      "a completing task's interaction audio has ended or never started; it cannot still be started during wrap");
  }
  if (Array.isArray(task.onCall) && task.onCall.length > 0 && (task.phase === "completing" || task.audio === "ended")) {
    into.add("task.onCall.ended", `${path}.onCall`,
      `this interaction is no longer connected (${task.phase === "completing" ? "the task is completing" : "its audio ended"}); clear its onCall view without implying that other channels ended`);
  }
  validateTaskAudio(task, task.audio, context.channel, task.phase, `${path}.audio`, into);
  const conversing = context.channel === "chat" || context.channel === "email";
  if (task.conversation !== undefined) {
    if (into.require(conversing, "conversation.channel", `${path}.conversation`, "a conversation with the party belongs to a chat or an email task")) {
      if (context.channel === "chat") validateChatConversationInto(task.conversation, `${path}.conversation`, task.capabilities, into);
      else validateEmailConversationInto(task.conversation, `${path}.conversation`, task.capabilities, into);
    }
  } else if (conversing && context.member !== true) {
    into.add("conversation.required", `${path}.conversation`, `a ${context.channel} task carries its conversation: what waits, and what is unread`);
  }
  validateLeadAssist(task.leadAssist, context.channel, `${path}.leadAssist`, into);
  validateTakenOver(task.takenOver, context.channel, `${path}.takenOver`, into);

  if (context.member === true) {
    for (const field of ["capabilities", "capabilitySource", "browsers"] as const) {
      if (task[field] !== undefined) into.add("team.member.task.workspace", `${path}.${field}`, `${field} is the member's workspace, and never travels to a lead`);
    }
    return;
  }
  into.oneOf(task.capabilitySource, CAPABILITY_SOURCES, "task.capabilitySource", `${path}.capabilitySource`);
  const capabilities = task.capabilities;
  if (!isPlainObject(capabilities)) {
    into.add("task.capabilities.shape", `${path}.capabilities`, "a task needs a capabilities object");
    return;
  }
  const allowed = isChannel(context.channel) ? TASK_CAPABILITIES[context.channel] : TASK_CAPABILITIES.voice;
  if (Array.isArray(task.browsers) && task.browsers.length > 0 && capabilities.browsers !== true) {
    into.add("task.browsers.capability", `${path}.browsers`, "a task that supplies browsers declares capabilities.browsers");
  }
  if (capabilities.browsers === true && Array.isArray(task.browsers) && task.browsers.length === 0) {
    into.add("task.browsers.required", `${path}.browsers`, "a task that declares capabilities.browsers supplies at least one; with none, omit the capability");
  }
  if (capabilities.outcomes !== undefined) {
    into.require(!(task.completionMode === "provider-automatic" && task.wrapAllowance === 0), "task.outcomes.wrapAllowance", `${path}.capabilities.outcomes`,
      "outcomes are collected in wrap, and provider-automatic with wrapAllowance 0 gives none: publish a wrap or no outcomes");
  }
  for (const [name, declared] of Object.entries(capabilities)) {
    if (declared === undefined) continue;
    if (!allowed.includes(name)) {
      const known = (Object.values(TASK_CAPABILITIES) as readonly (readonly string[])[]).some(names => names.includes(name));
      into.add(known ? "task.capability.channel" : "task.capability.unknown", `${path}.capabilities.${name}`,
        known ? `a ${context.channel} task may not declare ${name}` : `${name} is not a capability a provider declares on any channel`);
      continue;
    }
    if ((DIALLING_CAPABILITIES as readonly string[]).includes(name) && context.dialOutcomesDeclared === false) {
      into.add("task.capability.dialOutcomes.required", `${path}.capabilities.${name}`,
        `${name} dials, and the manifest declares no dialOutcomes to say how a dial ends`);
    }
    if (name === "schedule" && context.calendarDeclared === false) {
      into.add("task.capability.calendar.required", `${path}.capabilities.schedule`,
        "schedule puts a follow-up on the calendar, and the manifest declares no calendar for it to land on");
    }
    if (isLocked(declared)) {
      if (into.require(!(PROVIDED_CAPABILITIES as readonly string[]).includes(name), "task.capability.locked.unexpected",
        `${path}.capabilities.${name}`, `${name} is what the queue provides, not a control anyone locks`)) {
        validateLockedInto(declared, "task.capability.locked", `${path}.capabilities.${name}`, context.levels, into);
      }
      continue;
    }
    switch (name) {
      case "recording": into.violations.push(...validateRecordingPolicy(declared, `${path}.capabilities.recording`)); break;
      case "outcomes": validateOutcomes(declared, `${path}.capabilities.outcomes`, into); break;
      case "custom": validateCustomCapabilities(declared, `${path}.capabilities.custom`, into); break;
      case "addToCall": validateAddToCallCapability(declared, `${path}.capabilities.${name}`, into); break;
      case "newCall": validateNewCallCapability(declared, `${path}.capabilities.${name}`, into); break;
      case "attachments": validateChatAttachmentsCapability(declared, `${path}.capabilities.attachments`, into); break;
      case "transfer": case "invite": validateChatContactsCapability(declared, `${path}.capabilities.${name}`, into); break;
      case "forward": validateForwardCapability(declared, `${path}.capabilities.forward`, into); break;
      case "savedReplies": validateSavedReplies(declared, `${path}.capabilities.savedReplies`, into); break;
      default:
        into.require(declared === true, "task.capability.value", `${path}.capabilities.${name}`,
          `${name} is declared by presence: send true or omit it`);
    }
  }
}

// ---------------------------------------------------------------------------
// Breaks, team, snapshot.
// ---------------------------------------------------------------------------

/** A lead's prompt, as the member's break state or the lead's team list carries it. */
function validatePendingPromptInto(value: unknown, path: string, into: Collector, reasons: unknown, member: boolean): void {
  if (!isPlainObject(value)) { into.add("break.pendingPrompt.shape", path, "a prompt must be an object; with no prompt, send none"); return; }
  into.filled(value.id, "break.pendingPrompt.id", `${path}.id`, "a prompt needs an id: the answer names it");
  into.require(isUserId(value.by), "break.pendingPrompt.by", `${path}.by`, "a prompt names the lead who prompted it, by user id");
  if (value.reason !== undefined) into.filled(value.reason, "break.pendingPrompt.reason", `${path}.reason`, "a reason must not be empty when present");
  if (value.durationSeconds !== undefined) into.require(isDurationSeconds(value.durationSeconds) && (value.durationSeconds as number) > 0,
    "break.pendingPrompt.durationSeconds", `${path}.durationSeconds`, "durationSeconds is how long the lead expects: a whole number of seconds, more than zero");
  into.timestamp(value.since, "break.pendingPrompt.since", `${path}.since`);
  if (member && value.declinedAt !== undefined) into.timestamp(value.declinedAt, "break.pendingPrompt.declinedAt", `${path}.declinedAt`);
  const fields = ["id", "by", "reasonId", "reason", "durationSeconds", "since", ...(member ? ["declinedAt"] : [])];
  for (const key of Object.keys(value)) into.require(fields.includes(key), "break.pendingPrompt.field", `${path}.${key}`, "unsupported field on a prompt");
  // The lead's list carries no reason codes; the member's own break state does.
  if (member) return;
  if (reasons === undefined) {
    into.require(value.reasonId === undefined, "break.pendingPrompt.reasonId", `${path}.reasonId`, "no reason codes are published, so a prompt names none");
    return;
  }
  const list = Array.isArray(reasons) ? reasons : [];
  const named = list.find((r: unknown) => isPlainObject(r) && r.id === value.reasonId);
  into.require(isPlainObject(named), "break.pendingPrompt.reasonId", `${path}.reasonId`, "a prompt names one of the published reasons: the break it prompts is on it");
  into.require(!(isPlainObject(named) && named.providerOnly === true), "break.pendingPrompt.reasonId.providerOnly", `${path}.reasonId`,
    "this reason is the provider's own: the platform puts the agent on it, and a lead does not prompt it");
}

/** A provider's ban on the agent: who placed it, the words why, and what is left of it. */
export function validateBan(value: unknown, path = "ban"): ProtocolViolation[] {
  const into = new Collector();
  validateBanInto(value, path, into);
  return into.violations;
}

function validateBanInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) { into.add("ban.shape", path, "a ban must be an object; with no ban, send none"); return; }
  into.require(isUserId(value.by) || value.by === "provider", "ban.by", `${path}.by`, "a ban says who placed it: the lead by user id, or provider where the platform did");
  if (value.reason !== undefined) into.filled(value.reason, "ban.reason", `${path}.reason`, "a reason must not be empty when present");
  if (value.endsInSeconds !== undefined) into.require(isDurationSeconds(value.endsInSeconds), "ban.endsInSeconds", `${path}.endsInSeconds`,
    "endsInSeconds is how long the ban has left: a whole number of seconds, zero or more, counted from this publication");
  for (const key of Object.keys(value)) into.require(["by", "reason", "endsInSeconds"].includes(key), "ban.field", `${path}.${key}`, "unsupported field on a ban");
}

/** Checks break status against the full currently retained task set, after a transaction. */
export function validateBreakStatus(state: unknown, tasks: unknown, path = "snapshot"): ProtocolViolation[] {
  const into = new Collector();
  validateBreakState(state, `${path}.break`, into);
  into.require(Array.isArray(tasks), "break.tasks.shape", `${path}.tasks`, "the complete current task list is required");
  if (Array.isArray(tasks)) tasks.forEach((task: unknown, index: number) => {
    into.require(isPlainObject(task), "break.task.shape", `${path}.tasks[${index}]`, "each retained task must be an object");
  });
  ruleTested("break.starting-after-task.tasks");
  if (isPlainObject(state) && state.status === "starting-after-task"
    && Array.isArray(tasks) && tasks.length === 0) {
    into.add("break.starting-after-task.tasks", `${path}.break.status`,
      "a break starting after the task waits on a task, and the snapshot carries none: with nothing outstanding the break is on-break");
  }
  if (isPlainObject(state) && state.status === "on-break"
    && Array.isArray(tasks) && tasks.length > 0) {
    const takenOver = tasks.every((task: unknown) => isPlainObject(task) && task.takenOver !== undefined);
    if (!takenOver) {
      into.add("break.on-break.tasks", `${path}.tasks`,
        "a break in effect holds no task: it begins when the work ends, and until then the state is starting-after-task; the one exception is a call a lead took over");
    }
  }

  return into.violations;
}

/**
 * Checks a lead command before dispatch against the current authentication, transport and team member
 * list. The provider must still recheck the target and state atomically.
 */
export function validateTeamCommand(request: unknown, context: unknown, path = "teamCommand"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(context) || !isPlainObject(request) || !isPlainObject(request.command)) {
    into.add("team.command.shape", path, "a command and current authentication/transport/team context are required");
    return into.violations;
  }
  const auth = isPlainObject(context.authentication) ? context.authentication : {};
  into.violations.push(...validateAuthenticationState(auth, `${path}.authentication`, { levels: contextLevels(context, "team.command.levels", path, into) }));
  const caps = isPlainObject(auth.capabilities) ? auth.capabilities : {};
  into.require((auth.status === "authenticated" || auth.status === "refreshing") && context.transport === "active",
    "team.command.connection", path, "lead commands require a live session and active transport");
  const lead = isPlainObject(caps.lead) ? caps.lead : undefined;
  into.require(lead !== undefined, "team.command.capability", path, "the session must declare lead");
  const command = request.command;
  const member = ["type", "memberId", "assignmentId"];
  const allowed: Record<string, readonly string[]> = {
    "lead-features": ["type", "enabled"],
    "decide-break-request": ["type", "memberId", "decision", "reason"], "set-break-policy": ["type", "policy"],
    "prompt-break": ["type", "memberId", "reasonId", "reason", "durationSeconds"], "withdraw-prompt": ["type", "memberId"],
    ban: ["type", "memberId", "reason", "durationSeconds"], "lift-ban": ["type", "memberId"],
    join: member, decline: [...member, "reason"], listen: member, coach: member, "join-call": member, leave: member, "take-over-call": member,
    "set-policy": ["type", "capability", "setting"],
  };
  const fields = typeof command.type === "string" && Object.hasOwn(allowed, command.type) ? allowed[command.type] : undefined;
  if (!fields) { into.add("team.command.type", path, `unknown lead command: ${describeValue(command.type)}`); return into.violations; }
  // Every lead switches the feature and leaves a call; every other command is the lead capability it needs.
  const needs = Object.hasOwn(LEAD_COMMAND_CAPABILITY, command.type as string)
    ? LEAD_COMMAND_CAPABILITY[command.type as keyof typeof LEAD_COMMAND_CAPABILITY] : undefined;
  if (needs !== undefined && lead !== undefined) {
    into.require(lead[needs] === true, "team.command.notGranted", path,
      `${describeValue(command.type)} needs the lead capability ${needs}, which this lead does not hold`);
  }
  for (const key of Object.keys(request)) into.require(key === "command", "team.request.field", `${path}.${key}`, "only command is supported");
  for (const key of Object.keys(command)) into.require(fields.includes(key), "team.command.field", `${path}.${key}`, "field is not supported for this command");
  if (command.durationSeconds !== undefined) into.require(isDurationSeconds(command.durationSeconds) && (command.durationSeconds as number) > 0,
    "team.command.durationSeconds", `${path}.durationSeconds`, "durationSeconds must be a whole number of seconds, more than zero");
  if (command.reasonId !== undefined) into.filled(command.reasonId, "team.command.reasonId", path, "reasonId must not be empty");
  if (command.reason !== undefined) into.filled(command.reason, "team.command.reason", path, "reason must not be empty");
  if (command.type === "lead-features") {
    into.require(typeof command.enabled === "boolean", "team.command.enabled", `${path}.enabled`, "lead-features says on or off, as a boolean");
    return into.violations;
  }
  if (command.type === "set-break-policy") {
    into.require(["approval-required", "automatically-approved", "requests-suspended"].includes(command.policy as string), "team.command.policy", path, "unknown break policy");
    return into.violations;
  }
  if (command.type === "set-policy") {
    into.require(typeof command.capability === "string" && (POLICY_KEYS.has(command.capability) || /^skill:.+$/.test(command.capability)),
      "team.command.capability.key", `${path}.capability`, "a policy names a task control, dial, or a skill");
    if (into.oneOf(command.setting, POLICY_SETTINGS, "team.command.setting", `${path}.setting`)) {
      into.require(command.setting !== "person" || (typeof command.capability === "string" && PERSON_SETTABLE.test(command.capability)),
        "team.command.setting.person", `${path}.setting`, "only hold and skills may be left to the person");
    }
    return into.violations;
  }
  into.filled(command.memberId, "team.command.member", path, "name the target member");
  const team = isPlainObject(context.team) ? context.team : {};
  const members = Array.isArray(team.members) ? team.members : [];
  const target = members.find((m: unknown) => isPlainObject(m) && m.id === command.memberId);
  const self = isPlainObject(auth.identity) ? auth.identity.id : undefined;
  into.require(isPlainObject(target) && command.memberId !== self, "team.command.member", path,
    "the target must be another member of the current team member list");
  if (command.assignmentId !== undefined) {
    into.require(isAssignmentId(command.assignmentId), "team.command.assignmentId", `${path}.assignmentId`, "an assignment id must be non-empty when present");
    const tasks = isPlainObject(target) && Array.isArray(target.tasks) ? target.tasks : undefined;
    if (tasks !== undefined) into.require(tasks.some((task: unknown) => isPlainObject(task) && task.assignmentId === command.assignmentId),
      "team.command.assignmentId.unknown", `${path}.assignmentId`, "the assignment named is not one the team member list shows the member holding");
  }
  if (command.type === "ban") {
    into.require(!(isPlainObject(target) && target.ban !== undefined), "team.command.ban.standing", path,
      "this member is banned already: lift the ban before placing another");
  } else if (command.type === "lift-ban") {
    const ban = isPlainObject(target) ? target.ban : undefined;
    into.require(ban !== undefined, "team.command.liftBan", path,
      "lift a ban the team member list shows on the member, and this member has none");
    // The platform lifts a ban it placed itself, such as a phone that will not register.
    into.require(!(isPlainObject(ban) && ban.by === "provider"), "team.command.liftBan.provider", path,
      "the platform placed this ban, and it lifts it: a lead lifts a ban a lead placed");
  } else if (command.type === "withdraw-prompt") {
    into.require(isPlainObject(target) && target.pendingPrompt !== undefined, "team.command.withdrawPrompt", path,
      "withdraw a prompt the team member list shows on the member, and this member has none");
  } else if (command.type === "decide-break-request") {
    into.require(command.decision === "granted" || command.decision === "denied", "team.command.decision", path, "decide granted or denied");
    into.require(isPlainObject(target) && target.break === "awaiting-approval", "team.command.awaiting", path,
      "decide only a currently awaiting-approval request");
  } else if (command.type === "prompt-break") {
    // One ask at a time, to a member with no break of their own under way; a declined one is replaced.
    const asked = isPlainObject(target) && isPlainObject(target.pendingPrompt) ? target.pendingPrompt : undefined;
    into.require(asked === undefined || asked.declinedAt !== undefined, "team.command.promptBreak.standing", path,
      "this member has a prompt standing: withdraw it, or wait for the answer, before prompting again");
    into.require(isPlainObject(target) && target.break === undefined && target.ban === undefined
      && !["on-break", "banned", "tools-not-ready", "signed-out"].includes(target.availability as string),
      "team.command.promptBreak.member", path, "prompt a member who is signed in, not banned, with nothing in effect and no break of their own under way");
    validateBreakState(context.memberBreak, `${path}.memberBreak`, into);
    const state = isPlainObject(context.memberBreak) ? context.memberBreak : {};
    const reasons = Array.isArray(state.reasons) ? state.reasons : [];
    into.require(state.reasons === undefined ? command.reasonId === undefined : reasons.some((r: unknown) => isPlainObject(r) && r.id === command.reasonId),
      "team.command.reasonId", path, "prompt-break names one of the target's currently published reason codes");
    into.require(!reasons.some((r: unknown) => isPlainObject(r) && r.id === command.reasonId && r.providerOnly === true),
      "team.command.reasonId.providerOnly", path, "this reason is the provider's own: the platform puts a member on it, and a lead does not prompt it");
  } else if (command.type === "join" || command.type === "decline") {
    const asked = isPlainObject(target) && isPlainObject(target.request) ? target.request : undefined;
    into.require(asked !== undefined && (command.assignmentId === undefined || asked.assignmentId === command.assignmentId),
      "team.command.request", path, `${command.type} answers a request the team member list carries on the member, and this member has none`);
  } else if (command.type === "coach" || command.type === "join-call" || command.type === "leave") {
    // Every lead's entry is on the member; the one this command moves is the signed-in lead's.
    into.require(isPlainObject(target) && Array.isArray(target.listening) && target.listening.some((entry: unknown) => isPlainObject(entry) && entry.leadId === self),
      "team.command.listening", path, `${command.type} needs this lead on this member's call: the team member list shows listening on them naming this lead`);
  }
  return into.violations;
}

/** The four agent break methods; this is a validation API, not a wire command. */
export type BreakMethod = "requestBreak" | "commitBreak" | "cancelBreak" | "endBreak" | "answerPrompt";

/** Validate immediately before dispatch against current provider state; the provider must still recheck atomically. */
export function validateBreakCommand(method: BreakMethod, request: unknown, state: unknown,
  context: unknown, path = "breakCommand"): ProtocolViolation[] {
  const into = new Collector();
  validateBreakState(state, `${path}.state`, into);
  if (!isPlainObject(context)) {
    into.add("break.command.context", path, "current authentication and transport are required");
    return into.violations;
  }
  into.violations.push(...validateAuthenticationState(context.authentication, `${path}.authentication`, { levels: contextLevels(context, "break.command.levels", path, into) }));
  const auth = isPlainObject(context.authentication) ? context.authentication : {};
  into.require(auth.status === "authenticated" || auth.status === "refreshing", "break.command.authentication", path,
    "break commands require a live authenticated session");
  into.require(isPlainObject(auth.capabilities) && auth.capabilities.breaks === true, "break.command.capability", path,
    "the session must declare breaks");
  into.require(context.transport === "active", "break.command.transport", path, "break commands require active transport");
  if (!["requestBreak", "commitBreak", "cancelBreak", "endBreak", "answerPrompt"].includes(method)) {
    into.add("break.command.method", path, "unknown break method");
    return into.violations;
  }
  if (!isPlainObject(state) || into.violations.length) return into.violations;
  const status = state.status;
  if (method === "requestBreak") {
    into.require(status === "not-requested", "break.command.request.pending", path, "a new request starts only from not-requested");
    if (!isPlainObject(request)) {
      into.add("break.request.shape", path, "requestBreak takes a request object");
      return into.violations;
    }
    for (const key of Object.keys(request)) into.require(key === "reason" || key === "reasonId",
      "break.request.field", `${path}.${key}`, "a break request carries only reason and reasonId");
    for (const key of ["reason", "reasonId"]) if (request[key] !== undefined)
      into.filled(request[key], `break.request.${key}`, `${path}.${key}`, "a supplied reason must not be empty");
    const reasons = Array.isArray(state.reasons) ? state.reasons : [];
    const selected = reasons.find((r: unknown) => isPlainObject(r) && r.id === request.reasonId);
    if (state.reasons !== undefined) into.require(selected !== undefined, "break.request.reasonId", path,
      "choose a currently published reasonId; free text is not a substitute");
    else into.require(request.reasonId === undefined, "break.request.reasonId.unexpected", path, "no reason codes were published");
    into.require(!(isPlainObject(selected) && selected.providerOnly === true), "break.request.reasonId.providerOnly", path,
      "this reason is the provider's own: it puts the agent on it, and nobody asks for it");
    into.require(state.canRequestBreak === true || (isPlainObject(selected) && selected.alwaysAvailable === true),
      "break.request.canRequestBreak", path, "asking is disabled except for the selected alwaysAvailable reason");
  } else if (method === "answerPrompt") {
    if (!isPlainObject(request)) { into.add("break.answer.shape", path, "answerPrompt takes the prompt's id and the answer"); return into.violations; }
    for (const key of Object.keys(request)) into.require(key === "promptId" || key === "answer", "break.answer.field", `${path}.${key}`, "an answer carries only promptId and answer");
    into.require(request.answer === "accepted" || request.answer === "declined", "break.answer.answer", `${path}.answer`, "answer accepted or declined");
    into.require(isPlainObject(state.pendingPrompt) && state.pendingPrompt.id === request.promptId, "break.command.answer.prompt", path,
      "answer the prompt the break state carries: this one is not standing");
  } else {
    into.require(request === undefined, "break.command.arguments", path, "this break method takes no arguments");
    if (method === "commitBreak") into.require(status === "granted" || status === "starting-after-task" || status === "on-break",
      "break.command.commit.grant", path, "commit requires a grant; repeated committed state is idempotent");
    if (method === "cancelBreak") into.require(status === "awaiting-approval" || status === "granted",
      "break.command.cancel.precommit", path, "cancel only a pre-commit request; a raced commit requires commit recovery");
    if (method === "endBreak") {
      into.require(status === "starting-after-task" || status === "on-break", "break.command.end.started", path,
        "end a committed break, including a returning provider still finishing work");
      into.require(state.type === undefined || state.type === "break", "break.command.end.type", path,
        state.type === "ban" ? "a ban is lifted, never ended by the agent" : "the platform ends tools not ready when the tools are ready");
    }
  }
  return into.violations;
}

/**
 * Checks a transition between two complete break states in one provider session's ordered event stream.
 * Not a freshness check: validate a fresh snapshot separately, as a new baseline.
 */
export function validateBreakTransition(before: unknown, after: unknown, path = "break"): ProtocolViolation[] {
  const into = new Collector();
  validateBreakState(before, `${path}.before`, into);
  validateBreakState(after, `${path}.after`, into);
  if (into.violations.length || !isPlainObject(before) || !isPlainObject(after)) return into.violations;
  const from = before.status as BreakStatus;
  const to = after.status as BreakStatus;
  const committed = to === "starting-after-task" || to === "on-break";
  const reasons = Array.isArray(after.reasons) ? after.reasons : [];
  const placed = reasons.some((r: unknown) => isPlainObject(r) && r.id === after.activeReasonId && r.providerOnly === true);
  if (committed && after.type === "break" && before.type !== "break" && from !== "granted" && !placed) {
    into.add("stream.breakState.commitBeforeGrant", `${path}.after.status`,
      `the agent's own break follows a commit, and a commit follows granted; the break stood at ${from}${before.type === undefined ? "" : `, ${String(before.type)}`}`);
  }
  const backwards =
    (from === "on-break" && (to === "awaiting-approval" || to === "granted" || to === "starting-after-task")) ||
    (from === "starting-after-task" && (to === "awaiting-approval" || to === "granted")) ||
    (from === "granted" && to === "awaiting-approval");
  if (backwards) into.add("stream.breakState.backwards", `${path}.after.status`,
    `a break does not go from ${from} back to ${to}; a new request passes through not-requested`);
  return into.violations;
}

function validateBreakState(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("break.shape", path, "break state must be an object");
    return;
  }
  into.oneOf(value.status, BREAK_APPROVALS, "break.status", `${path}.status`);
  into.require(typeof value.canRequestBreak === "boolean", "break.canRequestBreak", `${path}.canRequestBreak`, "canRequestBreak says whether the agent may ask for a break: a boolean");

  for (const field of ["requestUnavailableReason", "decisionReason"] as const) {
    if (value[field] !== undefined) {
      into.filled(value[field], `break.${field}`, `${path}.${field}`, `${field} must not be empty when present`);
    }
  }
  if (value.requestUnavailableReason !== undefined) {
    into.require(value.canRequestBreak !== true, "break.requestUnavailableReason.canRequestBreak", `${path}.requestUnavailableReason`,
      "requestUnavailableReason is shown when canRequestBreak is false; omit it while the agent may ask");
  }
  if (value.retryRequestInSeconds !== undefined) {
    into.require(isDurationSeconds(value.retryRequestInSeconds), "break.retryRequestInSeconds", `${path}.retryRequestInSeconds`,
      "retryRequestInSeconds must be a whole number of seconds, zero or more, when present");
  }
  if (value.activeReasonId !== undefined) {
    into.filled(value.activeReasonId, "break.activeReasonId", `${path}.activeReasonId`,
      "activeReasonId must not be empty when present");
    into.require(value.status !== "not-requested", "break.activeReasonId.status", `${path}.activeReasonId`,
      "activeReasonId must be omitted when no break is requested or in effect");
  }
  // A break in effect says which kind it is, and only a ban carries a ban's terms.
  const committed = value.status === "on-break" || value.status === "starting-after-task";
  if (value.type !== undefined) {
    into.oneOf(value.type, BREAK_TYPES, "break.type", `${path}.type`);
    into.require(committed, "break.type.status", `${path}.type`, "type says what a break in effect is: with no break in effect, send none");
  } else {
    into.require(!committed, "break.type.required", `${path}.type`, `a break ${describeValue(value.status)} says which kind it is: break, ban or tools-not-ready`);
  }
  if (value.ban !== undefined) {
    validateBanInto(value.ban, `${path}.ban`, into);
    into.require(value.type === "ban", "break.ban.type", `${path}.ban`, "a ban's terms travel with type ban, and only with it");
  } else {
    into.require(value.type !== "ban", "break.ban.required", `${path}.ban`, "a ban says who placed it: send its terms as ban");
  }
  if (value.since !== undefined) {
    into.timestamp(value.since, "break.since", `${path}.since`);
    into.require(value.status === "on-break", "break.since.status", `${path}.since`,
      `since is when the break in effect began: send it with on-break alone, not ${describeValue(value.status)}`);
  }
  if (value.reason !== undefined) {
    into.filled(value.reason, "break.reason", `${path}.reason`, "the agent's words must not be empty when present");
    into.require(value.status !== "not-requested", "break.reason.status", `${path}.reason`,
      "reason restates the agent's words while their break is requested or in effect: with none, send none");
    into.require(value.type !== "ban" && value.type !== "tools-not-ready", "break.reason.type", `${path}.reason`,
      "reason is the agent's words for their own break; a ban's words are ban.reason, and tools not ready has none");
  }
  // A lead's prompt stands only while the agent has no break of their own under way.
  if (value.pendingPrompt !== undefined) {
    validatePendingPromptInto(value.pendingPrompt, `${path}.pendingPrompt`, into, value.reasons, false);
    into.require(value.status === "not-requested", "break.pendingPrompt.status", `${path}.pendingPrompt`,
      `a prompt stands only beside not-requested: a break ${describeValue(value.status)} answers or overtakes it`);
  }

  if (value.reasons === undefined) return;
  if (!Array.isArray(value.reasons)) {
    into.add("break.reasons.shape", `${path}.reasons`, "break reasons must be an array when present");
    return;
  }
  if (value.reasons.length === 0) {
    into.add("break.reasons.empty", `${path}.reasons`, "a provider that defines no reasons omits the field rather than publishing an empty list");
  }
  const seen = new Set<string>();
  value.reasons.forEach((reason: unknown, index: number) => {
    const at = `${path}.reasons[${index}]`;
    if (!isPlainObject(reason)) {
      into.add("break.reason.shape", at, "each break reason must be an object");
      return;
    }
    if (into.filled(reason.id, "break.reason.id", `${at}.id`, "a break reason needs an id")) {
      if (seen.has(reason.id as string)) into.add("break.reason.unique", `${at}.id`, `duplicate break reason id: ${reason.id}`);
      seen.add(reason.id as string);
    }
    into.filled(reason.label, "break.reason.label", `${at}.label`, "a break reason needs a label");
    if (reason.kind !== undefined) into.oneOf(reason.kind, BREAK_KINDS, "break.reason.kind", `${at}.kind`);
    if (reason.alwaysAvailable !== undefined) {
      into.require(reason.alwaysAvailable === true, "break.reason.alwaysAvailable", `${at}.alwaysAvailable`,
        "alwaysAvailable is declared by presence: send true or omit it");
    }
    if (reason.providerOnly !== undefined) {
      into.require(reason.providerOnly === true, "break.reason.providerOnly", `${at}.providerOnly`,
        "providerOnly is declared by presence: send true or omit it");
      // Nobody may ask for the provider's own reason, so nothing can keep it on offer.
      into.require(reason.alwaysAvailable === undefined, "break.reason.providerOnly.alwaysAvailable", `${at}.alwaysAvailable`,
        "a providerOnly reason is offered to nobody, so it cannot be alwaysAvailable");
    }
  });
  if (typeof value.activeReasonId === "string" && value.activeReasonId.length > 0) {
    into.require(seen.has(value.activeReasonId), "break.activeReasonId.known", `${path}.activeReasonId`,
      `activeReasonId names a reason the provider did not publish: ${value.activeReasonId}`);
    const active = value.reasons.find((r: unknown) => isPlainObject(r) && r.id === value.activeReasonId);
    const own = isPlainObject(active) && active.providerOnly === true;
    if (value.type === "tools-not-ready") into.require(own || active === undefined, "break.activeReasonId.toolsNotReady", `${path}.activeReasonId`,
      "tools not ready is on one of the platform's own reasons, marked providerOnly");
    into.require(value.type !== "ban", "break.activeReasonId.ban", `${path}.activeReasonId`, "a ban says why in ban.reason, and names no break reason");
  }
  ruleTested("break.activeReasonId.required");
  if (seen.size > 0 && (value.status === "on-break" || value.status === "starting-after-task") && value.type !== "ban") {
    into.require(typeof value.activeReasonId === "string" && value.activeReasonId.length > 0, "break.activeReasonId.required", `${path}.activeReasonId`,
      `a break ${describeValue(value.status)} on a provider that publishes reasons names the one it is on`);
  }
}

/** Who is reading what the adapter published; given it, validators also check what the session may receive. */
export interface ReaderContext {
  /** The signed-in agent, `AuthenticationState.identity.id`; a lead never appears in their own team list. */
  self?: UserId;
  /** The user's `AuthenticationState.capabilities`; only a lead's snapshot carries a team member list. */
  capabilities?: UserCapabilities;
  /** The level ids the manifest declares. `validateSnapshot` and `validateEventEnvelope` take them from the manifest unless given. */
  levels?: readonly string[];
  /** The session's `sessionId`. A snapshot or event naming another belongs to a session that is gone. */
  sessionId?: string;
  /** The phone the host chose at connect, `ConnectContext.phone`. Absent, unchecked. */
  phone?: Phone;
  /** Whether the lead has the team feature on, as last told to the provider. Absent, unchecked. */
  leadFeatures?: boolean;
  /** The provider's channel, for a member's task that states none. Filled from the manifest by `validateSnapshot` and `validateEventEnvelope`. */
  channel?: Channel;
  /** Values the queue locked on this session's tasks, which no other field of a locked party's task may carry (`task.locked.leak`). Absent, unchecked. */
  locked?: readonly string[];
  /** `ConnectContext.autoAcceptTasks` as sent: whether a pending task states its `acceptance`. Unknown to a caller without the context, and then unchecked. */
  autoAcceptTasks?: boolean;
}

/** What a team member list is validated against: the reader, and the levels the manifest declares. */
export type TeamValidationContext = ReaderContext & { levels: readonly string[] };

export function validateTeamMembers(teamMembers: unknown, path: string, context: TeamValidationContext): ProtocolViolation[] {
  const into = new Collector();
  validateTeamMembersInto(teamMembers, path, context, into);
  return into.violations;
}

function validateTeamMembersInto(teamMembers: unknown, path: string, context: TeamValidationContext, into: Collector): void {
  if (!isPlainObject(teamMembers)) {
    into.add("team.shape", path, "a team member list must be an object");
    return;
  }
  if (context.capabilities !== undefined && context.capabilities.lead === undefined) {
    into.add("team.unentitled", path,
      "a team member list published to a user whose capabilities do not include lead: the user's capabilities are the permission");
  }
  // Policies are present where the provider offers policy control, absent where it does not.
  if (teamMembers.policies !== undefined) validateTeamPoliciesInto(teamMembers.policies, `${path}.policies`, into, context.levels);
  if (!Array.isArray(teamMembers.members)) {
    into.add("team.members.shape", `${path}.members`, "a team member list must carry a members array");
    return;
  }
  const seen = new Set<string>();
  teamMembers.members.forEach((member: unknown, index: number) => {
    const at = `${path}.members[${index}]`;
    if (isPlainObject(member) && isUserId(member.id)) {
      if (seen.has(member.id as string)) into.add("team.member.unique", `${at}.id`, `duplicate team member: ${member.id}`);
      seen.add(member.id as string);
    }
    validateTeamMemberInto(member, at, context, into);
  });
  // One member's call at a time, per lead.
  const onCalls = new Map<string, number>();
  for (const member of teamMembers.members) {
    if (!isPlainObject(member) || !Array.isArray(member.listening)) continue;
    const leads = new Set(member.listening.filter(isPlainObject).map(entry => entry.leadId).filter((id): id is string => typeof id === "string"));
    for (const leadId of leads) onCalls.set(leadId, (onCalls.get(leadId) ?? 0) + 1);
  }
  for (const [leadId, count] of onCalls) {
    if (count > 1) into.add("team.listening.single", `${path}.members`, `${leadId} is on ${count} members' calls: a lead is on one member's call at a time`);
  }
}

/** One member as the lead sees them, whole: on the list, and on `team-member-updated` alone. */
export function validateTeamMember(member: unknown, path: string, context: TeamValidationContext): ProtocolViolation[] {
  const into = new Collector();
  validateTeamMemberInto(member, path, context, into);
  return into.violations;
}

function validateTeamMemberInto(member: unknown, at: string, context: TeamValidationContext, into: Collector): void {
  if (!isPlainObject(member)) {
    into.add("team.member.shape", at, "each team member must be an object");
    return;
  }
  if (into.require(isUserId(member.id), "team.member.id", `${at}.id`, "a team member needs a user id")) {
    into.require(member.id !== context.self, "team.member.self", `${at}.id`,
      "the team member list carries the agent it is published to: a lead does not report to themself");
  }
  into.oneOf(member.availability, TEAM_AVAILABILITIES, "team.member.availability", `${at}.availability`);
  if (member.since !== undefined) into.timestamp(member.since, "team.member.since", `${at}.since`);
  if (member.breakReasonId !== undefined) {
    into.filled(member.breakReasonId, "team.member.breakReasonId", `${at}.breakReasonId`, "breakReasonId names a published break reason: non-empty when present");
    into.require(member.availability === "on-break" || member.availability === "tools-not-ready", "team.member.breakReasonId.availability", `${at}.breakReasonId`,
      "a member is on a reason only while on a break or with tools not ready");
  }
  if (member.break !== undefined) {
    // Only an outstanding request appears here.
    if (into.oneOf(member.break, MEMBER_BREAKS, "team.member.break", `${at}.break`)) {
      into.require(member.availability !== "signed-out" && member.availability !== "on-break", "team.member.break.availability",
        `${at}.break`, "a member on a break or signed out has no request outstanding");
    }
  }
  // The member's open tasks, as the lead sees them: trimmed by the provider, held to the task rules otherwise.
  if (member.tasks !== undefined) {
    if (!Array.isArray(member.tasks)) {
      into.add("team.member.tasks.shape", `${at}.tasks`, "a member's tasks are an array: [] when they hold none, omitted only where the provider cannot see them");
    } else {
      const held = new Set<string>();
      member.tasks.forEach((task: unknown, index: number) => {
        const channel = isPlainObject(task) && typeof task.channel === "string" && isChannel(task.channel) ? task.channel : context.channel ?? "voice";
        validateTaskInto(task, { channel, levels: context.levels, member: true, locked: context.locked }, `${at}.tasks[${index}]`, into);
        if (isPlainObject(task) && isAssignmentId(task.assignmentId)) {
          if (held.has(task.assignmentId as string)) into.add("team.member.tasks.unique", `${at}.tasks[${index}].assignmentId`, `duplicate assignment on one member: ${task.assignmentId}`);
          held.add(task.assignmentId as string);
        }
      });
      into.require(member.availability !== "signed-out" || member.tasks.length === 0, "team.member.tasks.availability", `${at}.tasks`,
        "a member signed out holds no task");
    }
  }
  // Every lead on this member's call, in the mode they are heard, published to every lead alike.
  if (member.listening !== undefined) {
    if (!Array.isArray(member.listening)) {
      into.add("team.member.listening.shape", `${at}.listening`, "listening is an array of the leads on the member's call: absent while none is");
    } else {
      into.require(member.listening.length > 0, "team.member.listening.empty", `${at}.listening`, "nobody on the call is absence, not an empty list");
      const leads = new Set<string>();
      member.listening.forEach((entry: unknown, index: number) => {
        const here = `${at}.listening[${index}]`;
        if (!isPlainObject(entry)) { into.add("team.member.listening.entry", here, "each listening entry must be an object"); return; }
        if (into.require(isUserId(entry.leadId), "team.member.listening.leadId", `${here}.leadId`, "a listening entry names the lead on the call, by user id")) {
          if (leads.has(entry.leadId as string)) into.add("team.member.listening.unique", `${here}.leadId`, `${entry.leadId} is listed twice on one member: a lead is on a member's call once`);
          leads.add(entry.leadId as string);
        }
        const task = Array.isArray(member.tasks) ? member.tasks.find((task: unknown) => isPlainObject(task) && task.assignmentId === entry.assignmentId) : undefined;
        if (into.require(isAssignmentId(entry.assignmentId), "team.member.listening.assignmentId", `${here}.assignmentId`,
          "a listening entry names which of the member's calls the lead is on: the application opens its own audio on it") && Array.isArray(member.tasks)) {
          into.require(task !== undefined, "team.member.listening.assignment", `${here}.assignmentId`, "the call the lead is on is one the member's tasks carry");
        }
        if (into.oneOf(entry.mode, LISTENING_MODES, "team.member.listening.mode", `${here}.mode`)
          && isPlainObject(task) && Array.isArray(task.onCall) && isUserId(entry.leadId)) {
          // A heard lead is in the member's room, marked coaching when only the member hears them; a silent lead is not.
          const inRoom = task.onCall.find((who: unknown) => isPlainObject(who) && who.role === "agent" && who.userId === entry.leadId);
          const coaching = isPlainObject(inRoom) && inRoom.coaching === true;
          if (entry.mode === "join-call") {
            into.require(inRoom !== undefined && !coaching, "team.member.listening.heard", `${here}.mode`,
              `${entry.leadId} has joined the call and is heard by everyone, so the task's onCall carries them as an agent, not coaching`);
          } else if (entry.mode === "coach") {
            into.require(coaching, "team.member.listening.coaching", `${here}.mode`,
              `${entry.leadId} is coaching and the member hears them, so the task's onCall carries them as an agent marked coaching`);
          } else {
            into.require(inRoom === undefined, "team.member.listening.silent", `${here}.mode`,
              `${entry.leadId} is listening in silence, so the task's onCall does not carry them`);
          }
        }
        into.timestamp(entry.since, "team.member.listening.since", `${here}.since`);
      });
    }
  }
  if (member.shift !== undefined) validateShiftInto(member.shift, `${at}.shift`, into, "team.member.shift");
  if (member.phone !== undefined) validatePhoneStateInto(member.phone, `${at}.phone`, {}, into);
  if (member.ban !== undefined) {
    validateBanInto(member.ban, `${at}.ban`, into);
    into.require(member.availability === "banned" || member.availability === "on-task" || member.availability === "signed-out",
      "team.member.ban.availability", `${at}.availability`, "a banned member is banned, on-task with a task in hand, or signed-out");
  } else {
    into.require(member.availability !== "banned", "team.member.ban.required", `${at}.availability`, "a member shown as banned carries the ban");
  }
  if (member.pendingPrompt !== undefined) {
    validatePendingPromptInto(member.pendingPrompt, `${at}.pendingPrompt`, into, undefined, true);
    if (isPlainObject(member.pendingPrompt) && member.pendingPrompt.declinedAt === undefined) {
      into.require(member.break === undefined && member.availability !== "on-break" && member.availability !== "signed-out",
        "team.member.pendingPrompt.standing", `${at}.pendingPrompt`, "a prompt stands only for a member signed in with no break of their own: a break or a sign-out ends it");
    }
  }
  if (member.nextCall !== undefined) validateNextCallInto(member.nextCall, `${at}.nextCall`, into);
  if (member.linedUp !== undefined) validateLinedUpInto(member.linedUp, `${at}.linedUp`, into, context.levels);
  // The member's standing ask for a lead, on one of the calls they hold.
  if (member.request !== undefined) {
    if (!isPlainObject(member.request)) {
      into.add("team.member.request.shape", `${at}.request`, "request must be an object when present");
    } else {
      const asked = member.request;
      if (into.require(isAssignmentId(asked.assignmentId), "team.member.request.assignmentId", `${at}.request.assignmentId`,
        "a request names the member's assignment the lead would join") && Array.isArray(member.tasks)) {
        into.require(member.tasks.some((task: unknown) => isPlainObject(task) && task.assignmentId === asked.assignmentId),
          "team.member.request.assignment", `${at}.request.assignmentId`, "the call the member asks a lead onto is one their tasks carry");
      }
      if (asked.note !== undefined) into.filled(asked.note, "team.member.request.note", `${at}.request.note`, "a note must not be empty when present");
      into.timestamp(asked.since, "team.member.request.since", `${at}.request.since`);
    }
  }
}

export function validateSnapshot(snapshot: unknown, manifest: unknown, path = "snapshot", context: ReaderContext = {}): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(snapshot)) {
    into.add("snapshot.shape", path, "a snapshot must be an object");
    return into.violations;
  }
  const channel = isPlainObject(manifest) && typeof manifest.channel === "string" ? manifest.channel : "voice";
  const levels = context.levels ?? manifestLevels(manifest);

  into.oneOf(snapshot.transport, TRANSPORT_STATUSES, "snapshot.transport", `${path}.transport`);
  if (isPlainObject(manifest) && manifest.timeCheck === true) {
    into.timestamp(snapshot.providerTime, "snapshot.providerTime", `${path}.providerTime`);
  } else if (snapshot.providerTime !== undefined) {
    into.add("snapshot.providerTime.unexpected", `${path}.providerTime`, "providerTime is the clock of a provider that declares timeCheck; declare it, or send none");
  }
  requireClockInto(snapshot, manifest, path, into);
  if (snapshot.shift !== undefined) validateShiftInto(snapshot.shift, `${path}.shift`, into, "shift");
  if (snapshot.skills !== undefined) validateSkillsInto(snapshot.skills, `${path}.skills`, into);
  if (snapshot.demand !== undefined) {
    into.require(context.capabilities === undefined || context.capabilities.lead !== undefined, "demand.unentitled", `${path}.demand`,
      "the overall demand is published to a user whose capabilities include lead, and nobody else");
    validateDemandInto(snapshot.demand, `${path}.demand`, into);
  }
  if (snapshot.labels !== undefined) validateLabelsInto(snapshot.labels, `${path}.labels`, into);
  const seesPhone = isPlainObject(manifest) && manifest.phoneStatus === true;
  // The ask and the lined-up call need an assignment at work, and give way to any break.
  const atWork = Array.isArray(snapshot.tasks) && snapshot.tasks.some((task: unknown) => isPlainObject(task) && (task.phase === "in-progress" || task.phase === "paused" || task.phase === "completing"));
  const breakStatus = isPlainObject(snapshot.break) ? snapshot.break.status : undefined;
  const breakStands = typeof breakStatus === "string" && breakStatus !== "not-requested";
  if (snapshot.nextCall !== undefined) {
    validateNextCallInto(snapshot.nextCall, `${path}.nextCall`, into);
    into.require(atWork, "snapshot.nextCall.idle", `${path}.nextCall`,
      "an ask for the next call stands only while an assignment is at work to be next after: the provider clears it when that assignment ends");
    into.require(!breakStands, "snapshot.nextCall.break", `${path}.nextCall`,
      `an ask for the next call does not stand beside a break that is ${String(breakStatus)}: the break wins, and the provider clears the ask`);
  }
  if (snapshot.linedUp !== undefined) {
    validateLinedUpInto(snapshot.linedUp, `${path}.linedUp`, into, levels);
    into.require(atWork, "snapshot.linedUp.idle", `${path}.linedUp`,
      "a call is lined up for an agent with an assignment at work; with nothing at work it is an offer, and travels as task-offered");
    into.require(!breakStands, "snapshot.linedUp.break", `${path}.linedUp`,
      `a lined-up call does not stand beside a break that is ${String(breakStatus)}: the break wins, and the call goes back to the queue for anyone`);
  }
  if (seesPhone && snapshot.phone === undefined) {
    into.add("snapshot.phone.required", `${path}.phone`, "the manifest declares phoneStatus, so every snapshot carries the phone as the platform sees it");
  } else if (!seesPhone && snapshot.phone !== undefined && isPlainObject(manifest)) {
    into.add("snapshot.phone.unexpected", `${path}.phone`, "the manifest declares no phoneStatus: a phone the platform never said it could see is one it invented");
  }
  if (snapshot.phone !== undefined) {
    validatePhoneStateInto(snapshot.phone, `${path}.phone`, context, into);
    // The two views of one call agree: a channel that is a task's stands where the task does.
    if (isPlainObject(snapshot.phone) && Array.isArray(snapshot.phone.channels) && Array.isArray(snapshot.tasks)) {
      const tasks = snapshot.tasks.filter(isPlainObject);
      snapshot.phone.channels.forEach((channel: unknown, index: number) => {
        if (!isPlainObject(channel) || !isAssignmentId(channel.assignmentId)) return;
        const here = `${path}.phone.channels[${index}]`;
        const task = tasks.find(task => task.assignmentId === channel.assignmentId);
        if (!into.require(task !== undefined, "phone.channel.assignment", `${here}.assignmentId`,
          `${String(channel.assignmentId)} is not a task this session holds: a channel names the task its call is, or nothing`)) return;
        const agrees = channel.state === "active" ? task!.phase === "in-progress" && task!.audio === "started"
          : channel.state === "held" ? task!.phase === "paused"
          : task!.phase === "pending" || (Array.isArray(task!.onCall) && task!.onCall.some((who: unknown) => isPlainObject(who) && who.role === "party" && who.stage === "ringing"));
        into.require(agrees, "phone.channel.task", `${here}.state`,
          `the phone says ${String(channel.state)} and the task ${String(channel.assignmentId)} says ${String(task!.phase)}${task!.audio === undefined ? "" : ` with audio ${String(task!.audio)}`}: the two views of one call agree`);
      });
      tasks.forEach((task, index) => {
        if (task.audio === "started" && !(snapshot.phone as Record<string, unknown> & { channels: unknown[] }).channels.some(channel => isPlainObject(channel) && channel.assignmentId === task.assignmentId)) {
          into.add("phone.channel.missing", `${path}.tasks[${index}]`, `${String(task.assignmentId)} has its audio started and the phone carries no channel for it`);
        }
      });
    }
  }
  into.require(isLanguageTag(snapshot.textLanguage), "snapshot.textLanguage", `${path}.textLanguage`,
    "a snapshot says which language the provider writes this agent's text in: a BCP 47 tag such as ar, en or hi-IN");
  if (into.filled(snapshot.sessionId, "snapshot.sessionId", `${path}.sessionId`, "a snapshot needs the session id it belongs to")
    && context.sessionId !== undefined) {
    into.require(snapshot.sessionId === context.sessionId, "snapshot.sessionId.mismatch", `${path}.sessionId`,
      `a snapshot for session ${describeValue(snapshot.sessionId)} while the current session is ${context.sessionId}`);
  }

  if (!Array.isArray(snapshot.tasks)) {
    into.add("snapshot.tasks.shape", `${path}.tasks`, "a snapshot must carry a tasks array");
  } else {
    const seen = new Set<string>();
    snapshot.tasks.forEach((task: unknown, index: number) => {
      validateTaskInto(task, { channel, levels, autoAcceptTasks: context.autoAcceptTasks, phone: context.phone, dialOutcomesDeclared: manifestDials(manifest), calendarDeclared: manifestCalendar(manifest), locked: context.locked }, `${path}.tasks[${index}]`, into);
      if (isPlainObject(task) && isAssignmentId(task.assignmentId)) {
        if (seen.has(task.assignmentId as string)) into.add("task.assignmentId.unique", `${path}.tasks[${index}].assignmentId`, `duplicate assignment id: ${task.assignmentId}`);
        seen.add(task.assignmentId as string);
      }
    });
  }

  into.violations.push(...validateBreakStatus(snapshot.break, snapshot.tasks, path));

  const idle = isPlainObject(manifest) && isPlainObject(manifest.idleCapabilities) ? manifest.idleCapabilities : {};
  if (snapshot.contacts === undefined && idle.contacts === true) {
    into.add("snapshot.contacts.required", `${path}.contacts`,
      "the manifest declares contacts, so every snapshot carries the contribution: [] when there are none");
  }
  if (snapshot.calendar === undefined && idle.calendar === true) {
    into.add("snapshot.calendar.required", `${path}.calendar`,
      "the manifest declares calendar, so every snapshot carries the contribution: [] when there are none");
  }
  if (snapshot.colleagueChat === undefined && idle.colleagueChat !== undefined) {
    into.add("snapshot.colleagueChat.required", `${path}.colleagueChat`,
      "the manifest declares colleagueChat, so every snapshot carries it: colleagues and conversations, [] when there are none");
  }
  if (snapshot.colleagueChat !== undefined) {
    into.require(idle.colleagueChat !== undefined, "snapshot.colleagueChat.capability", `${path}.colleagueChat`,
      "colleague chat requires the colleagueChat idle capability");
    validateColleagueChatInto(snapshot.colleagueChat, `${path}.colleagueChat`, context, into);
  }
  if (snapshot.contacts !== undefined) {
    into.require(idle.contacts === true, "snapshot.contacts.capability", `${path}.contacts`,
      "contacts require the contacts idle capability");
    if (Array.isArray(snapshot.contacts)) {
      validateContactEntriesInto(snapshot.contacts, `${path}.contacts`, into, levels);
    } else {
      into.add("snapshot.contacts.shape", `${path}.contacts`, "contacts must be an array when present");
    }
  }
  if (snapshot.calendar !== undefined) {
    into.require(idle.calendar === true, "snapshot.calendar.capability", `${path}.calendar`,
      "scheduled activities require the calendar idle capability");
    if (Array.isArray(snapshot.calendar)) {
      const seen = new Set<string>();
      snapshot.calendar.forEach((activity: unknown, index: number) => {
        validateScheduledActivityInto(activity, `${path}.calendar[${index}]`, into, levels);
        validateActivityChangesInto(activity, idle, `${path}.calendar[${index}]`, into);
        if (isPlainObject(activity) && isFilled(activity.id)) {
          if (seen.has(activity.id as string)) {
            into.add("activity.id.unique", `${path}.calendar[${index}].id`, `duplicate activity id: ${activity.id}`);
          }
          seen.add(activity.id as string);
        }
      });
    } else {
      into.add("snapshot.calendar.shape", `${path}.calendar`, "calendar must be an array when present");
    }
  }
  // Once the application turns the team feature on, a lead's snapshot carries the team, `[]` included.
  if (context.leadFeatures === true && snapshot.team === undefined) {
    into.add("team.required", `${path}.team`,
      "the team feature is on, so every snapshot carries a team member list: members: [] when nobody is in it");
  }
  if (context.leadFeatures === false && snapshot.team !== undefined) {
    into.add("team.unexpected", `${path}.team`, "the team feature is not on for this lead: nothing of the team reaches them until the application switches it on, and nothing after it switches it off");
  }
  if (snapshot.team !== undefined) validateTeamMembersInto(snapshot.team, `${path}.team`, { ...context, levels, channel: isChannel(channel) ? channel : undefined }, into);

  return into.violations;
}

// ---------------------------------------------------------------------------
// Events.
// ---------------------------------------------------------------------------

function validateTaskOutcome(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("event.taskEnded.outcome.shape", path, "an outcome must be an object");
    return;
  }
  switch (value.type) {
    case "completed":
      into.oneOf(value.by, COMPLETED_BY, "event.taskEnded.outcome.completed", `${path}.by`);
      break;
    case "taken-over":
      into.require(isUserId(value.leadId), "event.taskEnded.outcome.takenOver", `${path}.leadId`, "a take-over names the lead who took the call, by user id");
      break;
    case "cancelled":
      into.oneOf(value.by, CANCELLED_BY, "event.taskEnded.outcome.cancelled.by", `${path}.by`);
      if (value.reason !== undefined) {
        into.filled(value.reason, "event.taskEnded.outcome.cancelled", `${path}.reason`,
          "a reason must not be empty when present");
      }
      break;
    case "expired":
      into.oneOf(value.phase, EXPIRABLE_PHASES, "event.taskEnded.outcome.expired", `${path}.phase`);
      break;
    case "transferred":
      if (value.contactId !== undefined) into.filled(value.contactId, "event.taskEnded.outcome.transferred", `${path}.contactId`,
        "contactId names whom the work went to; omit it rather than send it empty");
      break;
    case "failed":
      if (!isPlainObject(value.failure)) {
        into.add("event.taskEnded.outcome.failed", `${path}.failure`, "a failed outcome must carry a failure");
      } else {
        validateFailureInto(value.failure, `${path}.failure`, into);
      }
      break;
    default:
      into.add("event.taskEnded.outcome.type", `${path}.type`, `unsupported outcome: ${describeValue(value.type)}`);
  }
}

function validateQueueSummary(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("event.summary.shape", path, "a provider summary must be an object");
    return;
  }
  validateLocalizedText(value.title, "event.summary.title", `${path}.title`, into);
  if (value.subtitle !== undefined) validateLocalizedText(value.subtitle, "event.summary.subtitle", `${path}.subtitle`, into);
  into.require(typeof value.waitingCount === "number" && Number.isInteger(value.waitingCount) && value.waitingCount >= 0,
    "event.summary.waitingCount", `${path}.waitingCount`, "waitingCount must be a whole number, zero or more");
  into.timestamp(value.updatedAt, "event.summary.updatedAt", `${path}.updatedAt`);
  if (value.metrics === undefined) return;
  if (!Array.isArray(value.metrics)) {
    into.add("event.summary.metrics.shape", `${path}.metrics`, "metrics must be an array when present");
    return;
  }
  const ids = new Set<string>();
  value.metrics.forEach((metric: unknown, index: number) => {
    if (isPlainObject(metric) && isFilled(metric.id)) {
      if (ids.has(metric.id as string)) into.add("event.summary.metric.unique", `${path}.metrics[${index}].id`, `duplicate metric id: ${metric.id}`);
      ids.add(metric.id as string);
    }
    const at = `${path}.metrics[${index}]`;
    if (!isPlainObject(metric)) {
      into.add("event.summary.metric.shape", at, "each metric must be an object");
      return;
    }
    into.filled(metric.id, "event.summary.metric.id", `${at}.id`, "a metric needs an id");
    validateLocalizedText(metric.label, "event.summary.metric.label", `${at}.label`, into);
    into.require(typeof metric.value === "string", "event.summary.metric.value", `${at}.value`,
      "a metric value must be a string; the provider decides how it reads");
  });
}

export function validateEventEnvelope(envelope: unknown, manifest: unknown, path = "event", context: ReaderContext = {}): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(envelope)) {
    into.add("event.shape", path, "an event envelope must be an object");
    return into.violations;
  }
  const channel = isPlainObject(manifest) && typeof manifest.channel === "string" ? manifest.channel : "voice";
  const levels = context.levels ?? manifestLevels(manifest);

  into.filled(envelope.id, "event.id", `${path}.id`, "an event needs an id");
  if (into.filled(envelope.sessionId, "event.sessionId", `${path}.sessionId`, "an event needs the session id it belongs to")
    && context.sessionId !== undefined) {
    into.require(envelope.sessionId === context.sessionId, "event.sessionId.mismatch", `${path}.sessionId`,
      `an event for session ${describeValue(envelope.sessionId)} while the current session is ${context.sessionId}`);
  }
  const idle = isPlainObject(manifest) && isPlainObject(manifest.idleCapabilities) ? manifest.idleCapabilities : {};
  into.timestamp(envelope.occurredAt, "event.occurredAt", `${path}.occurredAt`);

  const event = envelope.event;
  if (!isPlainObject(event)) {
    into.add("event.payload.shape", `${path}.event`, "an envelope must carry an event");
    return into.violations;
  }
  const at = `${path}.event`;
  // A snapshot event is read by validateSnapshot, which asks the clock question of it there.
  if (event.type !== "snapshot") requireClockInto(event, manifest, at, into);

  switch (event.type) {
    case "snapshot":
      into.oneOf(event.reason, SNAPSHOT_REASONS, "event.snapshot.reason", `${at}.reason`);
      into.violations.push(...validateSnapshot(event.snapshot, manifest, `${at}.snapshot`, { ...context, levels }));
      break;
    case "transport-status":
      into.oneOf(event.status, TRANSPORT_STATUSES, "event.transportStatus.status", `${at}.status`);
      // An error says how to revive it; any other status has nothing to revive.
      if (event.status === "error") {
        if (into.require(event.recovery !== undefined, "event.transportStatus.recovery.required", `${at}.recovery`,
          "an error names its recovery: reconnect, or reauthenticate")) {
          into.oneOf(event.recovery, TRANSPORT_RECOVERIES, "event.transportStatus.recovery", `${at}.recovery`);
        }
      } else {
        into.require(event.recovery === undefined, "event.transportStatus.recovery.unexpected", `${at}.recovery`,
          "recovery goes with an error; nothing needs reviving here");
      }
      if (event.status === "error") {
        if (into.require(event.message !== undefined, "event.transportStatus.message.required", `${at}.message`,
          "an error says why, in words the agent sees")) {
          into.filled(event.message, "event.transportStatus.message", `${at}.message`, "a message must not be empty");
        }
      } else if (event.message !== undefined) {
        into.filled(event.message, "event.transportStatus.message", `${at}.message`, "a message must not be empty when present");
      }
      break;
    case "break-state":
      validateBreakState(event.break, `${at}.break`, into);
      break;
    case "task-offered":
      validateTaskInto(event.task, { channel, levels, autoAcceptTasks: context.autoAcceptTasks, phone: context.phone, dialOutcomesDeclared: manifestDials(manifest), calendarDeclared: manifestCalendar(manifest), locked: context.locked }, `${at}.task`, into);
      // An offer introduces work that is not yet under way; work in progress arrives only on a snapshot.
      if (isPlainObject(event.task) && typeof event.task.phase === "string") {
        into.require((OFFERABLE_PHASES as readonly string[]).includes(event.task.phase), "event.taskOffered.phase", `${at}.task.phase`,
          `task-offered introduces a task as ${OFFERABLE_PHASES.join(", ")}, never as ${event.task.phase}`);
      }
      into.require(event.expiresInSeconds === undefined, "event.taskOffered.expiresInSeconds.unexpected", `${at}.expiresInSeconds`,
        "expiresInSeconds travels on the pending task, where a reconnect snapshot restates it, not on the event");
      break;
    case "task-updated":
      validateTaskInto(event.task, { channel, levels, autoAcceptTasks: context.autoAcceptTasks, phone: context.phone, dialOutcomesDeclared: manifestDials(manifest), calendarDeclared: manifestCalendar(manifest), locked: context.locked }, `${at}.task`, into);
      break;
    case "task-audio-started":
      into.require(channel === "voice", "event.audio.channel", `${at}.type`, "only a voice provider publishes audio transitions");
      into.require(isAssignmentId(event.assignmentId), "event.taskAudioStarted.assignmentId", `${at}.assignmentId`, "an event about a task names its assignment");
      break;
    case "task-audio-ended":
      into.require(channel === "voice", "event.audio.channel", `${at}.type`, "only a voice provider publishes audio transitions");
      into.require(isAssignmentId(event.assignmentId), "event.taskAudioEnded.assignmentId", `${at}.assignmentId`, "an event about a task names its assignment");
      break;
    case "task-ended":
      into.require(isAssignmentId(event.assignmentId), "event.taskEnded.assignmentId", `${at}.assignmentId`, "an event about a task names its assignment");
      validateTaskOutcome(event.outcome, `${at}.outcome`, into);
      break;
    case "dial-outcome": {
      into.filled(event.dialId, "event.dialOutcome.dialId", `${at}.dialId`, "an outcome names the dial it ends, by the host's dialId");
      // Only a distinction the manifest declared.
      const declared = isPlainObject(manifest) && Array.isArray(manifest.dialOutcomes) ? manifest.dialOutcomes : undefined;
      if (into.oneOf(event.outcome, DIAL_OUTCOMES, "event.dialOutcome.outcome", `${at}.outcome`)) {
        into.require(declared !== undefined && declared.includes(event.outcome), "event.dialOutcome.undeclared", `${at}.outcome`,
          `the manifest does not declare ${describeValue(event.outcome)} among its dialOutcomes`);
      }
      if (event.assignmentId !== undefined) into.require(isAssignmentId(event.assignmentId), "event.dialOutcome.assignmentId", `${at}.assignmentId`, "assignmentId must name an assignment when present");
      if (event.contactId !== undefined) into.filled(event.contactId, "event.dialOutcome.contactId", `${at}.contactId`, "a contactId must not be empty when present");
      if (event.reason !== undefined) into.filled(event.reason, "event.dialOutcome.reason", `${at}.reason`, "a reason must not be empty when present");
      break;
    }
    case "announcement":
      into.filled(event.text, "event.announcement.text", `${at}.text`, "an announcement needs text");
      into.timestamp(event.announcedAt, "event.announcement.announcedAt", `${at}.announcedAt`);
      if (event.expiresAt !== undefined) into.timestamp(event.expiresAt, "event.announcement.expiresAt", `${at}.expiresAt`);
      if (event.html !== undefined) {
        into.require(typeof event.html === "string", "event.announcement.html", `${at}.html`, "html must be a string when present");
      }
      break;
    case "diagnostic":
      into.filled(event.expected, "event.diagnostic.expected", `${at}.expected`, "a diagnostic states the rule that was broken, as a sentence");
      into.filled(event.observed, "event.diagnostic.observed", `${at}.observed`, "a diagnostic states what was observed instead");
      if (event.assignmentId !== undefined) into.require(isAssignmentId(event.assignmentId), "event.diagnostic.assignmentId", `${at}.assignmentId`, "assignmentId must name an assignment when present");
      break;
    case "queue-summary":
      validateQueueSummary(event.summary, `${at}.summary`, into);
      break;
    case "team-updated": case "team-member-updated": case "team-member-removed": case "team-policies-updated": {
      const field = event.type === "team-updated" ? "team" : event.type === "team-member-updated" ? "member" : event.type === "team-member-removed" ? "memberId" : "policies";
      into.require(context.capabilities === undefined || context.capabilities.lead !== undefined, "event.team.capability", `${at}.${field}`,
        `${event.type} reaches a user whose capabilities include lead, and nobody else`);
      into.require(context.leadFeatures !== false, "event.team.features", `${at}.${field}`, "the team feature is not on for this lead: nothing of the team reaches them until the application switches it on, and nothing after it switches it off");
      const teamContext = { ...context, levels, channel: isChannel(channel) ? channel : undefined };
      if (event.type === "team-updated") validateTeamMembersInto(event.team, `${at}.team`, teamContext, into);
      else if (event.type === "team-member-updated") validateTeamMemberInto(event.member, `${at}.member`, teamContext, into);
      else if (event.type === "team-member-removed") {
        if (into.require(isUserId(event.memberId), "event.teamMemberRemoved.memberId", `${at}.memberId`, "team-member-removed names the member taken off, by user id")) {
          into.require(event.memberId !== context.self, "team.member.self", `${at}.memberId`, "a lead does not report to themself, so is never removed from their own team");
        }
      } else validateTeamPoliciesInto(event.policies, `${at}.policies`, into, levels);
      break;
    }
    case "contacts-updated":
      into.require(idle.contacts === true, "event.contacts.capability", `${at}.contacts`,
        "contacts-updated requires the contacts idle capability");
      if (!Array.isArray(event.contacts)) {
        into.add("event.contacts.shape", `${at}.contacts`, "contacts must be an array");
      } else {
        validateContactEntriesInto(event.contacts, `${at}.contacts`, into, levels);
      }
      break;
    case "task-message":
      into.require(channel === "chat" || channel === "email", "event.taskMessage.channel", `${at}.type`, "only a chat or an email provider publishes a task's messages");
      into.require(isAssignmentId(event.assignmentId), "event.taskMessage.assignmentId", `${at}.assignmentId`, "a message names the task it belongs to, by assignment");
      validateMessageInto(event.message, `${at}.message`, channel === "email" ? "email" : "chat", into);
      break;
    case "colleagues-updated":
      into.require(idle.colleagueChat !== undefined, "event.colleagueChat.capability", `${at}.colleagues`,
        "colleagues-updated requires the colleagueChat idle capability");
      validateColleaguesInto(event.colleagues, `${at}.colleagues`, context, into);
      break;
    case "conversation-updated":
      into.require(idle.colleagueChat !== undefined, "event.colleagueChat.capability", `${at}.conversation`,
        "conversation-updated requires the colleagueChat idle capability");
      validateConversationInto(event.conversation, `${at}.conversation`, context, into);
      if (event.message !== undefined) {
        validateColleagueMessageInto(event.message, `${at}.message`, conversationMembers(event.conversation), context.self, into);
      }
      break;
    case "conversation-removed":
      into.require(idle.colleagueChat !== undefined, "event.colleagueChat.capability", `${at}.conversationId`,
        "conversation-removed requires the colleagueChat idle capability");
      into.filled(event.conversationId, "colleagueChat.conversation.id", `${at}.conversationId`, "conversation-removed names the conversation by id");
      break;
    case "next-call":
      if (event.nextCall !== undefined) validateNextCallInto(event.nextCall, `${at}.nextCall`, into);
      break;
    case "lined-up":
      if (event.linedUp !== undefined) validateLinedUpInto(event.linedUp, `${at}.linedUp`, into, levels);
      break;
    case "phone-changed": {
      const phones = isPlainObject(manifest) && Array.isArray(manifest.phones) ? manifest.phones : [];
      if (!into.require(isPlainObject(manifest) && manifest.channel === "voice", "event.phoneChanged.channel", `${at}.phone`,
        "phone-changed moves a voice session between phones: no other channel has one")) break;
      if (into.oneOf(event.phone, PHONES, "event.phoneChanged.phone", `${at}.phone`)) {
        into.require(phones.includes(event.phone), "event.phoneChanged.unsupported", `${at}.phone`,
          `the session moves only to a phone the manifest lists: ${phones.length === 0 ? "none" : phones.map(describeValue).join(", ")}`);
        into.require(event.phone !== context.phone, "event.phoneChanged.same", `${at}.phone`,
          `the session is already on a ${describeValue(event.phone)}: a change names the other phone`);
      }
      break;
    }
    case "phone-updated":
      into.require(isPlainObject(manifest) && manifest.phoneStatus === true, "event.phone.capability", `${at}.phone`,
        "phone-updated comes from a provider whose manifest declares phoneStatus");
      validatePhoneStateInto(event.phone, `${at}.phone`, context, into);
      break;
    case "shift-updated":
      validateShiftInto(event.shift, `${at}.shift`, into, "shift");
      break;
    case "demand-updated":
      into.require(context.capabilities === undefined || context.capabilities.lead !== undefined, "event.demand.capability", `${at}.demand`,
        "demand-updated reaches a user whose capabilities include lead, and nobody else");
      validateDemandInto(event.demand, `${at}.demand`, into);
      break;
    case "skills-updated":
      validateSkillsInto(event.skills, `${at}.skills`, into);
      break;
    case "labels-updated":
      validateLabelsInto(event.labels, `${at}.labels`, into);
      break;
    case "calendar-updated":
      into.require(idle.calendar === true, "event.calendar.capability", `${at}.calendar`,
        "calendar-updated requires the calendar idle capability");
      if (!Array.isArray(event.calendar)) {
        into.add("event.calendar.shape", `${at}.calendar`, "calendar must be an array");
      } else {
        const ids = new Set<string>();
        event.calendar.forEach((activity: unknown, index: number) => {
          validateScheduledActivityInto(activity, `${at}.calendar[${index}]`, into, levels);
          validateActivityChangesInto(activity, idle, `${at}.calendar[${index}]`, into);
          if (isPlainObject(activity) && isFilled(activity.id)) {
            if (ids.has(activity.id as string)) into.add("activity.id.unique", `${at}.calendar[${index}].id`, `duplicate activity id: ${activity.id}`);
            ids.add(activity.id as string);
          }
        });
      }
      break;
    default:
      into.add("event.type", `${at}.type`, `unsupported event type: ${describeValue(event.type)}`);
  }
  return into.violations;
}

// ---------------------------------------------------------------------------
// Results.
// ---------------------------------------------------------------------------

const PREFERENCE_ID = /^(hold|skill:.+)$/;

/** The choices left to the person, each with where it stands. */
function validatePreferencesInto(value: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!Array.isArray(value)) {
    into.add("preferences.shape", path, "preferences must be an array");
    return;
  }
  const seen = new Set<string>();
  value.forEach((preference: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(preference)) {
      into.add("preference.shape", at, "each preference must be an object");
      return;
    }
    if (into.require(typeof preference.id === "string" && PREFERENCE_ID.test(preference.id), "preference.id", `${at}.id`,
      "a preference is hold or skill:<id>: nothing else is the person's to set")) {
      if (seen.has(preference.id as string)) into.add("preference.unique", `${at}.id`, `duplicate preference: ${preference.id}`);
      seen.add(preference.id as string);
    }
    into.filled(preference.label, "preference.label", `${at}.label`, "a preference needs a label");
    into.require(typeof preference.enabled === "boolean", "preference.enabled", `${at}.enabled`, "a preference says where it stands");
    validateResolvedInto(preference, "preference", at, levels, into);
  });
}

/** The team's policy per capability as the lead sees it: the setting, who set it, who locked it. */
/** Whether a publication carries an instant the agent computer renders as a running duration, which the provider's clock reads. */
function carriesRunningInstant(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  if (isPlainObject(value.shift) && value.shift.signedInAt !== undefined) return true;
  if (isPlainObject(value.break) && value.break.since !== undefined) return true;
  const tasks = [
    ...(Array.isArray(value.tasks) ? value.tasks : []),
    ...(isPlainObject(value.task) ? [value.task] : []),
  ];
  if (tasks.some(taskCarriesRunningInstant)) return true;
  const members = [
    ...(isPlainObject(value.team) && Array.isArray(value.team.members) ? value.team.members : []),
    ...(isPlainObject(value.member) ? [value.member] : []),
  ];
  return members.some(member => isPlainObject(member) && (member.since !== undefined
    || (Array.isArray(member.listening) && member.listening.some((entry: unknown) => isPlainObject(entry) && entry.since !== undefined))
    || (isPlainObject(member.shift) && member.shift.signedInAt !== undefined)
    || (Array.isArray(member.tasks) && member.tasks.some(taskCarriesRunningInstant))));
}

/** A task a screen times from a provider instant: a `since` on the call, its answer while under way, a running hold or mute, or its wrap. */
function taskCarriesRunningInstant(task: unknown): boolean {
  if (!isPlainObject(task)) return false;
  if (Array.isArray(task.onCall) && task.onCall.some((who: unknown) => isPlainObject(who) && who.since !== undefined)) return true;
  if (isPlainObject(task.conversation) && (task.conversation.waitingSince !== undefined || task.conversation.dueBy !== undefined)) return true;
  if (task.completingSince !== undefined) return true;
  const underWay = task.phase === "in-progress" || task.phase === "paused";
  return isPlainObject(task.history) && Array.isArray(task.history.steps) && task.history.steps.some((entry: unknown) =>
    isPlainObject(entry) && ((underWay && entry.step === "answered") || ((entry.step === "held" || entry.step === "muted") && entry.seconds === undefined)));
}

/** A running duration is counted from the provider's clock: a provider that publishes one declares timeCheck. */
function requireClockInto(value: unknown, manifest: unknown, path: string, into: Collector): void {
  if (!isPlainObject(manifest) || manifest.timeCheck === true || !carriesRunningInstant(value)) return;
  into.add("manifest.timeCheck.required", path,
    "this publishes an instant the agent computer renders as a running duration -- a since, a signedInAt, a call's answer -- and the manifest declares no timeCheck: every screen counts such a duration from the provider's clock, so the provider states one");
}

/** The agent's standing ask for the next call: since when. */
export function validateNextCall(value: unknown, path = "nextCall"): ProtocolViolation[] {
  const into = new Collector();
  validateNextCallInto(value, path, into);
  return into.violations;
}

function validateNextCallInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) { into.add("nextCall.shape", path, "the ask must be an object"); return; }
  into.timestamp(value.since, "nextCall.since", `${path}.since`);
  for (const key of Object.keys(value)) into.require(key === "since", "nextCall.field", `${path}.${key}`, "unsupported field on the ask");
}

/** A call waiting in the agent's own queue: the caller as shown to this audience, the queue, the waits, and whether the agent may let it go. */
export function validateLinedUp(value: unknown, levels: readonly string[], path = "linedUp"): ProtocolViolation[] {
  const into = new Collector();
  validateLinedUpInto(value, path, into, levels);
  return into.violations;
}

function validateLinedUpInto(value: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!isPlainObject(value)) { into.add("linedUp.shape", path, "a lined-up call must be an object"); return; }
  if (value.party !== undefined) validateContactInto(value.party, `${path}.party`, into, levels);
  if (value.queue !== undefined) into.filled(value.queue, "linedUp.queue", `${path}.queue`, "the queue's label must not be empty when present");
  if (value.queuedSince !== undefined) into.timestamp(value.queuedSince, "linedUp.queuedSince", `${path}.queuedSince`);
  into.timestamp(value.since, "linedUp.since", `${path}.since`);
  if (value.release !== undefined) into.require(value.release === true, "linedUp.release", `${path}.release`, "letting the call go is granted by presence: send true or omit it");
  for (const key of Object.keys(value)) into.require(["party", "queue", "queuedSince", "since", "release"].includes(key), "linedUp.field", `${path}.${key}`, "unsupported field on a lined-up call");
}

/** The phone as the platform sees it: the agent's device for this provider, whether it can take a call, its own mute where observed. */
export function validatePhoneState(value: unknown, path = "phone", context: ReaderContext = {}): ProtocolViolation[] {
  const into = new Collector();
  validatePhoneStateInto(value, path, context, into);
  return into.violations;
}

function validatePhoneStateInto(value: unknown, path: string, context: ReaderContext, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("phone.shape", path, "the phone state must be an object");
    return;
  }
  if (into.oneOf(value.phone, PHONES, "phone.phone", `${path}.phone`) && context.phone !== undefined) {
    into.require(value.phone === context.phone, "phone.phone.mismatch", `${path}.phone`,
      `the host chose a ${context.phone} for this session at connect and the platform reports a ${describeValue(value.phone)}: the phone state is the phone the agent hears this provider's calls on`);
  }
  into.oneOf(value.status, PHONE_STATUSES, "phone.status", `${path}.status`);
  if (value.muted !== undefined) {
    into.require(value.muted === true, "phone.muted", `${path}.muted`, "the phone's mute is stated by presence: send true or omit it");
    // The softphone's microphone is the host's, and its mute is the host's report; the platform observes a hardphone's button, or nothing.
    into.require(value.phone !== "softphone", "phone.muted.softphone", `${path}.muted`,
      "a softphone's microphone is the host's and its mute is the host's report; the platform echoes nothing of it");
  }
  if (value.since !== undefined) into.timestamp(value.since, "phone.since", `${path}.since`);
  // One active call at most, any number held, none on a phone that cannot carry one; omitted when unseen.
  if (value.channels === undefined) {
    // The status still stands on its own.
  } else if (!Array.isArray(value.channels)) {
    into.add("phone.channels.shape", `${path}.channels`, "channels is the phone's calls, an array: [] when idle, omitted only where the provider cannot see them");
  } else {
    let active = 0;
    value.channels.forEach((channel: unknown, index: number) => {
      const here = `${path}.channels[${index}]`;
      if (!isPlainObject(channel)) { into.add("phone.channel.shape", here, "each channel must be an object"); return; }
      if (into.oneOf(channel.state, PHONE_CHANNEL_STATES, "phone.channel.state", `${here}.state`) && channel.state === "active") active += 1;
      into.timestamp(channel.since, "phone.channel.since", `${here}.since`);
      if (channel.assignmentId !== undefined) into.require(isAssignmentId(channel.assignmentId), "phone.channel.assignmentId", `${here}.assignmentId`, "assignmentId must name an assignment when present");
      for (const key of Object.keys(channel)) into.require(["state", "since", "assignmentId"].includes(key), "phone.channel.field", `${here}.${key}`, "unsupported channel field");
    });
    into.require(active <= 1, "phone.channel.active.single", `${path}.channels`, `${active} channels are active: the phone has one active audio channel, and every other call on it is held`);
    into.require(!((value.status === "unregistered" || value.status === "off-hook") && value.channels.length > 0), "phone.status.channels", `${path}.channels`,
      `a phone that is ${String(value.status)} carries no call`);
  }
  for (const key of Object.keys(value)) into.require(["phone", "status", "muted", "since", "channels"].includes(key), "phone.field", `${path}.${key}`, "unsupported phone state field");
}

const STAFFING_STATES = new Set<string>(TEAM_AVAILABILITIES.filter(state => state !== "signed-out"));

function validateDemandInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value) || !Array.isArray(value.queues)) {
    into.add("demand.shape", path, "demand is an object carrying the queues as an array: { queues: [...] }");
    return;
  }
  const count = (field: unknown, rule: string, at: string): void =>
    void into.require(Number.isInteger(field) && (field as number) >= 0, rule, at, "a count is a whole number, zero or more, or omitted when unknown");
  const ids = new Set<unknown>();
  value.queues.forEach((queue: unknown, index: number) => {
    const at = `${path}.queues[${index}]`;
    if (!isPlainObject(queue)) { into.add("demand.queue.shape", at, "each queue must be an object"); return; }
    if (into.filled(queue.id, "demand.queue.id", `${at}.id`, "a queue needs an id")) {
      into.require(!ids.has(queue.id), "demand.queue.unique", `${at}.id`, `${String(queue.id)} is already listed: each queue once`);
      ids.add(queue.id);
    }
    into.filled(queue.name, "demand.queue.name", `${at}.name`, "a queue needs the name its administrator gave it");
    if (queue.waiting !== undefined) count(queue.waiting, "demand.queue.waiting", `${at}.waiting`);
    if (queue.longestWaitSeconds !== undefined && into.require(isDurationSeconds(queue.longestWaitSeconds), "demand.queue.longestWaitSeconds",
      `${at}.longestWaitSeconds`, "longestWaitSeconds must be a whole number of seconds, zero or more")) {
      into.require(queue.waiting !== 0, "demand.queue.longestWaitSeconds.empty", `${at}.longestWaitSeconds`, "nothing waits in this queue, so nothing has a longest wait");
    }
    if (queue.staffing === undefined) return;
    if (!isPlainObject(queue.staffing)) { into.add("demand.queue.staffing", `${at}.staffing`, "staffing counts the agents who can take the queue's work by state: { ready: 3, \"on-task\": 5 }"); return; }
    for (const [state, agents] of Object.entries(queue.staffing)) {
      into.require(STAFFING_STATES.has(state), "demand.queue.staffing.state", `${at}.staffing.${state}`,
        `${state} is not a state an agent is counted in; a signed-out agent is not staffing anything`);
      count(agents, "demand.queue.staffing.count", `${at}.staffing.${state}`);
    }
  });
}

function validateSkillsInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value) || !Array.isArray(value.skills)) {
    into.add("skills.shape", path, "skills is an object carrying the agent's skills as an array: { skills: [...] }");
    return;
  }
  const waitingCount = (field: unknown, rule: string, at: string): boolean =>
    into.require(Number.isInteger(field) && (field as number) >= 0, rule, at, "a waiting count is a whole number, zero or more, or omitted when unknown");
  const ids = new Set<unknown>();
  value.skills.forEach((skill: unknown, index: number) => {
    const at = `${path}.skills[${index}]`;
    if (!isPlainObject(skill)) { into.add("skills.skill.shape", at, "each skill must be an object"); return; }
    if (into.filled(skill.id, "skills.skill.id", `${at}.id`, "a skill needs an id")) {
      into.require(!ids.has(skill.id), "skills.skill.unique", `${at}.id`, `${String(skill.id)} is already listed: each skill once`);
      ids.add(skill.id);
    }
    into.filled(skill.name, "skills.skill.name", `${at}.name`, "a skill needs the name its administrator gave it");
    if (skill.waiting !== undefined) waitingCount(skill.waiting, "skills.skill.waiting", `${at}.waiting`);
    if (skill.longestWaitSeconds !== undefined && into.require(isDurationSeconds(skill.longestWaitSeconds), "skills.skill.longestWaitSeconds",
      `${at}.longestWaitSeconds`, "longestWaitSeconds must be a whole number of seconds, zero or more")) {
      into.require(skill.waiting !== 0, "skills.skill.longestWaitSeconds.empty", `${at}.longestWaitSeconds`, "nothing waits for this skill, so nothing has a longest wait");
    }
  });
  // The agent's own total; a skill's demand is the skill's, so neither bounds the other.
  if (value.waiting !== undefined) waitingCount(value.waiting, "skills.waiting", `${path}.waiting`);
}

function validateShiftInto(value: unknown, path: string, into: Collector, rule: string): void {
  if (!isPlainObject(value)) {
    into.add(`${rule}.shape`, path, "shift must be an object when present");
    return;
  }
  const signedIn = into.timestamp(value.signedInAt, `${rule}.signedInAt`, `${path}.signedInAt`);
  if (value.signedOutAt !== undefined && into.timestamp(value.signedOutAt, `${rule}.signedOutAt`, `${path}.signedOutAt`) && signedIn) {
    into.require(Date.parse(value.signedOutAt as string) >= Date.parse(value.signedInAt as string), `${rule}.signedOutAt.order`, `${path}.signedOutAt`,
      "a member signs out after signing in");
  }
  for (const field of ["talkSeconds", "holdSeconds", "breakSeconds", "banSeconds", "toolsNotReadySeconds", "wrapSeconds", "previewSeconds", "ringSeconds", "signedInSeconds", "averageHandleSeconds"] as const) {
    if (value[field] !== undefined) into.require(isDurationSeconds(value[field]), `${rule}.${field}`, `${path}.${field}`,
      `${field} must be a whole number of seconds, zero or more, or omitted when unknown`);
  }
  if (value.tasksHandled !== undefined) into.require(Number.isInteger(value.tasksHandled) && (value.tasksHandled as number) >= 0,
    `${rule}.tasksHandled`, `${path}.tasksHandled`, "tasksHandled must be a whole number, zero or more, or omitted when unknown");
  if (value.tasksMissed !== undefined) into.require(Number.isInteger(value.tasksMissed) && (value.tasksMissed as number) >= 0,
    `${rule}.tasksMissed`, `${path}.tasksMissed`, "tasksMissed must be a whole number, zero or more, or omitted when unknown");
  if (value.approximate !== undefined) into.require(value.approximate === true, `${rule}.approximate`, `${path}.approximate`,
    "approximate is true or omitted: an exact day says nothing");
  if (value.breaks !== undefined) {
    if (!Array.isArray(value.breaks)) {
      into.add(`${rule}.breaks.shape`, `${path}.breaks`, "breaks must be an array when present");
    } else {
      const reasons = new Set<unknown>();
      let sum = 0;
      let whole = true;
      value.breaks.forEach((entry: unknown, index: number) => {
        const at = `${path}.breaks[${index}]`;
        if (!isPlainObject(entry)) { into.add(`${rule}.breaks.shape`, at, "each break total must be an object"); whole = false; return; }
        into.filled(entry.reasonId, `${rule}.breaks.reasonId`, `${at}.reasonId`, "a break total names the reason it counts");
        into.require(!reasons.has(entry.reasonId), `${rule}.breaks.duplicate`, `${at}.reasonId`,
          `${String(entry.reasonId)} is already counted: each reason has one total`);
        reasons.add(entry.reasonId);
        if (into.require(isDurationSeconds(entry.seconds), `${rule}.breaks.seconds`, `${at}.seconds`,
          "seconds must be a whole number of seconds, zero or more")) sum += entry.seconds as number;
        else whole = false;
        if (entry.count !== undefined) into.require(Number.isInteger(entry.count) && (entry.count as number) >= 1, `${rule}.breaks.count`, `${at}.count`,
          "count is how many breaks for this reason began today: a whole number, one or more");
      });
      into.require(value.breakSeconds !== undefined, `${rule}.breaks.total`, `${path}.breakSeconds`,
        "breaks splits breakSeconds by reason, so breakSeconds is sent with it");
      if (whole && isDurationSeconds(value.breakSeconds)) into.require(sum === value.breakSeconds, `${rule}.breaks.total`, `${path}.breaks`,
        `the break totals add up to ${sum} seconds, but breakSeconds says ${String(value.breakSeconds)}: they are one count`);
    }
  }
  if (value.running !== undefined) {
    if (!Array.isArray(value.running)) {
      into.add(`${rule}.running.shape`, `${path}.running`, "running must be an array when present");
    } else {
      const seen = new Set<unknown>();
      value.running.forEach((entry: unknown, index: number) => {
        const at = `${path}.running[${index}]`;
        if (!isPlainObject(entry)) { into.add(`${rule}.running.shape`, at, "each running stretch must be an object"); return; }
        into.oneOf(entry.figure, SHIFT_FIGURES, `${rule}.running.figure`, `${at}.figure`);
        into.timestamp(entry.since, `${rule}.running.since`, `${at}.since`);
        into.require(!seen.has(entry.figure), `${rule}.running.duplicate`, `${at}.figure`,
          `${String(entry.figure)} is already running: a figure has one running stretch at a time`);
        seen.add(entry.figure);
        // Signed out, no figure runs: the time is nobody's, a ban's included.
        into.require(!((entry.figure === "signed-in" || entry.figure === "ban" || entry.figure === "tools-not-ready") && value.signedOutAt !== undefined),
          `${rule}.running.signedOut`, `${at}.figure`, `the member is signed out, so their ${String(entry.figure)} time is not running`);
      });
    }
  }
  if (value.events !== undefined) {
    if (!Array.isArray(value.events)) {
      into.add(`${rule}.events.shape`, `${path}.events`, "events must be an array when present");
      return;
    }
    let previous: number | undefined;
    value.events.forEach((event: unknown, index: number) => {
      const at = `${path}.events[${index}]`;
      if (!isPlainObject(event)) { into.add(`${rule}.event.shape`, at, "each shift event must be an object"); return; }
      into.oneOf(event.kind, SHIFT_EVENT_KINDS, `${rule}.event.kind`, `${at}.kind`);
      if (into.timestamp(event.at, `${rule}.event.at`, `${at}.at`)) {
        const instant = Date.parse(event.at as string);
        if (previous !== undefined && instant < previous) into.add(`${rule}.events.order`, `${at}.at`, "shift events are oldest first; this event is earlier than the one before it");
        previous = instant;
      }
    });
  }
}

function validateTeamPoliciesInto(value: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!isPlainObject(value)) {
    into.add("team.policies.shape", path, "policies must be an object keyed by capability");
    return;
  }
  for (const [key, policy] of Object.entries(value)) {
    if (policy === undefined) continue;
    const at = `${path}.${key}`;
    if (!into.require(POLICY_KEYS.has(key) || /^skill:.+$/.test(key), "team.policy.key", at,
      `${key} is not a control a policy can name: a task control, dial, or skill:<id>`)) continue;
    if (!isPlainObject(policy)) {
      into.add("team.policy.shape", at, "each policy carries its setting, who set it, and who locked it if anyone");
      continue;
    }
    if (into.oneOf(policy.setting, POLICY_SETTINGS, "team.policy.setting", `${at}.setting`)) {
      into.require(policy.setting !== "person" || PERSON_SETTABLE.test(key), "team.policy.person", `${at}.setting`,
        `${key} is the team's, on or off; only hold and skills may be left to the person`);
    }
    validateResolvedInto(policy, "team.policy", at, levels, into);
    into.require(policy.setBy !== "person", "team.policy.setBy", `${at}.setBy`, "a team policy is not set by a person");
  }
}

/** A `ProtocolFailure`, wherever one appears: on a result, or on a task's failed outcome. */
function validateFailureInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("failure.shape", path, "a failure must be an object");
    return;
  }
  if (into.filled(value.code, "failure.code", `${path}.code`, "a failure needs a code")) {
    // Codes in the `omni.` namespace must be ones the contract lists.
    if ((value.code as string).startsWith("omni.")) {
      into.require((OMNI_FAILURE_CODES as readonly string[]).includes(value.code as string), "failure.code.unknown",
        `${path}.code`, `not a contract failure code: ${value.code}`);
    }
  }
  into.filled(value.message, "failure.message", `${path}.message`, "a failure needs a message");
  into.require(typeof value.retryable === "boolean", "failure.retryable", `${path}.retryable`,
    "a failure must say whether it is retryable");
  if (value.retryAfterMs !== undefined) {
    into.require(typeof value.retryAfterMs === "number" && Number.isFinite(value.retryAfterMs) && value.retryAfterMs >= 0,
      "failure.retryAfterMs", `${path}.retryAfterMs`, "retryAfterMs must be a non-negative number when present");
  }
}

const URL_VISIBILITIES = membersOf<UrlVisibility>({ full: true, domain: true, hidden: true });
const HOST_AUDIO_REASONS = membersOf<HostAudioUnavailableReason>({ "no-device": true, denied: true, "not-asked": true, "in-use": true, lost: true });
const HOST_OUTPUT_REASONS = membersOf<HostOutputUnavailableReason>({ "no-device": true, lost: true });

function validateUnavailable(value: Record<string, unknown>, rule: string, path: string, into: Collector): void {
  if (value.failure === undefined) {
    into.add(`${rule}.failure.required`, `${path}.failure`, "unavailable carries the failure that says why");
  } else {
    validateFailureInto(value.failure, `${path}.failure`, into);
  }
}

/** Validates the host's report as Omni publishes it to an adapter. */
const HOST_GUARANTEES = membersOf<keyof HostGuarantees>({ browserUrlVisibility: true, personConsent: true, muteUnavailableOnHold: true });
const MUTED_BY = membersOf<MutedBy>({ host: true, station: true });
const HOST_MUTES = membersOf<HostMute>({ stream: true, station: true });

/** What pressing Mute does on this host, stated on a softphone session and nowhere else. */
/** What the host states as capacity: a whole number, zero or more, zero being host-stopped. */
export function validateCapacity(capacity: unknown, path = "capacity"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(capacity)) {
    into.add("capacity.shape", path, "a capacity is an object carrying count");
    return into.violations;
  }
  into.require(typeof capacity.count === "number" && Number.isInteger(capacity.count) && capacity.count >= 0, "capacity.count", `${path}.count`,
    "count is a whole number, zero or more: how many tasks this provider may assign at once, zero while the agent's capacity is elsewhere");
  return into.violations;
}

/** The session's store, which the host provides on every connection: three functions, and nothing else is a store. */
export function validateSessionStore(store: unknown, path = "store"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(store)) {
    into.add("store.shape", path, "a connection carries the session's store: an object with get, set and delete");
    return into.violations;
  }
  for (const method of ["get", "set", "delete"] as const) {
    into.require(typeof store[method] === "function", `store.${method}`, `${path}.${method}`, `a session store ${method}s by key`);
  }
  return into.violations;
}

export function validateHostMute(mute: unknown, softphone: boolean, path = "host.mute"): ProtocolViolation[] {
  const into = new Collector();
  if (mute === undefined) {
    into.require(!softphone, "host.mute.required", path, "a softphone session's host states what its Mute does: stream or station");
  } else if (into.require(softphone, "host.mute.unexpected", path, "only a softphone session's host holds a microphone to mute; a hardphone's is the phone's, and a conversation has none")) {
    into.oneOf(mute, HOST_MUTES, "host.mute", path);
  }
  return into.violations;
}

/** What a host promises. Presence is the promise, so a key declared `false` is refused. */
export function validateHostGuarantees(guarantees: unknown, path = "host.guarantees", phone?: unknown): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(guarantees)) {
    into.add("host.guarantees.shape", path, "a host declares its guarantees as an object, empty when it makes none");
    return into.violations;
  }
  if (phone !== undefined) {
    if (phone === "softphone") {
      into.require(guarantees.muteUnavailableOnHold === true, "host.guarantee.muteUnavailableOnHold.required", `${path}.muteUnavailableOnHold`,
        "a softphone session's host holds the mute and promises it is unavailable while the task is paused");
    } else {
      into.require(guarantees.muteUnavailableOnHold === undefined, "host.guarantee.muteUnavailableOnHold.unexpected", `${path}.muteUnavailableOnHold`,
        `a ${describeValue(phone)} session's host holds no mute to promise anything of`);
    }
  }
  for (const [name, declared] of Object.entries(guarantees)) {
    if (declared === undefined) continue;
    if (!into.require((HOST_GUARANTEES as readonly string[]).includes(name), "host.guarantee.unknown", `${path}.${name}`,
      `${name} is not a guarantee this contract names: ${HOST_GUARANTEES.join(", ")}`)) continue;
    into.require(declared === true, "host.guarantee.value", `${path}.${name}`,
      "a guarantee is declared by presence; one the host does not make is omitted, never false");
  }
  return into.violations;
}

/** A host's report of a leg it performed, as an adapter may validate it before forwarding. */
export function validateHistoryReport(report: unknown, path = "historyReport", manifest?: unknown, task?: unknown): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(report)) {
    into.add("historyReport.shape", path, "a history report must be an object");
    return into.violations;
  }
  into.require(isAssignmentId(report.assignmentId), "historyReport.assignmentId", `${path}.assignmentId`, "a report names the task's assignment, so a late one never lands on the next life of the id");
  into.oneOf(report.step, HISTORY_STEPS, "historyReport.step", `${path}.step`);
  into.timestamp(report.at, "historyReport.at", `${path}.at`);
  // A muted leg says whose the silence was; no other leg has anyone to name for it.
  if (report.step === "muted") {
    into.oneOf(report.mutedBy, MUTED_BY, "historyReport.mutedBy", `${path}.mutedBy`);
    if (report.mutedBy === "host" && report.ended === undefined && report.seconds === undefined && isPlainObject(task)) {
      into.require(task.phase !== "paused", "historyReport.muted.held", `${path}.at`,
        "the caller is on hold: the host's Mute waits for resume, and a mute begun on hold is not recorded");
    }
  } else if ((HISTORY_STEPS as readonly unknown[]).includes(report.step)) {
    into.require(report.mutedBy === undefined, "historyReport.mutedBy.unexpected", `${path}.mutedBy`, "only a muted leg says who silenced the microphone");
  }
  if (report.seconds !== undefined) {
    into.require(isDurationSeconds(report.seconds) && (report.seconds as number) > 0, "historyReport.seconds", `${path}.seconds`,
      "seconds must be a positive whole number; omit it rather than report nought");
  }
  if (report.ended !== undefined) {
    if (into.require(report.ended === true, "historyReport.ended", `${path}.ended`, "ended is declared by presence, as true; a running leg omits it")) {
      into.require(report.seconds !== undefined, "historyReport.ended.seconds", `${path}.seconds`,
        "an ended leg states its final duration");
    }
  } else if (report.seconds !== undefined && manifest !== undefined) {
    // Only a provider that asked for running reports receives them.
    into.require(isPlainObject(manifest) && manifest.runningStepReports === true, "historyReport.running.unexpected", `${path}.seconds`,
      "this provider takes begin and end only; a running report was never asked for");
  }
  return into.violations;
}

/** A silenced device says who silenced it; one that flows, or whose flow the host cannot know, says nothing. */
function validateMutedBy(device: Record<string, unknown>, rule: string, path: string, into: Collector): void {
  if (device.flowing === false) {
    into.oneOf(device.mutedBy, MUTED_BY, `${rule}.mutedBy`, `${path}.mutedBy`);
  } else {
    into.require(device.mutedBy === undefined, `${rule}.mutedBy.unexpected`, `${path}.mutedBy`,
      "mutedBy says who silenced a device that is not flowing; a flowing one names nobody");
  }
}

export function validateHostReport(report: unknown, path = "host"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(report)) {
    into.add("host.shape", path, "a host report must be an object");
    return into.violations;
  }
  into.require(typeof report.online === "boolean", "host.online", `${path}.online`, "a host report says whether it has a network");
  if (report.audio === undefined) return into.violations;
  if (!isPlainObject(report.audio)) {
    into.add("host.audio.shape", `${path}.audio`, "audio must be an object when present, with input and output");
    return into.violations;
  }
  const input = report.audio.input;
  const at = `${path}.audio.input`;
  if (!isPlainObject(input)) {
    into.add("host.audio.input.shape", at, "audio carries its input");
  } else if (input.status === "available") {
    into.require(typeof input.localAudio === "object" && input.localAudio !== null, "host.audio.input.localAudio", `${at}.localAudio`,
      "a ready input carries the captured microphone");
    into.require(typeof input.flowing === "boolean", "host.audio.input.flowing", `${at}.flowing`,
      "a ready input says whether audio is flowing through it");
    validateMutedBy(input, "host.audio.input", at, into);
    into.require(input.failure === undefined, "host.audio.input.failure.unexpected", `${at}.failure`, "a ready input carries no failure");
    into.require(input.reason === undefined, "host.audio.input.reason.unexpected", `${at}.reason`, "a ready input has no reason to be unavailable");
  } else if (input.status === "unavailable") {
    into.oneOf(input.reason, HOST_AUDIO_REASONS, "host.audio.input.reason", `${at}.reason`);
    validateUnavailable(input, "host.audio.input", at, into);
    into.require(input.localAudio === undefined, "host.audio.input.localAudio.unexpected", `${at}.localAudio`,
      "an unavailable input carries no microphone");
    into.require(input.flowing === undefined, "host.audio.input.flowing.unexpected", `${at}.flowing`,
      "an unavailable input has nothing to flow");
    into.require(input.mutedBy === undefined, "host.audio.input.mutedBy.unexpected", `${at}.mutedBy`,
      "an unavailable input was not silenced; it is absent");
  } else {
    into.add("host.audio.input.status", `${at}.status`, `an input is available or unavailable, not ${describeValue(input.status)}`);
  }
  const output = report.audio.output;
  const out = `${path}.audio.output`;
  if (!isPlainObject(output)) {
    into.add("host.audio.output.shape", out, "audio carries its output");
  } else if (output.status === "available") {
    // Whether the speaker is silenced is stated only where the host can know it: a browser mostly cannot, and omits it.
    if (output.flowing !== undefined) {
      into.require(typeof output.flowing === "boolean", "host.audio.output.flowing", `${out}.flowing`,
        "flowing says whether audio reaches the speaker, when the host can know");
    }
    validateMutedBy(output, "host.audio.output", out, into);
    into.require(output.failure === undefined, "host.audio.output.failure.unexpected", `${out}.failure`, "a ready output carries no failure");
    into.require(output.reason === undefined, "host.audio.output.reason.unexpected", `${out}.reason`, "a ready output has no reason to be unavailable");
  } else if (output.status === "unavailable") {
    into.oneOf(output.reason, HOST_OUTPUT_REASONS, "host.audio.output.reason", `${out}.reason`);
    validateUnavailable(output, "host.audio.output", out, into);
    into.require(output.flowing === undefined, "host.audio.output.flowing.unexpected", `${out}.flowing`,
      "an unavailable output has nothing to flow");
    into.require(output.mutedBy === undefined, "host.audio.output.mutedBy.unexpected", `${out}.mutedBy`,
      "an unavailable output was not silenced; it is absent");
  } else {
    into.add("host.audio.output.status", `${out}.status`, `an output is available or unavailable, not ${describeValue(output.status)}`);
  }
  return into.violations;
}

// ---------------------------------------------------------------------------
// Commands.
// ---------------------------------------------------------------------------

const LEAD_ASSIST_ACTIONS = ["request", "cancel"] as const;


/** Validate the exact interaction/assignment target before provider command dispatch. */
export function validateTaskCommandRequest(request: unknown, task: unknown, path: string,
  taskContext: Omit<TaskValidationContext, "channel">): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(request) || !isPlainObject(task)) {
    into.add("command.request.shape", path, "a request and the current published task are required");
    return into.violations;
  }
  into.filled(request.assignmentId, "command.request.assignmentId", `${path}.assignmentId`, "name the assignment");
  into.require(request.assignmentId === task.assignmentId, "command.request.assignmentId.mismatch", `${path}.assignmentId`, "the command must target this exact assignment");
  for (const key of Object.keys(request)) into.require(["assignmentId", "command"].includes(key),
    "command.request.field", `${path}.${key}`, "unsupported task command request field");
  into.violations.push(...validateTaskCommand(request.command, task, `${path}.command`, taskContext));
  return into.violations;
}

/**
 * Checks that a command is issuable against the task it names: capability, phase and required state.
 * Without a task only the command's shape is checked.
 */
export function validateTaskCommand(command: unknown): ProtocolViolation[];
export function validateTaskCommand(command: unknown, task: unknown, path: string, taskContext: Omit<TaskValidationContext, "channel">): ProtocolViolation[];
export function validateTaskCommand(command: unknown, task?: unknown, path = "command", taskContext?: Omit<TaskValidationContext, "channel">): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(command)) {
    into.add("command.shape", path, "a command must be an object");
    return into.violations;
  }
  const type = command.type;
  const channel = isPlainObject(task) && typeof task.channel === "string" && isChannel(task.channel) ? task.channel : undefined;
  const names: readonly string[] = channel !== undefined
    ? TASK_COMMAND_NAMES[channel]
    : [...new Set([...TASK_COMMAND_NAMES.voice, ...TASK_COMMAND_NAMES.chat, ...TASK_COMMAND_NAMES.email])];
  if (type === "custom") {
    into.filled(command.name, "command.custom.name", `${path}.name`, "a custom command names the control it presses");
  }
  if (type !== "custom" && !into.require(typeof type === "string" && names.includes(type), "command.type", `${path}.type`,
    channel === undefined ? `unsupported command: ${describeValue(type)}` : `a ${channel} task has no ${describeValue(type)} command`)) {
    return into.violations;
  }
  // Built-in commands carry only their declared fields; custom controls own their payload.
  // Recording already applies its action-specific field check below.
  if (type !== "custom" && type !== "recording") {
    let fields = ["type"];
    switch (type) {
      case "dial": case "connect-back": fields.push("dialId"); break;
      case "complete": fields.push("outcome", "notes"); break;
      case "schedule": fields.push("at", "note"); break;
      case "lead-assist":
        fields.push("action");
        if (command.action === "request") fields.push("note");
        break;
      case "add-to-call": case "new-call": fields.push("dialId", "contactId", "number"); break;
      case "remove-from-call": fields.push("contactId", "party"); break;
      case "send":
        fields.push("sendId", "text", "internal", "attachmentIds", "savedReplyId");
        if (channel !== "chat") fields.push("html", "mode", "inReplyTo", "to", "cc");
        break;
      case "typing": fields.push("typing"); break;
      case "mark-read": fields.push("upTo"); break;
      case "transfer": fields.push("contactId", "note"); break;
      case "invite": fields.push("contactId"); break;
    }
    for (const key of Object.keys(command)) into.require(fields.includes(key), "command.field", `${path}.${key}`,
      "field is not supported for this command");
  }
  const dial = (rule: string) => into.filled(command.dialId, rule, `${path}.dialId`, "a command that dials carries the host's dialId");
  switch (type) {
    case "dial":
      dial("command.dial.dialId");
      break;
    case "connect-back":
      dial("command.connectBack.dialId");
      break;
    case "schedule":
      into.timestamp(command.at, "command.schedule.at", `${path}.at`);
      if (command.note !== undefined) into.filled(command.note, "command.schedule.note", `${path}.note`, "a note must not be empty when present");
      break;
    case "lead-assist":
      into.oneOf(command.action, LEAD_ASSIST_ACTIONS, "command.leadAssist.action", `${path}.action`);
      if (command.note !== undefined) into.filled(command.note, "command.leadAssist.note", `${path}.note`, "a note must not be empty when present");
      break;
    case "add-to-call":
      dial("command.addToCall.dialId");
      if (command.number === undefined) {
        into.filled(command.contactId, "command.addToCall.contactId", `${path}.contactId`, "an add names the contact it dials in, or the number typed");
      } else {
        into.filled(command.number, "command.addToCall.number", `${path}.number`, "a typed number must not be empty");
        into.require(command.contactId === undefined, "command.addToCall.number.both", path, "an add names a contact or a typed number, never both");
      }
      break;
    case "new-call":
      dial("command.newCall.dialId");
      if (command.number === undefined) {
        into.filled(command.contactId, "command.newCall.contactId", `${path}.contactId`, "a new call names the contact it dials, or the number typed");
      } else {
        into.filled(command.number, "command.newCall.number", `${path}.number`, "a typed number must not be empty");
        into.require(command.contactId === undefined, "command.newCall.number.both", path, "a new call names a contact or a typed number, never both");
      }
      break;
    case "remove-from-call": {
      const party = command.party === true;
      const contact = isFilled(command.contactId);
      into.require(party !== contact, "command.removeFromCall.target", path,
        "a remove names one person: the party, or an added entry by its contactId, never both and never neither");
      break;
    }
    case "recording":
      into.violations.push(...validateRecordingCommandShape(command, path));
      break;
    case "send": {
      into.filled(command.sendId, "command.send.sendId", `${path}.sendId`, "every send carries a fresh sendId");
      const files = command.attachmentIds;
      if (files !== undefined) {
        into.require(Array.isArray(files) && files.length > 0 && files.every(isFilled), "command.send.attachmentIds", `${path}.attachmentIds`,
          "attachmentIds lists the files uploaded for this send: at least one id, or omit it");
      }
      into.require(typeof command.text === "string" && (command.text.trim().length > 0 || (Array.isArray(files) && files.length > 0)), "command.send.text", `${path}.text`,
        "a send carries text, or files and text that may be empty");
      if (command.internal !== undefined) into.require(command.internal === true, "command.send.internal", `${path}.internal`, "internal is declared by presence: send true or omit it");
      if (command.savedReplyId !== undefined) into.filled(command.savedReplyId, "command.send.savedReply", `${path}.savedReplyId`, "savedReplyId names a saved reply; omit it rather than send it empty");
      if (channel === "email") validateEmailSendShape(command, path, into);
      break;
    }
    case "typing":
      into.require(typeof command.typing === "boolean", "command.typing.typing", `${path}.typing`, "typing carries the state it wants: true or false");
      break;
    case "mark-read":
      into.filled(command.upTo, "command.markRead.upTo", `${path}.upTo`, "upTo is the id of the newest message the agent has seen");
      break;
    case "transfer": case "invite":
      into.filled(command.contactId, `command.${type}.contactId`, `${path}.contactId`, `a ${type} names the contact, by id`);
      if (command.note !== undefined) into.filled(command.note, "command.transfer.note", `${path}.note`, "a note must not be empty when present");
      break;
    case "complete":
      if (command.outcome !== undefined) into.filled(command.outcome, "command.complete.outcome", `${path}.outcome`, "an outcome must not be empty when present");
      if (command.notes !== undefined) into.require(typeof command.notes === "string", "command.complete.notes", `${path}.notes`, "notes must be a string when present");
      break;
    default:
      break;
  }
  if (task === undefined) return into.violations;
  if (taskContext === undefined) throw new TypeError("validateTaskCommand: a task is validated against the manifest's levels; pass taskContext with it");
  const published = new Collector();
  validateTaskInto(task, { ...taskContext, channel: channel ?? "voice" }, `${path}.task`, published);
  if (published.violations.length > 0 || !isPlainObject(task)) {
    into.add("command.task", `${path}.task`,
      `the task the command is held to is not one the wire published (${published.violations.map(v => v.rule).join(", ")}): pass the task as the provider sent it, or validate the command's shape alone`);
    return into.violations;
  }

  if (type === "custom") {
    // A custom command presses a control the task published.
    const custom = isPlainObject(task) && isPlainObject(task.capabilities) ? task.capabilities.custom : undefined;
    const control = Array.isArray(custom) ? custom.filter(isPlainObject).find(entry => entry.id === command.name) : undefined;
    if (control === undefined) {
      into.add("command.capability.custom", path, `custom ${describeValue(command.name)} presses a control the task never published`);
      return into.violations;
    }
    if (isPlainObject(control.ui) && control.ui.control === "toggle") {
      into.require(typeof command.on === "boolean", "command.custom.on", `${path}.on`, "a custom toggle carries the state it wants as a boolean");
    }
    if (isPlainObject(control.prompt) && Array.isArray(control.prompt.fields)) {
      for (const field of control.prompt.fields.filter(isPlainObject)) {
        if (typeof field.name === "string" && (field.required === true || command[field.name] !== undefined)) {
          into.require(typeof command[field.name] === "string" && (field.required !== true || (command[field.name] as string).length > 0), "command.custom.prompt", `${path}.${field.name}`,
            `${field.name} must be a string when supplied, and a required field must have a value`);
        }
      }
    }
    return into.violations;
  }

  // What the task has to offer or be in for the command to be issuable.
  const capabilities = isPlainObject(task.capabilities) ? task.capabilities : {};
  const offered = (name: string): boolean => {
    const declared = capabilities[name];
    if (declared === undefined) {
      into.add(`command.capability.${name}`, path, `${describeValue(type)} needs the ${name} capability, and the task does not offer it`);
      return false;
    }
    if (isLocked(declared)) {
      into.add("command.capability.locked", path, `${name} stands locked by ${describeValue(declared.lockedBy)}: the control is present without permission`);
      return false;
    }
    return true;
  };
  const inPhase = (rule: string, ...phases: string[]) =>
    into.require(typeof task.phase === "string" && phases.includes(task.phase), rule, path, `${describeValue(type)} belongs to ${phases.join(" or ")}, and the task is ${describeValue(task.phase)}`);
  const interaction = () => inPhase("command.phase.interaction", "in-progress", "paused");

  const onCall = Array.isArray(task.onCall) ? task.onCall.filter(isPlainObject) : [];
  const consultingEntry = onCall.find(entry => entry.role === "added" && entry.consulting === true);
  switch (type) {
    case "accept": case "decline":
      inPhase("command.phase.pending", "pending");
      if (type === "decline") offered("decline");
      if (type === "accept") into.require(task.acceptance !== "device", "command.accept.device", path,
        "this offer is taken by answering the handset; the agent application sends no accept");
      break;
    case "dial":
      inPhase("command.phase.preview", "preview");
      break;
    case "hold": case "resume":
      offered("hold"); interaction();
      if (type === "resume") into.require(!consultingEntry, "command.resume.consulting", path,
        "the agent is on a new call: end it with remove-from-call, then resume the party");
      break;
    case "end-call":
      offered("endCall");
      // The agent's own dial still ringing is called off in whatever phase it rings in.
      if (!onCall.some(entry => entry.role === "party" && entry.stage === "ringing" && typeof entry.dialId === "string")) interaction();
      into.require(task.phase !== "paused", "command.endCall.held", path, "the caller is on hold: resume before ending your part");
      break;
    case "terminate-call": offered("terminateCall"); interaction(); break;
    case "recording": {
      if (!offered("recording")) break;
      const policy = capabilities.recording;
      const state = task.recordings ?? [];
      into.violations.push(...validateRecordingCommandState(command, policy, state, path));
      if (command.action === "start" || command.action === "resume") {
        interaction();
        into.require(task.audio === "started", "recording.request.phase", path, "capture needs live audio");
      } else inPhase("command.phase.interaction", "in-progress", "paused", "completing");
      break;
    }
    case "connect-back":
      offered("connectBack");
      inPhase("command.phase.completing", "completing");
      break;
    case "schedule":
      // A follow-up is promised on the call and written up in wrap alike.
      offered("schedule");
      inPhase("command.phase.interaction", "in-progress", "paused", "completing");
      break;
    case "lead-assist":
      interaction();
      offered("leadAssist");
      if (command.action === "cancel") {
        into.require(isPlainObject(task.leadAssist) && task.leadAssist.stage === "requested", "command.leadAssist.requested", path,
          "cancel needs a request standing: leadAssist with stage requested");
      }
      break;
    case "add-to-call": {
      interaction();
      if (!offered("addToCall")) break;
      const declared = capabilities.addToCall;
      if (command.contactId !== undefined) {
        const narrowed = isPlainObject(declared) && Array.isArray(declared.contactIds) ? declared.contactIds : undefined;
        into.require(narrowed === undefined || narrowed.includes(command.contactId), "command.addToCall.contactId.unlisted", `${path}.contactId`,
          `${describeValue(command.contactId)} is not among the contacts this task offers to add`);
      }
      if (command.number !== undefined) {
        into.require(isPlainObject(declared) && declared.destinations === "any-number", "command.addToCall.number.contactsOnly", `${path}.number`,
          "this task adds contacts only: a typed number needs any-number");
      }
      break;
    }
    case "new-call": {
      interaction();
      if (!offered("newCall")) break;
      into.require(task.phase !== "in-progress", "command.newCall.held", path,
        "a new call is placed from a held call: hold the party first, so they do not hear it");
      into.require(!consultingEntry, "command.newCall.single", path, "one new call at a time: end this one first");
      const declared = capabilities.newCall;
      if (command.number !== undefined) {
        into.require(isPlainObject(declared) && declared.destinations === "any-number", "command.newCall.number.contactsOnly", `${path}.number`,
          "this call dials contacts only: a typed number needs any-number");
      }
      break;
    }
    case "remove-from-call": {
      interaction();
      // Ending a new call is part of placing it.
      const endsNewCall = command.contactId !== undefined && consultingEntry?.contactId === command.contactId
        && capabilities.newCall !== undefined && !isLocked(capabilities.newCall);
      if (!endsNewCall && !offered("removeFromCall")) break;
      const others = onCall.filter(entry => entry.role !== "agent");
      if (command.party === true) {
        into.require(others.some(entry => entry.role !== "party"), "command.removeFromCall.alone", path,
          "removing the party would leave the agent alone: that is end-call");
      } else if (isFilled(command.contactId)) {
        into.require(onCall.some(entry => entry.role === "added" && entry.contactId === command.contactId), "command.removeFromCall.unknown", path,
          `no added entry on onCall has contactId ${describeValue(command.contactId)}`);
        into.require(others.length > 1, "command.removeFromCall.alone", path,
          "removing the last other person would leave the agent alone: that is end-call");
      }
      break;
    }
    case "send": {
      inPhase("command.phase.conversation", "in-progress");
      if (command.internal === true) offered("internalNotes");
      if (command.attachmentIds !== undefined && offered("attachments")) {
        into.require(isPlainObject(capabilities.attachments) && capabilities.attachments.send === true, "command.send.attachments", `${path}.attachmentIds`,
          "the task lets files arrive and not be sent: sending one needs attachments.send");
      }
      if (command.savedReplyId !== undefined) {
        const replies = Array.isArray(capabilities.savedReplies) ? capabilities.savedReplies : [];
        into.require(replies.some(reply => isPlainObject(reply) && reply.id === command.savedReplyId), "command.send.savedReply", `${path}.savedReplyId`,
          `${describeValue(command.savedReplyId)} is not a saved reply the task published`);
      }
      if (command.mode === "reply-all") offered("replyAll");
      if (command.mode === "forward" && offered("forward")) {
        const listed = isPlainObject(capabilities.forward) && Array.isArray(capabilities.forward.addresses) ? capabilities.forward.addresses : undefined;
        if (listed !== undefined && Array.isArray(command.to)) {
          const allowed = new Set(listed.filter(isPlainObject).map(entry => String(entry.address).toLowerCase()));
          command.to.forEach((entry: unknown, index: number) => {
            if (isPlainObject(entry) && typeof entry.address === "string") into.require(allowed.has(entry.address.toLowerCase()), "command.send.forward.unlisted", `${path}.to[${index}]`,
              `${entry.address} is not among the addresses this task forwards to`);
          });
        }
      }
      break;
    }
    case "typing": offered("typing"); inPhase("command.phase.conversation", "in-progress"); break;
    case "end-chat": offered("endChat"); inPhase("command.phase.conversation", "in-progress"); break;
    case "transfer": case "invite": {
      inPhase("command.phase.conversation", "in-progress");
      if (!offered(type)) break;
      const declared = capabilities[type];
      const listed = isPlainObject(declared) && Array.isArray(declared.contactIds) ? declared.contactIds : [];
      into.require(listed.includes(command.contactId), `command.${type}.contactId.unlisted`, `${path}.contactId`,
        `${describeValue(command.contactId)} is not among the contacts this task offers to ${type}`);
      break;
    }
    case "complete": {
      into.require(task.externalClosure === undefined, "command.complete.externalClosure", path,
        "another system is closing this task, so the agent is not offered Complete");
      into.require(!(task.completionMode === "provider-automatic" && task.wrapAllowance === 0), "command.complete.wrapAllowance", path,
        "the task has no wrap: under provider-automatic with wrapAllowance 0 the provider ends it itself, and there is nothing to complete");
      const outcomes = capabilities.outcomes;
      if (outcomes === undefined) {
        into.require(command.outcome === undefined, "command.complete.outcome.unexpected", `${path}.outcome`,
          "the task declares no outcomes; complete travels with no code");
        into.require(command.notes === undefined, "command.complete.notes.unexpected", `${path}.notes`,
          "the task declares no outcomes; complete travels with no notes");
      } else if (outcomes === true) {
        into.require(command.outcome === undefined, "command.complete.outcome.unexpected", `${path}.outcome`,
          "a bare outcomes control publishes no code, so complete carries none");
      } else if (isPlainObject(outcomes)) {
        if (Array.isArray(outcomes.codes) && command.outcome !== undefined) {
          into.require(outcomes.codes.some(code => isPlainObject(code) && code.id === command.outcome), "command.complete.outcome.unknown", `${path}.outcome`,
            `${describeValue(command.outcome)} is not a code the task published`);
        }
        if (outcomes.required === true) {
          into.require(command.outcome !== undefined, "command.complete.outcome.required", `${path}.outcome`,
            "the task requires an outcome and complete carries none");
        }
        if (outcomes.notes === "none") {
          into.require(command.notes === undefined, "command.complete.notes.unexpected", `${path}.notes`, "the task takes no notes");
        } else if (outcomes.notes === "required") {
          into.require(typeof command.notes === "string" && command.notes.length > 0, "command.complete.notes.required", `${path}.notes`, "the task requires notes and complete carries none");
        }
      }
      break;
    }
    default:
      break;
  }
  return into.violations;
}

/**
 * What a call booked from the idle calendar needs: a destination, a time and at most a note, held to
 * the manifest's `scheduleCall` where one is given.
 */
export function validateScheduleCallRequest(request: unknown, manifest?: unknown, path = "scheduleCall"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(request)) {
    into.add("scheduleCall.shape", path, "scheduleCall takes { destination | pastCallId | contactId, at, note? }");
    return into.violations;
  }
  for (const field of Object.keys(request)) {
    into.require([...CALL_TARGETS, "at", "note"].includes(field), "scheduleCall.field", `${path}.${field}`,
      `scheduleCall carries whom the call is for, a time and a note, not ${field}`);
  }
  validateCallTargetInto(request, "scheduleCall", path, into);
  into.timestamp(request.at, "scheduleCall.at", `${path}.at`);
  if (request.note !== undefined) into.filled(request.note, "scheduleCall.note", `${path}.note`, "a note must not be empty when present");
  if (manifest !== undefined) {
    const declared = isPlainObject(manifest) && isPlainObject(manifest.idleCapabilities) ? manifest.idleCapabilities.scheduleCall : undefined;
    into.require(declared !== undefined, "scheduleCall.capability", path, "the manifest does not declare scheduleCall");
  }
  return into.violations;
}

const CALL_TARGETS = ["destination", "pastCallId", "contactId"] as const;

/** Exactly one of a typed or picked number, a past call's id or a contact's id, and that one filled. */
function validateCallTargetInto(request: Record<string, unknown>, rule: string, path: string, into: Collector): void {
  const named = CALL_TARGETS.filter(field => request[field] !== undefined);
  into.require(named.length === 1, `${rule}.target`, path,
    `name whom the call is for once: a destination, a pastCallId or a contactId, not ${named.length === 0 ? "none" : named.join(" and ")}`);
  for (const field of named) into.filled(request[field], `${rule}.${field}`, `${path}.${field}`, `${field} must not be empty`);
}

/**
 * What a dial from the idle dialpad needs: the agent application's `dialId` and whom it is for,
 * held to the manifest's `dial` where one is given.
 */
export function validateDialRequest(request: unknown, manifest?: unknown, path = "dial"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(request)) {
    into.add("dial.shape", path, "dial takes { dialId, destination | pastCallId | contactId }");
    return into.violations;
  }
  for (const field of Object.keys(request)) {
    into.require([...CALL_TARGETS, "dialId"].includes(field), "dial.field", `${path}.${field}`,
      `dial carries a dialId and whom the call is for, not ${field}`);
  }
  into.filled(request.dialId, "dial.dialId", `${path}.dialId`, "a dial carries the agent application's dialId");
  validateCallTargetInto(request, "dial", path, into);
  if (manifest !== undefined) {
    const declared = isPlainObject(manifest) && isPlainObject(manifest.idleCapabilities) ? manifest.idleCapabilities.dial : undefined;
    into.require(declared !== undefined, "dial.capability", path, "the manifest does not declare dial");
  }
  return into.violations;
}

/** A scheduled call the agent cancels: the activity's id, under a declared `cancelScheduledCall`. */
export function validateCancelScheduledCallRequest(request: unknown, manifest?: unknown, path = "cancelScheduledCall"): ProtocolViolation[] {
  return validateScheduledCallChange("cancelScheduledCall", ["activityId"], request, manifest, path);
}

/** A scheduled call the agent moves: the activity's id and the new time, under a declared `rescheduleCall`. */
export function validateRescheduleCallRequest(request: unknown, manifest?: unknown, path = "rescheduleCall"): ProtocolViolation[] {
  return validateScheduledCallChange("rescheduleCall", ["activityId", "at"], request, manifest, path);
}

function validateScheduledCallChange(method: "cancelScheduledCall" | "rescheduleCall", fields: readonly string[], request: unknown,
  manifest: unknown, path: string): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(request)) {
    into.add(`${method}.shape`, path, `${method} takes { ${fields.join(", ")} }`);
    return into.violations;
  }
  for (const field of Object.keys(request)) {
    into.require(fields.includes(field), `${method}.field`, `${path}.${field}`, `${method} carries ${fields.join(" and ")}, not ${field}`);
  }
  into.filled(request.activityId, `${method}.activityId`, `${path}.activityId`, "name the calendar activity by its id");
  if (fields.includes("at")) into.timestamp(request.at, `${method}.at`, `${path}.at`);
  if (manifest !== undefined) {
    const declared = isPlainObject(manifest) && isPlainObject(manifest.idleCapabilities) ? manifest.idleCapabilities[method] : undefined;
    into.require(declared === true, `${method}.capability`, path, `the manifest does not declare ${method}`);
  }
  return into.violations;
}

/** The connection methods whose results `validateResult` knows. */
export type ResultMethod =
  | "execute"
  | "dial"
  | "scheduleCall"
  | "cancelScheduledCall"
  | "rescheduleCall"
  | "setCapacity"
  | "requestBreak"
  | "commitBreak"
  | "cancelBreak"
  | "endBreak"
  | "answerPrompt"
  | "requestNextCall"
  | "cancelNextCall"
  | "releaseLinedUp"
  | "executeTeam"
  | "openAudio"
  | "setPreference"
  | "recordStep";

// Each method's success and failure status; a method missing here fails to compile.
const RESULT_STATUSES: Record<ResultMethod, { success: string; failure: string | undefined }> = {
  execute: { success: "applied", failure: "failed" },
  dial: { success: "dialling", failure: "failed" },
  scheduleCall: { success: "applied", failure: "failed" },
  cancelScheduledCall: { success: "applied", failure: "failed" },
  rescheduleCall: { success: "applied", failure: "failed" },
  // A statement, not a request: taken, never refused.
  setCapacity: { success: "applied", failure: undefined },
  requestBreak: { success: "requested", failure: "failed" },
  commitBreak: { success: "committed", failure: "failed" },
  cancelBreak: { success: "cancelled", failure: "failed" },
  endBreak: { success: "ended", failure: "failed" },
  answerPrompt: { success: "answered", failure: "failed" },
  requestNextCall: { success: "requested", failure: "failed" },
  cancelNextCall: { success: "cancelled", failure: "failed" },
  releaseLinedUp: { success: "released", failure: "failed" },
  executeTeam: { success: "applied", failure: "failed" },
  openAudio: { success: "opened", failure: "unavailable" },
  setPreference: { success: "applied", failure: "failed" },
  recordStep: { success: "recorded", failure: "failed" },
};

/** Validates what a connection method answered. */
export function validateResult(result: unknown, method: ResultMethod, path = "result", dialId?: string): ProtocolViolation[] {
  const into = new Collector();
  // A command that dials answers `dialling` and restates the host's dialId.
  const dials = method === "dial" || (method === "execute" && dialId !== undefined);
  const statuses = dials ? { success: "dialling", failure: RESULT_STATUSES[method].failure } : RESULT_STATUSES[method];
  if (!isPlainObject(result)) {
    into.add("result.shape", path, `${method} must answer an object`);
    return into.violations;
  }
  if (method === "openAudio" && result.status !== "opened") {
    into.require(result.audio === undefined, "result.audio.unexpected", `${path}.audio`, "only opened carries an audio session");
  }
  if (result.status === statuses.success) {
    into.require(result.failure === undefined, "result.failure.unexpected", `${path}.failure`,
      `${statuses.success} carries no failure`);
    if (method === "openAudio") {
      if (isPlainObject(result.audio)) {
        // Streams may come from another realm or a runtime without MediaStream, so only the shape is checked.
        into.require(isPlainObject(result.audio.remoteAudio), "result.audio.remoteAudio", `${path}.audio.remoteAudio`, "an opened session carries its remote audio stream");
        for (const method of ["setMuted", "close"] as const) {
          into.require(typeof result.audio[method] === "function", `result.audio.${method}`, `${path}.audio.${method}`, `an audio session implements ${method}`);
        }
      } else {
        into.add("result.audio", `${path}.audio`, "opened carries the audio session");
      }
    }
    if (dials) {
      if (into.filled(result.dialId, "result.dialId", `${path}.dialId`, "dialling restates the dialId the host sent") && dialId !== undefined) {
        into.require(result.dialId === dialId, "result.dialId.mismatch", `${path}.dialId`,
          `the host dialled ${dialId} and the provider answered for ${describeValue(result.dialId)}`);
      }
    } else {
      into.require(result.dialId === undefined, "result.dialId.unexpected", `${path}.dialId`, `${statuses.success} dialled nothing and names no dial`);
    }
    if (method === "recordStep") into.timestamp(result.at, "result.recordStep.at", `${path}.at`);
  } else if (statuses.failure !== undefined && result.status === statuses.failure) {
    if (result.failure === undefined) {
      into.add("result.failure.required", `${path}.failure`, `${statuses.failure} carries the failure that says why`);
    } else {
      validateFailureInto(result.failure, `${path}.failure`, into);
    }
  } else {
    into.add("result.status", `${path}.status`,
      `${method} answers ${statuses.success} or ${statuses.failure}, not ${describeValue(result.status)}`);
  }
  return into.violations;
}

// ---------------------------------------------------------------------------
// Authentication.
// ---------------------------------------------------------------------------

/** An IANA zone name the runtime knows: `Asia/Kolkata` is one, an offset or a made-up name is not. */
export function isTimeZone(value: unknown): value is string {
  // The runtime accepts a bare offset such as +05:30 as a zone; this wire does not.
  if (typeof value !== "string" || value.trim() === "" || /^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Whether two zone names denote one zone: `Asia/Kolkata` and `Asia/Calcutta` do, and a name is judged by what it denotes. */
export function sameTimeZone(a: unknown, b: unknown): boolean {
  if (!isTimeZone(a) || !isTimeZone(b)) return false;
  const canonical = (zone: string) => new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  return a === b || canonical(a) === canonical(b);
}

/** The zone a host sends at connect: required, and an IANA name. */
export function validateTimeZone(value: unknown, path = "context.timeZone"): ProtocolViolation[] {
  const into = new Collector();
  into.require(isTimeZone(value), "context.timeZone", path,
    "a host states the agent's time zone at connect as an IANA name, such as Asia/Kolkata; an offset cannot survive a daylight-saving boundary");
  return into.violations;
}

/** One page of call history, held to its request. */
export function validateCallHistory(result: unknown, request: { since: string; limit: number }, levels: readonly string[], path = "getCallHistory"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result) || (result.status !== "page" && result.status !== "failed")) {
    into.add("callHistory.shape", path, "getCallHistory answers { status: \"page\", calls, next? } or { status: \"failed\", failure }");
    return into.violations;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return into.violations;
  }
  if (result.next !== undefined) into.filled(result.next, "callHistory.next", `${path}.next`, "next, when present, is a non-empty cursor; leave it out on the last page");
  if (!Array.isArray(result.calls)) {
    into.add("callHistory.calls", `${path}.calls`, "a page carries calls, [] when there are none");
    return into.violations;
  }
  into.require(result.calls.length <= request.limit, "callHistory.limit", `${path}.calls`,
    `${result.calls.length} calls answered a request for at most ${request.limit}`);
  const since = Date.parse(request.since);
  const ids = new Set<string>();
  let previous: number | undefined;
  result.calls.forEach((call: unknown, index: number) => {
    const at = `${path}.calls[${index}]`;
    if (!isPlainObject(call)) {
      into.add("callHistory.call.shape", at, "a past call must be an object");
      return;
    }
    if (into.filled(call.id, "callHistory.call.id", `${at}.id`, "a past call needs the provider's id")) {
      into.require(!ids.has(call.id as string), "callHistory.call.id.unique", `${at}.id`, `${call.id} appears twice`);
      ids.add(call.id as string);
    }
    if (call.direction !== undefined) into.oneOf(call.direction, CALL_DIRECTIONS, "callHistory.call.direction", `${at}.direction`);
    validateContactInto(call.party, `${at}.party`, into, levels);
    if (call.answered !== undefined) into.require(typeof call.answered === "boolean", "callHistory.call.answered", `${at}.answered`, "answered is true or false, or absent where the platform did not record it");
    if (into.timestamp(call.startedAt, "callHistory.call.startedAt", `${at}.startedAt`)) {
      const instant = Date.parse(call.startedAt as string);
      into.require(instant >= since, "callHistory.call.since", `${at}.startedAt`, `${call.startedAt} is before since, ${request.since}`);
      if (previous !== undefined) {
        into.require(instant <= previous, "callHistory.order", `${at}.startedAt`, "calls come newest first");
      }
      previous = instant;
    }
    if (call.talkSeconds !== undefined) {
      into.require(call.answered === true, "callHistory.call.talkSeconds.answered", `${at}.talkSeconds`,
        "only an answered call has talk time; leave talkSeconds out");
      into.require(Number.isInteger(call.talkSeconds) && (call.talkSeconds as number) >= 0, "callHistory.call.talkSeconds", `${at}.talkSeconds`,
        "talkSeconds is a whole number of seconds, 0 or more");
    }
  });
  return into.violations;
}

// ---------------------------------------------------------------------------
// Customer chat.
// ---------------------------------------------------------------------------

const CHAT_PRESENCES = membersOf<ChatPresence>({ present: true, idle: true, left: true });
const SENDER_ROLES = membersOf<MessageSender["role"]>({ party: true, agent: true, bot: true, system: true });

function validateChatAttachmentsCapability(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("task.attachments.shape", path, "attachments is an object: {} lets the party's files arrive, { send: true } lets the agent send them too");
    return;
  }
  if (value.send !== undefined) into.require(value.send === true, "task.attachments.send", `${path}.send`, "send is declared by presence: send true or omit it");
  if (value.maxBytes !== undefined) into.require(Number.isInteger(value.maxBytes) && (value.maxBytes as number) > 0, "task.attachments.maxBytes", `${path}.maxBytes`,
    "maxBytes is the largest file the agent may send: a whole number of bytes, more than 0");
  if (value.mediaTypes !== undefined) into.require(Array.isArray(value.mediaTypes) && value.mediaTypes.length > 0 && value.mediaTypes.every(isFilled)
    && new Set(value.mediaTypes).size === value.mediaTypes.length, "task.attachments.mediaTypes", `${path}.mediaTypes`,
    "mediaTypes lists the media types the agent may send, each once: at least one, or omit it for any");
  for (const key of ["maxBytes", "mediaTypes"] as const) {
    if (value[key] !== undefined) into.require(value.send === true, "task.attachments.send", `${path}.${key}`, `${key} limits what the agent sends, and the task lets the agent send nothing`);
  }
}

function validateChatContactsCapability(value: unknown, path: string, into: Collector): void {
  const ids = isPlainObject(value) ? value.contactIds : undefined;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isFilled)) {
    into.add("task.contacts.contactIds", `${path}.contactIds`, "contactIds lists the contacts the agent may pick, by id: at least one");
    return;
  }
  into.require(new Set(ids).size === ids.length, "task.contacts.contactIds.unique", `${path}.contactIds`, "each contact is listed once");
}

function validateSavedReplies(value: unknown, path: string, into: Collector): void {
  if (!Array.isArray(value)) {
    into.add("task.savedReplies", path, "savedReplies is an array of { id, label, text, group? }");
    return;
  }
  const seen = new Set<string>();
  value.forEach((reply: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(reply)) {
      into.add("task.savedReplies", at, "a saved reply is { id, label, text, group? }");
      return;
    }
    if (into.filled(reply.id, "task.savedReplies", `${at}.id`, "a saved reply needs the provider's id")) {
      into.require(!seen.has(reply.id as string), "task.savedReplies.id.unique", `${at}.id`, `${reply.id} appears twice`);
      seen.add(reply.id as string);
    }
    into.filled(reply.label, "task.savedReplies", `${at}.label`, "a saved reply needs a label");
    into.filled(reply.text, "task.savedReplies", `${at}.text`, "a saved reply needs its text");
    if (reply.group !== undefined) into.filled(reply.group, "task.savedReplies", `${at}.group`, "a group, when present, is not empty");
  });
}

function validateChatSenderInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value) || !into.oneOf(value.role, SENDER_ROLES, "message.from", `${path}.role`)) return;
  if (value.role === "agent") into.require(isUserId(value.userId), "message.from", `${path}.userId`, "an agent is named by user id");
  else into.require(value.userId === undefined, "message.from", `${path}.userId`, `a ${String(value.role)} is not a user`);
  if (value.name !== undefined) into.require(value.role === "bot" && isFilled(value.name), "message.from", `${path}.name`, "only a bot carries a name, and not an empty one");
}

function validateMessageInto(value: unknown, path: string, channel: "chat" | "email", into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("message.shape", path, "a message must be an object");
    return;
  }
  into.filled(value.id, "message.id", `${path}.id`, "a message needs the provider's id");
  validateChatSenderInto(value.from, `${path}.from`, into);
  into.timestamp(value.sentAt, "message.sentAt", `${path}.sentAt`);
  const files = Array.isArray(value.attachments) ? value.attachments : [];
  into.require(typeof value.text === "string" && (value.text.trim().length > 0 || files.length > 0), "message.text", `${path}.text`,
    "a message has text; one that carries files may have empty text");
  if (value.sendId !== undefined) into.filled(value.sendId, "message.sendId", `${path}.sendId`, "sendId, when present, is the agent application's id for the send");
  if (value.language !== undefined) into.require(isLanguageTag(value.language), "message.language", `${path}.language`, `${describeValue(value.language)} is not a BCP 47 language tag`);
  if (value.internal !== undefined) {
    into.require(value.internal === true && isPlainObject(value.from) && value.from.role === "agent", "message.internal", `${path}.internal`,
      "internal is declared by presence, and only an agent writes an internal note");
  }
  if (channel === "email") validateEmailPartsInto(value, path, into);
  if (value.attachments === undefined) return;
  if (!into.require(Array.isArray(value.attachments) && value.attachments.length > 0, "message.attachment", `${path}.attachments`,
    "attachments lists the message's files: at least one, or omit it")) return;
  const seen = new Set<string>();
  files.forEach((file: unknown, index: number) => {
    const at = `${path}.attachments[${index}]`;
    if (!isPlainObject(file)) {
      into.add("message.attachment", at, "an attachment is { id, name, bytes?, mediaType? }");
      return;
    }
    if (into.filled(file.id, "message.attachment", `${at}.id`, "an attachment needs the provider's id")) {
      into.require(!seen.has(file.id as string), "message.attachment.id.unique", `${at}.id`, `${file.id} appears twice`);
      seen.add(file.id as string);
    }
    into.filled(file.name, "message.attachment", `${at}.name`, "an attachment needs the file's name");
    if (file.bytes !== undefined) into.require(Number.isInteger(file.bytes) && (file.bytes as number) >= 0, "message.attachment", `${at}.bytes`, "bytes is a whole number, 0 or more");
    if (file.mediaType !== undefined) into.filled(file.mediaType, "message.attachment", `${at}.mediaType`, "a media type, when present, is not empty");
  });
}

function validateChatConversationInto(value: unknown, path: string, capabilities: unknown, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("conversation.shape", path, "conversation is an object: { presence, unread, ... }");
    return;
  }
  const presence = value.presence;
  if (into.require(isPlainObject(presence), "chat.presence", `${path}.presence`, "presence is { state, since }")) {
    into.oneOf((presence as Record<string, unknown>).state, CHAT_PRESENCES, "chat.presence", `${path}.presence.state`);
    into.timestamp((presence as Record<string, unknown>).since, "chat.presence", `${path}.presence.since`);
  }
  validateConversationBaseInto(value, path, into);
  if (value.partyTyping !== undefined) {
    into.require(value.partyTyping === true, "chat.partyTyping", `${path}.partyTyping`, "partyTyping is declared by presence: send true or omit it");
    into.require(!isPlainObject(presence) || presence.state !== "left", "chat.partyTyping", `${path}.partyTyping`, "a party who has left is not typing");
  }
  for (const key of ["deliveredUpTo", "readUpTo"] as const) {
    if (value[key] !== undefined) into.filled(value[key], "chat.receipt.upTo", `${path}.${key}`, `${key} is the id of an agent's message; omit it while there is none`);
  }
  if (value.readUpTo !== undefined) into.require(value.deliveredUpTo !== undefined, "chat.readUpTo.delivered", `${path}.readUpTo`,
    "a message read was delivered: readUpTo comes with deliveredUpTo");
  if (value.lastMessage !== undefined) {
    validateMessageInto(value.lastMessage, `${path}.lastMessage`, "chat", into);
    validateFilesOfferedInto(value.lastMessage, capabilities, `${path}.lastMessage.attachments`, into);
  }
}

/** What every task's conversation states: what is unread, and since when the party has waited. */
function validateConversationBaseInto(value: Record<string, unknown>, path: string, into: Collector): void {
  into.require(Number.isInteger(value.unread) && (value.unread as number) >= 0, "conversation.unread", `${path}.unread`, "unread is a whole number, 0 or more");
  if (value.waitingSince !== undefined) into.timestamp(value.waitingSince, "conversation.waitingSince", `${path}.waitingSince`);
}

function validateEmailConversationInto(value: unknown, path: string, capabilities: unknown, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("conversation.shape", path, "conversation is an object: { subject, unread, ... }");
    return;
  }
  validateConversationBaseInto(value, path, into);
  into.require(typeof value.subject === "string", "email.subject", `${path}.subject`, "subject is the thread's subject: a string, empty where the mail had none");
  if (value.dueBy !== undefined) into.timestamp(value.dueBy, "email.dueBy", `${path}.dueBy`);
  if (value.lastMessage !== undefined) {
    validateMessageInto(value.lastMessage, `${path}.lastMessage`, "email", into);
    validateFilesOfferedInto(value.lastMessage, capabilities, `${path}.lastMessage.attachments`, into);
  }
}

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+$/;

function validateEmailAddressesInto(value: unknown, path: string, into: Collector, atLeastOne: boolean): void {
  if (!Array.isArray(value)) {
    into.add("email.address", path, "addresses are an array of { address, name? }");
    return;
  }
  if (atLeastOne) into.require(value.length > 0, "email.envelope.to", path, "a message goes to at least one address");
  value.forEach((entry: unknown, index: number) => validateEmailAddressInto(entry, `${path}[${index}]`, into));
}

function validateEmailAddressInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("email.address", path, "an address is { address, name? }");
    return;
  }
  into.require(typeof value.address === "string" && EMAIL_ADDRESS.test(value.address), "email.address", `${path}.address`, "an address is local@domain");
  if (value.name !== undefined) into.filled(value.name, "email.address", `${path}.name`, "a display name, when present, is not empty");
}

/** The parts of a message only an email has: its envelope, its HTML body, and its inline images. */
function validateEmailPartsInto(value: Record<string, unknown>, path: string, into: Collector): void {
  const envelope = value.envelope;
  if (value.internal === true) {
    into.require(envelope === undefined, "email.envelope", `${path}.envelope`, "an internal note goes to nobody, so it has no envelope");
  } else if (into.require(isPlainObject(envelope), "email.envelope", `${path}.envelope`, "every message but an internal note carries its envelope: from, to, cc and subject")) {
    const mail = envelope as Record<string, unknown>;
    validateEmailAddressInto(mail.from, `${path}.envelope.from`, into);
    validateEmailAddressesInto(mail.to, `${path}.envelope.to`, into, true);
    if (mail.cc !== undefined) validateEmailAddressesInto(mail.cc, `${path}.envelope.cc`, into, false);
    into.require(typeof mail.subject === "string", "email.subject", `${path}.envelope.subject`, "subject is a string, empty where the mail had none");
  }
  if (value.html !== undefined) into.filled(value.html, "email.html", `${path}.html`, "html, when present, is the body as HTML; omit it where there is none");
  const ids = new Set<string>();
  (Array.isArray(value.attachments) ? value.attachments : []).forEach((file: unknown, index: number) => {
    if (!isPlainObject(file) || file.contentId === undefined) return;
    if (into.filled(file.contentId, "email.attachment.contentId", `${path}.attachments[${index}].contentId`, "contentId names an inline image; omit it rather than send it empty")) {
      into.require(!ids.has(file.contentId as string), "email.attachment.contentId", `${path}.attachments[${index}].contentId`, `${file.contentId} names two files`);
      ids.add(file.contentId as string);
    }
  });
}

/** An email send's own parts: a note, or a reply, a reply to all or a forward naming the message it answers. */
function validateEmailSendShape(command: Record<string, unknown>, path: string, into: Collector): void {
  const note = command.internal === true;
  if (!into.require(note ? command.mode === undefined : ["reply", "reply-all", "forward"].includes(command.mode as string), "command.send.mode", `${path}.mode`,
    "an email send is a reply, a reply-all or a forward, or an internal note with no mode")) return;
  if (note) {
    for (const key of ["inReplyTo", "to", "cc"] as const) into.require(command[key] === undefined, "command.send.mode", `${path}.${key}`, "an internal note goes to nobody");
  } else {
    into.filled(command.inReplyTo, "command.send.inReplyTo", `${path}.inReplyTo`, "a reply or a forward names the message it answers, by id");
  }
  if (command.mode === "forward") {
    if (into.require(Array.isArray(command.to) && command.to.length > 0, "command.send.forward.to", `${path}.to`, "a forward goes to at least one address")) {
      validateEmailAddressesInto(command.to, `${path}.to`, into, false);
    }
  } else {
    into.require(command.to === undefined, "command.send.forward.to", `${path}.to`, "a reply goes to the message's own senders; only a forward names to");
  }
  if (command.cc !== undefined) validateEmailAddressesInto(command.cc, `${path}.cc`, into, false);
  if (command.html !== undefined) into.filled(command.html, "email.html", `${path}.html`, "html, when present, is the body as HTML; omit it where there is none");
}

function validateForwardCapability(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("task.forward.shape", path, "forward is an object: {} for any address, { addresses } for only those");
    return;
  }
  if (value.addresses === undefined) return;
  if (into.require(Array.isArray(value.addresses) && value.addresses.length > 0, "task.forward.addresses", `${path}.addresses`,
    "addresses lists the only addresses a forward may go to: at least one, or omit it for any")) {
    validateEmailAddressesInto(value.addresses, `${path}.addresses`, into, false);
  }
}

/** A message with files needs the task's attachments capability, which is what obliges getAttachment. */
function validateFilesOfferedInto(message: unknown, capabilities: unknown, path: string, into: Collector): void {
  if (!isPlainObject(message) || message.attachments === undefined || !isPlainObject(capabilities)) return;
  into.require(capabilities.attachments !== undefined, "message.attachment.capability", path,
    "a message carries files and the task declares no attachments: the agent application could not open them");
}

/** What `execute` answered to a `send`, held to the command and the task's channel. */
export function validateSendResult(result: unknown, command: { sendId: string; internal?: true }, channel: "chat" | "email", self?: UserId, path = "send"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result) || (result.status !== "sent" && result.status !== "failed")) {
    into.add("message.send.result", path, "a send answers { status: \"sent\", message } or { status: \"failed\", failure }");
    return into.violations;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return into.violations;
  }
  validateMessageInto(result.message, `${path}.message`, channel, into);
  if (!isPlainObject(result.message)) return into.violations;
  into.require(result.message.sendId === command.sendId, "message.send.sendId", `${path}.message.sendId`, `the message sent under ${command.sendId} carries it back`);
  const from = result.message.from;
  into.require(isPlainObject(from) && from.role === "agent" && (self === undefined || from.userId === self), "message.send.from", `${path}.message.from`,
    "the agent's own message is from the agent, by their user id");
  into.require((result.message.internal === true) === (command.internal === true), "message.send.internal", `${path}.message.internal`,
    command.internal === true ? "a note sent internal is stored internal" : "a reply to the party is not stored as an internal note");
  return into.violations;
}

/** One page of a task's conversation, held to its request and the task's channel. */
export function validateTaskMessages(result: unknown, request: { limit: number }, channel: "chat" | "email", path = "getTaskMessages"): ProtocolViolation[] {
  const into = new Collector();
  validatePageInto(result, request, path, "message", into, (message, at) => validateMessageInto(message, at, channel, into));
  return into.violations;
}

/** What `getAttachment()` answered: a link to open now, never one to keep. */
export function validateAttachment(result: unknown, path = "getAttachment"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result) || (result.status !== "ready" && result.status !== "failed")) {
    into.add("message.attachment.result", path, "getAttachment answers { status: \"ready\", url, expiresAt? } or { status: \"failed\", failure }");
    return into.violations;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return into.violations;
  }
  let scheme: string | undefined;
  try { scheme = typeof result.url === "string" ? new URL(result.url).protocol : undefined; } catch { scheme = undefined; }
  into.require(scheme !== undefined && (ALLOWED_BROWSER_URL_SCHEMES as readonly string[]).includes(scheme), "message.attachment.url", `${path}.url`,
    "url is an absolute http or https link to the file");
  if (result.expiresAt !== undefined) into.timestamp(result.expiresAt, "message.attachment.expiresAt", `${path}.expiresAt`);
  return into.violations;
}

/** The agent application's upload, held to the task as published; with the answer, the answer too. */
export function validateUpload(request: unknown, task: unknown, result?: unknown, path = "uploadAttachment"): ProtocolViolation[] {
  const into = new Collector();
  const asked = isPlainObject(request) ? request : {};
  const capabilities = isPlainObject(task) && isPlainObject(task.capabilities) ? task.capabilities : {};
  const files = capabilities.attachments;
  into.require(isPlainObject(files) && files.send === true, "message.upload.capability", path, "the task does not let the agent send files: it declares no attachments.send");
  into.filled(asked.name, "message.upload.name", `${path}.name`, "an upload names the file");
  if (into.filled(asked.mediaType, "message.upload.mediaType", `${path}.mediaType`, "an upload states its media type") && isPlainObject(files) && Array.isArray(files.mediaTypes)) {
    into.require(files.mediaTypes.includes(asked.mediaType), "message.upload.mediaType", `${path}.mediaType`, `${describeValue(asked.mediaType)} is not a media type the task lets the agent send`);
  }
  const size = asked.data instanceof ArrayBuffer ? asked.data.byteLength : undefined;
  if (into.require(size !== undefined, "message.upload.data", `${path}.data`, "data is the file's bytes, as an ArrayBuffer") && isPlainObject(files) && typeof files.maxBytes === "number") {
    into.require(size! <= files.maxBytes, "message.upload.maxBytes", `${path}.data`, `${size} bytes is over the ${files.maxBytes} the task allows`);
  }
  if (result === undefined) return into.violations;
  if (!isPlainObject(result) || (result.status !== "uploaded" && result.status !== "failed")) {
    into.add("message.upload.result", `${path}.result`, "uploadAttachment answers { status: \"uploaded\", attachmentId } or { status: \"failed\", failure }");
  } else if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.result.failure`, into);
  } else {
    into.filled(result.attachmentId, "message.upload.attachmentId", `${path}.result.attachmentId`, "uploaded names the file for the send that carries it");
  }
  return into.violations;
}

/** One page of messages, newest first, held to its request. Colleague chat and a customer chat page alike. */
function validatePageInto(result: unknown, request: { limit: number }, path: string, prefix: "message" | "colleagueChat", into: Collector,
  each: (message: unknown, at: string) => void): void {
  const method = prefix === "message" ? "getTaskMessages" : "getColleagueMessages";
  if (!isPlainObject(result) || (result.status !== "page" && result.status !== "failed")) {
    into.add(`${prefix}.page.shape`, path, `${method} answers { status: "page", messages, next? } or { status: "failed", failure }`);
    return;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return;
  }
  if (result.next !== undefined) into.filled(result.next, `${prefix}.page.next`, `${path}.next`, "next, when present, is a non-empty cursor; leave it out on the last page");
  if (!Array.isArray(result.messages)) {
    into.add(`${prefix}.page.messages`, `${path}.messages`, "a page carries messages, [] when there are none");
    return;
  }
  into.require(result.messages.length <= request.limit, `${prefix}.limit`, `${path}.messages`,
    `${result.messages.length} messages answered a request for at most ${request.limit}`);
  const ids = new Set<string>();
  let previous: number | undefined;
  result.messages.forEach((message: unknown, index: number) => {
    const at = `${path}.messages[${index}]`;
    each(message, at);
    if (!isPlainObject(message)) return;
    if (isFilled(message.id)) {
      into.require(!ids.has(message.id as string), prefix === "message" ? "message.id.unique" : "colleagueChat.message.id.unique", `${at}.id`, `${message.id} appears twice`);
      ids.add(message.id as string);
    }
    if (isIsoTimestamp(message.sentAt)) {
      const instant = Date.parse(message.sentAt as string);
      if (previous !== undefined) into.require(instant <= previous, `${prefix}.page.order`, `${at}.sentAt`, "messages come newest first");
      previous = instant;
    }
  });
}

// ---------------------------------------------------------------------------
// Colleague chat.
// ---------------------------------------------------------------------------

const CONVERSATION_KINDS = ["direct", "group", "team"] as const;

const conversationMembers = (conversation: unknown): unknown[] | undefined =>
  isPlainObject(conversation) && Array.isArray(conversation.members) ? conversation.members : undefined;

function validateColleaguesInto(value: unknown, path: string, context: ReaderContext, into: Collector): void {
  if (!Array.isArray(value)) {
    into.add("colleagueChat.colleagues", path, "colleagues is an array of user ids, [] when there is nobody to message");
    return;
  }
  const seen = new Set<string>();
  value.forEach((id: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!into.require(isUserId(id), "colleagueChat.colleague", at, "a colleague is named by user id")) return;
    into.require(!seen.has(id as string), "colleagueChat.colleague.unique", at, `${id} appears twice`);
    seen.add(id as string);
    if (context.self !== undefined) into.require(id !== context.self, "colleagueChat.colleague.self", at, "the signed-in user is not their own colleague");
  });
}

function validateColleagueMessageInto(value: unknown, path: string, members: readonly unknown[] | undefined, self: string | undefined, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("colleagueChat.message.shape", path, "a message must be an object");
    return;
  }
  into.filled(value.id, "colleagueChat.message.id", `${path}.id`, "a message needs the provider's id");
  if (into.require(isUserId(value.from), "colleagueChat.message.from", `${path}.from`, "a message names who sent it, by user id")
    && members !== undefined && self !== undefined) {
    into.require(value.from === self || members.includes(value.from), "colleagueChat.message.from", `${path}.from`,
      `${value.from} is not in this conversation`);
  }
  into.timestamp(value.sentAt, "colleagueChat.message.sentAt", `${path}.sentAt`);
  into.filled(value.text, "colleagueChat.message.text", `${path}.text`, "a message has text");
  if (value.sendId !== undefined) into.filled(value.sendId, "colleagueChat.message.sendId", `${path}.sendId`, "sendId, when present, is the agent application's id for the send");
  if (value.language !== undefined) into.require(isLanguageTag(value.language), "colleagueChat.message.language", `${path}.language`, `${describeValue(value.language)} is not a BCP 47 language tag`);
  if (value.receipts !== undefined) validateReceiptsInto(value.receipts, `${path}.receipts`, value.from, members, self, into);
}

const RECEIPT_STATES = ["delivered", "read", "not-delivered"] as const;

function validateReceiptsInto(value: unknown, path: string, from: unknown, members: readonly unknown[] | undefined, self: string | undefined, into: Collector): void {
  if (self !== undefined) into.require(from === self, "colleagueChat.receipt.own", path, "receipts are only on the signed-in user's own messages");
  if (!Array.isArray(value)) {
    into.add("colleagueChat.receipts", path, "receipts is an array, one entry per recipient that has a state");
    return;
  }
  const seen = new Set<string>();
  value.forEach((receipt: unknown, index: number) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(receipt)) {
      into.add("colleagueChat.receipts", at, "a receipt must be an object: { userId, state, reason? }");
      return;
    }
    if (into.require(isUserId(receipt.userId), "colleagueChat.receipt.userId", `${at}.userId`, "a receipt names its recipient by user id")) {
      into.require(!seen.has(receipt.userId as string), "colleagueChat.receipt.unique", `${at}.userId`, `${receipt.userId} has two receipts`);
      seen.add(receipt.userId as string);
      if (members !== undefined) into.require(members.includes(receipt.userId), "colleagueChat.receipt.userId", `${at}.userId`, `${receipt.userId} is not in this conversation`);
    }
    into.oneOf(receipt.state, RECEIPT_STATES, "colleagueChat.receipt.state", `${at}.state`);
    if (receipt.reason !== undefined) {
      into.require(receipt.state === "not-delivered" && isFilled(receipt.reason), "colleagueChat.receipt.reason", `${at}.reason`,
        "reason is non-empty text, and only on not-delivered");
    }
  });
}

function validateConversationInto(value: unknown, path: string, context: ReaderContext, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("colleagueChat.conversation.shape", path, "a conversation must be an object");
    return;
  }
  into.filled(value.id, "colleagueChat.conversation.id", `${path}.id`, "a conversation needs the provider's id");
  into.oneOf(value.kind, CONVERSATION_KINDS, "colleagueChat.conversation.kind", `${path}.kind`);
  const members = Array.isArray(value.members) ? value.members : undefined;
  if (into.require(members !== undefined && members.length > 0 && members.every(isUserId), "colleagueChat.conversation.members", `${path}.members`,
    "members lists, by user id, everyone in the conversation but the signed-in user: at least one")) {
    if (context.self !== undefined) {
      into.require(!members!.includes(context.self), "colleagueChat.conversation.members", `${path}.members`,
        "members leaves out the signed-in user");
    }
  }
  if (value.title !== undefined) into.filled(value.title, "colleagueChat.conversation.title", `${path}.title`, "a title, when present, is not empty");
  if (value.kind === "direct") {
    into.require(value.title === undefined && (members === undefined || members.length === 1), "colleagueChat.conversation.direct", path,
      "a direct conversation has exactly one member and no title");
  }
  into.require(Number.isInteger(value.unread) && (value.unread as number) >= 0, "colleagueChat.conversation.unread", `${path}.unread`,
    "unread is a whole number, 0 or more");
  if (value.send !== undefined) {
    into.require(value.send === true, "colleagueChat.conversation.send", `${path}.send`, "send is declared by presence: send true or omit it");
  }
  if (value.typing !== undefined) {
    if (into.require(Array.isArray(value.typing) && value.typing.every(id => isUserId(id) && (members === undefined || id === context.self || members.includes(id))),
      "colleagueChat.conversation.typing", `${path}.typing`, "typing lists members of the conversation, by user id")) {
      if (context.self !== undefined) into.require(!(value.typing as unknown[]).includes(context.self), "colleagueChat.conversation.typing.self", `${path}.typing`,
        "the signed-in user is never among those typing");
    }
  }
  if (value.lastMessage !== undefined) validateColleagueMessageInto(value.lastMessage, `${path}.lastMessage`, members, context.self, into);
}

function validateColleagueChatInto(value: unknown, path: string, context: ReaderContext, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("colleagueChat.shape", path, "colleagueChat must be an object: { colleagues, conversations }");
    return;
  }
  validateColleaguesInto(value.colleagues, `${path}.colleagues`, context, into);
  if (!Array.isArray(value.conversations)) {
    into.add("colleagueChat.conversations", `${path}.conversations`, "conversations is an array, [] when there are none");
    return;
  }
  const ids = new Set<string>();
  value.conversations.forEach((conversation: unknown, index: number) => {
    const at = `${path}.conversations[${index}]`;
    validateConversationInto(conversation, at, context, into);
    if (isPlainObject(conversation) && isFilled(conversation.id)) {
      into.require(!ids.has(conversation.id as string), "colleagueChat.conversation.id.unique", `${at}.id`, `${conversation.id} appears twice`);
      ids.add(conversation.id as string);
    }
  });
}

/** The agent application's send, held to the colleague chat as published. */
export function validateColleagueSend(request: unknown, chat: unknown, self?: UserId, path = "sendColleagueMessage"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(request)) {
    into.add("colleagueChat.send.shape", path, "a send is { sendId, to, text }");
    return into.violations;
  }
  into.filled(request.sendId, "colleagueChat.send.sendId", `${path}.sendId`, "every send carries a fresh sendId");
  into.filled(request.text, "colleagueChat.message.text", `${path}.text`, "a message has text");
  const to = request.to;
  const byConversation = isPlainObject(to) && to.conversationId !== undefined;
  const byUser = isPlainObject(to) && to.userId !== undefined;
  if (!into.require(byConversation !== byUser, "colleagueChat.send.to", `${path}.to`, "to names a conversation or a colleague, not both")) return into.violations;
  const target = to as Record<string, unknown>;
  const published = isPlainObject(chat) ? chat : {};
  if (byConversation) {
    const conversation = (Array.isArray(published.conversations) ? published.conversations : [])
      .find((entry: unknown) => isPlainObject(entry) && entry.id === target.conversationId);
    into.require(isPlainObject(conversation) && conversation.send === true, "colleagueChat.send.notGranted", `${path}.to.conversationId`,
      `${describeValue(target.conversationId)} is not a conversation the agent may post in`);
  } else if (self !== undefined) {
    into.require(target.userId !== self, "colleagueChat.send.self", `${path}.to.userId`, "the agent does not message themself");
  }
  return into.violations;
}

/** What `findColleagues()` answered, held to its request. */
export function validateColleagueSearch(result: unknown, request: { limit: number }, self?: UserId, path = "findColleagues"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result) || (result.status !== "found" && result.status !== "failed")) {
    into.add("colleagueChat.search.result", path, "findColleagues answers { status: \"found\", colleagues } or { status: \"failed\", failure }");
    return into.violations;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return into.violations;
  }
  validateColleaguesInto(result.colleagues, `${path}.colleagues`, { self }, into);
  if (Array.isArray(result.colleagues)) {
    into.require(result.colleagues.length <= request.limit, "colleagueChat.search.limit", `${path}.colleagues`,
      `${result.colleagues.length} people answered a request for at most ${request.limit}`);
  }
  return into.violations;
}

/** A typing request and what `setColleagueTyping()` answered. */
export function validateColleagueTyping(request: unknown, result: unknown, path = "setColleagueTyping"): ProtocolViolation[] {
  const into = new Collector();
  const asked = isPlainObject(request) ? request : {};
  into.filled(asked.conversationId, "colleagueChat.conversation.id", `${path}.request.conversationId`, "typing names its conversation");
  into.require(typeof asked.typing === "boolean", "colleagueChat.typing.request", `${path}.request.typing`, "typing is true or false");
  if (!isPlainObject(result) || (result.status !== "applied" && result.status !== "failed")) {
    into.add("colleagueChat.typing.result", path, "setColleagueTyping answers { status: \"applied\" } or { status: \"failed\", failure }");
  } else if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
  }
  return into.violations;
}

/** What `sendColleagueMessage()` answered, held to its request. */
export function validateColleagueSendResult(result: unknown, request: { sendId: string; to: { conversationId?: string } }, self?: UserId, path = "sendColleagueMessage"): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result) || (result.status !== "sent" && result.status !== "failed")) {
    into.add("colleagueChat.send.result", path, "sendColleagueMessage answers { status: \"sent\", conversationId, message } or { status: \"failed\", failure }");
    return into.violations;
  }
  if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
    return into.violations;
  }
  if (into.filled(result.conversationId, "colleagueChat.conversation.id", `${path}.conversationId`, "a sent message names its conversation")
    && request.to.conversationId !== undefined) {
    into.require(result.conversationId === request.to.conversationId, "colleagueChat.send.conversation", `${path}.conversationId`,
      `sent to ${request.to.conversationId}, answered as ${result.conversationId}`);
  }
  validateColleagueMessageInto(result.message, `${path}.message`, undefined, self, into);
  if (isPlainObject(result.message)) {
    into.require(result.message.sendId === request.sendId, "colleagueChat.send.sendId", `${path}.message.sendId`,
      `the message sent under ${request.sendId} carries it back`);
    if (self !== undefined) into.require(result.message.from === self, "colleagueChat.message.from", `${path}.message.from`, "the agent's own message is from the agent");
  }
  return into.violations;
}

/** One page of a conversation, held to its request. Given the conversation and the signed-in user, each sender is held to its members. */
export function validateColleagueMessages(result: unknown, request: { limit: number }, conversation?: unknown, self?: UserId, path = "getColleagueMessages"): ProtocolViolation[] {
  const into = new Collector();
  const members = conversationMembers(conversation);
  validatePageInto(result, request, path, "colleagueChat", into, (message, at) => validateColleagueMessageInto(message, at, members, self, into));
  return into.violations;
}

/** A mark-read request and what `markColleagueRead()` answered. */
export function validateColleagueRead(request: unknown, result: unknown, path = "markColleagueRead"): ProtocolViolation[] {
  const into = new Collector();
  const asked = isPlainObject(request) ? request : {};
  into.filled(asked.conversationId, "colleagueChat.conversation.id", `${path}.request.conversationId`, "a read names its conversation");
  into.filled(asked.upTo, "colleagueChat.read.upTo", `${path}.request.upTo`, "upTo is the id of the newest message the agent has seen");
  if (!isPlainObject(result) || (result.status !== "marked" && result.status !== "failed")) {
    into.add("colleagueChat.read.result", path, "markColleagueRead answers { status: \"marked\" } or { status: \"failed\", failure }");
  } else if (result.status === "failed") {
    validateFailureInto(result.failure, `${path}.failure`, into);
  }
  return into.violations;
}

/** What `getUserDetails(ids)` answered: valid identities, each one asked for, possibly fewer. */
export function validateUserDetails(users: unknown, asked: readonly string[], path = "getUserDetails"): ProtocolViolation[] {
  const into = new Collector();
  if (!Array.isArray(users)) {
    into.add("getUserDetails.shape", path, "getUserDetails answers an array of users, empty when it knows none of them");
    return into.violations;
  }
  users.forEach((user: unknown, index: number) => {
    const at = `${path}[${index}]`;
    validateUser(user, "getUserDetails.user", at, into, false);
    if (isPlainObject(user) && typeof user.id === "string") {
      into.require(asked.includes(user.id), "getUserDetails.unasked", `${at}.id`, `${user.id} was not among the ids asked for`);
    }
  });
  return into.violations;
}

function validateUser(value: unknown, rule: string, path: string, into: Collector, signedIn: boolean): void {
  if (!isPlainObject(value)) {
    into.add(rule, path, "an identity must be an object");
    return;
  }
  into.require(isUserId(value.id), `${rule}.id`, `${path}.id`, "an identity needs a provider-issued user id");
  into.filled(value.displayName, `${rule}.displayName`, `${path}.displayName`, "an identity needs a display name");
  if (signedIn) {
    into.require(isTimeZone(value.timeZone), `${rule}.timeZone`, `${path}.timeZone`,
      "the signed-in identity carries the session's time zone as an IANA name, such as Asia/Kolkata; the host stated it at authentication");
  } else if (value.timeZone !== undefined) {
    into.require(isTimeZone(value.timeZone), `${rule}.timeZone`, `${path}.timeZone`,
      "a described user's time zone, where the provider knows it, is an IANA name, such as Asia/Kolkata");
  }
}

function validateUserCapabilitiesInto(value: unknown, path: string, into: Collector, levels: readonly string[]): void {
  if (!isPlainObject(value)) {
    into.add("authentication.capabilities.shape", path,
      "a usable state declares the user's capabilities: an object, {} when there are none");
    return;
  }
  for (const [name, declared] of Object.entries(value)) {
    if (declared === undefined) continue;
    if (!into.require((SESSION_CAPABILITIES as readonly string[]).includes(name), "authentication.capability.unknown",
      `${path}.${name}`, `unsupported session capability: ${name}`)) continue;
    if (name === "lead") {
      validateLeadCapabilitiesInto(declared, `${path}.lead`, into);
      continue;
    }
    if (name === "preferences") {
      if (Array.isArray(declared) && declared.length === 0) {
        into.add("authentication.capability.preferences.empty", `${path}.preferences`,
          "a user with nothing left to them omits preferences rather than declaring an empty list");
      }
      validatePreferencesInto(declared, `${path}.preferences`, into, levels);
      continue;
    }
    into.require(declared === true, "authentication.capability.value", `${path}.${name}`,
      `${name} is declared by presence: send true or omit it`);
  }
}

/** A lead's capabilities: an object of the lead commands it allows, each by presence, at least one. */
function validateLeadCapabilitiesInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("authentication.capability.lead.shape", path,
      "lead states the lead capabilities this session holds: an object such as { listen: true, coach: true }");
    return;
  }
  const granted = Object.entries(value).filter(([, declared]) => declared !== undefined);
  into.require(granted.length > 0, "authentication.capability.lead.empty", path,
    "a lead holds at least one lead capability; a session with none omits lead");
  for (const [name, declared] of granted) {
    if (!into.require((LEAD_CAPABILITY_NAMES as readonly string[]).includes(name), "authentication.capability.lead.unknown",
      `${path}.${name}`, `unsupported lead capability: ${name}`)) continue;
    into.require(declared === true, "authentication.capability.lead.value", `${path}.${name}`,
      `${name} is declared by presence: send true or omit it`);
  }
}

/** What a session is validated against beyond its own shape. */
export interface SessionValidationContext {
  /** The level ids the manifest declares, `Manifest.orgLevels`: a level the session names must be one of them. */
  levels: readonly string[];
}

/** A failure an authentication reports. `omni.phone-not-permitted` is never retryable. */
function validateAuthenticationFailureInto(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("authentication.failure.shape", path, "a failure must be an object");
    return;
  }
  if (into.filled(value.code, "authentication.failure.code", `${path}.code`, "a failure needs a code") && (value.code as string).startsWith("omni.")) {
    into.require((OMNI_FAILURE_CODES as readonly string[]).includes(value.code as string), "failure.code.unknown", `${path}.code`,
      `${describeValue(value.code)} is not a failure code this contract defines`);
  }
  into.filled(value.message, "authentication.failure.message", `${path}.message`, "a failure needs a message");
  into.require(typeof value.retryable === "boolean", "authentication.failure.retryable", `${path}.retryable`, "a failure must say whether it is retryable");
  if (value.code === "omni.phone-not-permitted") {
    into.require(value.retryable === false, "authentication.failure.phone.retryable", `${path}.retryable`,
      "a phone the platform does not permit for this agent is configuration: trying again does not change it, so the refusal is not retryable");
  }
  if (value.retryAfterMs !== undefined) {
    into.require(typeof value.retryAfterMs === "number" && Number.isFinite(value.retryAfterMs) && value.retryAfterMs >= 0, "authentication.failure.retryAfterMs", `${path}.retryAfterMs`,
      "retryAfterMs must be a non-negative number when present");
  }
  if (value.field !== undefined) into.filled(value.field, "authentication.failure.field", `${path}.field`, "field names a declared credentials field when present");
}

export function validateAuthenticationFailure(failure: unknown, path = "failure"): ProtocolViolation[] {
  const into = new Collector();
  validateAuthenticationFailureInto(failure, path, into);
  return into.violations;
}

/**
 * A redirect URI in one of RFC 8252's forms: a reverse-domain private scheme (§7.1) or an IP-literal
 * loopback that may vary only its port (§7.3, §8.3), never with a fragment.
 */
export function validateRedirectUri(value: unknown, path = "redirectUri"): ProtocolViolation[] {
  const into = new Collector();
  if (!into.filled(value, "redirectUri", path, "browser SSO needs the fixed redirect URI the provider registered")) return into.violations;
  let url: URL;
  try {
    url = new URL(value as string);
  } catch {
    into.add("redirectUri", path, `${describeValue(value)} is not an absolute URI`);
    return into.violations;
  }
  into.require(url.hash === "" && !(value as string).includes("#"), "redirectUri.fragment", path, "a redirect URI carries no fragment");
  const scheme = url.protocol.slice(0, -1);
  if (scheme === "http") {
    into.require(url.hostname === "127.0.0.1" || url.hostname === "[::1]", "redirectUri.http", path,
      "plain http is for loopback only, as 127.0.0.1 or [::1] -- not localhost, which may resolve elsewhere");
  } else if (scheme !== "https") {
    into.require(/^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+$/.test(scheme), "redirectUri.scheme", path,
      `a private-use scheme is a reverse domain name the host controls, as com.example.omni; ${describeValue(scheme)} is not`);
  }
  return into.violations;
}

function validateAuthenticationChallenge(value: unknown, path: string, into: Collector): void {
  if (!isPlainObject(value)) {
    into.add("authentication.result.challenge", path, "interaction-required carries the challenge to put to the person");
    return;
  }
  into.filled(value.flowId, "authentication.challenge.flowId", `${path}.flowId`, "a challenge names the flow to complete or cancel");
  if (!into.oneOf(value.method, AUTHENTICATION_METHODS, "authentication.challenge.method", `${path}.method`)) return;
  if (value.method === "browser-sso") {
    into.filled(value.authorizationUrl, "authentication.challenge.authorizationUrl", `${path}.authorizationUrl`, "browser SSO carries the authorization URL to open");
    into.oneOf(value.browser, AUTHENTICATION_BROWSERS, "authentication.challenge.browser", `${path}.browser`);
  } else if (!Array.isArray(value.fields)) {
    into.add("authentication.challenge.fields", `${path}.fields`, "credentials carries the fields to render");
  } else {
    const seen = new Set<string>();
    value.fields.forEach((field: unknown, index: number) => {
      const at = `${path}.fields[${index}]`;
      if (!isPlainObject(field)) {
        into.add("authentication.challenge.field.shape", at, "a credentials field must be an object");
        return;
      }
      if (into.filled(field.name, "authentication.challenge.field.name", `${at}.name`, "a credentials field needs a name")) {
        into.require(!seen.has(field.name as string), "authentication.challenge.field.unique", `${at}.name`, "each credentials field has its own key in the submitted values");
        seen.add(field.name as string);
      }
      into.filled(field.label, "authentication.challenge.field.label", `${at}.label`, "a credentials field needs a label");
      into.oneOf(field.type, CREDENTIAL_FIELD_TYPES, "authentication.challenge.field.type", `${at}.type`);
      if (field.required !== undefined) into.require(typeof field.required === "boolean", "authentication.challenge.field.required", `${at}.required`, "required must be a boolean when present");
      if (field.autocomplete !== undefined) into.require(typeof field.autocomplete === "string", "authentication.challenge.field.autocomplete", `${at}.autocomplete`, "autocomplete must be a string when present");
    });
  }
}

/** What `start()` or `complete()` answered: a challenge, a session or a rejection. */
export function validateAuthenticationResult(result: unknown, method: "start" | "complete", path: string, context: SessionValidationContext): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(result)) {
    into.add("authentication.result.shape", path, `${method} must answer an object`);
    return into.violations;
  }
  if (result.status === "rejected") {
    validateAuthenticationFailureInto(result.failure, `${path}.failure`, into);
  } else if (method === "start" && result.status === "interaction-required") {
    validateAuthenticationChallenge(result.challenge, `${path}.challenge`, into);
    into.require(result.failure === undefined, "authentication.failure.unexpected", `${path}.failure`, "an authentication challenge carries no failure");
  } else if (method === "complete" && result.status === "authenticated") {
    into.violations.push(...validateAuthenticationState(result, path, context));
  } else {
    into.add("authentication.result.status", `${path}.status`,
      `${method} answers ${method === "start" ? "interaction-required" : "authenticated"} or rejected, not ${describeValue(result.status)}`);
  }
  if (result.status !== "interaction-required") {
    into.require(result.challenge === undefined, "authentication.challenge.unexpected", `${path}.challenge`, "only interaction-required carries a challenge");
  }
  return into.violations;
}

export function validateAuthenticationState(state: unknown, path: string, context: SessionValidationContext): ProtocolViolation[] {
  const into = new Collector();
  if (!isPlainObject(state)) {
    into.add("authentication.shape", path, "an authentication state must be an object");
    return into.violations;
  }
  if (!into.oneOf(state.status, AUTHENTICATION_STATUSES, "authentication.status", `${path}.status`)) {
    return into.violations;
  }

  // Only `authenticated` may carry an expiry, and only states that know the agent carry an identity.
  if (state.status === "authenticated" || state.status === "refreshing") {
    validateUser(state.identity, "authentication.identity", `${path}.identity`, into, true);
    validateUserCapabilitiesInto(state.capabilities, `${path}.capabilities`, into, context.levels);
  } else if (state.status === "expired" || state.status === "terminated") {
    if (state.identity !== undefined) validateUser(state.identity, "authentication.identity", `${path}.identity`, into, true);
    if (state.failure !== undefined) {
      validateAuthenticationFailureInto(state.failure, `${path}.failure`, into);
    }
    if (state.status === "terminated") {
      // Ended from outside this agent computer: who did it, and why, and nothing to retry.
      into.require(isUserId(state.by) || state.by === "provider", "authentication.terminated.by", `${path}.by`,
        "a terminated session says who ended it: the person by user id, or provider where the platform did");
      if (into.require(isPlainObject(state.failure), "authentication.terminated.failure", `${path}.failure`,
        "a terminated session carries the reason it was ended")) {
        into.require((state.failure as Record<string, unknown>).retryable === false, "authentication.terminated.retryable", `${path}.failure.retryable`,
          "a session ended from outside is over: its failure is not retryable");
      }
    }
  } else {
    into.require(state.identity === undefined, "authentication.identity.unexpected", `${path}.identity`,
      `${state.status} must not carry an identity`);
  }

  if (state.failure !== undefined) {
    into.require(state.status === "expired" || state.status === "terminated", "authentication.failure.unexpected", `${path}.failure`,
      "only an expired or terminated state may carry a failure");
  }
  if (state.by !== undefined) {
    into.require(state.status === "terminated", "authentication.by.unexpected", `${path}.by`,
      "only a terminated session says who ended it; the agent's own sign-out is signed-out");
  }
  if (state.expiresAt !== undefined) {
    into.require(state.status === "authenticated", "authentication.expiresAt.unexpected", `${path}.expiresAt`,
      "only an authenticated state may carry an expiry");
    into.timestamp(state.expiresAt, "authentication.expiresAt", `${path}.expiresAt`);
  }
  if (state.status !== "authenticated" && state.status !== "refreshing") {
    into.require(state.capabilities === undefined, "authentication.capabilities.unexpected", `${path}.capabilities`,
      `${state.status} must not carry capabilities`);
  }
  return into.violations;
}

// Recordings.

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
function collector() {
  const violations: ProtocolViolation[] = [];
  const check = (ok: unknown, rule: string, path: string, message: string) => {
    ruleTested(`recording.${rule}`);
    if (!ok) violations.push({ rule: `recording.${rule}`, path, message });
    return Boolean(ok);
  };
  const keys = (v: Record<string, unknown>, allowed: string[], path: string) => {
    for (const key of Object.keys(v)) check(allowed.includes(key), "field", `${path}.${key}`, "field is not permitted in this recording variant");
  };
  return { violations, check, keys };
}
/** A recording that is, or may be, capturing: its side has no room for a second start. */
const LIVE_RECORDING: readonly unknown[] = ["starting", "recording", "paused", "unknown"];
/** A task's recordings: unique ids, at most one live recording per side. */
export function validateRecordings(value: unknown, path = "recordings"): ProtocolViolation[] {
  const { violations, check, keys } = collector();
  if (!Array.isArray(value)) { check(false, "list.shape", path, "recordings are a list, empty when nothing has been recorded"); return violations; }
  const ids = new Set<unknown>();
  const live = new Set<unknown>();
  value.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (!object(entry)) { check(false, "shape", at, "a recording is an object"); return; }
    keys(entry, ["id", "follows", "status", "reason"], at);
    check(filled(entry.id), "id", `${at}.id`, "a recording names itself by its recorder's id");
    check(!ids.has(entry.id), "id.unique", `${at}.id`, "two recordings share an id");
    ids.add(entry.id);
    check((RECORDING_SIDES as readonly unknown[]).includes(entry.follows), "follows", `${at}.follows`, "a recording follows the party's side or the agent's");
    if (!check((RECORDING_STATUSES as readonly unknown[]).includes(entry.status), "status", `${at}.status`,
      "a recording is starting, recording, paused, not-recording or unknown")) return;
    const reasons: readonly unknown[] | undefined = entry.status === "paused" ? RECORDING_PAUSED_REASONS
      : entry.status === "unknown" ? RECORDING_UNKNOWN_REASONS : undefined;
    if (reasons !== undefined) {
      check(reasons.includes(entry.reason), "reason", `${at}.reason`,
        `a ${String(entry.status)} recording says why: ${reasons.join(", ")}`);
    } else {
      check(entry.reason === undefined, "reason.unexpected", `${at}.reason`, "only a paused or unknown recording carries a reason");
    }
    if (LIVE_RECORDING.includes(entry.status)) {
      check(!live.has(entry.follows), "follows.live", `${at}.follows`, `the ${String(entry.follows)} side already has a recording that is, or may be, capturing`);
      live.add(entry.follows);
    }
  });
  return violations;
}
export function validateRecordingPolicy(value: unknown, path = "capabilities.recording"): ProtocolViolation[] {
  const { violations, check, keys } = collector();
  if (!object(value)) { check(false, "policy.shape", path, "expected the recording actions this task permits"); return violations; }
  keys(value, [...RECORDING_ACTIONS], path);
  check(RECORDING_ACTIONS.some(action => value[action] !== undefined), "policy.empty", path, "omit recording where the task permits no action");
  for (const action of RECORDING_ACTIONS) {
    if (value[action] === undefined) continue;
    check(value[action] === true, "policy.action", `${path}.${action}`, "permission is true or absent");
  }
  return violations;
}
export function validateRecordingCommandShape(value: unknown, path = "command"): ProtocolViolation[] {
  const { violations, check, keys } = collector();
  if (!object(value)) { check(false, "command.shape", path, "expected recording command"); return violations; }
  const starting = value.action === "start";
  keys(value, ["type", "action", starting ? "follows" : "recordingId"], path);
  check(value.type === "recording", "command.type", path, "expected a recording command");
  check((RECORDING_ACTIONS as readonly unknown[]).includes(value.action), "command.action", `${path}.action`, "unsupported recording action");
  if (starting) check((RECORDING_SIDES as readonly unknown[]).includes(value.follows), "command.follows", `${path}.follows`, "a start names the side to record: party or agent");
  else check(filled(value.recordingId), "command.identity", `${path}.recordingId`, "every action but start names the recording by its id");
  return violations;
}
/** One transition table shared by dispatch checks and outcome checks. */
const RECORDING_TRANSITIONS = {
  pause: { from: ["recording"], to: "paused" },
  resume: { from: ["paused"], to: "recording" },
  stop: { from: ["recording", "paused"], to: "not-recording" },
  cancel: { from: ["recording", "paused"], to: "not-recording" },
} as const satisfies Record<Exclude<RecordingAction, "start">, { from: readonly RecordingStatus[]; to: RecordingStatus }>;

function recordingTransition(action: unknown) {
  return typeof action === "string" && Object.hasOwn(RECORDING_TRANSITIONS, action)
    ? RECORDING_TRANSITIONS[action as Exclude<RecordingAction, "start">] : undefined;
}
const entries = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter(object) : [];

/**
 * Whether the action is permitted on this recorder and the last published recordings let it act.
 * Dispatch MUST also call validateRecordingRequest.
 */
export function validateRecordingCommandState(command: unknown, policy: unknown, recordings: unknown, path = "command"): ProtocolViolation[] {
  const { violations, check } = collector();
  if (!object(command)) { check(false, "command.shape", path, "expected recording command"); return violations; }
  if (!(RECORDING_ACTIONS as readonly unknown[]).includes(command.action)) { check(false, "command.action", `${path}.action`, "unsupported recording action"); return violations; }
  const permitted = object(policy) && policy[command.action as string] === true;
  check(permitted, "command.permission", path, "the task does not permit this recording action");
  if (recordings !== undefined && validateRecordings(recordings).length) { check(false, "command.state", path, "the recordings as published are malformed"); return violations; }
  const list = entries(recordings);
  if (command.action === "start") {
    check(!list.some(entry => entry.follows === command.follows && LIVE_RECORDING.includes(entry.status)), "command.state", path,
      `the ${String(command.follows)} side already has a recording that is, or may be, capturing`);
    return violations;
  }
  const target = list.find(entry => entry.id === command.recordingId);
  if (!check(target !== undefined, "command.recordingId", path, "no recording on this task has that id")) return violations;
  const transition = recordingTransition(command.action)!;
  check((transition.from as readonly unknown[]).includes(target!.status), "command.state", path,
    `${String(command.action)} needs the recording ${transition.from.join(" or ")}, and it is ${String(target!.status)}`);
  return violations;
}
/** Validate immediately before dispatch, against the current task. */
export function validateRecordingRequest(request: unknown, task: unknown, context: {
  /** The same provider/task context used to validate the published task. */
  taskContext: Omit<TaskValidationContext, "channel">;
}, path = "request"): ProtocolViolation[] {
  const { violations, check, keys } = collector();
  if (!object(request) || !object(task)) { check(false, "request.shape", path, "request and current task required"); return violations; }
  violations.push(...validateTask(task, { ...context.taskContext, channel: "voice" }, `${path}.task`));
  keys(request, ["assignmentId", "command"], path);
  check(filled(request.assignmentId) && request.assignmentId === task.assignmentId, "request.scope", path, "task assignment changed or scope missing");
  check(task.channel === "voice", "request.channel", path, "recording is voice-only");
  violations.push(...validateRecordingCommandShape(request.command, `${path}.command`));
  if (!object(request.command)) return violations;
  const command = request.command;
  const policy = object(task.capabilities) ? task.capabilities.recording : undefined;
  violations.push(...validateRecordingPolicy(policy)); // a locked or missing capability cannot dispatch
  const recordings: unknown = task.recordings ?? [];
  violations.push(...validateRecordingCommandState(command, policy, recordings, `${path}.command`));
  const opening = command.action === "start" || command.action === "resume";
  check(opening ? ["in-progress", "paused"].includes(task.phase as string) && task.audio === "started" : ["in-progress", "paused", "completing"].includes(task.phase as string), "request.phase", path, "capture needs live task audio; terminal controls may finish recordings during wrap-up");
  return violations;
}
/** Checks a recording command's answer against the recordings published before and after it. */
export function validateRecordingOutcome(command: unknown, before: unknown, after: unknown, result: unknown, path = "recordingOutcome"): ProtocolViolation[] {
  const { violations, check } = collector();
  violations.push(...validateRecordings(before, `${path}.before`), ...validateRecordings(after, `${path}.after`));
  if (!object(command) || !Array.isArray(before) || !Array.isArray(after)) {
    check(false, "outcome.shape", path, "command and both lists of recordings required");
    return violations;
  }
  violations.push(...validateRecordingCommandShape(command, `${path}.command`));
  // A rejected promise has no result: any state its recorder publishes may follow it.
  if (result === undefined) return violations;
  violations.push(...validateResult(result, "execute", `${path}.result`));
  if (!object(result)) return violations;
  check(result.status === "applied" || result.status === "failed", "outcome.result", path, "recording never returns a dialling result");
  const prior = entries(before);
  const next = entries(after);
  if (command.action === "start") {
    const fresh = next.filter(entry => entry.follows === command.follows && !prior.some(old => old.id === entry.id));
    if (result.status === "applied") {
      check(fresh.some(entry => entry.status === "recording"), "outcome.state", path, "an applied start shows a new recording on that side, recording");
      check(!prior.some(entry => entry.follows === command.follows && LIVE_RECORDING.includes(entry.status)), "outcome.origin", path, "applied cannot claim a start on a side already capturing");
    } else if (result.status === "failed") {
      check(!fresh.some(entry => LIVE_RECORDING.includes(entry.status)), "outcome.noEffect", path, "a failed start leaves nothing capturing on that side");
    }
    return violations;
  }
  const was = prior.find(entry => entry.id === command.recordingId);
  const now = next.find(entry => entry.id === command.recordingId);
  if (result.status === "failed") {
    check(was !== undefined && now !== undefined && now.status === was.status, "outcome.noEffect", path, "failed confirms no effect: the recording stands as it was; a partial effect is unknown, unsettled");
  } else if (result.status === "applied") {
    const transition = recordingTransition(command.action);
    if (transition === undefined) return violations; // shape validation already reported the unknown action
    check(now !== undefined, "outcome.continuity", path, "the recording keeps its id through the action");
    check(now?.status === transition.to, "outcome.state", path, `applied requires the recording ${transition.to}`);
    check(was !== undefined && (transition.from as readonly unknown[]).includes(was.status), "outcome.origin", path, "applied cannot claim an impossible transition");
  }
  return violations;
}
