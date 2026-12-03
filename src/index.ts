// The Omni protocol.
//
// Where this file and guide.md disagree, the guide is right and this is a defect.

/** The protocol version implemented by this package. */
export const OMNI_PROTOCOL_VERSION = 1 as const;

/** Every version this package can interoperate with. */
export const OMNI_SUPPORTED_PROTOCOL_VERSIONS: readonly number[] = [OMNI_PROTOCOL_VERSION];

/**
 * Highest version supported by both the adapter and the host, or `undefined` when they cannot
 * interoperate. Omni must refuse to connect on `undefined` rather than attempting partial
 * compatibility.
 */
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
//
// Two values sharing a primitive wire representation but differing in meaning or validation get
// a name here, and every contract field uses the name rather than repeating the primitive.
// ---------------------------------------------------------------------------

/**
 * An RFC-3339 timestamp with `Z` or an explicit numeric offset.
 *
 * Timezone-less values are invalid: the same string read on two hosts would be two different
 * instants. A JavaScript `Date` never crosses this boundary.
 */
export type IsoTimestamp = string;

/**
 * A non-empty, opaque, stable identifier for a person, issued by the provider.
 *
 * It names agents and managers alike; the role comes from where the value appears, not from its
 * type. Compare it exactly and only within one provider -- there is no Omni-wide user identity,
 * so two providers will eventually issue the same string for different people. Scope it with the
 * provider id through `userKey()` before storing or comparing.
 */
export type UserId = string;

/**
 * The provider's name for one assignment: the call routed to this agent, from the offer until the
 * task ends. Non-empty, opaque, unique within the provider and never reused while the provider is
 * still speaking about it -- a lead names a member's assignment from another session, so the scope is
 * the provider, not the session. What the platform calls its own record, and whether it reuses that
 * name, is the adapter's business: a platform that reoffers a closed call under the same handle
 * seconds later is why the adapter, not the agent computer, is held to this. Scope it with `assignmentKey()`.
 */
export type AssignmentId = string;

/**
 * The host's identity for one dial, minted before the command leaves and unique across the
 * installation. A dial is the one command whose outcome arrives later and apart, so the provider
 * names this on the outcome and the host has already placed it. Never shown to the agent.
 */
export type DialId = string;

/** A non-negative whole number of seconds. */
export type DurationSeconds = number;

// ---------------------------------------------------------------------------
// Channel and identity.
// ---------------------------------------------------------------------------

/** New channels require a later protocol version. */
export type Channel = "voice" | "chat" | "email";

/**
 * An IANA time zone name, such as `Asia/Kolkata` -- never an offset, which cannot survive a
 * daylight-saving boundary, and a day boundary is exactly where that bites.
 */
export type TimeZone = string;

export interface User {
  id: UserId;
  displayName: string;
  /**
   * On the signed-in identity, the zone this session sees every day in: the one the host stated at
   * authentication, required there (`SignedInUser`). On anyone else -- a colleague from
   * `getUserDetails()` -- the zone they last signed in from, for information only, and absent
   * where the provider does not know it. No figure is cut by a colleague's zone.
   */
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
  /** Which navigations the access policy is checked against: every redirect and navigation, or the starting URL alone. Stated, never defaulted. */
  accessAppliesTo: "initial-url" | "all-navigation";
}

export type DialDestinations = "contacts-only" | "any-number";

export interface DialCapability {
  destinations: DialDestinations;
}

/**
 * How a dial ended, as the switch distinguishes it. `answered` is the one success; the rest are
 * the ways a destination was not reached -- `cancelled` because the dialler called it off before
 * anyone answered, not because the destination failed to, and `unexplained` because the switch
 * dropped the call and gave no cause, a statement about the switch rather than a shrug from the
 * adapter. A manifest declares which of these its platform can tell apart (`dialOutcomes`), and a
 * `dial-outcome` carries only a declared one.
 */
export type DialOutcome = "answered" | "busy" | "no-answer" | "unreachable" | "rejected" | "cancelled" | "unexplained";

export const DIAL_OUTCOMES = ["answered", "busy", "no-answer", "unreachable", "rejected", "cancelled", "unexplained"] as const satisfies readonly DialOutcome[];

/**
 * How the agent hears the call: on a `softphone`, where the host owns the audio and opens it
 * through `openAudio`, or on a `hardphone`, a handset the platform rings, where the host opens
 * nothing and only shows the call. A voice manifest lists the phones its platform supports, and
 * the host picks one for the session at authentication.
 */
export type Phone = "softphone" | "hardphone";

export const PHONES = ["softphone", "hardphone"] as const satisfies readonly Phone[];

/**
 * The device itself, as the platform sees it. `ready` is registered and usable, idle or busy; the
 * other three are the states in which no call can land: the platform has lost the phone's
 * registration, the agent pressed do-not-disturb on it, or left the handset off the hook with no
 * call on it.
 */
export type PhoneStatus = "ready" | "unregistered" | "do-not-disturb" | "off-hook";

export const PHONE_STATUSES = ["ready", "unregistered", "do-not-disturb", "off-hook"] as const satisfies readonly PhoneStatus[];

export type PhoneChannelState = "ringing" | "active" | "held";

export const PHONE_CHANNEL_STATES = ["ringing", "active", "held"] as const satisfies readonly PhoneChannelState[];

/**
 * One call on the phone, as the phone sees it: ringing, the one active, or held. A bridge is one
 * channel, so a call with people added is one entry and they are on the task's `onCall`. Where the call
 * is a task's, `assignmentId` names it and the two views agree; absent, the call is the phone's
 * alone -- an internal call on the extension, a lead's listening leg.
 */
export interface PhoneChannel {
  state: PhoneChannelState;
  since: IsoTimestamp;
  assignmentId?: AssignmentId;
}

/**
 * The phone's own view, published by a provider that declares `phoneStatus`: the device the session
 * is on, whether it can take a call, its own mute where the platform observes it, and its channels
 * -- one active at most, any number held. The task side says which of those calls are the agent's
 * work and where each stands; the phone side exists whether or not a task is behind a call. `muted`
 * is the phone's own button as the platform sees it, silencing whatever is active: a hardphone's,
 * never a softphone's, whose microphone is the host's and whose mute is the host's report.
 */
export interface PhoneState {
  /** The agent's phone for this provider, as the host chose it for the session at connect: which of the manifest's phones the agent hears this provider's calls on. */
  phone: Phone;
  status: PhoneStatus;
  /** The phone's own mute, on a hardphone the platform observes; absent where it does not, or on a softphone. */
  muted?: true;
  /** When the status began, counted from the provider's clock. Omitted rather than invented. */
  since?: IsoTimestamp;
  /**
   * The calls on the phone; `[]` when idle. None under `unregistered` or `off-hook`. Omitted only
   * where the provider cannot see the calls on the device: present, it is every one of them.
   */
  channels?: PhoneChannel[];
}

/** Every idle capability a provider may declare. Only voice may `dial`; the channel arm says so. */
export const IDLE_CAPABILITIES = ["dial", "personalBrowser", "calendar", "contacts", "callHistory"] as const;

export type IdleCapability = (typeof IDLE_CAPABILITIES)[number];

/** What Omni calls each idle capability. */
export const IDLE_CAPABILITY_UI = {
  dial: "Dialpad",
  personalBrowser: "Browser",
  calendar: "Calendar",
  contacts: "Contacts",
  callHistory: "Call history",
} as const satisfies Readonly<Record<IdleCapability, string>>;

/**
 * Actions Omni may offer while the agent has no active task.
 *
 * The channel arm is what makes `dial` a compile error on chat and email rather than a runtime
 * one. Presence is the declaration: `calendar: true` says offer it, and omitting it says do not.
 */
export type IdleCapabilities<C extends Channel = Channel> = {
  personalBrowser?: PersonalBrowserCapability;
  calendar?: true;
  contacts?: true;
} & (C extends "voice" ? { dial?: DialCapability; callHistory?: true } : { dial?: never; callHistory?: never });

/** A BCP 47 language tag: `en`, `hi`, `en-IN`. */
export type LanguageTag = string;

/**
 * One display text per language the provider words it in, keyed by language tag. The agent
 * application shows the one for the agent's language, found with `localizedText()`, and its own
 * word when the provider gave none in that language.
 */
export type LocalizedText = Readonly<Record<LanguageTag, string>>;

export type TaskPhaseLabels = Readonly<Partial<Record<TaskPhase, LocalizedText>>>;

export type HistoryStepLabels = Readonly<Partial<Record<HistoryStep, LocalizedText>>>;

export interface TaskTypePresentation {
  singular: LocalizedText;
  plural: LocalizedText;
  referenceLabel?: LocalizedText;
}

/**
 * What the signed-in customer calls things, as its own admin set them in the provider: one
 * customer's agents read "New call" where another's read "Entered". Each part is partial and
 * renames only; the values underneath stay the protocol's, so counts by phase or step add up.
 */
