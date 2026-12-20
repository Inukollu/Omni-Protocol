// The Omni protocol. Where this file and guide.md disagree, the guide wins.

/** The protocol version implemented by this package. */
export const OMNI_PROTOCOL_VERSION = 1 as const;

/** Every version this package can interoperate with. */
export const OMNI_SUPPORTED_PROTOCOL_VERSIONS: readonly number[] = [OMNI_PROTOCOL_VERSION];

/** Highest version both sides support, or `undefined` when they cannot interoperate. */
export function negotiateProtocolVersion(
  adapterVersions: readonly number[],
  hostVersions: readonly number[] = OMNI_SUPPORTED_PROTOCOL_VERSIONS,
): number | undefined {
  const host = new Set(hostVersions);
  const shared = adapterVersions.filter(version => host.has(version));
  return shared.length === 0 ? undefined : Math.max(...shared);
}

// ---------------------------------------------------------------------------
// Semantic types.
// ---------------------------------------------------------------------------

/** An RFC-3339 timestamp with `Z` or an explicit numeric offset; timezone-less values are invalid. */
export type IsoTimestamp = string;

/** A non-empty, opaque, stable person id, unique only within one provider. Scope it with `userKey()`. */
export type UserId = string;

/**
 * The provider's opaque id for one assignment, unique within the provider and never reused while
 * still referenced. Scope it with `assignmentKey()`.
 */
export type AssignmentId = string;

/** The host's id for one dial, minted before the command leaves and unique across the installation. */
export type DialId = string;

/** A non-negative whole number of seconds. */
export type DurationSeconds = number;

// ---------------------------------------------------------------------------
// Channel and identity.
// ---------------------------------------------------------------------------

/** New channels require a later protocol version. */
export type Channel = "voice" | "chat" | "email";

/** An IANA time zone name, such as `Asia/Kolkata`; never an offset. */
export type TimeZone = string;

export interface User {
  id: UserId;
  displayName: string;
  /** On the signed-in user, the session's zone; on anyone else, the zone they last signed in from, if known. */
  timeZone?: TimeZone;
}

/** The person this session is signed in as: a `User` whose `timeZone` is always stated. */
export type SignedInUser = User & { timeZone: TimeZone };

/** Key/value detail on a `Contact` or a `ScheduledActivity`. A task's attributes are typed. */
export interface Attribute {
  key: string;
  value: string;
}

export interface ProtocolFailure {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
}

/** One broken rule. Validators return every violation they find rather than throwing. */
export interface ProtocolViolation {
  /** Stable machine-readable rule id, such as `task.browser.url.scheme`. */
  rule: string;
  /** Dotted path to the offending value, such as `snapshot.tasks[0].browsers[1].url`. */
  path: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Manifest.
// ---------------------------------------------------------------------------

export type AuthenticationMethod = "browser-sso" | "credentials";

export interface BrowserAccess {
  /** The decision when no list entry matches. */
  mode: "allow-all" | "block-all";
  allowList?: string[];
  blockList?: string[];
}

export interface PersonalBrowserCapability {
  access: BrowserAccess;
  /** Which navigations the access policy is checked against. */
  accessAppliesTo: "initial-url" | "all-navigation";
}

export type DialDestinations = "contacts-only" | "any-number";

export interface DialCapability {
  destinations: DialDestinations;
}

/**
 * How a dial ended. `answered` is the one success; `cancelled` means the dialler called it off, and
 * `unexplained` means the switch gave no cause.
 */
export type DialOutcome = "answered" | "busy" | "no-answer" | "unreachable" | "rejected" | "cancelled" | "unexplained";

export const DIAL_OUTCOMES = ["answered", "busy", "no-answer", "unreachable", "rejected", "cancelled", "unexplained"] as const satisfies readonly DialOutcome[];

/**
 * How the agent hears the call: a `softphone` whose audio the host owns, or a `hardphone` handset
 * the platform rings.
 */
export type Phone = "softphone" | "hardphone";

export const PHONES = ["softphone", "hardphone"] as const satisfies readonly Phone[];

/** The device as the platform sees it. `ready` is registered and usable; the others mean no call can land. */
export type PhoneStatus = "ready" | "unregistered" | "do-not-disturb" | "off-hook";

export const PHONE_STATUSES = ["ready", "unregistered", "do-not-disturb", "off-hook"] as const satisfies readonly PhoneStatus[];

export type PhoneChannelState = "ringing" | "active" | "held";

export const PHONE_CHANNEL_STATES = ["ringing", "active", "held"] as const satisfies readonly PhoneChannelState[];

/** One call on the phone. `assignmentId` names the task's call; absent, the call is the phone's alone. */
export interface PhoneChannel {
  state: PhoneChannelState;
  since: IsoTimestamp;
  assignmentId?: AssignmentId;
}

/** The phone's own view, published by a provider that declares `phoneStatus`. */
export interface PhoneState {
  /** Which of the manifest's phones the host chose for this session. */
  phone: Phone;
  status: PhoneStatus;
  /** The phone's own mute, on a hardphone the platform observes; absent where it does not, or on a softphone. */
  muted?: true;
  /** When the status began, on the provider's clock; omitted when unknown. */
  since?: IsoTimestamp;
  /** The calls on the phone; `[]` when idle. Omitted only when the provider cannot see them. */
  channels?: PhoneChannel[];
}

/**
 * Every idle capability a provider may declare. Only voice may `dial`, `scheduleCall`,
 * `cancelScheduledCall`, `rescheduleCall` or keep a `callHistory`.
 */
export const IDLE_CAPABILITIES = ["dial", "scheduleCall", "cancelScheduledCall", "rescheduleCall", "personalBrowser", "calendar", "contacts", "callHistory", "colleagueChat"] as const;

export type IdleCapability = (typeof IDLE_CAPABILITIES)[number];

/** What Omni calls each idle capability. */
export const IDLE_CAPABILITY_UI = {
  dial: "Dialpad",
  scheduleCall: "Schedule a call",
  cancelScheduledCall: "Cancel a scheduled call",
  rescheduleCall: "Reschedule a call",
  personalBrowser: "Browser",
  calendar: "Calendar",
  contacts: "Contacts",
  callHistory: "Call history",
  colleagueChat: "Colleague chat",
} as const satisfies Readonly<Record<IdleCapability, string>>;

/** Actions Omni may offer while the agent has no active task. A present key means offer it. */
export type IdleCapabilities<C extends Channel = Channel> = {
  personalBrowser?: PersonalBrowserCapability;
  calendar?: true;
  contacts?: true;
  colleagueChat?: ColleagueChatCapability;
} & (C extends "voice"
  ? { dial?: DialCapability; scheduleCall?: DialCapability; cancelScheduledCall?: true; rescheduleCall?: true; callHistory?: true }
  : { dial?: never; scheduleCall?: never; cancelScheduledCall?: never; rescheduleCall?: never; callHistory?: never });

/** A BCP 47 language tag: `en`, `hi`, `en-IN`. */
export type LanguageTag = string;

/** Display text keyed by language tag; read it with `localizedText()`. */
export type LocalizedText = Readonly<Record<LanguageTag, string>>;

export type TaskPhaseLabels = Readonly<Partial<Record<TaskPhase, LocalizedText>>>;

export type HistoryStepLabels = Readonly<Partial<Record<HistoryStep, LocalizedText>>>;

export interface TaskTypePresentation {
  singular: LocalizedText;
  plural: LocalizedText;
  referenceLabel?: LocalizedText;
}

/**
 * The customer's own names for phases, steps and task types. They rename only; the underlying
 * values stay the protocol's.
 */
export interface Labels {
  phases?: TaskPhaseLabels;
  historySteps?: HistoryStepLabels;
  /** Keyed by `taskType`. An entry replaces the channel default outright. */
  taskTypes?: Readonly<Record<string, TaskTypePresentation>>;
}

export interface Manifest<C extends Channel = Channel> {
  /** Stable, installation-wide unique, and unchanged between launches. */
  id: string;
  displayName: string;
  channel: C;
  /** Every version this adapter can speak, not only the one it was compiled against. */
  supportedProtocolVersions: number[];
  authenticationMethods: AuthenticationMethod[];
  idleCapabilities?: IdleCapabilities<C>;
  /**
   * Implements `checkTime` and states `providerTime` on every snapshot. Required when the provider
   * publishes any instant shown as a running duration.
   */
  timeCheck?: true;
  /** The organisation's whole ladder, `person` included, each level labelled per language. */
  orgLevels: LevelDeclaration[];
  /** The dial outcomes this platform distinguishes. Required of a provider that dials; forbidden off voice. */
  dialOutcomes?: C extends "voice" ? DialOutcome[] : never;
  /** The phones this platform supports. Required on voice; forbidden elsewhere. */
  phones?: C extends "voice" ? Phone[] : never;
  /** The platform publishes the phone's own state as `Snapshot.phone` and `phone-updated`. Voice only. */
  phoneStatus?: C extends "voice" ? true : never;
  /**
   * The provider accepts running `recordStep` reports with no `ended`. Absent, the host sends only
   * a start and an end report per leg.
   */
  runningStepReports?: true;
  /** How long after `applied` the wire shows the result, in milliseconds. Past it the host resyncs. */
  settleMs: number;
}

// ---------------------------------------------------------------------------
// Authentication and connection.
// ---------------------------------------------------------------------------

export interface SecretStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * Per-session operational state, kept by the host across reloads and cleared at sign-out. Never for
 * secrets; use `SecretStore`.
 */
export interface SessionStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface AuthenticationContext {
  protocolVersion: number;
  /** Omni's identity for this session. The same value arrives later as `ConnectContext.sessionId`. */
  sessionId: string;
  /** The session's time zone, stated before any identity exists. Repeated as `ConnectContext.timeZone`. */
  timeZone: TimeZone;
  /**
   * The agent's languages as BCP 47 tags, most preferred first; never empty. Repeated as
   * `ConnectContext.languages`.
   */
  languages: readonly LanguageTag[];
  /** The host's chosen phone; required for voice and absent otherwise. Repeated as `ConnectContext.phone`. */
  phone?: Phone;
  /**
   * The fixed SSO redirect URI for this host and adapter, compared exactly. Required when the host
   * offers `browser-sso`.
   */
  redirectUri?: string;
  /** Scoped to this provider's manifest id. */
  secrets: SecretStore;
  signal?: AbortSignal;
  /** Never include credentials, tokens, or contact data. */
  log?: (entry: unknown) => void;
}

export interface AuthenticationFailure {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
  /** Names a declared credentials field when the failure belongs to one. */
  field?: string;
}

/**
 * How a lead listening to a member's call is heard: `listen` hears both sides in silence,
 * `coach` is heard by the agent alone, `join-call` by everyone on the call.
 */
export type ListeningMode = "listen" | "coach" | "join-call";

export const LISTENING_MODES = ["listen", "coach", "join-call"] as const satisfies readonly ListeningMode[];

/** What this user may do for the session, beyond any one task. Current as of the latest `authenticated` state. */
export interface UserCapabilities {
  /** This session may request a break. Requires the four break methods. */
  breaks?: true;
  /**
   * The agent may press Next call to line up the next queued call. Requires `requestNextCall`,
   * `cancelNextCall` and `releaseLinedUp`.
   */
  nextCall?: true;
  /** The choices the team left to this person; omitted when none. Requires `setPreference`. */
  preferences?: AgentPreference[];
  /** This session leads a team with these capabilities. Team events reach the lead only while `lead-features` is on. */
  lead?: LeadCapabilities;
}

/** The lead commands this session may use, one key per command. `lead-features` and `leave` are always allowed. */
export interface LeadCapabilities {
  join?: true;
  decline?: true;
  listen?: true;
  coach?: true;
  joinCall?: true;
  takeOverCall?: true;
  decideBreakRequest?: true;
  setBreakPolicy?: true;
  promptBreak?: true;
  ban?: true;
  setPolicy?: true;
}

/** The lead capability each lead command needs; `lead-features` and `leave` need none. */
export const LEAD_COMMAND_CAPABILITY = {
  join: "join",
  decline: "decline",
  listen: "listen",
  coach: "coach",
  "join-call": "joinCall",
  "take-over-call": "takeOverCall",
  "decide-break-request": "decideBreakRequest",
  "set-break-policy": "setBreakPolicy",
  "prompt-break": "promptBreak",
  "withdraw-prompt": "promptBreak",
  ban: "ban",
  "lift-ban": "ban",
  "set-policy": "setPolicy",
} as const satisfies Record<Exclude<TeamCommand["type"], "lead-features" | "leave">, keyof LeadCapabilities>;

/**
 * `signed-out` is the agent's own sign-out; `terminated` is a session ended from outside, saying by
 * whom. Stored secrets are cleared on every ending except a retryable `expired`.
 */
export type AuthenticationState =
  | { status: "signed-out" }
  | { status: "authenticating" }
  | { status: "authenticated"; identity: SignedInUser; capabilities: UserCapabilities; expiresAt?: IsoTimestamp }
  | { status: "refreshing"; identity: SignedInUser; capabilities: UserCapabilities }
  | { status: "expired"; identity?: SignedInUser; failure?: AuthenticationFailure }
  | { status: "terminated"; by: UserId | "provider"; identity?: SignedInUser; failure: AuthenticationFailure & { retryable: false } };

export interface CredentialField {
  name: string;
  label: string;
  type: "text" | "password";
  required?: boolean;
  autocomplete?: string;
}

export type AuthenticationChallenge =
  | { flowId: string; method: "browser-sso"; authorizationUrl: string; browser: "system" | "omni" }
  | { flowId: string; method: "credentials"; fields: CredentialField[] };

export type StartAuthenticationRequest =
  | { requestId: string; method: "browser-sso" }
  | { requestId: string; method: "credentials" };

export type StartAuthenticationResult =
  | { status: "interaction-required"; challenge: AuthenticationChallenge }
  | { status: "rejected"; failure: AuthenticationFailure };

export type CompleteAuthenticationRequest =
  /** The whole URL the browser returned to; the adapter finds its flow by the OAuth `state`. */
  | { method: "browser-sso"; callbackUrl: string; flowId?: never }
  | { flowId: string; method: "credentials"; values: Readonly<Record<string, string>> };

export type CompleteAuthenticationResult =
  | { status: "authenticated"; identity: SignedInUser; capabilities: UserCapabilities; expiresAt?: IsoTimestamp }
  | { status: "rejected"; failure: AuthenticationFailure };

export type AuthenticationActionResult =
  | { status: "applied" }
  | { status: "failed"; failure: AuthenticationFailure };

export type Unsubscribe = () => void;

export interface AuthenticationSession {
  state(): AuthenticationState | Promise<AuthenticationState>;
  subscribe(listener: (state: AuthenticationState) => void): Unsubscribe;
  start(request: StartAuthenticationRequest): Promise<StartAuthenticationResult>;
  complete(request: CompleteAuthenticationRequest): Promise<CompleteAuthenticationResult>;
  /** Cancels an abandoned SSO window or credentials form. */
  cancelAuthentication(flowId: string): Promise<AuthenticationActionResult>;
  /**
   * The agent's own sign-out: clears stored secrets and moves to `signed-out`. Answers `failed`
   * when the provider could not be told.
   */
  signOut(): Promise<AuthenticationActionResult>;
  close(): Promise<void>;
}

/** Who silenced a device: the host's own Mute, or the station, such as a headset slider or the OS. */
export type MutedBy = "host" | "station";
export const MUTED_BY = ["host", "station"] as const satisfies readonly MutedBy[];

/** What the host's Mute does: `stream` stops sending audio; `station` mutes the microphone at the OS. */
export type HostMute = "stream" | "station";
export const HOST_MUTES = ["stream", "station"] as const satisfies readonly HostMute[];

export type HostAudioInput =
  /** Omni has the microphone; when not `flowing`, `mutedBy` says who stopped it. */
  | ({ status: "available"; localAudio: MediaStream } & ({ flowing: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  /** Omni has no microphone; `reason` says what the agent must fix. */
  | { status: "unavailable"; reason: HostAudioUnavailableReason; failure: ProtocolFailure };

/**
 * Why the host has no microphone: no device, permission denied, permission not yet asked, held by
 * another app, or capture lost.
 */
export type HostAudioUnavailableReason = "no-device" | "denied" | "not-asked" | "in-use" | "lost";

/** Why the host has no speaker: no device, or one that was removed. */
export type HostOutputUnavailableReason = "no-device" | "lost";

export type HostAudioOutput =
  /** Omni has a speaker. `flowing` is stated only where the host can know it; when false, `mutedBy` says who. */
  | ({ status: "available" } & ({ flowing?: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  | { status: "unavailable"; reason: HostOutputUnavailableReason; failure: ProtocolFailure };

/** What Omni's own chrome shows of a task browser's URL: nothing, the domain, or all of it. */
export type UrlVisibility = "full" | "domain" | "hidden";

export type RecordingAction = "start" | "pause" | "resume" | "stop" | "cancel";
export const RECORDING_ACTIONS = ["start", "pause", "resume", "stop", "cancel"] as const satisfies readonly RecordingAction[];
/** The recording actions this task permits on the provider's recorder. Absence grants nothing. */
export interface RecordingActions {
  start?: true;
  pause?: true;
  resume?: true;
  stop?: true;
  /** Abandon this recording and discard its captured audio. */
  cancel?: true;
}
/** Whose side of the call a recording captures: the party's channel, or the agent's own. */
export type RecordingSide = "party" | "agent";
export const RECORDING_SIDES = ["party", "agent"] as const satisfies readonly RecordingSide[];
/** Where a recording stands, as its recorder last stated it. A stop or pause stays `recording` until confirmed. */
export type RecordingStatus = "starting" | "recording" | "paused" | "not-recording" | "unknown";
export const RECORDING_STATUSES = ["starting", "recording", "paused", "not-recording", "unknown"] as const satisfies readonly RecordingStatus[];
/** Why a recording is paused: someone asked, or the platform paused it while sensitive details are taken. */
export type RecordingPausedReason = "requested" | "sensitive-details";
export const RECORDING_PAUSED_REASONS = ["requested", "sensitive-details"] as const satisfies readonly RecordingPausedReason[];
/** Why a recording's state is unknown: its recorder cannot be reached, or a command could not be settled either way. */
export type RecordingUnknownReason = "recorder-unreachable" | "unsettled";
export const RECORDING_UNKNOWN_REASONS = ["recorder-unreachable", "unsettled"] as const satisfies readonly RecordingUnknownReason[];
/**
 * One recording of one side of the call, restated whole on every publication. `id` is the
 * recorder's and is kept through pause and resume.
 */
export type Recording = { id: string; follows: RecordingSide } & (
  | { status: "starting" | "recording" | "not-recording"; reason?: never }
  | { status: "paused"; reason: RecordingPausedReason }
  | { status: "unknown"; reason: RecordingUnknownReason }
);
/** A start names the side to record; every other action names the recording by id. */
export type RecordingCommand = { type: "recording" } & (
  | { action: "start"; follows: RecordingSide; recordingId?: never }
  | { action: "pause" | "resume" | "stop" | "cancel"; recordingId: string; follows?: never }
);
/** What only the host can see about the agent's station. `audio` is present on a voice connection. */
export interface HostReport {
  /** Whether the host has a network interface up; not a reachability claim. */
  online: boolean;
  /** The host's own audio devices, and whether it has them. */
  audio?: {
    input: HostAudioInput;
    output: HostAudioOutput;
  };
}

/** What the host promises the provider for this connection. An absent key is no promise. */
export interface HostGuarantees {
  /** Every task browser's `urlVisibility` is honoured in this host's chrome, tab by tab. */
  browserUrlVisibility?: true;
  /** A `consent` offer is accepted only by the person's own explicit act, never on their behalf. */
  personConsent?: true;
  /**
   * Mute is never offered while the task is `paused`; a mute already on stays on. Required of a
   * softphone host and refused otherwise.
   */
  muteUnavailableOnHold?: true;
}

/** The host, as an adapter may ask it: a report now, and every change for the life of the connection. */
export interface Host {
  guarantees: HostGuarantees;
  /** What the host's Mute does. Present on a softphone session only. */
  mute?: HostMute;
  report(): HostReport;
  subscribe(listener: (report: HostReport) => void): Unsubscribe;
}

export type ConnectContext = {
  protocolVersion: number;
  /** The session that authenticated this connection. */
  sessionId: string;
  /** Whether the agent's tasks are accepted without asking them. */
  autoAcceptTasks: boolean;
  /** The session's time zone, as in `AuthenticationContext.timeZone`. Day-scoped figures are cut by it. */
  timeZone: TimeZone;
  /** The same value passed as `AuthenticationContext.languages`: what the agent reads, most preferred first. */
  languages: readonly LanguageTag[];
  /** Where the adapter keeps this session's operational state across a reload of the host. */
  store: SessionStore;
  /**
   * How this session hears its calls: `AuthenticationContext.phone`, or the phone the provider last
   * moved the session to with `phone-changed`.
   */
  phone?: Phone;
  /** The host's report of the agent's station; consult it before declaring the agent ready. */
  host: Host;
  /** The agent application giving up on this sign-in: stop promptly and reject `connect()` with `signal.reason`. */
  signal?: AbortSignal;
  log?: (entry: unknown) => void;
  /** Reports `connecting` status while `connect()` is pending. Callable only until `connect()` settles. */
  transportStatus?: (update: { status: "connecting"; message?: string }) => void;
} & (
  /** A softphone host states what its Mute does; a hardphone or non-voice host states nothing. */
  | { phone: "softphone"; host: { mute: HostMute } }
  | { phone?: "hardphone"; host: { mute?: never } }
);

export type TransportStatus = "connecting" | "active" | "error";

/**
 * What revives an `error` connection: `reconnect`, `reauthenticate` first, or `displaced` until the
 * agent takes the session back.
 */
export type TransportRecovery = "reconnect" | "reauthenticate" | "displaced";

// ---------------------------------------------------------------------------
// Idle contributions.
// ---------------------------------------------------------------------------

/** Every field is optional: a provider sends what it knows and omits what it does not. */
export interface Contact {
  name?: string;
  /** The number, or `{ lockedBy, lastDigits? }` when the agent may not see it. */
  number?: string | LockedNumber;
  /** The agent may see the number, but the screen hides it from anyone looking on. Only beside a shown number. */
  numberMask?: NumberMask;
  /** The email, or `{ lockedBy }` when the agent may not see it. */
  email?: Lockable<string>;
  attributes?: Attribute[];
}

/** A number the agent may not see, with at most its last four digits where the provider shows them. */
export interface LockedNumber extends Locked {
  lastDigits?: string;
}

/** How a shown number is masked on screen: every digit but the last `visibleDigits` hidden. */
export interface NumberMask {
  visibleDigits: number;
}

/** One entry in the provider's contacts. `id` is how the wire names this contact. */
export interface ContactEntry extends Contact {
  id: string;
}

export interface ScheduledActivity {
  id: string;
  title: string;
  startsAt: IsoTimestamp;
  endsAt?: IsoTimestamp;
  /** The person the activity reaches -- a callback's customer. */
  party?: Contact;
  attributes?: Attribute[];
  /** The agent may cancel this call. Only where the manifest declares `cancelScheduledCall`. */
  canCancel?: true;
  /** The agent may move this call to another time. Only where the manifest declares `rescheduleCall`. */
  canReschedule?: true;
}

// ---------------------------------------------------------------------------
// Task capabilities.
// ---------------------------------------------------------------------------

export interface OutcomeCode {
  id: string;
  label: string;
  group?: string;
}

export interface OutcomeRules {
  /** The agent's `complete` must carry a code. Only a provider-automatic close may omit one. */
  required?: boolean;
  notes?: "required" | "optional" | "none";
  codes?: OutcomeCode[];
}

/**
 * Whom the agent may add to the call: `contacts-only` or `any-number`. `contactIds` narrows the
 * contacts offered; omitted, all are offered.
 */
export interface AddToCallCapability {
  destinations: DialDestinations;
  contactIds?: string[];
}

export interface CustomCapability {
  id: string;
  ui: {
    control: "button" | "toggle" | "menu-item";
    label: string;
    placement: "primary" | "secondary" | "overflow";
    /** Where the control renders: inline in the workspace, or as its own page. */
    render: "inline" | "page";
  };
  /** What the agent supplies before the action runs; the values travel on the custom command. */
  prompt?: { fields: CredentialField[] };
}

export interface SharedTaskCapabilities {
  browsers?: true;
  outcomes?: true | OutcomeRules;
  custom?: CustomCapability[];
}

/** A capability says to offer a control, not who carries it out. */
export type TaskCapabilities<C extends Channel = Channel> =
  C extends "voice"
    ? SharedTaskCapabilities & {
        decline?: Lockable<true>;
        hold?: Lockable<true>;
        /** End the caller connection and the channels this interaction added. Completion stays separate. */
        endCall?: Lockable<true>;
        terminateCall?: Lockable<true>;
        /** Connect back to the party while `completing`, whoever placed the call; the task returns to `in-progress`. */
        connectBack?: Lockable<true>;
        /** Put a time on the calendar for this party, from the call: a follow-up the agent promised. */
        schedule?: Lockable<true>;
        /** Ask a lead to join this call, with a note. The lead's decision arrives on `Task.leadAssist`. */
        leadAssist?: Lockable<true>;
        addToCall?: Lockable<AddToCallCapability>;
        /** Take one person off the call, the party or an added entry, while somebody else stays on it. */
        removeFromCall?: Lockable<true>;
        /** From this call on hold, call somebody else for a moment, under this call's terms: `new-call`. */
        newCall?: Lockable<DialCapability>;
        recording?: Lockable<RecordingActions>;
      }
    : C extends "chat"
      ? SharedTaskCapabilities & {
          decline?: Lockable<true>;
          hold?: Lockable<true>;
          schedule?: Lockable<true>;
          /** Close the conversation for the party; the task moves to `completing`. Completion stays separate. */
          endChat?: Lockable<true>;
          /** Tell the party the agent is typing. */
          typing?: Lockable<true>;
          /** Write internal notes: messages agents see and the party never does. */
          internalNotes?: Lockable<true>;
          attachments?: Lockable<AttachmentsCapability>;
          /** Hand the chat to another agent or queue; this agent's task ends `transferred`. */
          transfer?: Lockable<TaskContactsCapability>;
          /** Bring another agent into the chat; this agent stays. */
          invite?: Lockable<TaskContactsCapability>;
          /** What the queue provides: content, never locked. */
          savedReplies?: SavedReply[];
        }
      : SharedTaskCapabilities & {
          decline?: Lockable<true>;
          schedule?: Lockable<true>;
          /** Reply to everyone on the message, not only its sender. */
          replyAll?: Lockable<true>;
          /** Forward a message of the thread to an address. */
          forward?: Lockable<ForwardCapability>;
          /** Write internal notes: messages agents see and the party never does. */
          internalNotes?: Lockable<true>;
          attachments?: Lockable<AttachmentsCapability>;
          /** Hand the email to another agent or queue; this agent's task ends `transferred`. */
          transfer?: Lockable<TaskContactsCapability>;
          /** What the queue provides: content, never locked. */
          savedReplies?: SavedReply[];
        };

/** Where a forward may go. `addresses` lists the only ones; absent, any address. */
export interface ForwardCapability {
  addresses?: EmailAddress[];
}

// ---------------------------------------------------------------------------
// Task workspace.
// ---------------------------------------------------------------------------

/** How a reusing browser's session is keyed. */
export const BROWSER_ISOLATION_SCHEMES = {
  PROVIDER_NAME__ASSIGNMENT_ID__TAB_NAME: "ProviderName.AssignmentId.TabName",
  TAB_NAME: "TabName",
  PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME: "ProviderName.TaskTypeName.TabName",
  PROVIDER_NAME__TAB_NAME: "ProviderName.TabName",
  PROVIDER_NAME__TASK_TYPE_NAME: "ProviderName.TaskTypeName",
  TASK_TYPE_NAME__TAB_NAME: "TaskTypeName.TabName",
} as const;

export type BrowserIsolationScheme =
  (typeof BROWSER_ISOLATION_SCHEMES)[keyof typeof BROWSER_ISOLATION_SCHEMES];

/** One tab, in either workspace. */
export interface Browser {
  id: string;
  name: string;
  /** `http:` or `https:` only. */
  url: string;
}

/** A tab the task brought, fixed at the task's definition. */
export type TaskBrowser = Browser & {
  purpose: string;
  /** How much of this tab's URL the agent sees in Omni's chrome. Omitted, the URL shows normally. */
  urlVisibility?: UrlVisibility;
} & (
  | { sharedProfile: false; isolationScheme?: never }
  | { sharedProfile: true; isolationScheme: BrowserIsolationScheme }
);

/** A tab the agent opened in the personal workspace; never on the wire. */
export type PersonalBrowser = Browser;

export const ALLOWED_BROWSER_URL_SCHEMES = ["http:", "https:"] as const;

export function isAllowedBrowserUrl(url: string): boolean {
  try {
    return (ALLOWED_BROWSER_URL_SCHEMES as readonly string[]).includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Task.
// ---------------------------------------------------------------------------

export type TaskPhase =
  /** Assigned to this agent and not yet accepted. */
  | "pending"
  /** Accepted, and not yet started. */
  | "confirmed"
  /**
   * Voice only: the customer's record is shown before dialing. The agent presses Call, or
   * `atDeadline` applies when `previewEndsInSeconds` runs out.
   */
  | "preview"
  | "in-progress"
  | "paused"
  /** The work is over and the agent is finishing up. */
  | "completing";

/** What the system does when a preview's deadline passes with no Call pressed. */
export type PreviewDeadline =
  /** The provider dials when preparation ends. */
  | "provider-dials"
  /** The host issues Call when preparation ends. */
  | "host-dials"
  /** Stay in preview until the agent presses Call. */
  | "waits";

/** Another system is closing the task. `system` is its name as agents know it, such as "the CRM". */
export interface ExternalClosure {
  system?: string;
}

/** Who ends the task: the agent issuing `complete`, or the provider deciding it is over. */
export type CompletionMode = "agent-command" | "provider-automatic";

export interface TaskAttributeBase {
  key: string;
  label?: string;
}

export type TaskAttribute = TaskAttributeBase & (
  | { type: "text"; value: string }
  | { type: "contact"; party: Contact }
  | { type: "timestamp"; at: IsoTimestamp }
);

export type HistoryStep =
  | "arrived"
  | "self-service"
  | "queued"
  | "offered"
  | "answered"
  | "held"
  | "muted"
  | "transferred"
  | "added"
  | "unanswered"
  | "connected-back"
  | "callback-requested";

/**
 * The call record: steps oldest first, plus the provider's totals before this agent. Each total is
 * absent when unknown.
 */
export interface TaskHistory {
  steps: TaskHistoryStep[];
  /** Seconds others spent working on it before this agent. */
  interactionSeconds?: DurationSeconds;
  /** Seconds the caller spent on hold at others' hands. */
  holdSeconds?: DurationSeconds;
  /** Seconds waiting before anyone answered. */
  queueSeconds?: DurationSeconds;
  /** How many times the task changed hands. */
  transfers?: number;
}

export interface TaskHistoryStep {
  step: HistoryStep;
  at: IsoTimestamp;
  /** On a step that dialled, the host's dial id and the contact dialled. Absent on other steps. */
  dialId?: DialId;
  contactId?: string;
  /**
   * How the dial ended, as its `dial-outcome` said: on `added`, `unanswered` and `connected-back`,
   * and only there. Absent only while a reconnect still rings.
   */
  outcome?: DialOutcome;
  /** Reported, never derived; omitted while the leg is still running. */
  seconds?: DurationSeconds;
  /** Who took part. Absent where nobody does, or where the provider could not attribute it. */
  by?: UserId;
  /** On a `muted` step, and only there: whose the silence was, as the host reported it. */
  mutedBy?: MutedBy;
}

/**
 * How the task ends, and the wrap allowance. Required under `provider-automatic`; under
 * `agent-command`, omitted means no deadline.
 */
export type TaskCompletion =
  | { completionMode: "agent-command"; wrapAllowance?: DurationSeconds }
  | { completionMode: "provider-automatic"; wrapAllowance: DurationSeconds };

export type OnCallRole = "party" | "agent" | "added";

/** Where a dialled entry stands: `ringing` until its dial is answered, `joined` after. */
export type OnCallStage = "ringing" | "joined";

export const ON_CALL_ROLES = ["party", "agent", "added"] as const satisfies readonly OnCallRole[];

/**
 * Somebody on the call, or being dialled onto it; at most one `party`. `stage` is `ringing` until
 * the dial is answered and `joined` after; no stage means on the call. `consulting` marks the
 * person a `new-call` dialled, whom the party, on hold, does not hear.
 */
export type OnCall = { since: IsoTimestamp; held?: true } & (
  | { role: "party"; dialId?: never; stage?: never }
  | { role: "party"; stage: OnCallStage; dialId?: DialId }
  | { role: "agent"; userId: UserId; coaching?: true }
  | { role: "added"; contactId: string; stage: OnCallStage; dialId?: DialId; label?: string; consulting?: true }
);

/**
 * The agent's request for a lead, from asking until the lead leaves or the request ends.
 * `requested` while nobody has joined; `joined`, with `leadId`, once somebody has.
 */
export type TaskLeadAssist = { note?: string; since: IsoTimestamp } & (
  | { stage: "requested"; leadId?: never }
  | { stage: "joined"; leadId: UserId }
);

/** On a task taken over by a lead: which member it was taken from, and when. */
export interface TaskTakenOver {
  memberId: UserId;
  since: IsoTimestamp;
}

/** A level of the organisation's structure, by the id its manifest declares. */
export type Level = string;

/** A level the structure has, with its label per language. */
export interface LevelDeclaration {
  id: Level;
  label: LocalizedText;
}

/** A value locked above the person: the level that locked it, and why if stated. */
export interface Locked {
  lockedBy: Level;
  reason?: string;
}

/** A value, or `{ lockedBy }` in its place. No `T` may carry a `lockedBy` key. */
export type Lockable<T> = T | Locked;

/** Who chose a task's capabilities. `not-yet-read` means the platform's terms could not be read. */
export type CapabilitySource = "queue" | "dialer" | "nobody" | "not-yet-read";

export const CAPABILITY_SOURCES = ["queue", "dialer", "nobody", "not-yet-read"] as const satisfies readonly CapabilitySource[];

export type Task<C extends Channel = Channel> = {
  /** The assignment this task is the record of. */
  assignmentId: AssignmentId;
  title: string;
  channel: C;
  /** The provider's own name for a category of work. Finer-grained than a channel. */
  taskType: string;
  capabilities: TaskCapabilities<C>;
  /** Where the task's capabilities came from. */
  capabilitySource: CapabilitySource;
  browsers: TaskBrowser[];
  /** The person or entity on the other end of this task. */
  party?: Contact;
  phase: TaskPhase;
  /**
   * How this offer is accepted. Required while `pending` when auto-accept is allowed or the work is
   * the agent's own; absent past `pending`.
   */
  acceptance?: AcceptanceMode;
  /**
   * In `pending` only: whole seconds left on the offer, from this publication. Absent, the offer
   * stands until the provider ends it.
   */
  expiresInSeconds?: DurationSeconds;
  /** In `preview` only: whole seconds of preparation left, from this publication. Absent, there is no countdown. */
  previewEndsInSeconds?: DurationSeconds;
  atDeadline?: PreviewDeadline;
  /**
   * In `completing`: whole seconds of wrap left, from this publication. Under `provider-automatic`
   * the task ends at zero.
   */
  wrapEndsInSeconds?: DurationSeconds;
  /** Under `agent-command`, once `wrapEndsInSeconds` is `0`: whole seconds past the expected wrap. */
  wrapOverSeconds?: DurationSeconds;
  /** In `completing` only: when the task entered it, on the provider's clock, once the provider knows it. */
  completingSince?: IsoTimestamp;
  /** In `completing` only: another system will close this task, so the agent is not offered Complete. */
  externalClosure?: ExternalClosure;
  /** The identifier an agent reads back to a customer, where the provider has one. */
  reference?: string;
  /** On borrowed work only: the group that lent it to this agent. */
  lentFrom?: LentFrom;
  attributes?: TaskAttribute[];
  history?: TaskHistory;
} & TaskCompletion
  // onCall is this interaction's current room. Voice only.
  & (C extends "voice"
    // direction is how the call began, fixed for the task's life: an agent application labels it by this.
    ? { direction: CallDirection; recordings?: Recording[]; onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState; conversation?: never }
    : C extends "chat"
      // The conversation with the party. Chat only.
      ? { direction?: never; recordings?: never; onCall?: never; leadAssist?: never; takenOver?: never; audio?: never; conversation: ChatConversation }
      // The thread with the party. Email only.
      : { direction?: never; recordings?: never; onCall?: never; leadAssist?: never; takenOver?: never; audio?: never; conversation: EmailConversation });

/** The group a borrowed task came from, by the name agents know it by. */
export interface LentFrom {
  name: string;
}

/** What the provider wants of Omni's acceptance for one offer. `consent` requires the person's explicit acceptance. */
export type AcceptanceMode =
  | "no-preference"
  | "consent"
  | "automatic"
  /** Hardphone only: the agent takes the offer by answering the handset; no `accept` is sent. */
  | "device";

export type TaskOutcome =
  | { type: "completed"; by: "agent" | "provider" }
  /** A lead took the call over and the agent has wrapped it. */
  | { type: "taken-over"; leadId: UserId }
  /** Who called the work off: the agent declining, the provider withdrawing or re-routing, the party abandoning. */
  | { type: "cancelled"; by: "agent" | "provider" | "party"; reason?: string }
  /** An offer that ran out names `pending`; accepted work the platform gave up on names `confirmed`. */
  | { type: "expired"; phase: "pending" | "confirmed" }
  /** The agent handed the work on; `contactId` is whom to, where the provider names it. */
  | { type: "transferred"; contactId?: string }
  | { type: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Task commands.
// ---------------------------------------------------------------------------

export const TASK_COMMAND_NAMES = {
  voice: ["accept", "decline", "dial", "hold", "resume", "end-call", "terminate-call",
          "connect-back", "lead-assist", "add-to-call", "remove-from-call", "new-call", "recording", "schedule", "complete"],
  chat: ["accept", "decline", "hold", "resume", "schedule", "send", "typing", "mark-read", "end-chat", "transfer", "invite", "complete"],
  email: ["accept", "decline", "schedule", "send", "mark-read", "transfer", "complete"],
} as const;

export type TaskCommandName<C extends keyof typeof TASK_COMMAND_NAMES> =
  (typeof TASK_COMMAND_NAMES)[C][number];

export interface OutcomePayload {
  outcome?: string;
  notes?: string;
}

export type VoiceTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  /** In `preview`: place the call to the party. */
  | { type: "dial"; dialId: DialId }
  | { type: "hold" }
  | { type: "resume" }
  /** End the agent's channel and every channel the agent added. Gated by `endCall`; refused while `paused`. */
  | { type: "end-call" }
  /** End the whole call at the provider: every channel on it, the agent's, the caller's and anyone else's. Gated by `terminateCall`. */
  | { type: "terminate-call" }
  /** Only in `completing`, under `connectBack`. Dials the party's own number. */
  | { type: "connect-back"; dialId: DialId }
  | ScheduleCommand
  /** Ask a lead to join, with a note. Gated by `leadAssist`. */
  | { type: "lead-assist"; action: "request"; note?: string }
  /** Withdraw a standing request. Needs `Task.leadAssist` with status `requested`. */
  | { type: "lead-assist"; action: "cancel" }
  /** Dial a contact into the call by `contactId`, or a typed `number` under `any-number`. Gated by `addToCall`. */
  | { type: "add-to-call"; dialId: DialId; contactId: string; number?: never }
  | { type: "add-to-call"; dialId: DialId; number: string; contactId?: never }
  /**
   * Remove one person from the call, by `contactId` or the `party`. Gated by `removeFromCall`. A
   * remove that would leave the agent alone fails.
   */
  | { type: "remove-from-call"; contactId: string; party?: never }
  | { type: "remove-from-call"; party: true; contactId?: never }
  /**
   * From this call on hold, call a contact or a typed number under `any-number`. The person joins
   * this task's `onCall` as a `consulting` entry carrying `dialId`. Gated by `newCall`.
   */
  | { type: "new-call"; dialId: DialId; contactId: string; number?: never }
  | { type: "new-call"; dialId: DialId; number: string; contactId?: never }
  | RecordingCommand
  | ({ type: "complete" } & OutcomePayload);

/** Put a time on the calendar for this party. Gated by `schedule`; `applied` means it is on the calendar. */
export type ScheduleCommand = { type: "schedule"; at: IsoTimestamp; note?: string };

export type ChatTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | { type: "hold" }
  | { type: "resume" }
  | ScheduleCommand
  | ChatSendCommand
  /** Tell the party the agent started or stopped typing. Gated by `typing`. */
  | { type: "typing"; typing: boolean }
  /** Mark the conversation read up to the newest message the agent has seen. */
  | { type: "mark-read"; upTo: string }
  /** Close the conversation for the party. Gated by `endChat`. */
  | { type: "end-chat" }
  /** Hand the chat to a contact the `transfer` capability lists. */
  | { type: "transfer"; contactId: string; note?: string }
  /** Bring in a contact the `invite` capability lists. */
  | { type: "invite"; contactId: string }
  | ({ type: "complete" } & OutcomePayload);

/** A reply, or with `internal` a note. Answered `sent` with the message as stored. */
export interface ChatSendCommand {
  type: "send";
  sendId: SendId;
  text: string;
  internal?: true;
  /** Files uploaded for this task with `uploadAttachment`. */
  attachmentIds?: string[];
  /** The saved reply the text came from, as sent or edited. */
  savedReplyId?: string;
}

export type EmailTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | ScheduleCommand
  | EmailSendCommand
  /** Mark the thread read up to the newest message the agent has seen. */
  | { type: "mark-read"; upTo: string }
  /** Hand the email to a contact the `transfer` capability lists. */
  | { type: "transfer"; contactId: string; note?: string }
  | ({ type: "complete" } & OutcomePayload);

/**
 * A reply, a reply to all, a forward, or with `internal` a note. Answered `sent` with the message as
 * stored. A reply the platform accepts moves the task to `completing`.
 */
export type EmailSendCommand = {
  type: "send";
  sendId: SendId;
  /** The body as plain text. */
  text: string;
  /** The body as HTML, where the agent application composed one. */
  html?: string;
  /** Files uploaded for this task with `uploadAttachment`, or on the message forwarded. */
  attachmentIds?: string[];
  /** The saved reply the text came from, as sent or edited. */
  savedReplyId?: string;
} & (
  | { internal: true; mode?: never; inReplyTo?: never; to?: never; cc?: never }
  /** Recipients follow the message replied to; the agent may add `cc`. */
  | { mode: "reply" | "reply-all"; inReplyTo: string; cc?: EmailAddress[]; internal?: never; to?: never }
  | { mode: "forward"; inReplyTo: string; to: EmailAddress[]; cc?: EmailAddress[]; internal?: never }
);

export interface CustomTaskCommand {
  type: "custom";
  name: string;
  [key: string]: unknown;
}

export type TaskCommand<C extends Channel = Channel> =
  | (C extends "voice" ? VoiceTaskCommand : C extends "chat" ? ChatTaskCommand : EmailTaskCommand)
  | CustomTaskCommand;

export interface TaskCommandRequest<C extends Channel = Channel> {
  assignmentId: AssignmentId;
  command: TaskCommand<C>;
}

/**
 * `applied` means the command took effect; a dialling command answers `dialling`. A rejected
 * promise with no result means unknown, not `failed`.
 */
export type TaskCommandResult =
  | { status: "applied" }
  | { status: "dialling"; dialId: DialId }
  /** A `send`: the message as stored, `sendId` echoed. */
  | { status: "sent"; message: TaskMessage }
  | { status: "failed"; failure: ProtocolFailure };

/** The dial a command places, by the host's identity for it; `undefined` for a command that dials nothing. */
export function commandDialId(command: TaskCommand): DialId | undefined {
  if (command.type === "connect-back" || command.type === "dial") return command.dialId;
  if (command.type === "add-to-call" || command.type === "new-call") return command.dialId;
  return undefined;
}

/**
 * Whom a dial or a booking is for, named once: a number the agent typed or picked, a call from their
 * history by its id, or a contact by its id. The provider finds the number behind an id.
 */
export type CallTarget =
  | { destination: string; pastCallId?: never; contactId?: never }
  | { pastCallId: string; destination?: never; contactId?: never }
  | { contactId: string; destination?: never; pastCallId?: never };

export type DialRequest = { dialId: DialId } & CallTarget;

/** `dialling` says accepted and being placed, nothing more; the outcome arrives on `dial-outcome`. */
export type DialResult =
  | { status: "dialling"; dialId: DialId }
  | { status: "failed"; failure: ProtocolFailure };

/** A call booked from the idle calendar, with no task open: whom, when, and the agent's note. */
export type ScheduleCallRequest = CallTarget & {
  at: IsoTimestamp;
  note?: string;
};

/** `applied` says the call is on the calendar; the `calendar-updated` showing it follows within `settleMs`. */
export type ScheduleCallResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

/** A scheduled call the agent takes off the calendar, by its activity id. */
export interface CancelScheduledCallRequest {
  activityId: string;
}

/** A scheduled call the agent moves to a new time, by its activity id. */
export interface RescheduleCallRequest {
  activityId: string;
  at: IsoTimestamp;
}

/** `applied` says the calendar has changed; the `calendar-updated` showing it follows within `settleMs`. */
export type ScheduledCallChangeResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Call history.
// ---------------------------------------------------------------------------

/** Which way a call went: to the agent, or out from the agent or the platform. */
export type CallDirection = "inbound" | "outbound";
export const CALL_DIRECTIONS = ["inbound", "outbound"] as const satisfies readonly CallDirection[];

/** One call from the agent's own history, newest first in a page. */
export interface PastCall {
  /** The provider's id for the call, unique within the history. */
  id: string;
  /** Absent where the platform did not record one. */
  direction?: CallDirection;
  /** The other side: their number, or `{ lockedBy }` where the agent may not see it. */
  party: Contact;
  /** When the call was offered to the agent, or placed by them, with an explicit offset. */
  startedAt: IsoTimestamp;
  /** Whether the agent and the other side were connected. Absent where the platform did not record it. */
  answered?: boolean;
  /** The agent's time on the call, in whole seconds. Only on an answered call. */
  talkSeconds?: number;
}

/** A missed call is an inbound one the agent did not answer. */
export const isMissedCall = (call: Pick<PastCall, "direction" | "answered">): boolean =>
  call.direction === "inbound" && call.answered === false;

export interface CallHistoryRequest {
  /** The oldest instant to include. Always stated: there is no default range. */
  since: IsoTimestamp;
  /** The `next` of the page before, passed back untouched. Absent for the newest page. */
  before?: string;
  /** The most calls to return: a whole number, 1 or more. */
  limit: number;
}

export type CallHistoryResult =
  /** `next` is absent on the last page. */
  | { status: "page"; calls: PastCall[]; next?: string }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Messages: what colleague chat and a customer chat share.
// ---------------------------------------------------------------------------

/** The agent application's id for one send, fresh for each. */
export type SendId = string;

/** One message, on either kind of chat. */
export interface MessageBase {
  /** The provider's id for the message, unique within its conversation. */
  id: string;
  sentAt: IsoTimestamp;
  text: string;
  /** The language the text is in, where the provider knows it. */
  language?: LanguageTag;
  /** On a message this agent application sent: the `sendId` it sent it under. */
  sendId?: SendId;
}

/** One page back through a conversation. */
export interface MessagesPageRequest {
  /** The `next` of the page before, passed back untouched. Absent for the newest page. */
  before?: string;
  /** The most messages to return: a whole number, 1 or more. */
  limit: number;
}

export type MessagesPage<M> =
  /** Newest first. `next` is absent on the last page. */
  | { status: "page"; messages: M[]; next?: string }
  | { status: "failed"; failure: ProtocolFailure };

/** Who wrote a message on a task. An agent, this one included, is named by user id. */
export type MessageSender =
  | { role: "party" }
  | { role: "agent"; userId: UserId }
  | { role: "bot"; name?: string }
  | { role: "system" };

/** A file on a message. Its contents are fetched through `getAttachment`. */
export interface MessageAttachment {
  id: string;
  name: string;
  /** The file's size in bytes, where the provider knows it. */
  bytes?: number;
  /** The file's media type, such as `image/png`, where the provider knows it. */
  mediaType?: string;
}

/** Wording the provider publishes for the agent to send as it stands or edited. */
export interface SavedReply {
  id: string;
  label: string;
  text: string;
  group?: string;
}

/** Files on a task. Present, the party's files arrive; `send` lets the agent send them too. */
export interface AttachmentsCapability {
  send?: true;
  /** The largest file the agent may send, in bytes. */
  maxBytes?: number;
  /** The media types the agent may send. Absent, any. */
  mediaTypes?: string[];
}

/** Whom the agent may hand a task to, or bring into it, by the provider's contact ids. */
export interface TaskContactsCapability {
  contactIds: string[];
}

export interface TaskMessagesRequest extends MessagesPageRequest {
  assignmentId: AssignmentId;
}

export interface AttachmentRequest {
  assignmentId: AssignmentId;
  attachmentId: string;
}

/** `url` is short-lived: fetched when the agent opens the file, never stored. */
export type AttachmentResult =
  | { status: "ready"; url: string; expiresAt?: IsoTimestamp }
  | { status: "failed"; failure: ProtocolFailure };

export interface UploadRequest {
  assignmentId: AssignmentId;
  name: string;
  mediaType: string;
  data: ArrayBuffer;
}

/** `attachmentId` goes on the `send` that carries the file. */
export type UploadResult =
  | { status: "uploaded"; attachmentId: string }
  | { status: "failed"; failure: ProtocolFailure };

/** What every task's conversation states, chat or email. */
export interface ConversationBase {
  /** Messages this agent has not read: a whole number, 0 or more. */
  unread: number;
  /** Since when the party's latest message has waited for an agent's reply. Absent when nothing waits. */
  waitingSince?: IsoTimestamp;
}

/** A message on a task: a chat's, or an email's. */
export type TaskMessage<C extends Channel = Channel> =
  C extends "chat" ? ChatMessage : C extends "email" ? EmailMessage : never;

// ---------------------------------------------------------------------------
// Colleague chat.
// ---------------------------------------------------------------------------

/** The provider's id for one conversation. */
export type ConversationId = string;

/** Declared by presence, `{}` included. `history` says the provider keeps past messages and pages them back. */
export interface ColleagueChatCapability {
  history?: true;
}

/** How one recipient stands with the signed-in user's own message. `reason` is display-ready text. */
export type ColleagueReceipt =
  | { userId: UserId; state: "delivered" | "read"; reason?: never }
  | { userId: UserId; state: "not-delivered"; reason?: string };

export interface ColleagueMessage extends MessageBase {
  /** A member of the conversation, or the signed-in user. */
  from: UserId;
  /** Only on the signed-in user's own message: one entry per recipient that has a state. */
  receipts?: ColleagueReceipt[];
}

export interface Conversation {
  id: ConversationId;
  /** `team` is a lead's team, with its members. */
  kind: "direct" | "group" | "team";
  /** The name of a group or team. Never on a direct conversation. */
  title?: string;
  /** Everyone in it except the signed-in user. A direct conversation has exactly one. */
  members: UserId[];
  /** Messages the signed-in user has not read: a whole number, 0 or more. */
  unread: number;
  lastMessage?: ColleagueMessage;
  /** The signed-in user may post here, on any kind. */
  send?: true;
  /** The members typing now, restated whole. Never the signed-in user. */
  typing?: UserId[];
}

/** The people shown before the agent searches, and every conversation they are in. */
export interface ColleagueChat {
  colleagues: UserId[];
  conversations: Conversation[];
}

export interface ColleagueSearchRequest {
  query: string;
  /** The most people to return: a whole number, 1 or more. */
  limit: number;
}

export type ColleagueSearchResult =
  | { status: "found"; colleagues: UserId[] }
  | { status: "failed"; failure: ProtocolFailure };

export interface ColleagueTypingRequest {
  conversationId: ConversationId;
  typing: boolean;
}

export type ColleagueTypingResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

/** A conversation, or a colleague by id: a send to one with no direct conversation yet creates it. */
export type ColleagueTarget =
  | { conversationId: ConversationId; userId?: never }
  | { userId: UserId; conversationId?: never };

export interface ColleagueSendRequest {
  sendId: SendId;
  to: ColleagueTarget;
  text: string;
}

/** `sent` carries the message as stored, `sendId` echoed. */
export type ColleagueSendResult =
  | { status: "sent"; conversationId: ConversationId; message: ColleagueMessage }
  | { status: "failed"; failure: ProtocolFailure };

export interface ColleagueMessagesRequest extends MessagesPageRequest {
  conversationId: ConversationId;
}

export interface ColleagueReadRequest {
  conversationId: ConversationId;
  /** The id of the newest message the agent has seen. */
  upTo: string;
}

export type ColleagueReadResult =
  | { status: "marked" }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Customer chat: the conversation on a chat task.
// ---------------------------------------------------------------------------

export interface ChatMessage extends MessageBase {
  from: MessageSender;
  /** An internal note: seen by agents and never by the party. */
  internal?: true;
  attachments?: MessageAttachment[];
}

/** Whether the party is in the conversation: `idle` is there and quiet, `left` has gone. */
export type ChatPresence = "present" | "idle" | "left";

export interface ChatPartyPresence {
  state: ChatPresence;
  since: IsoTimestamp;
}

/** The conversation on a chat task, as it stands. Its messages travel apart, on `task-message` and `getTaskMessages`. */
export interface ChatConversation extends ConversationBase {
  presence: ChatPartyPresence;
  lastMessage?: ChatMessage;
  /** The party is typing now. */
  partyTyping?: true;
  /** The id of the newest agent message the party's side has received. */
  deliveredUpTo?: string;
  /** The id of the newest agent message the party has read. */
  readUpTo?: string;
}

// ---------------------------------------------------------------------------
// Customer email: the thread on an email task.
// ---------------------------------------------------------------------------

export interface EmailAddress {
  /** The address itself, `local@domain`. */
  address: string;
  /** The display name, where the message carries one. */
  name?: string;
}

/** Who a message was from and to, and its subject, as the mail carried them. */
export interface EmailEnvelope {
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  /** The subject line; empty where the mail had none. */
  subject: string;
}

export interface EmailAttachment extends MessageAttachment {
  /** The id an inline image is referred to by in the HTML body, as `cid:`. */
  contentId?: string;
}

export interface EmailMessage extends MessageBase {
  from: MessageSender;
  /** On every message but an internal note. */
  envelope?: EmailEnvelope;
  /** The body as HTML, as the mail carried it. `text` is always the plain-text body. */
  html?: string;
  /** An internal note: seen by agents and never by the party. */
  internal?: true;
  attachments?: EmailAttachment[];
}

/** The thread on an email task, as it stands. Its messages travel apart, on `task-message` and `getTaskMessages`. */
export interface EmailConversation extends ConversationBase {
  /** The thread's subject. */
  subject: string;
  lastMessage?: EmailMessage;
  /** When the provider wants this email answered by. */
  dueBy?: IsoTimestamp;
}

// ---------------------------------------------------------------------------
// Breaks.
// ---------------------------------------------------------------------------

export type BreakStatus =
  | "not-requested"
  /** Somebody has to decide. The agent is waiting on a person. */
  | "awaiting-approval"
  /** Granted, and a promise to honour a later commit. */
  | "granted"
  /** Granted and begins when the current task ends. Nobody needs to act. */
  | "starting-after-task"
  | "on-break";

/**
 * What kind of time away a break in effect is: `break` is time off, `ban` blocks this provider's
 * work until lifted, and `tools-not-ready` lasts until the tools are ready.
 */
export type BreakType = "break" | "ban" | "tools-not-ready";

export const BREAK_TYPES = ["break", "ban", "tools-not-ready"] as const satisfies readonly BreakType[];

export const BREAK_KINDS = [
  "short-break", "meal", "rest", "training", "coaching",
  "meeting", "administrative", "technical", "personal", "other",
] as const;

/** The shared break kinds, defined in the guide. `other` matches nothing, not even another provider's `other`. */
export type BreakKind = (typeof BREAK_KINDS)[number];

export interface BreakReason {
  id: string;
  label: string;
  group?: string;
  kind?: BreakKind;
  /** Offered even when `canRequestBreak` is false. */
  alwaysAvailable?: true;
  /** The platform's own reason, never offered to the agent or a lead. */
  providerOnly?: true;
}

export interface BreakRequest {
  /** Optional explanatory text, separate from `reasonId`. */
  reason?: string;
  /** The chosen `BreakReason.id`, where the provider publishes codes. */
  reasonId?: string;
}

/** A lead's prompt for the agent to take a break. Accepted, it becomes the agent's own granted break. */
export interface PendingPrompt {
  /** Names this prompt, unique among the agent's prompts on this provider; an answer names it. */
  id: string;
  by: UserId;
  /** The published `BreakReason.id` the break would be on; never a `providerOnly` one. */
  reasonId?: string;
  /** The lead's words, shown to the agent. */
  reason?: string;
  /** How long the lead expects the break to take; it ends nothing. */
  durationSeconds?: DurationSeconds;
  since: IsoTimestamp;
}

/** A prompt as the lead's team list shows it; a declined one stays until withdrawn or sent again. */
export interface MemberPendingPrompt extends PendingPrompt {
  declinedAt?: IsoTimestamp;
}

export type PromptAnswer = { promptId: string; answer: "accepted" | "declined" };

export type PromptAnswerResult =
  | { status: "answered" }
  | { status: "failed"; failure: ProtocolFailure };

export interface BreakState {
  status: BreakStatus;
  /** Whether the agent may ask for a break at all. */
  canRequestBreak: boolean;
  /** Shown when `canRequestBreak` is false, such as "Busy hours". */
  requestUnavailableReason?: string;
  decisionReason?: string;
  /** Whole seconds until the agent may ask again, as of this publication. */
  retryRequestInSeconds?: DurationSeconds;
  /** Not-ready codes this provider offers. Omitted when it defines none. */
  reasons?: BreakReason[];
  /** The kind of break in effect; required with `starting-after-task` and `on-break`, absent otherwise. */
  type?: BreakType;
  /**
   * The current break's `BreakReason.id`; omitted when there is no break. Required on a `break`
   * when reasons are published, and on `tools-not-ready`.
   */
  activeReasonId?: string;
  /** Who banned the agent, why, and for how long: present with `type: "ban"`, and only then. */
  ban?: Ban;
  /** When the break in effect began, on the provider's clock; with `on-break` alone. */
  since?: IsoTimestamp;
  /** The agent's own words from `BreakRequest.reason`, while their break is requested or in effect. */
  reason?: string;
  /** A lead's prompt, while it stands; the agent answers it with `answerPrompt`. */
  pendingPrompt?: PendingPrompt;
}

/**
 * A ban's terms. `by` is the lead who placed it, or `provider`; only that one lifts it, and
 * sign-out does not end it.
 */
export type Ban = {
  by: UserId | "provider";
  /** Display-ready words saying why, shown to the agent and their leads. */
  reason?: string;
  /** Whole seconds left on the ban, from this publication; it runs while signed out. Absent, it stands until lifted. */
  endsInSeconds?: DurationSeconds;
};

/** Capacity is always taken, never refused. */
export type CapacityResult = { status: "applied" };

/** `requested` means the provider holds the request, not that it was granted. */
export type BreakRequestResult =
  | { status: "requested" }
  | { status: "failed"; failure: ProtocolFailure };

/** Committing a break already in effect changes nothing and answers `committed`. */
export type BreakCommitResult =
  | { status: "committed" }
  | { status: "failed"; failure: ProtocolFailure };

export type BreakCancelResult =
  | { status: "cancelled" }
  | { status: "failed"; failure: ProtocolFailure };

export type BreakEndResult =
  | { status: "ended" }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// The agent's own queue.
// ---------------------------------------------------------------------------

/**
 * The agent's standing ask for the next call. Cleared when a call is lined up, when withdrawn, or
 * when its assignment ends.
 */
export interface NextCallRequest {
  since: IsoTimestamp;
}

/**
 * A call waiting in this agent's own queue, not yet a task. It is offered when the agent's wrap
 * ends, unless someone else takes it first.
 */
export interface LinedUpCall {
  /** The caller, as the provider shows them to this audience. */
  party?: Contact;
  /** The queue the call is in, by the platform's label. */
  queue?: string;
  /** When the caller entered the queue: their wait, counted from the provider's clock. */
  queuedSince?: IsoTimestamp;
  /** When the call was lined up for this agent. */
  since: IsoTimestamp;
  /** The agent may release this call back to the shared queue. */
  release?: true;
}

/** `requested` says the provider holds the ask, not that anything is lined up. */
export type NextCallResult =
  | { status: "requested" }
  | { status: "failed"; failure: ProtocolFailure };

export type NextCallCancelResult =
  | { status: "cancelled" }
  | { status: "failed"; failure: ProtocolFailure };

export type LinedUpReleaseResult =
  | { status: "released" }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Team.
// ---------------------------------------------------------------------------

/**
 * `elsewhere`: signed in with no capacity here, and not on a break. `banned` and `tools-not-ready`:
 * signed in, no task, on that break type here.
 */
export type TeamMemberAvailability = "ready" | "on-task" | "on-break" | "elsewhere" | "banned" | "tools-not-ready" | "signed-out";

export interface TeamMember {
  id: UserId;
  availability: TeamMemberAvailability;
  /** When the availability began; omitted when unknown. */
  since?: IsoTimestamp;
  /** The member's current break reason, a published `BreakReason.id`. Only while `on-break` or `tools-not-ready`. */
  breakReasonId?: string;
  /** A break request in flight or a grant not yet in effect. */
  break?: Extract<BreakStatus, "awaiting-approval" | "granted" | "starting-after-task">;
  /** The member's open tasks; `[]` when none, omitted only when the provider cannot see them. */
  tasks?: MemberTask[];
  /** Every lead on this member's call; absent while none is. */
  listening?: MemberListening[];
  /** The member's day, cut by the lead's day; omitted when the provider cannot say. */
  shift?: Shift;
  /** The member's standing ask for a lead on one of their calls; absent when they are not asking. */
  request?: MemberRequest;
  /** The member's phone, where the provider declares `phoneStatus`. */
  phone?: PhoneState;
  /** The member's standing ask for the next call, as their own snapshot carries it. */
  nextCall?: NextCallRequest;
  /** The call lined up in the member's own queue, as their own snapshot carries it. */
  linedUp?: LinedUpCall;
  /** A lead's prompt to the member, standing or declined. */
  pendingPrompt?: MemberPendingPrompt;
  /** The member's ban, shown even while they are signed out. */
  ban?: Ban;
}

/** This member asking their lead to join a call: which assignment, the note they wrote, since when. */
export interface MemberRequest {
  assignmentId: AssignmentId;
  note?: string;
  since: IsoTimestamp;
}

/** A member's task as a lead sees it, without the controls, their source and the browsers. */
export type MemberTask<C extends Channel = Channel> = {
  assignmentId: AssignmentId;
  title: string;
  channel: C;
  taskType: string;
  phase: TaskPhase;
  party?: Contact;
  reference?: string;
  attributes?: TaskAttribute[];
  history?: TaskHistory;
  completionMode?: CompletionMode;
  wrapAllowance?: DurationSeconds;
  wrapEndsInSeconds?: DurationSeconds;
  /** How far past the expected wrap, as on the member's own task. */
  wrapOverSeconds?: DurationSeconds;
  /** When the member's task entered `completing`, as on the member's own task. */
  completingSince?: IsoTimestamp;
} & (C extends "voice"
  ? { onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState }
  : { onCall?: never; leadAssist?: never; takenOver?: never; audio?: never });

/** A lead on this member's call: who, which call, in which mode, and since when. */
export interface MemberListening {
  leadId: UserId;
  assignmentId: AssignmentId;
  mode: ListeningMode;
  since: IsoTimestamp;
}

export type ShiftEventKind = "signed-in" | "signed-out" | "break-started" | "break-ended";

export const SHIFT_EVENT_KINDS = ["signed-in", "signed-out", "break-started", "break-ended"] as const satisfies readonly ShiftEventKind[];

export interface ShiftEvent {
  at: IsoTimestamp;
  kind: ShiftEventKind;
}

/** A day's total that can be running now: talk, hold, break, wrap, preview, or the time signed in. */
export type ShiftFigure = "talk" | "hold" | "break" | "ban" | "tools-not-ready" | "wrap" | "preview" | "ring" | "signed-in";

export const SHIFT_FIGURES = ["talk", "hold", "break", "ban", "tools-not-ready", "wrap", "preview", "ring", "signed-in"] as const satisfies readonly ShiftFigure[];

/** Today's break time on one reason, as the provider counts it. */
export interface ShiftBreak {
  /** A `BreakReason.id` the provider published today, `providerOnly` ones included. */
  reasonId: string;
  seconds: DurationSeconds;
  /** How many breaks for this reason began today, one under way included. */
  count?: number;
}

/** A stretch still running, left out of its total; count it on from `since` on the provider's clock. */
export interface ShiftRunning {
  figure: ShiftFigure;
  since: IsoTimestamp;
}

/**
 * An agent's own history for the day, cut in the viewer's time zone. Totals are present only when
 * the provider knows them.
 */
/** A skill the agent holds, and the demand on that skill. */
export interface AgentSkill {
  /** The id a `skill:<id>` preference names, where the agent may switch it. */
  id: string;
  /** As the administrator named it. */
  name: string;
  /** The skill's demand: work waiting now that needs it, as the provider counts it for this agent. */
  waiting?: number;
  /** How long the longest of it has waited, as of this publication; counted on from receipt. */
  longestWaitSeconds?: DurationSeconds;
}

/** The agent's skills and the demand on them; replaced whole by `skills-updated`. */
export interface Skills {
  skills: AgentSkill[];
  /** Work waiting now that could come to this agent, each item once; not derived from the skills' figures. */
  waiting?: number;
}

/** Agents who can take a queue's work, counted by where they stand now; a state nobody is in may be omitted. */
export type QueueStaffing = Partial<Record<Exclude<TeamMemberAvailability, "signed-out">, number>>;

/** One queue: the work waiting in it, and the agents who can take that work. */
export interface DemandQueue {
  id: string;
  /** As the administrator named it. */
  name: string;
  /** Work waiting in this queue now; each item waits in one queue, so the queues add up. */
  waiting?: number;
  /** How long the longest of it has waited, as of this publication; counted on from receipt. */
  longestWaitSeconds?: DurationSeconds;
  staffing?: QueueStaffing;
}

/** The overall demand, queue by queue, as the provider counts it for a lead; replaced whole by `demand-updated`. */
export interface Demand {
  queues: DemandQueue[];
}

export interface Shift {
  /** The day's first sign-in. */
  signedInAt: IsoTimestamp;
  /** The latest sign-out, present only while the agent is signed out; an earlier session's is in `events`. */
  signedOutAt?: IsoTimestamp;
  talkSeconds?: DurationSeconds;
  holdSeconds?: DurationSeconds;
  /** Time on breaks of `type: "break"` today; never signed-out time, a ban or tools not ready. */
  breakSeconds?: DurationSeconds;
  /** `breakSeconds` by reason, each reason once; together they make `breakSeconds` exactly. */
  breaks?: ShiftBreak[];
  /** Time signed in under a ban; never signed-out time. */
  banSeconds?: DurationSeconds;
  /** Time signed in with tools not ready; never signed-out time. */
  toolsNotReadySeconds?: DurationSeconds;
  /** Time in wrap, after the call and before the task closed. */
  wrapSeconds?: DurationSeconds;
  /** Time in preview, before the agent placed an outbound call. */
  previewSeconds?: DurationSeconds;
  /** Time with a phone ringing for the agent's own work, inbound offers and their own calls alike, before anyone talks. */
  ringSeconds?: DurationSeconds;
  /** All time signed in today, breaks, bans, tools not ready, wrap and preview included; never signed-out time. */
  signedInSeconds?: DurationSeconds;
  tasksHandled?: number;
  /** Offers to this agent today that ended without being taken. */
  tasksMissed?: number;
  /** Today's average handle time as the provider counts it; never derived. */
  averageHandleSeconds?: DurationSeconds;
  /** Some totals may be off by a little, as the provider says; a screen marks the day approximate. */
  approximate?: true;
  /** The totals still running, at most one per figure; each total above leaves its running stretch out. */
  running?: ShiftRunning[];
  events?: ShiftEvent[];
}

/** The lead's view of their team, sent only while the lead has the team feature on. */
export interface TeamMembers {
  members: TeamMember[];
  /** The team's policy per capability; absent where the provider offers no policy control. */
  policies?: TeamPolicies;
}

/** A capability a team policy can name: any task control, new call, or a skill by its provider id. */
export type PolicyKey =
  | Exclude<keyof TaskCapabilities<"voice">, keyof SharedTaskCapabilities>
  | Exclude<keyof TaskCapabilities<"chat">, keyof SharedTaskCapabilities | "savedReplies">
  | Exclude<keyof TaskCapabilities<"email">, keyof SharedTaskCapabilities | "savedReplies">
  | "dial"
  | `skill:${string}`;

/** On for everyone, off for everyone, or the agent's own choice. Only `hold` and skills may be `person`. */
export type TeamPolicySetting = "on" | "off" | "person";

/** One policy as the lead sees it. */
export interface TeamPolicy extends Resolved {
  setting: TeamPolicySetting;
}

export type TeamPolicies = Partial<Record<PolicyKey, TeamPolicy>>;

export type TeamPolicyCommand = { type: "set-policy"; capability: PolicyKey; setting: TeamPolicySetting };

/** Turns the lead's team feature on or off; while off, nothing of the team reaches them. */
export type TeamFeatureCommand = { type: "lead-features"; enabled: boolean };

/** The lead's acts on a member's call, each naming the member. One member's call at a time. */
export type TeamCallCommand =
  | { type: "join"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "decline"; memberId: UserId; assignmentId?: AssignmentId; reason?: string }
  | { type: "listen"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "coach"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "join-call"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "leave"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "take-over-call"; memberId: UserId; assignmentId?: AssignmentId };

export type TeamBreakCommand =
  | { type: "decide-break-request"; memberId: UserId; decision: "granted" | "denied"; reason?: string }
  | { type: "set-break-policy"; policy: "approval-required" | "automatically-approved" | "requests-suspended" }
  /** Prompts the member to take a break. `reasonId` is required when reasons are published. */
  | { type: "prompt-break"; memberId: UserId; reasonId?: string; reason?: string; durationSeconds?: DurationSeconds }
  /** Withdraws the member's prompt, standing or declined. */
  | { type: "withdraw-prompt"; memberId: UserId }
  /** Stops this provider giving the member work; without `durationSeconds` it stands until lifted. */
  | { type: "ban"; memberId: UserId; reason?: string; durationSeconds?: DurationSeconds }
  /** Lifts a ban a lead placed. */
  | { type: "lift-ban"; memberId: UserId };

/** Every lead act, as `execute` takes a `TaskCommand`: discriminated by `type`. */
export type TeamCommand = TeamFeatureCommand | TeamBreakCommand | TeamCallCommand | TeamPolicyCommand;

export interface TeamCommandRequest {
  command: TeamCommand;
}

export type TeamCommandResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Audio.
// ---------------------------------------------------------------------------

/** The task's real-time audio as the provider holds it: `started`, `ended`, or omitted while there is none. */
export type TaskAudioState = "started" | "ended";

export interface CallAudio {
  remoteAudio: MediaStream;
  setMuted(muted: boolean): void;
  close(): void;
}

export interface OpenAudioRequest {
  assignmentId: AssignmentId;
  /** The agent's microphone as Omni captured it; absent while input is `unavailable`. */
  localAudio?: MediaStream;
}

export type OpenAudioResult =
  | { status: "opened"; audio: CallAudio }
  | { status: "unavailable"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Provider state and events.
// ---------------------------------------------------------------------------

/** What the team may leave to the person: `hold`, or a skill by its provider id. */
export type PreferenceId = "hold" | `skill:${string}`;

/** Who stated a value: a level, or `provider` when the provider's default applies. */
export type SetBy = Level | "provider";

/** What every resolved value carries: who set it, and who locked it if anyone did. */
export interface Resolved {
  setBy: SetBy;
  lockedBy?: Level;
  /** Given with `lockedBy`, where whoever locked it said why. */
  reason?: string;
}

/** One choice the team may leave to the person, kept by the provider across sessions. */
export interface AgentPreference extends Resolved {
  id: PreferenceId;
  label: string;
  enabled: boolean;
}

/** The person's act: set their own value, or give it up and inherit again. */
export type SetPreferenceRequest =
  | { id: PreferenceId; enabled: boolean }
  | { id: PreferenceId; inherit: true };

/**
 * The host's report of a leg it performed itself, such as a mute. Keyed by `step` and `at`; the
 * final report carries `ended`.
 */
export type HistoryReport = { assignmentId: AssignmentId; at: IsoTimestamp } & (
  /** Whose the silence was: the host's Mute or the station. */
  | { step: "muted"; mutedBy: MutedBy }
  | { step: Exclude<HistoryStep, "muted">; mutedBy?: never }
) & (
  | { ended: true; seconds: DurationSeconds }
  | { ended?: never; seconds?: DurationSeconds }
);

/** `at` is the provider's own instant for the leg; the host uses it as the leg's identity from then on. */
export type HistoryReportResult =
  | { status: "recorded"; at: IsoTimestamp }
  | { status: "failed"; failure: ProtocolFailure };

export type PreferenceResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

/** The provider's complete state at one moment. It replaces what Omni holds; never a patch. */
export interface Snapshot<C extends Channel = Channel> {
  transport: TransportStatus;
  sessionId: string;
  /** The language the provider writes this agent's text in: the first of `languages` it has, or its own default. */
  textLanguage: LanguageTag;
  /** The provider's instant for this read. Required when the manifest declares `timeCheck`. */
  providerTime?: IsoTimestamp;
  break: BreakState;
  /** Every task currently owned by this agent for this provider. */
  tasks: Task<C>[];
  contacts?: ContactEntry[];
  calendar?: ScheduledActivity[];
  /** Required when the manifest declares `idleCapabilities.colleagueChat`; replaced in parts by its events. */
  colleagueChat?: ColleagueChat;
  /** The agent's own day so far; replaced whole by `shift-updated`. */
  shift?: Shift;
  /** The agent's skills and the work waiting on them; replaced whole by `skills-updated`. */
  skills?: Skills;
  /** For a lead: the overall demand; replaced whole by `demand-updated`. */
  demand?: Demand;
  /** The phone as the platform sees it, from a provider that declares `phoneStatus`; replaced whole by `phone-updated`. */
  phone?: PhoneState;
  /** The agent's standing ask for the next call, while it stands; replaced whole by `next-call`. */
  nextCall?: NextCallRequest;
  /** The call waiting in the agent's own queue, while one is; replaced whole by `lined-up`. */
  linedUp?: LinedUpCall;
  team?: TeamMembers;
  /** The customer's own labels; replaced whole by `labels-updated`. */
  labels?: Labels;
}

/**
 * How many tasks this provider may assign the agent at once. `0` means the agent's capacity is
 * elsewhere for now; it is not a break.
 */
export interface AgentCapacity {
  /** A whole number, zero or more; zero is host-stopped. */
  count: number;
}

export interface SummaryMetric {
  id: string;
  label: LocalizedText;
  value: string;
}

/** The provider's queue at a glance; the agent's own day is `Shift`, never this. */
export interface QueueSummary {
  title: LocalizedText;
  subtitle?: LocalizedText;
  waitingCount: number;
  updatedAt: IsoTimestamp;
  metrics?: SummaryMetric[];
}

export type ProviderEvent<C extends Channel = Channel> =
  | { type: "snapshot"; reason: "reconnected" | "provider-requested"; snapshot: Snapshot<C> }
  | { type: "transport-status"; status: "connecting" | "active"; message?: string }
  | { type: "transport-status"; status: "error"; recovery: TransportRecovery; message: string }
  | { type: "break-state"; break: BreakState }
  | {
      type: "task-offered";
      task: Task<C>;
    }
  | { type: "task-updated"; task: Task<C> }
  | { type: "task-audio-started"; assignmentId: AssignmentId }
  | { type: "task-audio-ended"; assignmentId: AssignmentId }
  | { type: "task-ended"; assignmentId: AssignmentId; outcome: TaskOutcome }
  /**
   * How a dial the host placed ended, sent once. `assignmentId` is the task the dial was placed on,
   * which may already have ended.
   */
  | { type: "dial-outcome"; dialId: DialId; outcome: DialOutcome; assignmentId?: AssignmentId; contactId?: string; reason?: string }
  | { type: "announcement"; text: string; html?: string; announcedAt: IsoTimestamp; expiresAt?: IsoTimestamp }
  | { type: "queue-summary"; summary: QueueSummary }
  | { type: "diagnostic"; expected: string; observed: string; assignmentId?: AssignmentId }
  /** The whole team, once: after `lead-features` comes on, and on every snapshot while it is. */
  | { type: "team-updated"; team: TeamMembers }
  /** One member, whole, as they now stand: replaces the member of that id, or adds them. */
  | { type: "team-member-updated"; member: TeamMember }
  | { type: "team-member-removed"; memberId: UserId }
  | { type: "team-policies-updated"; policies: TeamPolicies }
  | { type: "contacts-updated"; contacts: ContactEntry[] }
  | { type: "calendar-updated"; calendar: ScheduledActivity[] }
  /** One message on a chat task, whole: it replaces the message of that id, or adds it. */
  | { type: "task-message"; assignmentId: AssignmentId; message: TaskMessage<C> }
  /** Who the agent may message, whole. */
  | { type: "colleagues-updated"; colleagues: UserId[] }
  /** One conversation, whole: replaces the one of that id, or adds it. `message`, whole, is the message that changed it: it replaces the message of that id, or adds it. */
  | { type: "conversation-updated"; conversation: Conversation; message?: ColleagueMessage }
  | { type: "conversation-removed"; conversationId: ConversationId }
  /** The agent's own day, whole, whenever a total moves: a task ended, a break ended. */
  | { type: "shift-updated"; shift: Shift }
  /** The agent's skills and the work waiting on them, whole, whenever a figure moves. */
  | { type: "skills-updated"; skills: Skills }
  /** For a lead: the overall demand, whole, as each change happens. */
  | { type: "demand-updated"; demand: Demand }
  /** The phone as the platform now sees it, whole. */
  | { type: "phone-updated"; phone: PhoneState }
  /** The platform moved the session to another of the manifest's phones: this connection is finished, and the host connects again on `phone`. */
  | { type: "phone-changed"; phone: Phone }
  /** The agent's ask for the next call; absent once met, withdrawn or outlived. */
  | { type: "next-call"; nextCall?: NextCallRequest }
  /** The agent's own queue as it now stands: the call lined up for them, or nothing. */
  | { type: "lined-up"; linedUp?: LinedUpCall }
  /** The customer's labels, whole. */
  | { type: "labels-updated"; labels: Labels };

export interface ProviderEventEnvelope<C extends Channel = Channel> {
  id: string;
  /** The session this belongs to. */
  sessionId: string;
  occurredAt: IsoTimestamp;
  event: ProviderEvent<C>;
}

export const OMNI_FAILURE_CODES = [
  "omni.not-authenticated",
  "omni.capability-not-enabled",
  "omni.assignment-not-found",
  "omni.destination-not-permitted",
  "omni.phone-not-permitted",
  "omni.rate-limited",
  "omni.unavailable",
  "omni.break-already-committed",
  /** A recording command the provider could not settle either way: no start, stop, pause or resume it can vouch for. */
  "omni.recording-unsettled",
  /** Refused because the caller is on hold: the host's Mute, or end-call, waits for resume. */
  "omni.on-hold",
  /** The agent is banned here. */
  "omni.banned",
  /** The agent's tools are not ready for this provider's work. */
  "omni.tools-not-ready",
  /** The prompt answered is no longer standing. */
  "omni.prompt-gone",
  /** The agent pressed Complete on a task another system is closing (`Task.externalClosure`). */
  "omni.closing-externally",
  /** The calendar activity named is not one the provider holds: already called, cancelled or gone. */
  "omni.activity-not-found",
] as const;

export type OmniFailureCode = (typeof OMNI_FAILURE_CODES)[number];

// ---------------------------------------------------------------------------
// The live connection.
// ---------------------------------------------------------------------------

/** What the host refused from the adapter: a snapshot or an event, with every rule it broke. */
export interface Refusal {
  artefact: "snapshot" | "event";
  /** The envelope refused, where the artefact is an event. */
  envelopeId?: string;
  violations: ProtocolViolation[];
}

export interface ProviderTimeCheckRequest {
  /** Fresh opaque correlation ID for one outstanding check, never reused on retry. */
  requestId: string;
}

export interface ProviderTimeCheckResult {
  requestId: string;
  sessionId: string;
  /** Provider clock domain/incarnation; changes on clock discontinuity or authority replacement. */
  clockId: string;
  /** Provider-domain ISO instant sampled after this request arrived, before its response leaves. */
  providerTime: IsoTimestamp;
}

export interface Connection<C extends Channel = Channel> {
  /** Required when `Manifest.timeCheck` is true. A live clock sample, never cached. */
  checkTime?(request: ProviderTimeCheckRequest): Promise<ProviderTimeCheckResult>;
  snapshot(): Snapshot<C> | Promise<Snapshot<C>>;
  /** Delivery order must match the order the provider observes changes. Never replay. */
  subscribe(listener: (envelope: ProviderEventEnvelope<C>) => void): Unsubscribe;
  /** Told what the host refused, with every rule broken. */
  refused(report: Refusal): void;
  /** Nothing may be assigned until a capacity is stated, so every connection receives it. */
  setCapacity(capacity: AgentCapacity): Promise<CapacityResult>;
  execute(request: TaskCommandRequest<C>): Promise<TaskCommandResult>;
  disconnect(): Promise<void>;

  /** Required of any adapter that publishes a `UserId`. */
  getUserDetails?(ids: UserId[]): Promise<User[]>;
  /** Required when the manifest declares `idleCapabilities.dial`. */
  dial?(request: DialRequest): Promise<DialResult>;
  /** Required when the manifest declares `idleCapabilities.scheduleCall`. */
  scheduleCall?(request: ScheduleCallRequest): Promise<ScheduleCallResult>;
  /** Required when the manifest declares `idleCapabilities.cancelScheduledCall`. */
  cancelScheduledCall?(request: CancelScheduledCallRequest): Promise<ScheduledCallChangeResult>;
  /** Required when the manifest declares `idleCapabilities.rescheduleCall`. */
  rescheduleCall?(request: RescheduleCallRequest): Promise<ScheduledCallChangeResult>;
  /** Required when the manifest declares `idleCapabilities.callHistory`. */
  getCallHistory?(request: CallHistoryRequest): Promise<CallHistoryResult>;
  /** Required of every chat and email provider. */
  getTaskMessages?(request: TaskMessagesRequest): Promise<MessagesPage<TaskMessage<C>>>;
  /** Required where a task declares `attachments`; `uploadAttachment` where it declares `attachments.send`. */
  getAttachment?(request: AttachmentRequest): Promise<AttachmentResult>;
  uploadAttachment?(request: UploadRequest): Promise<UploadResult>;
  /** Required together when the manifest declares `idleCapabilities.colleagueChat`; `getColleagueMessages` only with `history`. */
  findColleagues?(request: ColleagueSearchRequest): Promise<ColleagueSearchResult>;
  sendColleagueMessage?(request: ColleagueSendRequest): Promise<ColleagueSendResult>;
  getColleagueMessages?(request: ColleagueMessagesRequest): Promise<MessagesPage<ColleagueMessage>>;
  markColleagueRead?(request: ColleagueReadRequest): Promise<ColleagueReadResult>;
  setColleagueTyping?(request: ColleagueTypingRequest): Promise<ColleagueTypingResult>;

  /** The break methods are required together when `capabilities.breaks` is declared. */
  requestBreak?(request: BreakRequest): Promise<BreakRequestResult>;
  commitBreak?(): Promise<BreakCommitResult>;
  cancelBreak?(): Promise<BreakCancelResult>;
  endBreak?(): Promise<BreakEndResult>;
  /** The agent's answer to a lead's prompt: accepted, it is their break, already approved. */
  answerPrompt?(answer: PromptAnswer): Promise<PromptAnswerResult>;

  /** Required together with `capabilities.nextCall`. */
  requestNextCall?(): Promise<NextCallResult>;
  cancelNextCall?(): Promise<NextCallCancelResult>;
  releaseLinedUp?(): Promise<LinedUpReleaseResult>;

  /** Required when the user's capabilities include `lead`. */
  executeTeam?(request: TeamCommandRequest): Promise<TeamCommandResult>;
  /** Required of a voice adapter whose manifest lists `softphone`: on one, the call's audio lands in Omni. */
  openAudio?(request: OpenAudioRequest): Promise<OpenAudioResult>;
  /** Required when the user's capabilities include `preferences`. */
  setPreference?(request: SetPreferenceRequest): Promise<PreferenceResult>;
  /** Records an interaction leg the host performed. Required of a softphone session's connection. */
  recordStep?(report: HistoryReport): Promise<HistoryReportResult>;
}

export interface Adapter<C extends Channel = Channel> {
  manifest: Manifest<C>;
  createAuthenticationSession(context: AuthenticationContext): Promise<AuthenticationSession> | AuthenticationSession;
  connect(context: ConnectContext): Promise<Connection<C>>;
}

/**
 * Preserves the adapter's inferred concrete type while checking it implements `Adapter`.
 * No connection, no runtime side effects.
 */
export function defineAdapter<C extends Channel, A extends Adapter<C>>(adapter: A): A {
  return adapter;
}

// ---------------------------------------------------------------------------
// Presentation defaults.
// ---------------------------------------------------------------------------

export const DEFAULT_TASK_PHASE_LABELS = {
  voice: {
    pending: "Offered", confirmed: "Accepted", preview: "Preview",
    "in-progress": "On Call", paused: "On Hold", completing: "Wrap-up",
  },
  chat: {
    pending: "Incoming Chat", confirmed: "Accepted",
    "in-progress": "In Chat", paused: "On Hold", completing: "Wrap-up",
  },
  email: {
    pending: "Assigned", confirmed: "Accepted",
    "in-progress": "Working", paused: "Set Aside", completing: "Wrap-up",
  },
} as const satisfies {
  // Preview is voice only.
  voice: Readonly<Record<TaskPhase, string>>;
  chat: Readonly<Record<Exclude<TaskPhase, "preview">, string>>;
  email: Readonly<Record<Exclude<TaskPhase, "preview">, string>>;
};

export const DEFAULT_TASK_TYPE_PRESENTATION = {
  voice: { singular: "Call", plural: "Calls", referenceLabel: "Call ID" },
  chat: { singular: "Chat", plural: "Chats", referenceLabel: "Chat ID" },
  email: { singular: "Email", plural: "Emails", referenceLabel: "Email ID" },
} as const satisfies Readonly<Record<Channel, { singular: string; plural: string; referenceLabel: string }>>;

export const DEFAULT_HISTORY_STEP_LABELS = {
  arrived: "Incoming call", "self-service": "Self-service", queued: "Queued", offered: "Offered", answered: "Answered", held: "On hold",
  muted: "Muted", transferred: "Transferred", added: "Added", unanswered: "No answer",
  "connected-back": "Called back", "callback-requested": "Callback requested",
} as const satisfies Readonly<Record<HistoryStep, string>>;

/**
 * The provider's text for the first of `languages` it has, by BCP 47 lookup (`hi-IN` finds `hi`).
 * Undefined when it has none.
 */
export function localizedText(text: LocalizedText | undefined, languages: readonly LanguageTag[]): string | undefined {
  if (text === undefined) return undefined;
  const byTag = new Map(Object.entries(text).map(([tag, value]) => [tag.toLowerCase(), value]));
  for (const language of languages) {
    // RFC 4647 Lookup: drop subtags from the end, and a single-letter extension marker with the one before it.
    for (let tag = language.toLowerCase(); tag !== ""; tag = shorterTag(tag)) {
      const found = byTag.get(tag);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function shorterTag(tag: string): string {
  if (!tag.includes("-")) return "";
  const shorter = tag.slice(0, tag.lastIndexOf("-"));
  return /-[a-z0-9]$/.test(shorter) ? shorter.slice(0, -2) : shorter;
}

// ---------------------------------------------------------------------------
// Utilities.
// ---------------------------------------------------------------------------

/** A collision-safe global assignment key. Each part is encoded so no provider id can forge another's key. */
export const assignmentKey = (providerId: string, assignmentId: AssignmentId): string =>
  `${encodeURIComponent(providerId)}:${encodeURIComponent(assignmentId)}`;

/** A collision-safe global user key, built like `assignmentKey`. */
export const userKey = (providerId: string, userId: UserId): string =>
  `${encodeURIComponent(providerId)}:${encodeURIComponent(userId)}`;

/** Every history step somebody from the provider takes part in. */
export const HISTORY_STEPS_WITH_A_PERSON = [
  "offered", "answered", "held", "muted", "transferred", "added", "unanswered", "connected-back",
] as const satisfies readonly HistoryStep[];

/** The steps a dial writes, and so the only ones that carry a `dialId` and a `contactId`. */
export const HISTORY_STEPS_THAT_DIAL = ["transferred", "added", "unanswered", "connected-back"] as const satisfies readonly HistoryStep[];

/** The steps that end in a dial outcome, and so the only ones that carry `outcome`. */
export const HISTORY_STEPS_WITH_OUTCOME = ["added", "unanswered", "connected-back"] as const satisfies readonly HistoryStep[];

export const historyStepDials = (step: HistoryStep): boolean =>
  (HISTORY_STEPS_THAT_DIAL as readonly HistoryStep[]).includes(step);

// A step added to `HistoryStep` must be placed here.
true satisfies [Exclude<HistoryStep, "arrived" | "self-service" | "queued" | "callback-requested">] extends [(typeof HISTORY_STEPS_WITH_A_PERSON)[number]] ? true : false;

/** Consecutive entries of one step, shown as one span from the first entry's `at`. A span states no total. */
export interface HistorySpan {
  step: HistoryStep;
  at: IsoTimestamp;
  entries: TaskHistoryStep[];
}

/** Groups a record's consecutive same-step entries into spans, oldest first. */
export function historySpans(steps: readonly TaskHistoryStep[]): HistorySpan[] {
  const spans: HistorySpan[] = [];
  for (const entry of steps) {
    const last = spans[spans.length - 1];
    if (last !== undefined && last.step === entry.step) last.entries.push(entry);
    else spans.push({ step: entry.step, at: entry.at, entries: [entry] });
  }
  return spans;
}

/** Whether an absent `by` means "could not attribute" rather than "nobody was involved". */
export function historyStepExpectsAPerson(step: HistoryStep): boolean {
  return (HISTORY_STEPS_WITH_A_PERSON as readonly HistoryStep[]).includes(step);
}

export interface BrowserProfileKeyInput {
  /** `Manifest.id`, never `displayName`: only the id is unique across an installation and stable. */
  providerId: string;
  /** The task's assignment. */
  assignmentId: AssignmentId;
  /** `Task.taskType`. */
  taskType: string;
  browser: TaskBrowser;
}

/** Whether two sessions declare the same capabilities, field by field, ignoring key order. */
export function sameCapabilities(a: UserCapabilities, b: UserCapabilities): boolean {
  // `satisfies` makes a new capability field a compile error until it is compared here.
  void ({ breaks: true, preferences: true, lead: true, nextCall: true } satisfies Record<keyof UserCapabilities, true>);
  const preferences = (list: AgentPreference[] | undefined): string | undefined =>
    list === undefined ? undefined : list.map(p => [p.id, p.label, p.enabled, p.setBy, p.lockedBy ?? "", p.reason ?? ""].join("\u0000")).sort().join("\u0001");
  const lead = (granted: LeadCapabilities | undefined): string | undefined =>
    granted === undefined ? undefined : Object.keys(granted).filter(key => granted[key as keyof LeadCapabilities] === true).sort().join(",");
  return a.breaks === b.breaks &&
    lead(a.lead) === lead(b.lead) &&
    a.nextCall === b.nextCall &&
    preferences(a.preferences) === preferences(b.preferences);
}

/**
 * The storage-profile key a reusing browser shares, or `undefined` where it shares nothing. Fails
 * closed on a missing or unknown scheme.
 */
export function browserProfileKey(input: BrowserProfileKeyInput): string | undefined {
  const { providerId, assignmentId, taskType, browser } = input;
  if (browser.sharedProfile !== true) return undefined;
  // Encode `.` too, since it is the separator.
  const part = (value: string) => encodeURIComponent(value).replaceAll(".", "%2E");
  switch (browser.isolationScheme) {
    case BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__ASSIGNMENT_ID__TAB_NAME:
      return `${part(providerId)}.${part(assignmentId)}.${part(browser.name)}`;
    case BROWSER_ISOLATION_SCHEMES.TAB_NAME:
      return part(browser.name);
    case BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME:
      return `${part(providerId)}.${part(taskType)}.${part(browser.name)}`;
    case BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TAB_NAME:
      return `${part(providerId)}.${part(browser.name)}`;
    case BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TASK_TYPE_NAME:
      return `${part(providerId)}.${part(taskType)}`;
    case BROWSER_ISOLATION_SCHEMES.TASK_TYPE_NAME__TAB_NAME:
      return `${part(taskType)}.${part(browser.name)}`;
    default:
      return undefined;
  }
}

/** The comparison key for a contact number; never for display. Merges reliably only for E.164 input. */
export function normalizeContactNumber(number: string): string {
  const compact = number
    .normalize("NFKC")
    .trim()
    .replace(/[\s\p{Pd}().\/\\[\]]/gu, "")
    .replace(/^00/, "+");
  const digits = compact.replace(/\D/g, "");
  return compact.startsWith("+") ? `+${digits}` : digits;
}

/** A number as a masked screen shows it: every digit but the last `visibleDigits` as a dot, the rest of its writing kept. */
export function maskContactNumber(number: string, visibleDigits: number): string {
  const total = [...number.matchAll(/\p{Nd}/gu)].length;
  let seen = 0;
  return number.replace(/\p{Nd}/gu, digit => (seen++ < total - visibleDigits ? "•" : digit));
}

/** The comparison key for a contact email. Never for display. */
export function normalizeContactEmail(email: string): string {
  return email.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}