export interface Labels {
  phases?: TaskPhaseLabels;
  historySteps?: HistoryStepLabels;
  /** Keyed by `taskType`. An entry replaces the channel default outright rather than merging. */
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
   * Implements `checkTime`, and states `providerTime` on every snapshot. Required of a provider
   * that publishes an instant the agent computer renders as a running duration -- a member's `since`, a
   * lead's `listening.since`, an `onCall.since`, a shift's `signedInAt`, the `answered` step of a
   * call under way, or a hold or mute still running -- so every screen counts
   * from the provider's clock and two screens differ by their delay alone.
   */
  timeCheck?: true;
  /** Provider uses its own timestamps for final records; host timestamps are advisory. Omission makes no trust promise. */
  timestampAuthority?: "provider";
  /** The organisation's whole ladder, stated outright, `person` included, each level labelled in the languages its agents read. */
  orgLevels: LevelDeclaration[];
  /**
   * The outcomes this platform distinguishes when a dial ends, `answered` and at least one way of
   * not reaching the destination. Required of a provider that dials at all -- an idle dialpad, or
   * a task that may add to the call or call back -- and forbidden off voice, where nothing dials.
   */
  dialOutcomes?: C extends "voice" ? DialOutcome[] : never;
  /**
   * The phones this platform can put an agent on. Required of every voice manifest, and forbidden
   * off voice, where there is no call to hear. The host picks one of these per session.
   */
  phones?: C extends "voice" ? Phone[] : never;
  /**
   * The platform sees the phone itself -- its registration, its do-not-disturb, its hook -- and
   * publishes it as `Snapshot.phone` and `phone-updated`. Voice only, declared by presence.
   */
  phoneStatus?: C extends "voice" ? true : never;
  /**
   * The provider takes running reports of a host-performed step -- `recordStep` with `seconds`
   * so far and no `ended`. Absent, the host sends exactly two reports per leg, when it began and
   * when it ended, and a running report is refused: what a provider never asked for never crosses.
   */
  runningStepReports?: true;
  /**
   * How long after `applied` the wire shows what the provider did, in milliseconds: the
   * `task-ended` after a `complete` or a lead's `take-over-call`, the `calendar-updated` after a
   * `schedule`. Past it the host resyncs and shows the thing as unsettled. Stated per provider,
   * since platforms settle at different speeds.
   */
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
 * A small store for one session's operational state -- what an adapter holds about open work that
 * its platform cannot hold for it, such as the interaction legs a host reported. Kept by the host for
 * the life of the session, across a reload of the host, and cleared at sign-out. Never for anything
 * sensitive: that is `SecretStore`, whose contract is that a host may clear it aggressively, and
 * clears it once the session has ended.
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
  /**
   * The zone this session sees every day in, as the host's clock has it, stated before any
   * identity exists so the first `authenticated` state already carries it. The same value arrives
   * later as `ConnectContext.timeZone`.
   */
  timeZone: TimeZone;
  /**
   * The languages the agent reads, as BCP 47 tags, most preferred first, from the host's own
   * setting. Never empty: the host states at least one. The provider words what the agent reads
   * -- failure and transport messages -- by it, looked up as `localizedText()` does. The same
   * value arrives later as `ConnectContext.languages`.
   */
  languages: readonly LanguageTag[];
  /**
   * How this session hears its calls, chosen by the host from the manifest's `phones`. Required for
   * a voice provider and absent for any other. The same value arrives later as `ConnectContext.phone`.
   */
  phone?: Phone;
  /**
   * Where the provider's sign-in page sends the agent back, fixed for this host and adapter so the
   * provider registers it once and its issuer compares it exactly (RFC 9700). Required when the
   * host offers `browser-sso`. One of RFC 8252's three forms: `https`, a reverse-domain private-use
   * scheme such as `com.example.omni:/auth/acme-voice`, or loopback `http://127.0.0.1:<port>/...`,
   * where only the port varies. Never minted per flow: the flow travels in OAuth `state`.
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

/**
 * What this user may do for the session, beyond any one task. It travels with the identity
 * because it is part of who the agent is on this provider: the provider knows the roles and says
 * so at sign-in. Current as of the latest `authenticated` state, never fixed for the session.
 */
export interface UserCapabilities {
  /** This session may request a break. Requires the four break methods. */
  breaks?: true;
  /**
   * The platform lines calls up for this agent: the agent may press Next call while on one to
   * have the next queued call put in their own queue, to start when their wrap ends unless
   * somebody else takes it first. Requires `requestNextCall`, `cancelNextCall` and `releaseLinedUp`.
   */
  nextCall?: true;
  /** The choices the team left to this person, with where each stands. Omitted when there are none. Requires `setPreference`. */
  preferences?: AgentPreference[];
  /**
   * This session leads a team, with the lead capabilities it holds for the whole session. Its
   * presence turns on the team feature in the agent application: the lead sees their members with
   * their tasks and stats, and acts on them through `executeTeam` with the commands its lead
   * capabilities allow, and no others. The provider assumes nothing of the switch: the
   * application sends `lead-features` on every connect, and only while it is on does the team
   * reach the lead -- `team-updated` whole after the switch and on any snapshot, then one member at
   * a time as members change; to nobody else, ever.
   */
  lead?: LeadCapabilities;
}

/**
 * What a lead may do, for the whole session: one key per lead command it allows, each stated by
 * presence. Switching the team feature (`lead-features`) and leaving a call (`leave`) are every
 * lead's and are not listed. At least one is stated: a session with none leads nobody.
 */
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
 * Only `authenticated` and `refreshing` know who the agent is and what they may do, and only
 * `authenticated` has something to expire. A state carrying more than it knows is a state Omni
 * would render as fact.
 *
 * `signed-out` is the agent's own Sign out on this agent computer, and nothing else. `terminated`
 * is a session ended from outside it -- a supervisor, the agent on another screen, the platform
 * itself -- and says who: a person by id, or `provider` where no person was behind it, with the
 * reason as a failure that is never retryable. `expired` is a session whose time ran out or whose
 * refresh is failing. The stored secrets go with every ending: signed out, terminated, and expired
 * unless its failure says `retryable: true`.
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
  /**
   * The whole URL the browser came back to, query included. It names no flow: the adapter finds
   * its flow by the `state` it put in the authorization request, and refuses a state it never issued.
   */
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
   * The agent's own Sign out. Tells the provider where it can, deletes the stored secrets whatever
   * happened, and moves to `signed-out`; answers `failed` when the provider could not be told, so
   * the host can show that a session may remain there. Never called for a `terminated` session.
   */
  signOut(): Promise<AuthenticationActionResult>;
  close(): Promise<void>;
}

/**
 * Who silenced a device that is present and permitted: the host, by its own Mute, or the station --
 * a slider on the headset, the operating system -- which the host observes and, on a browser,
 * cannot touch. The same word on a `muted` interaction leg says whose the silence was.
 */
export type MutedBy = "host" | "station";
export const MUTED_BY = ["host", "station"] as const satisfies readonly MutedBy[];

/**
 * What pressing Mute does on this host. `stream`: the host stops the audio it sends, and the
 * microphone keeps capturing. `station`: the host mutes the microphone itself at the operating
 * system, which every application on the machine then shares. A browser can only do the first;
 * a native host says which it does. Stated by the host on a softphone session, never inferred
 * from what kind of application it is.
 */
export type HostMute = "stream" | "station";
export const HOST_MUTES = ["stream", "station"] as const satisfies readonly HostMute[];

export type HostAudioInput =
  /** Omni has the microphone. `flowing` is false while no audio moves through it, and then `mutedBy` says who stopped it. */
  | ({ status: "available"; localAudio: MediaStream } & ({ flowing: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  /** Omni does not, and `reason` says which fix the agent needs; `failure` is the words Omni showed them. */
  | { status: "unavailable"; reason: HostAudioUnavailableReason; failure: ProtocolFailure };

/**
 * Why the host has no microphone, each wanting a different fix from the agent: no device;
 * permission refused; permission never asked for (a host that asks at connect never says this);
 * a device present and permitted that another application holds; a capture that ended.
 */
export type HostAudioUnavailableReason = "no-device" | "denied" | "not-asked" | "in-use" | "lost";

/** Why the host has no speaker: no device, or one that was removed. */
export type HostOutputUnavailableReason = "no-device" | "lost";

export type HostAudioOutput =
  /** Omni has a speaker. `flowing` is stated only where the host can know it: false while the output is silenced, and then `mutedBy` says who did it. */
  | ({ status: "available" } & ({ flowing?: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  | { status: "unavailable"; reason: HostOutputUnavailableReason; failure: ProtocolFailure };

/** What Omni's own chrome shows of a task browser's URL: nothing, the domain, or all of it. */
export type UrlVisibility = "full" | "domain" | "hidden";

/** Independent recorder owners. A command never targets both. */
export type RecordingSource = "provider" | "host";
export type RecordingAction = "start" | "pause" | "resume" | "stop" | "cancel";
export const RECORDING_ACTIONS = ["start", "pause", "resume", "stop", "cancel"] as const satisfies readonly RecordingAction[];
export interface RecordingActions {
  start?: true;
  pause?: true;
  resume?: true;
  stop?: true;
  /** Abandon this recording and discard its captured audio. */
  cancel?: true;
}
/** Per-task permission, not a provider-wide recording switch. Absence grants nothing. */
export interface TaskRecordingPolicy {
  provider?: RecordingActions;
  host?: RecordingActions & { storageId: string };
}
/** Whose side of the call a recording captures: the party's channel, or the agent's own. */
export type RecordingSide = "party" | "agent";
export const RECORDING_SIDES = ["party", "agent"] as const satisfies readonly RecordingSide[];
/**
 * Where a recording stands, as its recorder last stated it. `starting` is asked for and not yet
 * confirmed. A stop or a pause in flight stays `recording` until the recorder confirms it, since
 * telling the agent they are not recorded when they may be is the one thing this must never say.
 */
export type RecordingStatus = "starting" | "recording" | "paused" | "not-recording" | "unknown";
export const RECORDING_STATUSES = ["starting", "recording", "paused", "not-recording", "unknown"] as const satisfies readonly RecordingStatus[];
/** Why a recording is paused: someone asked, or the platform paused it while sensitive details are taken. */
export type RecordingPausedReason = "requested" | "sensitive-details";
export const RECORDING_PAUSED_REASONS = ["requested", "sensitive-details"] as const satisfies readonly RecordingPausedReason[];
/** Why a recording's state is unknown: its recorder cannot be reached, or a command could not be settled either way. */
export type RecordingUnknownReason = "recorder-unreachable" | "unsettled";
export const RECORDING_UNKNOWN_REASONS = ["recorder-unreachable", "unsettled"] as const satisfies readonly RecordingUnknownReason[];
/**
 * One recording of one side of the call, published whenever it changes and restated whole with
 * every publication of the task and on every snapshot. Nothing expires: the mark stands as last
 * stated until its recorder says otherwise. `id` is the recorder's, minted when the start is
 * accepted -- before the recorder has answered -- and kept through pause and resume; a later
 * start is a new recording with a new id.
 */
export type Recording = { id: string; follows: RecordingSide } & (
  | { status: "starting" | "recording" | "not-recording"; reason?: never }
  | { status: "paused"; reason: RecordingPausedReason }
  | { status: "unknown"; reason: RecordingUnknownReason }
);
/**
 * A start names the side to record; every other action names the recording by its id, and the
 * recorder refuses one that no longer stands where the action needs it.
 */
export type RecordingCommand = { type: "recording"; source: RecordingSource } & (
  | { action: "start"; follows: RecordingSide; recordingId?: never }
  | { action: "pause" | "resume" | "stop" | "cancel"; recordingId: string; follows?: never }
);
export interface HostRecordingReport {
  assignmentId: AssignmentId;
  recordings: Recording[];
}
/** Host declaration in ConnectContext, not the provider-owned Manifest. */
export interface HostRecording {
  /** Audible recording status announcements to the remote party, for host-owned capture only. */
  announcesToCaller?: true;
  actions: RecordingAction[];
  /** Explicitly provisioned destinations. A task chooses one; no upload/storage fallback. */
  storageIds: string[];
  execute(request: HostRecordingRequest): Promise<RecordingCommandResult>;
}
/** Recording applies or fails; it never dials. Rejection without result means unknown. */
export type RecordingCommandResult = Exclude<TaskCommandResult, { status: "dialling" }>;
export interface HostRecordingRequest {
  assignmentId: AssignmentId;
  command: RecordingCommand & { source: "host" };
}

/**
 * What only the host can see about the agent's station: the devices, the permissions, the
 * network. Omni reports it; the adapter decides what any of it means for its platform and what
 * to relay. `audio` is present on a voice connection.
 */
export interface HostReport {
  /** Full current host-owned recording view; never provider-owned state. */
  recordings?: HostRecordingReport[];
  /** Whether the host has a network interface up. Not a claim that anything is reachable: the adapter knows its own platform's reachability better than the host does. */
  online: boolean;
  /**
   * How the host's own audio stands: the microphone Omni captures for the agent, and whether it has
   * it. Omni facilitates the microphone -- captures it, prompts, retries, tells the agent -- and
   * does not decide for the adapter what a missing one means. The adapter does what its platform
   * needs: go not-ready, refuse calls, or carry on because audio lands elsewhere.
   */
  audio?: {
    input: HostAudioInput;
    output: HostAudioOutput;
  };
}

/**
 * What the host promises the provider, declared once per connection. Presence is the guarantee:
 * an absent key is a host that makes no such promise, and a provider that needs one checks before
 * it acts -- tokenising a URL it would otherwise send in the clear, or declining to offer work
 * that only a person may accept.
 */
export interface HostGuarantees {
  /** Every task browser's `urlVisibility` is honoured in this host's chrome, tab by tab. */
  browserUrlVisibility?: true;
  /** A `consent` offer is accepted only by the person's own explicit act, never on their behalf. */
  personConsent?: true;
  /**
   * The host's Mute is its own control on any call and is never offered while the task is
   * `paused`; a mute standing when a hold begins stands through it. Required of a softphone
   * session's host and refused of any other, since a hardphone's mute is the handset's.
   */
  muteUnavailableOnHold?: true;
}

export interface ProviderTimeScope {
  providerId: string;
  sessionId: string;
}

/** Best-effort host estimate, never a provider observation or accuracy guarantee. The provider may ignore it and timestamp receipt itself. */
export interface ProviderTimeEstimate extends ProviderTimeScope {
  at: IsoTimestamp;
  clockId: string;
  /** Estimated uncertainty only; not a guaranteed error bound. */
  uncertaintyMs?: number;
}

/** The host, as an adapter may ask it: a report now, and every change for the life of the connection. */
export interface Host {
  /** Optional current provider-clock estimate; undefined when no usable estimate exists. */
  estimateProviderTime?(scope: ProviderTimeScope): ProviderTimeEstimate | undefined;
  /** Voice softphone recording support; policy and destination remain per task. */
  recording?: HostRecording;
  guarantees: HostGuarantees;
  /** What pressing Mute does on this host. Stated on a softphone session, where the host holds the microphone; absent on a hardphone and off voice. */
  mute?: HostMute;
  report(): HostReport;
  subscribe(listener: (report: HostReport) => void): Unsubscribe;
}

export type ConnectContext = {
  protocolVersion: number;
  /** The session that authenticated this connection. */
  sessionId: string;
  /** Omni-side policy: whether the agent's tasks are accepted without asking them. Stated, never assumed: a host says which. */
  autoAcceptTasks: boolean;
  /**
   * The zone this session sees every day in, the same value passed as
   * `AuthenticationContext.timeZone`. The provider carries it on the identity and cuts every
   * day-scoped figure this session reads by it.
   */
  timeZone: TimeZone;
  /** The same value passed as `AuthenticationContext.languages`: what the agent reads, most preferred first. */
  languages: readonly LanguageTag[];
  /** Where the adapter keeps this session's operational state across a reload of the host. */
  store: SessionStore;
  /** The same value passed as `AuthenticationContext.phone`: how this session hears its calls. Narrowed by the arms below. */
  phone?: Phone;
  /**
   * The host's report of the agent's station, to consult before declaring the agent ready to the
   * platform and whenever it changes. Omni reports; the adapter decides. What it states about its
   * Mute is tied to the phone by the arms below.
   */
  host: Host;
  /** The agent application giving up on this sign-in: stop promptly and reject `connect()` with `signal.reason`. */
  signal?: AbortSignal;
  log?: (entry: unknown) => void;
  /**
   * The transport-status `connecting` arm, for while `connect()` is still pending and there is no
   * Connection to carry it: a seat limit, a sign-in queue. Callable only until `connect()` settles;
   * from then on the Connection's own `transport-status` speaks. Optional for hosts.
   */
  transportStatus?: (update: { status: "connecting"; message?: string }) => void;
} & (
  /**
   * On a softphone the host holds the microphone and states what its Mute does; on a hardphone,
   * or off voice, it holds none and states nothing. The arms make the omission a compile error
   * where a live seat would otherwise be the first to find it.
   */
  | { phone: "softphone"; host: { mute: HostMute } }
  | { phone?: "hardphone"; host: { mute?: never; recording?: never } }
);

export type TransportStatus = "connecting" | "active" | "error";

/**
 * What revives a connection that reported `error`: `reconnect` -- the session is good, dispose this
 * connection and call `connect()` again -- `reauthenticate` -- run the authentication flow
 * first -- or `displaced` -- another client took the session, and nothing revives this one until
 * the agent takes it back. The adapter knows which; the host acts on its word.
 */
export type TransportRecovery = "reconnect" | "reauthenticate" | "displaced";

// ---------------------------------------------------------------------------
// Idle contributions.
// ---------------------------------------------------------------------------

/** Every field is optional: a provider sends what it knows and omits what it does not. */
export interface Contact {
  name?: string;
  /** The number, or `{ lockedBy }` where the queue says the agent may not see it: the last digits or nothing are sent, never a flag to honour. */
  number?: Lockable<string>;
  /** The email, or `{ lockedBy }` where the agent may not see it; it identifies a person as a number does. */
  email?: Lockable<string>;
  attributes?: Attribute[];
}

/**
 * One entry of the provider's contacts, the agent computer's directory: a unique `id`, which is how
 * the wire names this contact on a call, in its history and on a dial's outcome, with the name and
 * the number, either of which may be absent or withheld. The agent computer shows the name it holds
 * for an id.
 */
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
  /**
   * The agent's `complete` carries a code. A person's close chooses an outcome; only the provider's
   * own close, when a `provider-automatic` wrap runs out, may carry none.
   */
  required?: boolean;
  notes?: "required" | "optional" | "none";
  codes?: OutcomeCode[];
}

/**
 * Whom the agent may add to the call, in the dialpad's own words: `contacts-only`, an entry of
 * this provider's contacts, named by its `id`; or `any-number`, a number the agent types as well.
 * `contactIds` narrows the contacts this task offers to those ids -- a billing call offering the
 * billing specialist and the translator line -- and omitted, every contact is offered. Ids only: the names are the
 * agent computer's, from the contacts.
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
    /** Where the control's work renders: inline in the workspace, or as a page of its own. Stated, never defaulted. */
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

/**
 * A capability says *offer this control*, and nothing about who carries it out.
 *
 * The channel arms are why `Task<"email">` rejects `hold` at compile time rather than at runtime.
 */
export type TaskCapabilities<C extends Channel = Channel> =
  C extends "voice"
    ? SharedTaskCapabilities & {
        decline?: Lockable<true>;
        hold?: Lockable<true>;
        /** The provider ends the caller connection and agent-added channels owned by this interaction, including inherited channels after a take-over. Interaction completion remains separate. */
        endCall?: Lockable<true>;
        terminateCall?: Lockable<true>;
        /** Connect back to the party while `completing`, whoever placed the call; the task returns to `in-progress`. */
        connectBack?: Lockable<true>;
        /** Put a time on the calendar for this party, from the call: a follow-up the agent promised. */
        schedule?: Lockable<true>;
        /** Ask a lead to join this call, with a note. The lead's decision arrives on `Task.leadAssist`. */
        leadAssist?: Lockable<true>;
        addToCall?: Lockable<AddToCallCapability>;
        recording?: Lockable<TaskRecordingPolicy>;
      }
    : C extends "chat"
      ? SharedTaskCapabilities & { decline?: Lockable<true>; hold?: Lockable<true>; schedule?: Lockable<true> }
      : SharedTaskCapabilities & { decline?: Lockable<true>; schedule?: Lockable<true> };

// ---------------------------------------------------------------------------
// Task workspace.
// ---------------------------------------------------------------------------

/**
 * How a reusing browser's session is keyed.
 *
 * Named constants rather than a bare union because the values are structured strings: easy to
 * mistype and unreadable as an argument.
 */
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

/**
 * A tab the task brought: fixed at the task's definition -- count and details -- with why it is
 * there, whether its profile is shared across tasks, and whether the agent may read its URL. The
 * union is what makes a reusing browser with no scheme fail to compile rather than inherit a
 * default -- which is how two tasks end up sharing a profile nobody intended.
 */
export type TaskBrowser = Browser & {
  purpose: string;
  /** Hide this tab's URL from the agent in Omni's chrome. Omitted, the URL shows as any browser's does; a provider says `hidden` where the URL carries what the agent may not read. */
  urlVisibility?: UrlVisibility;
} & (
  | { sharedProfile: false; isolationScheme?: never }
  | { sharedProfile: true; isolationScheme: BrowserIsolationScheme }
);

/** A tab the agent opened in the personal workspace: theirs, as many as they like, and never on the wire. */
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
   * Voice only: the customer's record is available for preparation, then dialing before answer. The agent
   * presses Call, or `previewEndsInSeconds` runs out and `atDeadline` says what the system does instead.
   */
  | "preview"
  | "in-progress"
  | "paused"
  /** The work is over and the agent is finishing up. */
  | "completing";

/** What the system does when a preview's deadline passes with no Call pressed. */
export type PreviewDeadline =
  /** Provider initiates dialing when preparation ends; never a host timer command. */
  | "provider-dials"
  /** Host initiates the ordinary call command when preparation ends. */
  | "host-dials"
  /** Preparation target has elapsed; remain in preview until the agent presses Call. */
  | "waits";

/**
 * Another system is closing the task. `system` is that system's name as agents know it, such as
 * "the CRM", shown in "Waiting for the CRM to close this call". Absent, the agent application says
 * "Waiting for another system to close this call".
 */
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
 * The call record: the steps that brought the task here, one entry per occurrence and oldest
 * first, and what they add up to before this agent -- stated by the provider from its own record,
 * never summed by an agent computer from instants. Each total is present when the provider knows it and
 * absent when it does not; a plausible nought is the fallback the no-fallbacks rule forbids. The
 * record rides on the task and is replaced with it, so a late entry corrects the sums.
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
  /**
   * On a step that dialled -- `transferred`, `added`, `unanswered`, `connected-back` -- the host's identity for
   * that dial when a host placed it, and the contact it went to, by the contacts entry's `id`. Neither
   * belongs on any other step.
   */
  dialId?: DialId;
  contactId?: string;
  /**
   * Reported, never derived. An entry may be written while its leg is still running, so there is
   * no end to subtract from -- and omitted is the honest report of that, where nought would
   * claim it took no time.
   */
  seconds?: DurationSeconds;
  /**
   * Who took part. Absent on `arrived`, `self-service` and `queued`, where nobody does; absent on `callback-requested`, where the
   * caller chose it in the queue, and present there when an agent arranged it; absent on any other
   * step means the provider could not attribute it, which is a different claim and a legitimate one.
   */
  by?: UserId;
  /** On a `muted` step, and only there: whose the silence was, as the host reported it. */
  mutedBy?: MutedBy;
}

/**
 * How the task ends, and how long after interaction the provider allows for it.
 *
 * The allowance is coupled to the mode. Under `provider-automatic` the provider acts on it, so it
 * is required. Under `agent-command` the provider will not complete the task itself, so it may
 * omit the allowance to say it imposes no deadline -- and Omni then counts nothing down. Omitted
 * and `0` are different claims: no deadline to see, and a deadline of now.
 */
export type TaskCompletion =
  | { completionMode: "agent-command"; wrapAllowance?: DurationSeconds }
  | { completionMode: "provider-automatic"; wrapAllowance: DurationSeconds };

export type OnCallRole = "party" | "agent" | "added";

/** Where a dialled entry stands: `ringing` until its dial is answered, `joined` after. */
export type OnCallStage = "ringing" | "joined";

export const ON_CALL_ROLES = ["party", "agent", "added"] as const satisfies readonly OnCallRole[];

/**
 * Somebody on the call, or being brought onto it, as the provider states it: who, since when, and
 * whether they are held aside. `party` is the customer; `agent` a person, by user id; `added`
 * someone a dial is bringing in -- listed from the moment the dial is placed, so the agent can call
 * it off while it rings -- carrying the dial when a host placed it, the contact either way (the
 * `contactId` of its entry in the provider's contacts, a typed number included), and the
 * `stage` it has reached: `ringing` until the dial is answered, `joined` after, stated so a snapshot
 * says who is present without anyone having seen the outcome. Nobody ringing is held. `label` names
 * a person or a line -- not a phrase. `coaching` marks a lead the agent alone hears,
 * present while they coach and gone when they stop. At most one `party`. The `party`
 * carries a `stage` while being dialled -- by any host dial, a dialpad call, a preview Call or a
 * connect-back, carrying its `dialId`, or by a callback the platform places itself, carrying none --
 * `ringing` from the moment the dial is placed, `joined` on the publication that follows its
 * answered outcome, and no stage from the next publication on, so a host can show a call being
 * placed rather than assert one that is still ringing, and a stale copy carrying `joined` cannot
 * pass as a connect-back. A party with no stage is on the call.
 */
export type OnCall = { since: IsoTimestamp; held?: true } & (
  | { role: "party"; dialId?: never; stage?: never }
  | { role: "party"; stage: OnCallStage; dialId?: DialId }
  | { role: "agent"; userId: UserId; coaching?: true }
  | { role: "added"; contactId: string; stage: OnCallStage; dialId?: DialId; label?: string }
);

/**
 * The agent's request for a lead, from asking until the lead leaves or the request ends.
 * `requested` while nobody has joined; `joined`, with `leadId`, once somebody has.
 */
export type TaskLeadAssist = { note?: string; since: IsoTimestamp } & (
  | { stage: "requested"; leadId?: never }
  | { stage: "joined"; leadId: UserId }
);

/**
 * On a task that reached this agent by a lead's take-over: which member the call was taken from,
 * and when. The provider moves the call from one agent to another, and the lead is the new agent,
 * so the task is an ordinary assignment with the call's history -- offered whatever break the lead
 * is on, counted against their capacity like any other call, provided they are under it and their voice channel is free.
 */
export interface TaskTakenOver {
  memberId: UserId;
  since: IsoTimestamp;
}

/**
 * A level of the organisation's structure, by the id its manifest declares. The protocol never
 * describes the chain: which levels a person passes through is the structure's to know.
 */
export type Level = string;

/** A level the structure has, with the label an agent computer shows for "who decided", per language: the agent application picks with `localizedText()`. */
export interface LevelDeclaration {
  id: Level;
  label: LocalizedText;
}

/**
 * Something the queue could allow, locked above the person: the level that made it unchangeable,
 * and why if they said. `person` never locks their own value, and the queue is not a level --
 * what the queue does not allow at all is simply absent.
 */
export interface Locked {
  lockedBy: Level;
  reason?: string;
}

/**
 * A value, or `{ lockedBy }` in its place: present without permission, saying whose. `lockedBy`
 * is the discriminant: a value that carries it is the lock, so no `T` may carry that key.
 */
export type Lockable<T> = T | Locked;

/**
 * Who chose a task's capabilities: the queue that handed the work over, the dialer that declared
 * outbound work, or nobody for an agent's own outbound. `not-yet-read` is a fault the provider
 * states on the task rather than hides: the platform's terms could not be read, and the set
 * published is what the provider will honour, not what the platform permits.
 */
export type CapabilitySource = "queue" | "dialer" | "nobody" | "not-yet-read";

export const CAPABILITY_SOURCES = ["queue", "dialer", "nobody", "not-yet-read"] as const satisfies readonly CapabilitySource[];

export type Task<C extends Channel = Channel> = {
  /** The assignment this task is the record of, and its one identity. See `AssignmentId`. */
  assignmentId: AssignmentId;
  title: string;
  channel: C;
  /** The provider's own name for a category of work. Finer-grained than a channel. */
  taskType: string;
  capabilities: TaskCapabilities<C>;
  /**
   * Where the capabilities came from before the provider put them on the task, so a host can tell
   * a fact from a fault: `queue` when somebody chose these terms, `nobody` when nothing handed
   * the work over, `not-yet-read` when a queue was named and its terms could not be read -- the
   * provider then publishes what it will honour and says so here, where the controls are drawn.
   */
  capabilitySource: CapabilitySource;
  browsers: TaskBrowser[];
  /** The person or entity on the other end of this task. Who the task is with; `contacts` on the snapshot is the directory. */
  party?: Contact;
  phase: TaskPhase;
  /**
   * How this offer is accepted, stated on the pending task rather than the offer so a reconnect
   * snapshot says it too: an offer the host never received is not accepted on the person's behalf
   * for want of a word. Required while `pending` when Omni said it may auto-accept
   * (`autoAcceptTasks: true`) or the work is the agent's own -- a dial, a connect-back, a join, a
   * listen, which then say `automatic` under either provisioning -- forbidden on routed work when
   * Omni said not, and absent past `pending`.
   */
  acceptance?: AcceptanceMode;
  /**
   * In `pending` only: how long the offer has left, in whole seconds from this publication,
   * restated on every publication that carries it so a reconnect snapshot says what is actually
   * left. Absent, the offer stands until the provider says otherwise. Runs out: the provider ends
   * the offer `expired` naming `pending`.
   */
  expiresInSeconds?: DurationSeconds;
  /**
   * In `preview` only, and together: how long the preparation has left, in whole seconds from
   * this publication -- restated on every publication that carries it, so a resync starts the
   * countdown afresh and no clock is compared -- and behavior when it runs out, and who acts then:
   * `provider-dials` makes the provider initiate dialing, `host-dials` makes the host issue Call,
   * and `waits` keeps waiting for the agent without dialing or ending the task. Absent, the agent
   * has as long as they need, without a preparation countdown.
   */
  previewEndsInSeconds?: DurationSeconds;
  atDeadline?: PreviewDeadline;
  /**
   * In `completing`, wherever `wrapAllowance` is stated: how much of the wrap is left, in whole
   * seconds from this publication, restated on every publication that carries it, so a reloaded
   * agent computer and a lead's screen count down the same number. Under `provider-automatic` the provider
   * ends the task when it reaches zero; under `agent-command` it is the expected wrap left, `0`
   * once overrun, and nothing acts on it.
   */
  wrapEndsInSeconds?: DurationSeconds;
  /**
   * Under `agent-command`, once `wrapEndsInSeconds` is `0`: how far past the expected wrap the task
   * is, in whole seconds at this publication, restated on every publication that carries it, so a
   * reloaded agent computer and a lead's screen count on from the same number.
   */
  wrapOverSeconds?: DurationSeconds;
  /**
   * In `completing` only: another system will close this task, so the agent is not asked to. While
   * it stands the agent application offers no Complete, and tells the agent the call will be closed
   * for them. The provider removes it when the agent should close the task after all, and ends the
   * task itself when the other system closes it or when the provider closes it in its place.
   */
  externalClosure?: ExternalClosure;
  /** The identifier an agent reads back to a customer, where the provider has one. */
  reference?: string;
  attributes?: TaskAttribute[];
  history?: TaskHistory;
} & TaskCompletion
  // onCall is this interaction's current room, not the lifetime of the caller or whole bridge.
  // Its room, a lead asked onto it or taking it over, and real-time audio are voice affairs; forbidden elsewhere.
  & (C extends "voice"
    ? { recordings?: Recording[]; onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState }
    : { recordings?: never; onCall?: never; leadAssist?: never; takenOver?: never; audio?: never });

/**
 * What the provider wants of Omni's acceptance policy for one offer. On routed work, present only
 * where Omni was willing to accept for the agent (`autoAcceptTasks: true`): `consent` is therefore
 * always the provider's requirement of an explicit acceptance, never Omni's own policy, which
 * travels as an absent field. Work the agent originated says `automatic` whatever the provisioning.
 */
export type AcceptanceMode =
  | "no-preference"
  | "consent"
  | "automatic";

export type TaskOutcome =
  | { type: "completed"; by: "agent" | "provider" }
  /** A lead took the call over and the agent has wrapped it: the outcome at the agent's own completion. Named by the lead, since a lead is not a directory item. */
  | { type: "taken-over"; leadId: UserId }
  /** Who called the work off: the agent declining, the provider withdrawing or re-routing, the party abandoning. */
  | { type: "cancelled"; by: "agent" | "provider" | "party"; reason?: string }
  /** Only the phases in which somebody is still being waited on can expire: an offer whose `expiresInSeconds` runs out names `pending`, accepted work the platform gave up on names `confirmed`. A preview never lapses: withdrawn, it is `cancelled` by the provider. */
  | { type: "expired"; phase: "pending" | "confirmed" }
  | { type: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Task commands.
// ---------------------------------------------------------------------------

export const TASK_COMMAND_NAMES = {
  voice: ["answer", "decline", "dial", "hold", "resume", "end-call", "terminate-call",
          "connect-back", "lead-assist", "add-to-call", "remove-from-call", "recording", "schedule", "complete"],
  chat: ["accept", "decline", "pause", "resume", "schedule", "complete"],
  email: ["accept", "decline", "schedule", "complete"],
} as const;

export type TaskCommandName<C extends keyof typeof TASK_COMMAND_NAMES> =
  (typeof TASK_COMMAND_NAMES)[C][number];

export interface OutcomePayload {
  outcome?: string;
  notes?: string;
}

export type VoiceTaskCommand =
  | { type: "answer" }
  | { type: "decline" }
  /** In `preview`: place the call to the party whose record the agent has read. A dial, gated by the phase alone. */
  | { type: "dial"; dialId: DialId }
  | { type: "hold" }
  | { type: "resume" }
  /**
   * End the agent's channel and every channel the agent added; the caller continues on the provider's
   * path. Gated by `endCall`, and never from hold: a `paused` task is resumed first (`command.endCall.held`).
   */
  | { type: "end-call" }
  /** End the whole call at the provider: every channel on it, the agent's, the caller's and anyone else's. Gated by `terminateCall`. */
  | { type: "terminate-call" }
  /** Issuable only in `completing`, under the `connectBack` capability. Dials the party's own number, so it names none. */
  | { type: "connect-back"; dialId: DialId }
  | ScheduleCommand
  /** Ask a lead to join, with a note. Gated by `leadAssist`. */
  | { type: "lead-assist"; action: "request"; note?: string }
  /** Withdraw a standing request. Needs `Task.leadAssist` with status `requested`. */
  | { type: "lead-assist"; action: "cancel" }
  /**
   * Dial a contact into the call: an entry of the provider's contacts by `contactId`, or, where the
   * capability allows `any-number`, a `number` the agent typed, which the provider enters in its
   * contacts under an id of its own. Gated by `addToCall`.
   */
  | { type: "add-to-call"; dialId: DialId; contactId: string; number?: never }
  | { type: "add-to-call"; dialId: DialId; number: string; contactId?: never }
  /**
   * Remove one person from the call, named as `onCall` names them, and the call goes on for the
   * rest: a `added` entry by its `contactId`, which while it still rings calls the dial
   * off, or the `party`, leaving the agent with the colleague. A remove that would leave the agent
   * alone is `end-call`, and a provider answers it `failed`.
   */
  | { type: "remove-from-call"; contactId: string; party?: never }
  | { type: "remove-from-call"; party: true; contactId?: never }
  | (RecordingCommand & { source: "provider" })
  | ({ type: "complete" } & OutcomePayload);

/**
 * Put a time on the calendar for this party: a follow-up promised on the call or in the
 * conversation, or written up in wrap. Gated by `schedule` on any channel, issuable in
 * `in-progress`, `paused` or `completing`, under a manifest that declares `calendar` for it to
 * land on; `applied` says it is on the calendar, and the `calendar-updated` that shows it follows
 * within the manifest's `settleMs`.
 */
export type ScheduleCommand = { type: "schedule"; at: IsoTimestamp; note?: string };

export type ChatTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | { type: "pause" }
  | { type: "resume" }
  | ScheduleCommand
  | ({ type: "complete" } & OutcomePayload);

export type EmailTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | ScheduleCommand
  | ({ type: "complete" } & OutcomePayload);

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
 * `applied` rather than a verb per command: the command travels in the request, so
 * `execute({ command: { type: "hold" } })` returning `applied` already says the hold applied.
 * A command that dials answers `dialling` instead, restating the host's `dialId`: accepted, the
 * call being placed, and the outcome still to come on `dial-outcome`.
 *
 * A promise that rejects with no result means *unknown*, not `failed`. Omni does not retry --
 * no adapter on the agent's PC can make a repeat safe -- and the next snapshot shows what the
 * provider did. A command therefore carries no retry key of Omni's making; a `dialId` is not
 * one, it is how an outcome arriving later is placed.
 */
export type TaskCommandResult =
  | { status: "applied" }
  | { status: "dialling"; dialId: DialId }
  | { status: "failed"; failure: ProtocolFailure };

/** The dial a command places, by the host's identity for it; `undefined` for a command that dials nothing. */
export function commandDialId(command: TaskCommand): DialId | undefined {
  if (command.type === "connect-back" || command.type === "dial") return command.dialId;
  if (command.type === "add-to-call") return command.dialId;
  return undefined;
}

export interface DialRequest {
  dialId: DialId;
  destination: string;
}

/** `dialling` says accepted and being placed, nothing more; the outcome arrives on `dial-outcome`. */
export type DialResult =
  | { status: "dialling"; dialId: DialId }
  | { status: "failed"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Call history.
// ---------------------------------------------------------------------------

/**
 * How a past call ended for this agent. `answered` is the agent taking it. `no-answer`: it rang out.
 * `busy` and `unreachable`: an outbound call that never reached the party. `caller-left`: the caller
 * hung up before the agent answered. `withdrawn`: the platform stopped offering it to this agent.
 */
export type PastCallOutcome = "answered" | "no-answer" | "busy" | "unreachable" | "caller-left" | "withdrawn";

export const PAST_CALL_OUTCOMES = ["answered", "no-answer", "busy", "unreachable", "caller-left", "withdrawn"] as const satisfies readonly PastCallOutcome[];

export const DEFAULT_PAST_CALL_OUTCOME_LABELS = {
  answered: "Answered", "no-answer": "Not answered", busy: "Busy", unreachable: "Couldn't connect",
  "caller-left": "Caller hung up", withdrawn: "Stopped ringing",
} as const satisfies Readonly<Record<PastCallOutcome, string>>;

/** One call from the agent's own history, newest first in a page. */
export interface PastCall {
  /** The provider's id for the call, unique within the history. */
  id: string;
  /** `internal` is a call between colleagues. Absent where the platform did not record a direction. */
  direction?: "inbound" | "outbound" | "internal";
  /** The other side: their number, or `{ lockedBy }` where the agent may not see it. */
  party: Contact;
  /** When the call was offered to the agent, or placed by them, with an explicit offset. */
  startedAt: IsoTimestamp;
  outcome: PastCallOutcome;
  /** The agent's own time on the call, in whole seconds. Only on an answered call. */
  agentSeconds?: number;
  /** Present only when the call was recorded. There is no playback. */
  recorded?: true;
}

/** A missed call is an inbound one the agent did not answer. A colleague's call, or one of unknown direction, is not. */
export const isMissedCall = (call: Pick<PastCall, "direction" | "outcome">): boolean =>
  call.direction === "inbound" && call.outcome !== "answered";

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
 * What kind of time away a break in effect is. They never overlap: the agent is on one, or on none.
 * `break`: time off work, counted as break time; the agent asked for it, or accepted a lead's prompt,
 * and it reaches every provider they work -- or, the one exception, the platform put them on it
 * after an offer rang out unanswered on a hardphone, on a `providerOnly` reason. The agent ends it. `ban`: a lead or
 * the platform keeps the agent from this provider's work; it survives sign-out, ends any break the
 * agent was on, and is lifted, never ended by the agent. `tools-not-ready`: the agent's tools cannot
 * carry this provider's work -- a phone that will not register, a station being set up, an offer a
 * softphone missed, which the agent had no choice in; the platform
 * ends it when the tools are ready. A ban and tools not ready reach this provider alone, and neither
 * counts as break time.
 */
export type BreakType = "break" | "ban" | "tools-not-ready";

export const BREAK_TYPES = ["break", "ban", "tools-not-ready"] as const satisfies readonly BreakType[];

export const BREAK_KINDS = [
  "short-break", "meal", "rest", "training", "coaching",
  "meeting", "administrative", "technical", "personal", "other",
] as const;

/**
 * The breaks a contact centre runs, named once so providers can agree.
 *
 * An agent takes one break, not one per platform, so Omni has to know when two providers mean
 * the same thing -- and it cannot tell from the labels, which are each deployment's own words.
 * Every member's meaning is defined in the guide; ten undefined strings would be the label
 * problem one level up. `other` matches nothing, including another provider's `other`.
 */
export type BreakKind = (typeof BREAK_KINDS)[number];

export interface BreakReason {
  id: string;
  label: string;
  group?: string;
  kind?: BreakKind;
  /** Survives `canRequestBreak: false`: a mandatory rest is not something a busy hour can cancel. */
  alwaysAvailable?: true;
  /**
   * The platform's own: what `tools-not-ready` is on, such as a phone that will not register, and
   * the one `break` the platform places, after an offer rang out unanswered on a hardphone. Nobody asks for it, so
   * neither the agent nor a lead is offered it.
   */
  providerOnly?: true;
}

export interface BreakRequest {
  /** Optional explanatory text. Omit when no explanation is needed; separate from reasonId. */
  reason?: string;
  /** The chosen `BreakReason.id`, where the provider publishes codes. */
  reasonId?: string;
}

/**
 * A lead prompting the agent to take a break, such as for training: who prompted it, on which reason,
 * and since when. It is the agent's to answer. Prompting is an act, not a kind of break: accepted, it
 * is the agent's own break, already approved, and nothing on it records the prompt -- `granted`,
 * committed as any grant is; declined, it is gone. It stands only while the agent has no break of
 * their own under way, one at a time, and does not survive sign-out; a failover keeps it.
 */
export interface PendingPrompt {
  /** Names this prompt, unique among the agent's prompts on this provider; an answer names it. */
  id: string;
  by: UserId;
  /** The published `BreakReason.id` the break would be on, where the provider publishes reasons; never a `providerOnly` one. */
  reasonId?: string;
  /** The lead's words, shown to the agent. */
  reason?: string;
  /** How long the lead expects it to take, for the agent to decide by. It ends nothing: the agent ends their break. */
  durationSeconds?: DurationSeconds;
  since: IsoTimestamp;
}

/** The ask as the lead's team list carries it: declined, it stays with when, until the lead withdraws it or asks again. */
export interface MemberPendingPrompt extends PendingPrompt {
  declinedAt?: IsoTimestamp;
}

export type PromptAnswer = { promptId: string; answer: "accepted" | "declined" };

export type PromptAnswerResult =
  | { status: "answered" }
  | { status: "failed"; failure: ProtocolFailure };

export interface BreakState {
  status: BreakStatus;
  /** Whether the agent may ask at all. Distinct from the fate of a request already made. */
  canRequestBreak: boolean;
  /** Shown when `canRequestBreak` is false, such as "Busy hours". */
  requestUnavailableReason?: string;
  decisionReason?: string;
  /** Whole seconds until the agent may ask again, as of this publication and restated on each, when the provider can say. */
  retryRequestInSeconds?: DurationSeconds;
  /** Not-ready codes this provider offers. Omitted when it defines none. */
  reasons?: BreakReason[];
  /** Which kind of time away the break in effect is; required beside `starting-after-task` and `on-break`, and absent otherwise. */
  type?: BreakType;
  /**
   * Which reason the current break is on, a published `BreakReason.id`. Omitted when there is no
   * break. Required where the provider publishes `reasons` on a `break`, and on `tools-not-ready`,
   * which is always on a `providerOnly` one. A ban says why in `ban.reason`.
   */
  activeReasonId?: string;
  /** Who banned the agent, why, and for how long: present with `type: "ban"`, and only then. */
  ban?: Ban;
  /** A lead's prompt, while it stands; the agent answers it with `answerPrompt`. */
  pendingPrompt?: PendingPrompt;
}

/**
 * A ban's terms, on a break of `type: "ban"`: a lead's judgement that the agent is not fit to take
 * this provider's work, or the platform's own. `by` names the lead who placed it, or `provider` where
 * the platform did, and only the one who placed it lifts it: a lead lifts a lead's ban, and the
 * platform its own. Signing out does not end it.
 */
export type Ban = {
  by: UserId | "provider";
  /** Display-ready words saying why, shown to the agent and their leads. */
  reason?: string;
  /**
   * How long the ban has left, in whole seconds from this publication, restated on every
   * publication that carries it. Its clock runs while the agent is signed out. When it runs out
   * the provider lifts the ban. Absent, it stands until it is lifted.
   */
  endsInSeconds?: DurationSeconds;
};

/** Capacity is a statement, not a request: it is taken, never refused. A provider that cannot carry the count assigns within what it can and says so on a `diagnostic`. */
export type CapacityResult = { status: "applied" };

/** Succeeding is not the outcome: `requested` says the provider holds it, not that it was granted. */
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
 * The agent's standing ask for the next call, made by pressing Next call while an assignment is
 * at work. It lives only as long as its purpose: the provider clears it when a call is lined up,
 * when the agent withdraws it, and when the assignment it was pressed on ends.
 */
export interface NextCallRequest {
  since: IsoTimestamp;
}

/**
 * A call waiting for this agent in their own queue: still in the platform's queue, not yet a task,
 * ringing nothing. It starts when the agent's wrap ends, as an ordinary `task-offered` with
 * `acceptance: "automatic"`, unless somebody else answered first or the caller gave up, and then
 * the entry goes and no task ever was. One at a time: the phone only ever takes the next one.
 * Lined up on the agent's ask, or on the platform's own routing -- a repeat caller put in front
 * of the agent they spoke to last.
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
  /** The agent may let this call go back to the queue for anyone: the provider's say, per call, by presence. */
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
 * `elsewhere`: signed in here, and the host gives this provider no capacity -- none stated yet since
 * the connection, or `count: 0` while it holds the agent for another provider; not receiving this
 * provider's work, and not on a break. A provider that places its own setup hold for the window
 * before the first capacity shows `tools-not-ready` there instead. `banned` and `tools-not-ready`: signed in, holding no task, on a break of that type here.
 */
export type TeamMemberAvailability = "ready" | "on-task" | "on-break" | "elsewhere" | "banned" | "tools-not-ready" | "signed-out";

export interface TeamMember {
  id: UserId;
  availability: TeamMemberAvailability;
  /** Omitted rather than invented: Omni renders it as a duration. */
  since?: IsoTimestamp;
  /** A request in flight or a grant not yet in effect. `not-requested` is absence, and `on-break` is `availability: "on-break"`. */
  break?: Extract<BreakStatus, "awaiting-approval" | "granted" | "starting-after-task">;
  /** The member's open tasks, trimmed, kept current by the provider; `[]` when they hold none, omitted only where the provider cannot see them. */
  tasks?: MemberTask[];
  /** Every lead on this member's call, listening, coaching or joined, published to every lead alike; absent while none is. */
  listening?: MemberListening[];
  /** The member's own history for the day: sign-in, sign-out, breaks and productivity, the same instants and count the member's own snapshot carries, cut by the lead's day. Omitted where the provider cannot say. */
  shift?: Shift;
  /** The member's standing ask for a lead on one of their calls; absent when they are not asking. */
  request?: MemberRequest;
  /** The member's phone as the platform sees it, the same `PhoneState` the member's own snapshot carries; present where the provider declares `phoneStatus`. */
  phone?: PhoneState;
  /** The member's standing ask for the next call, as their own snapshot carries it. */
  nextCall?: NextCallRequest;
  /** The call lined up in the member's own queue, as their own snapshot carries it. */
  linedUp?: LinedUpCall;
  /** A lead's ask on the member: standing, as their own break state carries it, or declined. */
  pendingPrompt?: MemberPendingPrompt;
  /** The member's ban, as their own break state carries it; shown while they are signed out too, so a lead can lift it. */
  ban?: Ban;
}

/** This member asking their lead to join a call: which assignment, the note they wrote, since when. */
export interface MemberRequest {
  assignmentId: AssignmentId;
  note?: string;
  since: IsoTimestamp;
}

/**
 * A member's task as the lead sees it: the same task the member's computer holds, less the workspace.
 * The assignment, what the call is and where it stands, the party as the provider shows it to
 * leads, the room, the audio, the completion terms and the whole record are here; the controls,
 * their source and the browsers are the member's computer's alone and never travel. Published to every
 * lead whenever the member's own agent computer hears of the task.
 */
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
} & (C extends "voice"
  ? { onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState }
  : { onCall?: never; leadAssist?: never; takenOver?: never; audio?: never });

/**
 * A lead on this member's call: who, which of the member's calls, in the mode they are heard,
 * since when. Every lead sees every entry; the application opens `openAudio` on the entry whose
 * `leadId` is the signed-in lead, and closes it when that entry goes. A lead who is heard --
 * `join-call` -- is also on the task's `onCall` as an `agent`; `listen` and `coach` leave no trace
 * on the member's task.
 */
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
export type ShiftFigure = "talk" | "hold" | "break" | "ban" | "tools-not-ready" | "wrap" | "preview" | "signed-in";

export const SHIFT_FIGURES = ["talk", "hold", "break", "ban", "tools-not-ready", "wrap", "preview", "signed-in"] as const satisfies readonly ShiftFigure[];

/** Today's break time on one reason, as the provider counts it. */
export interface ShiftBreak {
  /** A `BreakReason.id` the provider published today, `providerOnly` ones included. */
  reasonId: string;
  seconds: DurationSeconds;
}

/**
 * A stretch still running, which its total leaves out: the agent computer counts it on from `since`,
 * on the provider's clock, and adds it to the total it shows.
 */
export interface ShiftRunning {
  figure: ShiftFigure;
  since: IsoTimestamp;
}

/**
 * An agent's own history for the day, about the person rather than any one call: the day's first
 * sign-in, the sign-out while they are signed out, today's totals as the provider counts them,
 * each present only when the provider knows it, the stretches still running, and the day's
 * sign-in, sign-out and break events, oldest first. The day is the viewer's: published to the
 * agent on their snapshot and on `shift-updated`, cut in the agent's zone, and to their lead on
 * the team member list, cut in the lead's -- the same instants from the same count.
 */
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
  /** All time signed in today, breaks, bans, tools not ready, wrap and preview included; never signed-out time. */
  signedInSeconds?: DurationSeconds;
  tasksHandled?: number;
  /** Today's average handle time as the provider counts it: the agent computer shows it and never derives it. */
  averageHandleSeconds?: DurationSeconds;
  /** The totals still running, at most one per figure; each total above leaves its running stretch out. */
  running?: ShiftRunning[];
  events?: ShiftEvent[];
}

/**
 * The lead's view of their team: published to a user whose capabilities include `lead` while the
 * lead has the team feature on, and to nobody else. Whole on `team-updated` -- after the switch,
 * and on any snapshot -- and from then on one member at a time: `team-member-updated` carries the
 * member whole, so applying it twice changes nothing, and `team-member-removed` takes one off.
 * A team of two hundred is never resent because one of them held.
 */
export interface TeamMembers {
  members: TeamMember[];
  /** The team's policy per capability, as it stands. Present where the provider offers policy control; absent where it does not. */
  policies?: TeamPolicies;
}

/** A capability a team policy can name: any task control, new call, or a skill by its provider id. */
export type PolicyKey =
  | Exclude<keyof TaskCapabilities<"voice">, keyof SharedTaskCapabilities>
  | Exclude<keyof TaskCapabilities<"chat">, keyof SharedTaskCapabilities>
  | Exclude<keyof TaskCapabilities<"email">, keyof SharedTaskCapabilities>
  | "dial"
  | `skill:${string}`;

/** On for everyone, off for everyone, or the agent's own choice. Only `hold` and skills may be `person`. */
export type TeamPolicySetting = "on" | "off" | "person";

/** One policy as the lead sees it: the setting, who set it, and `lockedBy` when a level above the team made it theirs to keep. */
export interface TeamPolicy extends Resolved {
  setting: TeamPolicySetting;
}

export type TeamPolicies = Partial<Record<PolicyKey, TeamPolicy>>;

export type TeamPolicyCommand = { type: "set-policy"; capability: PolicyKey; setting: TeamPolicySetting };

/**
 * The team feature on or off. The lead flag enables it; the lead switches it on the fly, and the
 * provider needs to know: while it is on, team events scoped to the lead's team arrive and the
 * lead may act; while it is off, the lead is an ordinary agent and nothing of the team reaches them.
 */
export type TeamFeatureCommand = { type: "lead-features"; enabled: boolean };

/**
 * The lead's acts on a member's call, each naming the member and, where the lead has it, the
 * member's assignment; the provider resolves the member's current assignment from the member alone.
 * `join` answers a member's request and `decline` refuses it; `listen` starts unasked, silent,
 * `coach` is heard by the member alone and `join-call` by everyone; `leave` takes the lead's channel
 * off the call however it got there; `take-over-call` moves the call to the lead as its new agent,
 * from a joined call or a listened one alike. One member's call at a time.
 */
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
  /** Prompts the member to take a break. `reasonId` selects a published `BreakReason.id`, required when reasons are published; `reason` is the lead's words. The member answers it. */
  | { type: "prompt-break"; memberId: UserId; reasonId?: string; reason?: string; durationSeconds?: DurationSeconds }
  /** Withdraws the member's prompt, standing or declined. */
  | { type: "withdraw-prompt"; memberId: UserId }
  /** Stops this provider giving the member work. `reason` is shown to them. Without `durationSeconds` it stands until lifted. */
  | { type: "ban"; memberId: UserId; reason?: string; durationSeconds?: DurationSeconds }
  /** Lifts a ban a lead placed. Tools not ready follow if they still are; otherwise the agent takes work again. */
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

/**
 * The task's real-time audio as the provider holds it: `started` while audio should be attached,
 * `ended` once primary interaction's audio ended, and the field omitted while none should be. The
 * provider's word -- an agent computer attaches and renders audio from it, never from its own senses.
 */
export type TaskAudioState = "started" | "ended";

export interface CallAudio {
  remoteAudio: MediaStream;
  setMuted(muted: boolean): void;
  close(): void;
}

export interface OpenAudioRequest {
  assignmentId: AssignmentId;
  /** The agent's microphone as Omni captured it, `HostReport.audio.input.localAudio`; absent while that input is `unavailable`. */
  localAudio?: MediaStream;
}

export type OpenAudioResult =
  | { status: "opened"; audio: CallAudio }
  | { status: "unavailable"; failure: ProtocolFailure };

// ---------------------------------------------------------------------------
// Provider state and events.
// ---------------------------------------------------------------------------

/**
 * What the team may leave to the person: a capability by its own name -- `hold` -- or a
 * skill by its provider id. The same key as in `Task.capabilities`, because it is the same
 * capability seen at another level. Connecting back and a new call are never the person's; they
 * are the team's, on or off, within what the queue allows.
 */
export type PreferenceId = "hold" | `skill:${string}`;

/**
 * Who stated a value as it stands: a level -- `person` among them -- or `provider`, the
 * protocol's own word for "no level has said anything and the provider's default applies".
 * Nothing is hidden for want of a row.
 */
export type SetBy = Level | "provider";

/** What every resolved value carries: who set it, and who locked it if anyone did. */
export interface Resolved {
  setBy: SetBy;
  lockedBy?: Level;
  /** Given with `lockedBy`, where whoever locked it said why. */
  reason?: string;
}

/**
 * One choice the team may leave to the person, with where it stands and who set it. The provider
 * keeps it: it is the person's across sessions, written through `setPreference`. Listed whether
 * or not anyone has stated it, and even when a level above has since locked it.
 */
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
 * The host's report of an interaction leg it performed itself -- a mute, which is the host's and
 * never the provider's -- so the provider's record has an account of it. Keyed by `step` and `at`: the
 * same entry is reported when it begins, as often as the host cares to while it runs, and once
 * more with `ended`, when `seconds` is the final duration. The host is the authority for the
 * legs it performs, so `seconds` may say how long so far at any time; the end is stated, never
 * inferred from a number's presence. What the adapter forwards upstream, and how often, is its own.
 */
export type HistoryReport = { assignmentId: AssignmentId; at: IsoTimestamp } & (
  /** A muted leg says whose the silence was: the host's own Mute, or the station's slider or system. */
  | { step: "muted"; mutedBy: MutedBy }
  | { step: Exclude<HistoryStep, "muted">; mutedBy?: never }
) & (
  | { ended: true; seconds: DurationSeconds }
  | { ended?: never; seconds?: DurationSeconds }
);

/**
 * `at` is the provider's instant for the leg, on its own clock, assigned when the provider writes
 * the leg into its record and never an echo of the host's: the host keeps the answer as the leg's
 * identity from then on, and names it on the closing report. A provider that echoes the host's
 * instant has assigned nothing, and the test names it (`test.recordStep.identity`).
 */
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
  /**
   * The provider's own instant of this read, required of a provider that declares `timeCheck`:
   * every running duration the agent computer renders, the call under way included, is counted from the provider's clock, and
   * this sample saves a `checkTime` for it. Every envelope's `occurredAt` is a sample too.
   */
  providerTime?: IsoTimestamp;
  break: BreakState;
  /** Every task currently owned by this agent for this provider. */
  tasks: Task<C>[];
  /** The provider's own count of those tasks, stated rather than inferred: it must equal `tasks.length`, so a blank or unanswered state can never pass as a confirmed empty. */
  taskCount: number;
  contacts?: ContactEntry[];
  calendar?: ScheduledActivity[];
  /** The agent's own day so far, as the provider counts it; replaced whole by `shift-updated`. Omitted where the provider cannot say. */
  shift?: Shift;
  /** The phone as the platform sees it, from a provider that declares `phoneStatus`; replaced whole by `phone-updated`. */
  phone?: PhoneState;
  /** The agent's standing ask for the next call, while it stands; replaced whole by `next-call`. */
  nextCall?: NextCallRequest;
  /** The call waiting in the agent's own queue, while one is; replaced whole by `lined-up`. */
  linedUp?: LinedUpCall;
  team?: TeamMembers;
  /** The signed-in customer's own words, from its admin's settings; replaced whole by `labels-updated`. Omitted where it set none. */
  labels?: Labels;
}

/**
 * How many tasks this provider may have assigned to the agent at once.
 *
 * An absolute ceiling standing until Omni restates it. The provider counts its own outstanding
 * tasks against it and needs no new signal when one ends. The agent is one person on several
 * providers, and the host divides their capacity among them: `0` is host-stopped -- the agent's
 * capacity is elsewhere for now, this provider assigns nothing and shows the member as
 * `elsewhere` -- and is not a break, which is the agent not working at all. The host restates a
 * count of one or more when this provider has the agent's capacity again.
 */
export interface AgentCapacity {
  /** A whole number, zero or more; zero is host-stopped. */
  count: number;
}

export interface SummaryMetric {
  id: string;
  label: string;
  value: string;
}

export interface QueueSummary {
  title: string;
  subtitle?: string;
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
   * How a dial the host placed ended, once, either way -- `answered` is stated, never read off
   * somebody appearing on the call, and says what happened to the dial; who is on the call is
   * `Task.onCall`. `assignmentId` is the task the dial was placed on, resolved from the dial and never
   * from what the agent is looking at, and that task may already have ended: a dial placed late
   * routinely outlives its call. `reason` is the switch's own words, shown to the agent as such.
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
  /** The agent's own day, whole, whenever a total moves: a task ended, a break ended. */
  | { type: "shift-updated"; shift: Shift }
  /** The phone as the platform now sees it, whole: a registration lost or back, do-not-disturb pressed, the handset lifted or replaced, the phone's mute. */
  | { type: "phone-updated"; phone: PhoneState }
  /** The agent's ask for the next call as it now stands: present while it stands, absent once met, withdrawn or outlived. */
  | { type: "next-call"; nextCall?: NextCallRequest }
  /** The agent's own queue as it now stands: the call lined up for them, or nothing. */
  | { type: "lined-up"; linedUp?: LinedUpCall }
  /** The customer's words as its admin now has them, whole: present with what it set, empty when it set nothing. */
  | { type: "labels-updated"; labels: Labels };

/**
 * The `Provider` prefix survives here for a mechanical reason rather than a naming one: `Event`
 * is a DOM global, and a bare one would shadow it for every adapter compiled against the browser
 * lib.
 */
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
  /** The agent is banned here: a dial, a break request or a lead's prompt, or an offer that raced the ban; or a lead lifting a ban the platform placed. */
  "omni.banned",
  /** The agent's tools are not ready for this provider's work: a dial, or an offer that raced it. */
  "omni.tools-not-ready",
  /** The agent answered a prompt that is no longer standing: answered already, withdrawn, or overtaken by a break. */
  "omni.prompt-gone",
  /** The agent pressed Complete on a task another system is closing (`Task.externalClosure`). */
  "omni.closing-externally",
] as const;

export type OmniFailureCode = (typeof OMNI_FAILURE_CODES)[number];

// ---------------------------------------------------------------------------
// The live connection.
// ---------------------------------------------------------------------------

/**
 * What the host refused, told to the adapter that published it: a snapshot the host would not
 * replace its state with, or an event it dropped, and every rule it broke. A refusal the provider
 * never hears of is an agent computer frozen at its last good state for a shift with nothing wrong on the
 * provider's side; this is how both sides see it.
 */
export interface Refusal {
  artefact: "snapshot" | "event";
  /** The envelope refused, where the artefact is an event. */
  envelopeId?: string;
  violations: ProtocolViolation[];
}

/** Host-local opt-in configuration; no implicit interval or timeout. */
export interface ProviderTimeCheckPolicy {
  intervalMs: number;
  timeoutMs: number;
  maxRoundTripMs: number;
  maxSampleAgeMs: number;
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
  /** Required only when Manifest.timeCheck is true. A read-only clock sample, never cached/replayed. */
  checkTime?(request: ProviderTimeCheckRequest): Promise<ProviderTimeCheckResult>;
  snapshot(): Snapshot<C> | Promise<Snapshot<C>>;
  /** Delivery order must match the order the provider observes changes. Never replay. */
  subscribe(listener: (envelope: ProviderEventEnvelope<C>) => void): Unsubscribe;
  /** Told what the host refused, snapshot or event, with every rule broken. Always; a refusal is visible on both sides. */
  refused(report: Refusal): void;
  /** Nothing may be assigned until a capacity is stated, so every connection receives it. */
  setCapacity(capacity: AgentCapacity): Promise<CapacityResult>;
  execute(request: TaskCommandRequest<C>): Promise<TaskCommandResult>;
  disconnect(): Promise<void>;

  /** Required of any adapter publishing a `UserId` -- on a prompt, a ban, a team member list, or history. */
  getUserDetails?(ids: UserId[]): Promise<User[]>;
  /** Required when the manifest declares `idleCapabilities.dial`. */
  dial?(request: DialRequest): Promise<DialResult>;
  /** Required when the manifest declares `idleCapabilities.callHistory`. */
  getCallHistory?(request: CallHistoryRequest): Promise<CallHistoryResult>;

  /**
   * The five break methods stand or fall together. Declaring `capabilities.breaks` at sign-in and
   * implementing `requestBreak` without `commitBreak` leaves an agent granted a break that can
   * never start, and the two-phase coordination has no way to report it.
   */
  requestBreak?(request: BreakRequest): Promise<BreakRequestResult>;
  commitBreak?(): Promise<BreakCommitResult>;
  cancelBreak?(): Promise<BreakCancelResult>;
  endBreak?(): Promise<BreakEndResult>;
  /** The agent's answer to a lead's prompt: accepted, it is their break, already approved. */
  answerPrompt?(answer: PromptAnswer): Promise<PromptAnswerResult>;

  /**
   * The three stand together with `capabilities.nextCall`. Next call asks for the next queued
   * call to be lined up in the agent's own queue; cancel withdraws the ask before it is met;
   * release lets a lined-up call go back to the queue for anyone, where the entry grants it.
   */
  requestNextCall?(): Promise<NextCallResult>;
  cancelNextCall?(): Promise<NextCallCancelResult>;
  releaseLinedUp?(): Promise<LinedUpReleaseResult>;

  /** Required when the user's capabilities include `lead`: every lead act, on the team surface and nowhere else. */
  executeTeam?(request: TeamCommandRequest): Promise<TeamCommandResult>;
  /** Required of a voice adapter whose manifest lists `softphone`: on one, the call's audio lands in Omni. */
  openAudio?(request: OpenAudioRequest): Promise<OpenAudioResult>;
  /** Required when the user's capabilities include `preferences`: the person's own choice, kept by the provider and republished as `authenticated`. */
  setPreference?(request: SetPreferenceRequest): Promise<PreferenceResult>;
  /** Records an interaction leg the host performed. Required of a softphone session's connection: the host mutes its microphone on any call, and the record is the provider's. */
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
    "in-progress": "On Call", paused: "On Hold", completing: "After Call Work",
  },
  chat: {
    pending: "Incoming Chat", confirmed: "Accepted",
    "in-progress": "In Chat", paused: "Paused", completing: "Wrap-up",
  },
  email: {
    pending: "Assigned", confirmed: "Accepted",
    "in-progress": "Working", paused: "Paused", completing: "Completing",
  },
} as const satisfies {
  // Preview is voice only: a chat or an email has no record put in front of the agent to call.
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
  muted: "Muted", transferred: "Transferred", added: "Added", unanswered: "Unanswered",
  "connected-back": "Reconnected", "callback-requested": "Callback requested",
} as const satisfies Readonly<Record<HistoryStep, string>>;

/**
 * The provider's text for the first of `languages` it has, matched as BCP 47 lookup does: the tag
 * whole, then with its last subtag dropped, so `hi-IN` finds `hi`. Undefined when it has none of
 * them, and the agent application shows its own word; never another language in their place.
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

/**
 * A collision-safe global task key.
 *
 * Task ids are unique only within one provider, so two providers will eventually issue the same
 * string. Encoding before joining is what stops a provider id containing a separator from
 * forging another provider's key.
 */
export const assignmentKey = (providerId: string, assignmentId: AssignmentId): string =>
  `${encodeURIComponent(providerId)}:${encodeURIComponent(assignmentId)}`;

/**
 * The same treatment for a `UserId`, and needed for the same reason.
 *
 * There is no Omni-wide user identity: one person on several providers has several identities
 * and nothing here pairs them. A bare `UserId` is only ever compared against another from the
 * same provider; anything wider goes through this.
 */
export const userKey = (providerId: string, userId: UserId): string =>
  `${encodeURIComponent(providerId)}:${encodeURIComponent(userId)}`;

/**
 * Every history step somebody from the provider takes part in. `arrived`, `self-service` and
 * `queued` are the ones nobody does, and `callback-requested` is the caller's own choice in the queue, so none
 * of them is here.
 */
export const HISTORY_STEPS_WITH_A_PERSON = [
  "offered", "answered", "held", "muted", "transferred", "added", "unanswered", "connected-back",
] as const satisfies readonly HistoryStep[];

/** The steps a dial writes, and so the only ones that carry a `dialId` and a `contactId`. */
export const HISTORY_STEPS_THAT_DIAL = ["transferred", "added", "unanswered", "connected-back"] as const satisfies readonly HistoryStep[];

export const historyStepDials = (step: HistoryStep): boolean =>
  (HISTORY_STEPS_THAT_DIAL as readonly HistoryStep[]).includes(step);

// Pinned both ways: a step added to `HistoryStep` has to be placed here, and a step listed here
// has to exist there. `satisfies` on the list covers the second; this statement covers the first.
true satisfies [Exclude<HistoryStep, "arrived" | "self-service" | "queued" | "callback-requested">] extends [(typeof HISTORY_STEPS_WITH_A_PERSON)[number]] ? true : false;

/**
 * Consecutive entries of one step, shown as one span. The record keeps an entry per occurrence --
 * two holds are counted as two -- and this is how the agent sees them: once, from the first
 * entry's `at`, with each entry's own `seconds`. A span states no total: summing durations the
 * provider rounded one by one could show a number its own record never would.
 */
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
  /** The task's assignment: a task-scoped session lives one assignment, never the next customer's. */
  assignmentId: AssignmentId;
  /** `Task.taskType`. */
  taskType: string;
  browser: TaskBrowser;
}

/**
 * Whether two sessions declare the same capabilities, field by field. The comparison an adapter
 * makes before republishing `authenticated`: capabilities are current, not fixed, and the natural
 * guard -- comparing the identity -- never fires on a demotion, because the thing that changed is
 * not the thing being compared. Key order does not matter, and a withdrawn `lead` is a change.
 */
export function sameCapabilities(a: UserCapabilities, b: UserCapabilities): boolean {
  // Every field, so a capability added later cannot be missed here: `satisfies` pins the field
  // list to the type, and a new key is a compile error until it is compared.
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
 * The storage-profile key a reusing browser shares, or `undefined` where it shares nothing.
 *
 * Fails closed. A browser with `sharedProfile: false` has no key; nor does a reusing one whose scheme is
 * missing or unknown -- the type forbids that, but an adapter compiled against another version can
 * still send it, and the safe reading is "do not share", never "share with everyone named the
 * same". Every part is encoded, separator included, before joining, so a tab called `a.b`
 * cannot collide with a provider called `a` and a tab called `b`.
 */
export function browserProfileKey(input: BrowserProfileKeyInput): string | undefined {
  const { providerId, assignmentId, taskType, browser } = input;
  if (browser.sharedProfile !== true) return undefined;
  // `encodeURIComponent` leaves `.` untouched, and `.` is the separator: a raw join would let
  // provider `Acme.Voice` with type `Support` forge the key of `Acme` with `Voice.Support`.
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

/**
 * The comparison key for a contact number. Never for display: keep the original value for that.
 *
 * Applies NFKC, strips whitespace, brackets, slashes, periods and every Unicode dash, and rewrites
 * a leading `00` to `+`, so `+1 (415) 555-0100`, `+1.415.555.0100` and `0014155550100` all merge.
 * Cross-provider merging is reliable only for E.164 input: a national-format number carries no
 * country context, nothing in this protocol supplies one, and so it does not merge with its
 * `+`-prefixed twin.
 */
export function normalizeContactNumber(number: string): string {
  const compact = number
    .normalize("NFKC")
    .trim()
    .replace(/[\s\p{Pd}().\/\\[\]]/gu, "")
    .replace(/^00/, "+");
  const digits = compact.replace(/\D/g, "");
  return compact.startsWith("+") ? `+${digits}` : digits;
}

/** The comparison key for a contact email. Never for display. */
export function normalizeContactEmail(email: string): string {
  return email.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}
