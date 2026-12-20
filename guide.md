# `@xema/omni-protocol` API contract

This document is the normative contract between Omni Agent and a provider adapter. It describes
observable behavior in addition to TypeScript shapes. When an example and a type declaration
appear to disagree, the exported TypeScript declaration is authoritative over the example; when a
declaration's comment and this document's prose disagree, the prose is authoritative and the
comment is a defect.

All protocol definitions and code examples are written as valid TypeScript. Samples should name
their contract type or use `satisfies` so the relationship between the example and the contract is
visible and compiler-checkable. Use another language only when the artifact itself is not
TypeScript.

## The guide in files

This file holds what every reader needs and what the others rely on: the terms, the shapes, the
contract rules, how an adapter is declared, signed in, connected and heard from, and how a
conformance run holds it to all of that. The rest is by role and by channel, one file each, and
every cross-reference names the file it points into.

| File | |
| --- | --- |
| `guide/agent.md` | **The agent's work.** What an agent does on any channel: the assignment from offer to wrap, the task and its record, the controls a task offers, the commands the agent computer sends. |
| `guide/voice.md` | **Voice.** What is true of a call and of nothing else: preview, connecting back, ending a call, adding to a call, every dial and its outcome, recording. |
| `guide/phone.md` | **The phone.** How the agent hears the call: softphone and hardphone, the station and its headset, opening the audio, the microphone and the record. |
| `guide/chat.md` | **Chat.** What is true of a chat and of nothing else: the controls, and the conversation with the party -- its messages, replies, notes, files, typing, receipts, and handing it on. |
| `guide/email.md` | **Email.** What is true of an email and of nothing else. |
| `guide/queue.md` | **The agent's own queue.** The next call, lined up for this agent while they finish the one they are on: the ask, the lined-up call, and the release. |
| `guide/breaks.md` | **Breaks.** The three kinds of time away -- a break, a ban, tools not ready -- a lead prompting the agent to take a break, capacity, and one break across several providers. |
| `guide/colleague-chat.md` | **Colleague chat.** Agents and leads messaging each other inside the desk: finding people, conversations, sending, receipts, typing, paging and reading. |
| `guide/lead.md` | **Team leads.** The lead's own surface: the team member list, the lead's commands, lead assist, listening to a call. |

## Terms

**Define a vocabulary; do not merely list it** applies to this document's own prose. These words
are used precisely throughout and mean nothing looser here.

| Word | What it means |
| --- | --- |
| **Omni** | The desktop application an agent works in. It composes several providers into one agent-facing experience and owns everything outside a provider's own system. |
| **Agent application** | The software the agent uses, such as Omni, whether web or desktop. It presents provider tasks and controls and manages local audio where supported. |
| **Provider** | One independently connected external system: a voice platform, a chat platform, a mail platform. |
| **Adapter** | The package implementing this contract for one provider. One adapter is one provider, so the words are often interchangeable; *provider* names the system, *adapter* the code speaking for it. |
| **Agent** | The person signed in and taking work. On `onCall`, `agent` is a person on the call by user id; the provider's contacts may include an agent, whom an add to the call then names by contact id. |
| **Lead** | An agent whose capabilities include `lead`, the lead capabilities they hold for the session. Its presence lets the agent application offer the team feature; the application switches it on with `lead-features` on every connect, and only then does the provider publish the team -- whole on `team-updated`, then one member at a time -- to that sign-in and to nobody else: **the user's capabilities are the permission**. The lead sees their members with their tasks and stats, and acts on them with the lead capabilities the session holds. |
| **Local policy** | Rules configured by the agent application about this agent, outside the provider protocol. It gates whether an offer may be rejected, whether the agent goes ready on session, and whether tasks are auto-accepted; only that last reaches the provider, as `autoAcceptTasks` at connect, so it can state `acceptance`. Where a capability and local policy disagree, the stricter wins. |
| **Call** | The caller’s complete phone call, which may continue through IVRs, queues and several agents. The protocol never describes the IVR or the queue; it carries the call's history and details to whichever agent holds it now. |
| **Assignment** | The call routed to this agent, from the offer until the task ends. It is the one thing that crosses: the provider assigns, names the assignment with `assignmentId`, and that is the only name the agent computer ever uses back. A call that comes back is a new assignment on the same call, and a declined or lapsed offer is an assignment that became nothing more. |
| **Interaction** | The agent's time on the call, from answer until their audio ends: the `in-progress` and `paused` phases. An assignment produces at most one interaction, and a call that returns produces a new assignment and so a new interaction. |
| **Task** in `guide/agent.md` | The agent computer's record of one assignment, from offer through wrap: the workspace, controls and completion work the agent has for it, described by the provider and held by the agent computer. A task is identified by the assignment it is the record of. `pending`, `confirmed` and `preview` are assigned and not yet interacting; `in-progress` and `paused` are the interaction; `completing` is the assignment outliving its interaction. A voice task is one assignment, never the caller's whole call. **Task is the word on every channel**: voice, chat and email each hand an agent the same unit, offered, worked and wrapped under one assignment, and chat and email have no call. The record of the whole contact across agents and callbacks is the backend's, outside this protocol. |
| **Channel** | The kind of work a provider carries: `voice`, `chat`, or `email`. Fixed per provider by its manifest. |
| **Task type** | The provider's own name for a category of work — a queue, a mailbox folder, a chat source. Free-form, and finer-grained than a channel. |
| **Capability** | A provider's declaration that a control exists for a task or a session. It says *offer this*; the provider performs it, and the agent application only offers it — see **Where a command executes** in `guide/agent.md`. |
| **Session** | One authenticated sign-in to one provider, identified by `sessionId`. A transport reconnect keeps it; signing in again replaces it, and nothing tied to the old `sessionId` survives. |
| **Transport** | The adapter's connection to its platform: a WebSocket or SignalR connection, required to be persistent and ordered. Which one and how it reconnects are the adapter's business; losing it does not end a session. |
| **Connection** | The `Connection` object Omni holds for one session: the methods it can call and the events it receives. |
| **Concurrent capacity** | How many tasks this provider may have assigned to the agent at once — an absolute ceiling, stated as `AgentCapacity.count` and standing until Omni restates it. The provider counts its own outstanding tasks against it. |
| **Snapshot** | The provider's complete state at one moment. It replaces what Omni holds; it is never a patch. |
| **Event** | One completed transaction reported after a snapshot established the baseline. |
| **Break** | A reported, supervised state in which the agent is not working — one with a reason, a decision behind it and a return. It includes equipment trouble. An agent who is merely at capacity is not on a break. |
| **Workspace** | What Omni shows the agent. The **task workspace** holds the selected task, its controls and its browsers; the **idle workspace** holds what a provider contributes when no task is selected — dialpad, contacts, calendar, team member list. |
| **Dial** | One outbound call the agent application asks a provider to place — from the idle dialpad, a preview's Call, an add to the call, or a connect-back. Identified by the agent application's `dialId`, accepted as `dialling`, and ended by exactly one `dial-outcome`. See **Every dial has an outcome** in `guide/voice.md`. |
| **Listen** | A lead's channel in a member's call, unasked, from the team member list: `listen` in silence, `coach` heard by the agent alone, `join-call` heard by everyone. It is a team act naming the member, never a task on the lead's computer; `listen` and `coach` leave no trace on the member's task, while a lead heard by everyone is on its `onCall` as an `agent`. Every lead sees every lead on the call. A lead who wants the call takes it over. See **Listening to a call** in `guide/lead.md`. |
| **Colleague chat** | Agents and leads messaging each other inside the desk, from a provider that declares `colleagueChat`. It is not a task and not the `chat` channel: nothing in it is assigned, offered or wrapped. See `guide/colleague-chat.md`. |
| **Conversation** | One thread of messages. In colleague chat, `direct` with one colleague, a `group`, or a `team`: a lead's team, with its members. On a chat or an email task, the task's `conversation` with the party: a chat, or an email thread. |
| **Message** | One entry in a conversation, from someone, at a time, with text: `MessageBase`, which colleague chat and a chat task share. A message the agent application sent carries its `sendId`. |
| **On the call** | Who a voice task's audio joins, or is bringing in, as the provider states it on the task's `onCall`: the party, the agents, and anyone added from the moment their dial is placed. |

These fields describe state within their containing objects. Both authentication and break
state use `status`; name the object when discussing them to avoid ambiguity.

| Word | Belongs to | Values |
| --- | --- | --- |
| `phase` | A task | `pending`, `confirmed`, `preview`, `in-progress`, `paused`, `completing` |
| `audio` | A task's audio | `started`, `ended` |
| `transport` | A connection | `connecting`, `active`, `error` |
| `status` | An authentication session | `signed-out`, `authenticating`, `authenticated`, `refreshing`, `expired`, `terminated` |
| `status` | The agent’s break lifecycle | `not-requested`, `awaiting-approval`, `granted`, `starting-after-task`, `on-break` |
| `availability` | A team member | `ready`, `on-task`, `on-break`, `elsewhere`, `signed-out` |

## Versioning

### `OMNI_PROTOCOL_VERSION`

The exact protocol version implemented by this package. The current value is `1` during
pre-release development.

### `Manifest.supportedProtocolVersions`

An adapter declares **every** version it can speak, not just the one it was compiled against:

```ts
supportedProtocolVersions: [1]        // v1 only
supportedProtocolVersions: [1, 2]     // can serve either agent application
```

### `negotiateProtocolVersion(adapterVersions, hostVersions?)`

Returns the highest version both sides support, or `undefined` when they share none. Omni must
refuse to connect on `undefined`; silently attempting partial compatibility is not permitted.

```ts
negotiateProtocolVersion([1, 2], [2, 3]);   // 2
negotiateProtocolVersion([1], [2]);         // undefined — refuse to connect
```

Omni negotiates the version before it creates an authentication session. The selected
`protocolVersion` is included in both `AuthenticationContext` and `ConnectContext` and remains
fixed for that sign-in, including transport reconnects. An adapter that advertises several versions
must use this value to select the corresponding contract behavior.

## Semantic types

This section is the registry for protocol-wide semantic aliases. Add an alias here when two values
share a primitive wire representation but have different domain meaning or validation rules. Use
the semantic name in every contract field rather than repeating the primitive type.

```ts
type IsoTimestamp = string;
type UserId = string;
type AssignmentId = string;
type DialId = string;
type DurationSeconds = number;
```

| Semantic type | Wire type | Meaning and constraints |
| --- | --- | --- |
| `IsoTimestamp` | `string` | An RFC-3339 timestamp with `Z` or an explicit numeric offset. Timezone-less values are invalid. It must pass the shared runtime validator. A JavaScript `Date` never crosses the protocol boundary. |
| `UserId` | `string` | A non-empty, opaque, stable identifier for a person, **issued by the provider** and drawn from the same directory as `AuthenticationState.identity.id`. It names agents and managers alike; the role is established by where the value appears, not by its type. Compare it exactly and only within one provider; do not parse it or infer meaning from its format. |
| `AssignmentId` | `string` | A non-empty, opaque identifier for one assignment, **issued by the provider**: unique within the provider and never reused while the provider is still speaking about it. Whether it is the platform's own handle passed through or one the adapter minted is the adapter's business. Omni scopes it with the provider ID -- see `assignmentKey()`. |
| `DurationSeconds` | `number` | A non-negative integer duration measured in seconds. |

### There is no Omni-wide user identity

Every person named in this protocol is named by the provider that reported them. Omni holds no
identifier of its own for an agent or a manager, and none crosses this boundary — not the
operating-system account, not a directory identity, not a licence.

So a `UserId` means nothing outside the provider that issued it. Provider A's
`history[].by` and provider B's team member `id` are unrelated strings that will
eventually collide, and one person on several providers has several identities that nothing here
pairs. Scope every user identifier with its provider ID before storing or comparing it, exactly as
`assignmentKey()` already does for tasks — see `userKey()` under **Utilities**.

## Shapes

Every data shape and published constant this contract names, declared once. The sections that
follow explain what each field means and when to send it; this is where a reader checks a name an
example uses.

Three method surfaces are not here — `Adapter`, `Connection` and `AuthenticationSession`. They are
defined by what they do rather than what they hold, and each has its own table: **Declaring an
adapter**, **Live connection**, and **Authenticating with a provider**.

### Channel and identity

```ts
type Channel = "voice" | "chat" | "email";

type TimeZone = string;

type User = {
  id: UserId;
  displayName: string;
  timeZone?: TimeZone;
};

type SignedInUser = User & { timeZone: TimeZone };

type Attribute = { key: string; value: string };
```

`Attribute` is the same key/value detail on a `Contact` and a `ScheduledActivity`. A task's
`attributes` are a different, typed shape — see `TaskAttribute`.

### Manifest

```ts
type AuthenticationMethod = "browser-sso" | "credentials";

type BrowserAccess = {
  mode: "allow-all" | "block-all";
  allowList?: string[];
  blockList?: string[];
};

type PersonalBrowserCapability = {
  access: BrowserAccess;
  accessAppliesTo: "initial-url" | "all-navigation";
};

type DialDestinations = "contacts-only" | "any-number";

type DialCapability = { destinations: DialDestinations };

type DialOutcome = "answered" | "busy" | "no-answer" | "unreachable" | "rejected" | "cancelled" | "unexplained";

type Phone = "softphone" | "hardphone";

type PhoneStatus = "ready" | "unregistered" | "do-not-disturb" | "off-hook";

type PhoneChannelState = "ringing" | "active" | "held";

type PhoneChannel = {
  state: PhoneChannelState;
  since: IsoTimestamp;
  assignmentId?: AssignmentId;
};

type PhoneState = {
  phone: Phone;
  status: PhoneStatus;
  muted?: true;
  since?: IsoTimestamp;
  channels?: PhoneChannel[];
};

type IdleCapabilities<C extends Channel = Channel> = {
  personalBrowser?: PersonalBrowserCapability;
  calendar?: true;
  contacts?: true;
  colleagueChat?: ColleagueChatCapability;
} & (C extends "voice"
  ? { dial?: DialCapability; scheduleCall?: DialCapability; cancelScheduledCall?: true; rescheduleCall?: true; callHistory?: true }
  : { dial?: never; scheduleCall?: never; cancelScheduledCall?: never; rescheduleCall?: never; callHistory?: never });

type Manifest<C extends Channel = Channel> = {
  id: string;
  displayName: string;
  channel: C;
  supportedProtocolVersions: number[];
  authenticationMethods: AuthenticationMethod[];
  idleCapabilities?: IdleCapabilities<C>;
  timeCheck?: true;
  orgLevels: LevelDeclaration[];
  dialOutcomes?: C extends "voice" ? DialOutcome[] : never;
  phones?: C extends "voice" ? Phone[] : never;
  phoneStatus?: C extends "voice" ? true : never;
  runningStepReports?: true;
  settleMs: number;
};
```

**Closed sets are string-literal unions, never `enum`.** A named constant is added only where the
wire value is not something to type at a call site. `BROWSER_ISOLATION_SCHEMES` is the one case,
with its union derived from the constant, as `TaskCommandName` is from `TASK_COMMAND_NAMES`.

These serialized strings are stable protocol values and must not be renamed or reused.

### Presentation

```ts
type LanguageTag = string; // BCP 47: "en", "hi", "en-IN"
type LocalizedText = Readonly<Record<LanguageTag, string>>;

type TaskPhaseLabels = Readonly<Partial<Record<TaskPhase, LocalizedText>>>;
type HistoryStepLabels = Readonly<Partial<Record<HistoryStep, LocalizedText>>>;

type TaskTypePresentation = {
  singular: LocalizedText;
  plural: LocalizedText;
  referenceLabel?: LocalizedText;
};

type Labels = {
  phases?: TaskPhaseLabels;
  historySteps?: HistoryStepLabels;
  taskTypes?: Readonly<Record<string, TaskTypePresentation>>;
};
```

### Authentication and connection

```ts
type SecretStore = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

type AuthenticationContext = {
  protocolVersion: number;
  sessionId: string;
  timeZone: TimeZone;
  languages: readonly LanguageTag[];
  phone?: Phone;
  redirectUri?: string;
  secrets: SecretStore;
  signal?: AbortSignal;
  log?: (entry: unknown) => void;
};

type ListeningMode = "listen" | "coach" | "join-call";

type UserCapabilities = {
  breaks?: true;
  preferences?: AgentPreference[];
  lead?: LeadCapabilities;
  nextCall?: true;
};

type LeadCapabilities = {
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
};

type AuthenticationState =
  | { status: "signed-out" }
  | { status: "authenticating" }
  | { status: "authenticated"; identity: SignedInUser; capabilities: UserCapabilities; expiresAt?: IsoTimestamp }
  | { status: "refreshing"; identity: SignedInUser; capabilities: UserCapabilities }
  | { status: "expired"; identity?: SignedInUser; failure?: AuthenticationFailure }
  | { status: "terminated"; by: UserId | "provider"; identity?: SignedInUser; failure: AuthenticationFailure & { retryable: false } };

type AuthenticationFailure = {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
  field?: string;
};

type HostAudioUnavailableReason = "no-device" | "denied" | "not-asked" | "in-use" | "lost";
type HostOutputUnavailableReason = "no-device" | "lost";

type MutedBy = "host" | "station";

type HostMute = "stream" | "station";

type HostAudioInput =
  | ({ status: "available"; localAudio: MediaStream } & ({ flowing: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  | { status: "unavailable"; reason: HostAudioUnavailableReason; failure: ProtocolFailure };

type HostAudioOutput =
  | ({ status: "available" } & ({ flowing?: true; mutedBy?: never } | { flowing: false; mutedBy: MutedBy }))
  | { status: "unavailable"; reason: HostOutputUnavailableReason; failure: ProtocolFailure };

type UrlVisibility = "full" | "domain" | "hidden";

type RecordingAction = "start" | "pause" | "resume" | "stop" | "cancel";
const RECORDING_ACTIONS = ["start", "pause", "resume", "stop", "cancel"] as const satisfies readonly RecordingAction[];
interface RecordingActions {
  start?: true;
  pause?: true;
  resume?: true;
  stop?: true;
  cancel?: true;
}
type RecordingSide = "party" | "agent";
type RecordingStatus = "starting" | "recording" | "paused" | "not-recording" | "unknown";
type RecordingPausedReason = "requested" | "sensitive-details";
type RecordingUnknownReason = "recorder-unreachable" | "unsettled";
type Recording = { id: string; follows: RecordingSide } & (
  | { status: "starting" | "recording" | "not-recording"; reason?: never }
  | { status: "paused"; reason: RecordingPausedReason }
  | { status: "unknown"; reason: RecordingUnknownReason }
);
type RecordingCommand = { type: "recording" } & (
  | { action: "start"; follows: RecordingSide; recordingId?: never }
  | { action: "pause" | "resume" | "stop" | "cancel"; recordingId: string; follows?: never }
);
type HostReport = {
  online: boolean;
  audio?: {
    input: HostAudioInput;
    output: HostAudioOutput;
  };
};

type HostGuarantees = {
  browserUrlVisibility?: true;
  personConsent?: true;
  muteUnavailableOnHold?: true;
};

type Host = {
  guarantees: HostGuarantees;
  mute?: HostMute;
  report(): HostReport;
  subscribe(listener: (report: HostReport) => void): Unsubscribe;
};

type SessionStore = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

type ConnectContext = {
  protocolVersion: number;
  sessionId: string;
  autoAcceptTasks: boolean;
  timeZone: TimeZone;
  languages: readonly LanguageTag[];
  store: SessionStore;
  phone?: Phone;
  host: Host;
  signal?: AbortSignal;
  log?: (entry: unknown) => void;
  transportStatus?: (update: { status: "connecting"; message?: string }) => void;
} & (
  | { phone: "softphone"; host: { mute: HostMute } }
  | { phone?: "hardphone"; host: { mute?: never } }
);

type TransportStatus = "connecting" | "active" | "error";

type CredentialField = {
  name: string;
  label: string;
  type: "text" | "password";
  required?: boolean;
  autocomplete?: string;
};

type AuthenticationChallenge =
  | { flowId: string; method: "browser-sso"; authorizationUrl: string; browser: "system" | "omni" }
  | { flowId: string; method: "credentials"; fields: CredentialField[] };

type StartAuthenticationRequest =
  | { requestId: string; method: "browser-sso" }
  | { requestId: string; method: "credentials" };

type StartAuthenticationResult =
  | { status: "interaction-required"; challenge: AuthenticationChallenge }
  | { status: "rejected"; failure: AuthenticationFailure };

type CompleteAuthenticationRequest =
  | { method: "browser-sso"; callbackUrl: string; flowId?: never }
  | { flowId: string; method: "credentials"; values: Readonly<Record<string, string>> };

type CompleteAuthenticationResult =
  | { status: "authenticated"; identity: SignedInUser; capabilities: UserCapabilities; expiresAt?: IsoTimestamp }
  | { status: "rejected"; failure: AuthenticationFailure };

type AuthenticationActionResult =
  | { status: "applied" }
  | { status: "failed"; failure: AuthenticationFailure };

type Unsubscribe = () => void;

type AuthenticationSession = {
  state(): AuthenticationState | Promise<AuthenticationState>;
  subscribe(listener: (state: AuthenticationState) => void): Unsubscribe;
  start(request: StartAuthenticationRequest): Promise<StartAuthenticationResult>;
  complete(request: CompleteAuthenticationRequest): Promise<CompleteAuthenticationResult>;
  cancelAuthentication(flowId: string): Promise<AuthenticationActionResult>;
  signOut(): Promise<AuthenticationActionResult>;
  close(): Promise<void>;
};
```

### Provider state

```ts
type PreferenceId = "hold" | `skill:${string}`;

type SetBy = Level | "provider";

type Resolved = {
  setBy: SetBy;
  lockedBy?: Level;
  reason?: string;
};

type AgentPreference = Resolved & {
  id: PreferenceId;
  label: string;
  enabled: boolean;
};

type SetPreferenceRequest =
  | { id: PreferenceId; enabled: boolean }
  | { id: PreferenceId; inherit: true };

type HistoryReport = { assignmentId: AssignmentId; at: IsoTimestamp } & (
  | { step: "muted"; mutedBy: MutedBy }
  | { step: Exclude<HistoryStep, "muted">; mutedBy?: never }
) & (
  | { ended: true; seconds: DurationSeconds }
  | { ended?: never; seconds?: DurationSeconds }
);

type HistoryReportResult =
  | { status: "recorded"; at: IsoTimestamp }
  | { status: "failed"; failure: ProtocolFailure };

type PreferenceResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

type Snapshot<C extends Channel = Channel> = {
  transport: TransportStatus;
  sessionId: string;
  textLanguage: LanguageTag;
  providerTime?: IsoTimestamp;
  break: BreakState;
  tasks: Task<C>[];
  contacts?: ContactEntry[];
  calendar?: ScheduledActivity[];
  colleagueChat?: ColleagueChat;
  shift?: Shift;
  skills?: Skills;
  demand?: Demand;
  phone?: PhoneState;
  nextCall?: NextCallRequest;
  linedUp?: LinedUpCall;
  team?: TeamMembers;
  labels?: Labels;
};

type AgentCapacity = {
  count: number; // absolute ceiling, zero or more; zero is stopped by the agent application
};

type CapacityResult = { status: "applied" };
```

### Idle contributions

```ts
type Contact = {
  name?: string;
  number?: string | LockedNumber;
  numberMask?: NumberMask;
  email?: Lockable<string>;
  attributes?: Attribute[];
};

type LockedNumber = Locked & {
  lastDigits?: string;
};

type NumberMask = {
  visibleDigits: number;
};

type ContactEntry = Contact & {
  id: string;
};

type ScheduledActivity = {
  id: string;
  title: string;
  startsAt: IsoTimestamp;
  endsAt?: IsoTimestamp;
  party?: Contact;
  attributes?: Attribute[];
  canCancel?: true;
  canReschedule?: true;
};

type CallTarget =
  | { destination: string; pastCallId?: never; contactId?: never }
  | { pastCallId: string; destination?: never; contactId?: never }
  | { contactId: string; destination?: never; pastCallId?: never };

type DialRequest = { dialId: DialId } & CallTarget;

type DialResult =
  | { status: "dialling"; dialId: DialId }
  | { status: "failed"; failure: ProtocolFailure };

type ScheduleCallRequest = CallTarget & {
  at: IsoTimestamp;
  note?: string;
};

type ScheduleCallResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

type CancelScheduledCallRequest = {
  activityId: string;
};

type RescheduleCallRequest = {
  activityId: string;
  at: IsoTimestamp;
};

type ScheduledCallChangeResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };

type CallDirection = "inbound" | "outbound";

type PastCall = {
  id: string;
  direction?: CallDirection;
  party: Contact;
  startedAt: IsoTimestamp;
  answered?: boolean;
  talkSeconds?: number;
};

type CallHistoryRequest = {
  since: IsoTimestamp;
  before?: string;
  limit: number;
};

type CallHistoryResult =
  | { status: "page"; calls: PastCall[]; next?: string }
  | { status: "failed"; failure: ProtocolFailure };
```

### Task capabilities

```ts
type OutcomeCode = { id: string; label: string; group?: string };

type OutcomeRules = {
  required?: boolean;
  notes?: "required" | "optional" | "none";
  codes?: OutcomeCode[];
};

type AddToCallCapability = {
  destinations: DialDestinations;
  contactIds?: string[];
};

type CustomCapability = {
  id: string;
  ui: {
    control: "button" | "toggle" | "menu-item";
    label: string;
    placement: "primary" | "secondary" | "overflow";
    render: "inline" | "page";
  };
  prompt?: { fields: CredentialField[] };
};

type SharedTaskCapabilities = {
  browsers?: true;
  outcomes?: true | OutcomeRules;
  custom?: CustomCapability[];
};

type TaskCapabilities<C extends Channel = Channel> =
  C extends "voice"
    ? SharedTaskCapabilities & {
        decline?: Lockable<true>;
        hold?: Lockable<true>;
        endCall?: Lockable<true>;
        terminateCall?: Lockable<true>;
        connectBack?: Lockable<true>;
        schedule?: Lockable<true>;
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
          endChat?: Lockable<true>;
          typing?: Lockable<true>;
          internalNotes?: Lockable<true>;
          attachments?: Lockable<AttachmentsCapability>;
          transfer?: Lockable<TaskContactsCapability>;
          invite?: Lockable<TaskContactsCapability>;
          savedReplies?: SavedReply[];
        }
      : SharedTaskCapabilities & {
          decline?: Lockable<true>;
          schedule?: Lockable<true>;
          replyAll?: Lockable<true>;
          forward?: Lockable<ForwardCapability>;
          internalNotes?: Lockable<true>;
          attachments?: Lockable<AttachmentsCapability>;
          transfer?: Lockable<TaskContactsCapability>;
          savedReplies?: SavedReply[];
        };
```

The channel arms are why `Task<"email">` rejects `hold` at compile time rather than at runtime.

### Task workspace

```ts
const BROWSER_ISOLATION_SCHEMES = {
  PROVIDER_NAME__ASSIGNMENT_ID__TAB_NAME: "ProviderName.AssignmentId.TabName",
  TAB_NAME: "TabName",
  PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME: "ProviderName.TaskTypeName.TabName",
  PROVIDER_NAME__TAB_NAME: "ProviderName.TabName",
  PROVIDER_NAME__TASK_TYPE_NAME: "ProviderName.TaskTypeName",
  TASK_TYPE_NAME__TAB_NAME: "TaskTypeName.TabName",
} as const;

type BrowserIsolationScheme =
  (typeof BROWSER_ISOLATION_SCHEMES)[keyof typeof BROWSER_ISOLATION_SCHEMES];

type Browser = {
  id: string;
  name: string;
  url: string;
};

type TaskBrowser = Browser & {
  purpose: string;
  urlVisibility?: UrlVisibility;
} & (
  | { sharedProfile: false; isolationScheme?: never }
  | { sharedProfile: true; isolationScheme: BrowserIsolationScheme }
);

type PersonalBrowser = Browser;

type BrowserProfileKeyInput = {
  providerId: string;
  assignmentId: AssignmentId;
  taskType: string;
  browser: TaskBrowser;
};
```

That union is what makes a reusing browser with no scheme fail to compile rather than inherit a
default — see **Choosing an isolation scheme** in `guide/agent.md`.

### Task

```ts
type TaskPhase =
  | "pending"
  | "confirmed"
  | "preview"
  | "in-progress"
  | "paused"
  | "completing";

type CompletionMode = "agent-command" | "provider-automatic";

type ExternalClosure = {
  system?: string;
};

type LentFrom = {
  name: string;
};

type TaskAttributeBase = {
  key: string;
  label?: string;
};

type TaskAttribute = TaskAttributeBase & (
  | { type: "text"; value: string }
  | { type: "contact"; party: Contact }
  | { type: "timestamp"; at: IsoTimestamp }
);

type HistoryStep =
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

type TaskHistory = {
  steps: TaskHistoryStep[];
  interactionSeconds?: DurationSeconds;
  holdSeconds?: DurationSeconds;
  queueSeconds?: DurationSeconds;
  transfers?: number;
};

type TaskHistoryStep = {
  step: HistoryStep;
  at: IsoTimestamp;
  dialId?: DialId;
  contactId?: string;
  outcome?: DialOutcome;
  seconds?: DurationSeconds;
  by?: UserId;
  mutedBy?: MutedBy;
};

type HistorySpan = {
  step: HistoryStep;
  at: IsoTimestamp;
  entries: TaskHistoryStep[];
};

type TaskCompletion =
  | { completionMode: "agent-command"; wrapAllowance?: DurationSeconds }
  | { completionMode: "provider-automatic"; wrapAllowance: DurationSeconds };

type OnCallRole = "party" | "agent" | "added";

type OnCallStage = "ringing" | "joined";

type OnCall = { since: IsoTimestamp; held?: true } & (
  | { role: "party"; dialId?: never; stage?: never }
  | { role: "party"; stage: OnCallStage; dialId?: DialId }
  | { role: "agent"; userId: UserId; coaching?: true }
  | { role: "added"; contactId: string; stage: OnCallStage; dialId?: DialId; label?: string; consulting?: true }
);

type TaskLeadAssist = { note?: string; since: IsoTimestamp } & (
  | { stage: "requested"; leadId?: never }
  | { stage: "joined"; leadId: UserId }
);

type TaskTakenOver = {
  memberId: UserId;
  since: IsoTimestamp;
};

type Level = string;

type LevelDeclaration = {
  id: Level;
  label: LocalizedText;
};

type Locked = {
  lockedBy: Level;
  reason?: string;
};

type Lockable<T> = T | Locked;

type TaskAudioState = "started" | "ended";

type CapabilitySource = "queue" | "dialer" | "nobody" | "not-yet-read";

type Task<C extends Channel = Channel> = {
  assignmentId: AssignmentId;
  title: string;
  channel: C;
  taskType: string;
  capabilities: TaskCapabilities<C>;
  capabilitySource: CapabilitySource;
  browsers: TaskBrowser[];
  party?: Contact;
  phase: TaskPhase;
  acceptance?: AcceptanceMode;
  expiresInSeconds?: DurationSeconds;
  previewEndsInSeconds?: DurationSeconds;
  atDeadline?: PreviewDeadline;
  wrapEndsInSeconds?: DurationSeconds;
  wrapOverSeconds?: DurationSeconds;
  completingSince?: IsoTimestamp;
  externalClosure?: ExternalClosure;
  reference?: string;
  lentFrom?: LentFrom;
  attributes?: TaskAttribute[];
  history?: TaskHistory;
} & TaskCompletion & (
  C extends "voice"
    ? { direction: CallDirection; recordings?: Recording[]; onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState; conversation?: never }
    : C extends "chat"
      ? { direction?: never; recordings?: never; onCall?: never; leadAssist?: never; takenOver?: never; audio?: never; conversation: ChatConversation }
      : { direction?: never; recordings?: never; onCall?: never; leadAssist?: never; takenOver?: never; audio?: never; conversation: EmailConversation }
);

type PreviewDeadline = "provider-dials" | "host-dials" | "waits";

type AcceptanceMode =
  | "no-preference"
  | "consent"
  | "automatic"
  | "device";

type TaskOutcome =
  | { type: "completed"; by: "agent" | "provider" }
  | { type: "taken-over"; leadId: UserId }
  | { type: "cancelled"; by: "agent" | "provider" | "party"; reason?: string }
  | { type: "expired"; phase: "pending" | "confirmed" }
  | { type: "transferred"; contactId?: string }
  | { type: "failed"; failure: ProtocolFailure };
```

### Task commands

```ts
const TASK_COMMAND_NAMES = {
  voice: [
    "accept",
    "decline",
    "dial",
    "hold",
    "resume",
    "end-call",
    "terminate-call",
    "connect-back",
    "lead-assist",
    "add-to-call",
    "remove-from-call",
    "new-call",
    "recording",
    "schedule",
    "complete",
  ],
  chat: ["accept", "decline", "hold", "resume", "schedule", "send", "typing", "mark-read", "end-chat", "transfer", "invite", "complete"],
  email: ["accept", "decline", "schedule", "send", "mark-read", "transfer", "complete"],
} as const;

type TaskCommandName<C extends keyof typeof TASK_COMMAND_NAMES> =
  (typeof TASK_COMMAND_NAMES)[C][number];

type OutcomePayload = { outcome?: string; notes?: string };

type VoiceTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | { type: "dial"; dialId: DialId }
  | { type: "hold" }
  | { type: "resume" }
  | { type: "end-call" }
  | { type: "terminate-call" }
  | { type: "connect-back"; dialId: DialId }
  | ScheduleCommand
  | { type: "lead-assist"; action: "request"; note?: string }
  | { type: "lead-assist"; action: "cancel" }
  | { type: "add-to-call"; dialId: DialId; contactId: string; number?: never }
  | { type: "add-to-call"; dialId: DialId; number: string; contactId?: never }
  | { type: "remove-from-call"; contactId: string; party?: never }
  | { type: "remove-from-call"; party: true; contactId?: never }
  | { type: "new-call"; dialId: DialId; contactId: string; number?: never }
  | { type: "new-call"; dialId: DialId; number: string; contactId?: never }
  | RecordingCommand
  | ({ type: "complete" } & OutcomePayload);

type ScheduleCommand = { type: "schedule"; at: IsoTimestamp; note?: string };

type ChatTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | { type: "hold" }
  | { type: "resume" }
  | ScheduleCommand
  | ChatSendCommand
  | { type: "typing"; typing: boolean }
  | { type: "mark-read"; upTo: string }
  | { type: "end-chat" }
  | { type: "transfer"; contactId: string; note?: string }
  | { type: "invite"; contactId: string }
  | ({ type: "complete" } & OutcomePayload);

type ChatSendCommand = {
  type: "send";
  sendId: SendId;
  text: string;
  internal?: true;
  attachmentIds?: string[];
  savedReplyId?: string;
};

type EmailTaskCommand =
  | { type: "accept" }
  | { type: "decline" }
  | ScheduleCommand
  | EmailSendCommand
  | { type: "mark-read"; upTo: string }
  | { type: "transfer"; contactId: string; note?: string }
  | ({ type: "complete" } & OutcomePayload);

type EmailSendCommand = {
  type: "send";
  sendId: SendId;
  text: string;
  html?: string;
  attachmentIds?: string[];
  savedReplyId?: string;
} & (
  | { internal: true; mode?: never; inReplyTo?: never; to?: never; cc?: never }
  | { mode: "reply" | "reply-all"; inReplyTo: string; cc?: EmailAddress[]; internal?: never; to?: never }
  | { mode: "forward"; inReplyTo: string; to: EmailAddress[]; cc?: EmailAddress[]; internal?: never }
);

type CustomTaskCommand = { type: "custom"; name: string; [key: string]: unknown };

type TaskCommand<C extends Channel = Channel> =
  | (C extends "voice" ? VoiceTaskCommand : C extends "chat" ? ChatTaskCommand : EmailTaskCommand)
  | CustomTaskCommand;

type TaskCommandRequest<C extends Channel = Channel> = {
  assignmentId: AssignmentId;
  command: TaskCommand<C>;
};

type TaskCommandResult =
  | { status: "applied" }
  | { status: "dialling"; dialId: DialId }
  | { status: "sent"; message: TaskMessage }
  | { status: "failed"; failure: ProtocolFailure };
```

A `send`, on a chat or an email, is the one command answered `sent`, with the message as stored;
see **Sending** in `guide/chat.md` and **Replying and forwarding** in `guide/email.md`. Its answer
is held with `validateSendResult`, every other command's with `validateResult`.

### Who decides what an agent may do

An agent computer has two managers, not one. **The queue** — the line of work a task arrives on — is
owned by whoever runs it and **allows** a set of capabilities: hold, connect back, dial, add to call,
whether the number is visible, the actions it offers, the skills it needs. **The people** are
managed through the organisation's structure — a team, a location, the organisation itself, in
whatever combination the structure defines for a person — and **decide** per capability within
what the queue allows: on for everyone, off for everyone, or left to the person. What you do to
your team is a **policy**; what you do to yourself is a **preference**. A person belongs to one
team and many queues, so a policy applies across every queue the person works.

**The provider resolves; the protocol carries the result and who decided.** The structure's levels
are the provider's ladder: each level states only what it sets, an enforcing policy at a level above
the person settles the value for everyone below it, and where nothing enforces the most specific
level that says anything wins. The protocol names a level by the id the manifest declares for it and
never describes the chain between them: which levels a person passes through is the structure's to
know. Every provider states its whole ladder in `Manifest.orgLevels` — a typical organisation's is
`org`, `site`, `team`, `person` — each level with the label an agent computer shows, in the languages
its agents read. There is no default ladder. The ladder includes `person`, and it is the whole ladder: what the list carries is in force, and what it
leaves out does not exist — a structure with no site level declares `org`, `team`, `person`, and
`site` is refused on its wire. A declared level is one the provider's own store actually resolves
at: a label with no policy behind it decides nothing. `lockedBy` is any level in force except `person`, who never locks their own value;
`setBy` is any level in force, or `provider`, the protocol's word for "no level has said
anything and the provider's own configuration supplied the value". An agent application renders "who decided" from the
declared labels and needs no others, and validates every republished `authenticated` state
against them, not only the sign-in. What the wire carries is the resolution:

- **`lockedBy`** — a level above the person made this value theirs to keep. A person never locks
  their own value, and the queue is not a level: what the queue does not allow at all is absent.
- **`setBy`** — who stated the value as it stands: a level, the `person` themself, or
  `provider` where no level has said anything. Provenance, not a lock: a value that came from a
  broad level as a default is still the person's to change.

**On a task, a control the queue could allow may stand locked in its place.** `Task.capabilities`
is the effective set. What the queue does not allow is absent and nothing is shown. What the queue
allows and a level above the person locked is present as `{ lockedBy, reason? }` where the control's
value would be — `recording: { lockedBy: "team", reason: "Nobody on this team records" }` — and Omni
renders that control disabled, saying who decided. `lockedBy` is the discriminant: a value that carries it is the
lock, so nothing that can be locked — a directory, a number — may carry that key itself. A
contact's number and email are the same, since each identifies a person: where the queue says
the agent may not see it, the provider sends `{ lockedBy }` in its place. A locked number may carry
`lastDigits`, at most its last four digits, for the agent to recognise it by -- `{ lockedBy: "org",
lastDigits: "3210" }`, shown as `•••• 3210` (`contact.number.locked.lastDigits`); an email carries
none. The agent calls a locked number back by the past call or the contact it belongs to, never by
the number (**Idle actions** in `guide/voice.md`). A CRM link carries a token, never the value with a flag the agent computer is asked to honour.
**What the queue locks is locked on the whole task.** A number the agent may not see appears
nowhere else they read — not in the title, the reference, an attribute, a custom control's label,
or a browser URL the agent computer shows; a browser whose URL must carry it says `urlVisibility: "hidden"`.
The adapter is held to it. Given the values the queue locked, the validator refuses any other
field carrying one, digits compared as digits so no formatting hides them (`task.locked.leak`). A
conformance run whose tasks lock a party's number or email states those values in `lockedValues`.
An agent application never has the value and never asks. A name is not locked.

**The lock is per audience.** Who sees the number is the provider's choice for each copy of the
task: the member's, on their agent computer, and the leads', on the team member list. Hidden from the agent
and shown to the lead, shown to the agent and hidden from the lead, hidden from both, shown to
both -- any of the four, as the platform's policy says, and each copy is the provider's statement
to that audience. Each copy keeps its own lock whole: where the lead's copy locks the number,
nothing else on that copy carries it, exactly as on the member's (`task.locked.leak`, applied to a
member's tasks with the same `lockedValues`). What the queue provides rather than permits — browsers, outcomes, custom
controls — is content, and is never locked.

**A lead sets the team's policy from their team member list.** A user whose
capabilities include `lead` may `executeTeam({ command: { type: "set-policy", capability, setting } })`, where the provider offers policy control and says so by publishing `policies`,
with `on`, `off`, or `person`, for any task control, `dial`, or a skill — and only `hold`
and skills may be `person`; connect back and dial are the team's, on or off, within what the queue
allows. The team member list carries `policies` for such a session: every policy as it stands, who set it, and
`lockedBy` where a level above the team made it theirs to keep, which the lead sees and cannot
change — `set-policy` on it answers `failed` with `omni.capability-not-enabled`.

**What the team left to the person is the person's, and the provider keeps it.** The session's
`capabilities.preferences` lists every preference the person may hold — `hold`, a skill, keyed `skill:` and the id `Snapshot.skills` lists it under —
with where it stands and who set it: `setBy: "team"` while they inherit the team's default,
`"person"` once they have set their own, `"provider"` where no level has said anything. Nothing
is hidden for want of a row, and a preference a level above has since locked is listed with
`lockedBy`. `setPreference` is the person's act — `{ id, enabled }` to set their own, `{ id,
inherit: true }` to give it up and inherit again — answered `applied` and republished as a new
`authenticated` state when something changed, a state and not a flicker, as every republish of
`authenticated` is; and it is durable: the person's across sessions. A lead may also set a
person's preference from their own screen, which arrives the same way. A preference is keyed by
the capability's own name: effective in
`Task.capabilities`, set for the team in `policies`, left to the person in `preferences`. The
command `hold` acts on one call; the preference `hold` says whether the person wants the control
at all, and an agent application renders it in its settings, never as the button on a call. Mute is in none of
these ladders: the microphone is the agent application's, and nobody on the provider's side allows, locks or
keeps a choice about it. See **The station is the agent application's** in `guide/phone.md`.

## Breaks

```ts
type BreakStatus =
  | "not-requested"
  | "awaiting-approval"
  | "granted"
  | "starting-after-task"
  | "on-break";

type BreakReason = {
  id: string;
  label: string;
  group?: string;
  kind?: BreakKind;
  alwaysAvailable?: true;
  providerOnly?: true;
};

type BreakRequest = {
  reason?: string;
  reasonId?: string;
};

type PendingPrompt = {
  id: string;
  by: UserId;
  reasonId?: string;
  reason?: string;
  durationSeconds?: DurationSeconds;
  since: IsoTimestamp;
};

type MemberPendingPrompt = PendingPrompt & {
  declinedAt?: IsoTimestamp;
};

type PromptAnswer = { promptId: string; answer: "accepted" | "declined" };

type PromptAnswerResult =
  | { status: "answered" }
  | { status: "failed"; failure: ProtocolFailure };

type BreakState = {
  status: BreakStatus;
  canRequestBreak: boolean;
  requestUnavailableReason?: string;
  decisionReason?: string;
  retryRequestInSeconds?: DurationSeconds;
  reasons?: BreakReason[];
  type?: BreakType;
  activeReasonId?: string;
  ban?: Ban;
  since?: IsoTimestamp;
  reason?: string;
  pendingPrompt?: PendingPrompt;
};

type BreakType = "break" | "ban" | "tools-not-ready";

type Ban = {
  by: UserId | "provider";
  reason?: string;
  endsInSeconds?: DurationSeconds;
};


type BreakRequestResult =
  | { status: "requested" }
  | { status: "failed"; failure: ProtocolFailure };

type BreakCommitResult =
  | { status: "committed" }
  | { status: "failed"; failure: ProtocolFailure };

type BreakCancelResult =
  | { status: "cancelled" }
  | { status: "failed"; failure: ProtocolFailure };

type BreakEndResult =
  | { status: "ended" }
  | { status: "failed"; failure: ProtocolFailure };

type NextCallRequest = {
  since: IsoTimestamp;
};

type LinedUpCall = {
  party?: Contact;
  queue?: string;
  queuedSince?: IsoTimestamp;
  since: IsoTimestamp;
  release?: true;
};

type NextCallResult =
  | { status: "requested" }
  | { status: "failed"; failure: ProtocolFailure };

type NextCallCancelResult =
  | { status: "cancelled" }
  | { status: "failed"; failure: ProtocolFailure };

type LinedUpReleaseResult =
  | { status: "released" }
  | { status: "failed"; failure: ProtocolFailure };
```

### Team

```ts
type TeamMemberAvailability = "ready" | "on-task" | "on-break" | "elsewhere" | "banned" | "tools-not-ready" | "signed-out";

type TeamMember = {
  id: UserId;
  availability: TeamMemberAvailability;
  since?: IsoTimestamp;
  breakReasonId?: string;
  break?: Extract<BreakStatus, "awaiting-approval" | "granted" | "starting-after-task">;
  tasks?: MemberTask[];
  listening?: MemberListening[];
  shift?: Shift;
  request?: MemberRequest;
  phone?: PhoneState;
  nextCall?: NextCallRequest;
  linedUp?: LinedUpCall;
  pendingPrompt?: MemberPendingPrompt;
  ban?: Ban;
};

type MemberRequest = {
  assignmentId: AssignmentId;
  note?: string;
  since: IsoTimestamp;
};

type MemberTask<C extends Channel = Channel> = {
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
  wrapOverSeconds?: DurationSeconds;
  completingSince?: IsoTimestamp;
} & (C extends "voice"
  ? { onCall?: OnCall[]; leadAssist?: TaskLeadAssist; takenOver?: TaskTakenOver; audio?: TaskAudioState }
  : { onCall?: never; leadAssist?: never; takenOver?: never; audio?: never });

type MemberListening = {
  leadId: UserId;
  assignmentId: AssignmentId;
  mode: ListeningMode;
  since: IsoTimestamp;
};

type ShiftEventKind = "signed-in" | "signed-out" | "break-started" | "break-ended";

type ShiftEvent = {
  at: IsoTimestamp;
  kind: ShiftEventKind;
};

type ShiftFigure = "talk" | "hold" | "break" | "ban" | "tools-not-ready" | "wrap" | "preview" | "ring" | "signed-in";

type ShiftBreak = {
  reasonId: string;
  seconds: DurationSeconds;
  count?: number;
};

type ShiftRunning = {
  figure: ShiftFigure;
  since: IsoTimestamp;
};

type AgentSkill = {
  id: string;
  name: string;
  waiting?: number;
  longestWaitSeconds?: DurationSeconds;
};

type Skills = {
  skills: AgentSkill[];
  waiting?: number;
};

type QueueStaffing = Partial<Record<Exclude<TeamMemberAvailability, "signed-out">, number>>;

type DemandQueue = {
  id: string;
  name: string;
  waiting?: number;
  longestWaitSeconds?: DurationSeconds;
  staffing?: QueueStaffing;
};

type Demand = {
  queues: DemandQueue[];
};

type Shift = {
  signedInAt: IsoTimestamp;
  signedOutAt?: IsoTimestamp;
  talkSeconds?: DurationSeconds;
  holdSeconds?: DurationSeconds;
  breakSeconds?: DurationSeconds;
  breaks?: ShiftBreak[];
  banSeconds?: DurationSeconds;
  toolsNotReadySeconds?: DurationSeconds;
  wrapSeconds?: DurationSeconds;
  previewSeconds?: DurationSeconds;
  ringSeconds?: DurationSeconds;
  signedInSeconds?: DurationSeconds;
  tasksHandled?: number;
  tasksMissed?: number;
  averageHandleSeconds?: DurationSeconds;
  approximate?: true;
  running?: ShiftRunning[];
  events?: ShiftEvent[];
};

type TeamMembers = {
  members: TeamMember[];
  policies?: TeamPolicies;
};

type PolicyKey =
  | Exclude<keyof TaskCapabilities<"voice">, keyof SharedTaskCapabilities>
  | Exclude<keyof TaskCapabilities<"chat">, keyof SharedTaskCapabilities | "savedReplies">
  | Exclude<keyof TaskCapabilities<"email">, keyof SharedTaskCapabilities | "savedReplies">
  | "dial"
  | `skill:${string}`;

type TeamPolicySetting = "on" | "off" | "person";

type TeamPolicy = Resolved & {
  setting: TeamPolicySetting;
};

type TeamPolicies = Partial<Record<PolicyKey, TeamPolicy>>;

type TeamPolicyCommand = { type: "set-policy"; capability: PolicyKey; setting: TeamPolicySetting };

type TeamFeatureCommand = { type: "lead-features"; enabled: boolean };

type TeamCallCommand =
  | { type: "join"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "decline"; memberId: UserId; assignmentId?: AssignmentId; reason?: string }
  | { type: "listen"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "coach"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "join-call"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "leave"; memberId: UserId; assignmentId?: AssignmentId }
  | { type: "take-over-call"; memberId: UserId; assignmentId?: AssignmentId };

type TeamBreakCommand =
  | { type: "decide-break-request"; memberId: UserId; decision: "granted" | "denied"; reason?: string }
  | { type: "set-break-policy"; policy: "approval-required" | "automatically-approved" | "requests-suspended" }
  | { type: "prompt-break"; memberId: UserId; reasonId?: string; reason?: string; durationSeconds?: DurationSeconds }
  | { type: "withdraw-prompt"; memberId: UserId }
  | { type: "ban"; memberId: UserId; reason?: string; durationSeconds?: DurationSeconds }
  | { type: "lift-ban"; memberId: UserId };

type TeamCommand = TeamFeatureCommand | TeamBreakCommand | TeamCallCommand | TeamPolicyCommand;

type TeamCommandRequest = {
  command: TeamCommand;
};

type TeamCommandResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };
```

### Audio

```ts
type CallAudio = {
  remoteAudio: MediaStream;
  setMuted(muted: boolean): void;
  close(): void;
};

type OpenAudioResult =
  | { status: "opened"; audio: CallAudio }
  | { status: "unavailable"; failure: ProtocolFailure };

type OpenAudioRequest = {
  assignmentId: AssignmentId;
  localAudio?: MediaStream;
};
```

### Messages

Colleague chat, a chat task and an email task carry messages the same way: one message shape,
one send identity, one way back through the past. A task's messages share the rest too: who wrote
them (`MessageSender`), their files (`MessageAttachment`, `getAttachment`, `uploadAttachment`),
saved replies, whom the work may go to (`TaskContactsCapability`), and what every conversation
states (`ConversationBase`): `unread`, a whole number, 0 or more (`conversation.unread`), and
`waitingSince`, since when the party's latest message has waited for a reply
(`conversation.waitingSince`), counted on the provider's clock. `guide/chat.md` and
`guide/email.md` say how each channel uses them.

```ts
type SendId = string;

type MessageBase = {
  id: string;
  sentAt: IsoTimestamp;
  text: string;
  language?: LanguageTag;
  sendId?: SendId;
};

type MessagesPageRequest = {
  before?: string;
  limit: number;
};

type MessagesPage<M> =
  | { status: "page"; messages: M[]; next?: string }
  | { status: "failed"; failure: ProtocolFailure };

type MessageSender =
  | { role: "party" }
  | { role: "agent"; userId: UserId }
  | { role: "bot"; name?: string }
  | { role: "system" };

type MessageAttachment = {
  id: string;
  name: string;
  bytes?: number;
  mediaType?: string;
};

type SavedReply = {
  id: string;
  label: string;
  text: string;
  group?: string;
};

type AttachmentsCapability = {
  send?: true;
  maxBytes?: number;
  mediaTypes?: string[];
};

type TaskContactsCapability = {
  contactIds: string[];
};

type TaskMessagesRequest = MessagesPageRequest & {
  assignmentId: AssignmentId;
};

type AttachmentRequest = {
  assignmentId: AssignmentId;
  attachmentId: string;
};

type AttachmentResult =
  | { status: "ready"; url: string; expiresAt?: IsoTimestamp }
  | { status: "failed"; failure: ProtocolFailure };

type UploadRequest = {
  assignmentId: AssignmentId;
  name: string;
  mediaType: string;
  data: ArrayBuffer;
};

type UploadResult =
  | { status: "uploaded"; attachmentId: string }
  | { status: "failed"; failure: ProtocolFailure };

type ConversationBase = {
  unread: number;
  waitingSince?: IsoTimestamp;
};

type TaskMessage<C extends Channel = Channel> =
  C extends "chat" ? ChatMessage : C extends "email" ? EmailMessage : never;
```

Every chat and email task the agent holds carries its `conversation` (`conversation.required`),
and no voice task does (`conversation.channel`). A lead's copy of a member's task leaves it out.

A page is newest first. `limit` is the most messages to return, 1 or more. `before` is the
previous page's `next`, passed back untouched, and the newest page has none. `next` is absent on
the last page. Every send carries a fresh `sendId`, and the message as stored carries it back, so
the agent application matches its own message wherever it arrives. A send whose result is unknown
is not retried; see **An unsettled result is unknown, and unknown is not retried**.

### Events

```ts
type SummaryMetric = { id: string; label: LocalizedText; value: string };

type QueueSummary = {
  title: LocalizedText;
  subtitle?: LocalizedText;
  waitingCount: number;
  updatedAt: IsoTimestamp;
  metrics?: SummaryMetric[];
};

type TransportRecovery = "reconnect" | "reauthenticate" | "displaced";

type ProviderEvent<C extends Channel = Channel> =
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
  | { type: "dial-outcome"; dialId: DialId; outcome: DialOutcome; assignmentId?: AssignmentId; contactId?: string; reason?: string }
  | { type: "announcement"; text: string; html?: string; announcedAt: IsoTimestamp; expiresAt?: IsoTimestamp }
  | { type: "queue-summary"; summary: QueueSummary }
  | { type: "diagnostic"; expected: string; observed: string; assignmentId?: AssignmentId }
  | { type: "team-updated"; team: TeamMembers }
  | { type: "team-member-updated"; member: TeamMember }
  | { type: "team-member-removed"; memberId: UserId }
  | { type: "team-policies-updated"; policies: TeamPolicies }
  | { type: "contacts-updated"; contacts: ContactEntry[] }
  | { type: "calendar-updated"; calendar: ScheduledActivity[] }
  | { type: "task-message"; assignmentId: AssignmentId; message: TaskMessage<C> }
  | { type: "colleagues-updated"; colleagues: UserId[] }
  | { type: "conversation-updated"; conversation: Conversation; message?: ColleagueMessage }
  | { type: "conversation-removed"; conversationId: ConversationId }
  | { type: "shift-updated"; shift: Shift }
  | { type: "skills-updated"; skills: Skills }
  | { type: "demand-updated"; demand: Demand }
  | { type: "phone-updated"; phone: PhoneState }
  | { type: "phone-changed"; phone: Phone }
  | { type: "next-call"; nextCall?: NextCallRequest }
  | { type: "lined-up"; linedUp?: LinedUpCall }
  | { type: "labels-updated"; labels: Labels };

type ProviderEventEnvelope<C extends Channel = Channel> = {
  id: string;
  sessionId: string;
  occurredAt: IsoTimestamp;
  event: ProviderEvent<C>;
};
```

### Adapter and connection

```ts
type Refusal = {
  artefact: "snapshot" | "event";
  envelopeId?: string;
  violations: ProtocolViolation[];
};

type ProviderTimeCheckRequest = { requestId: string };
type ProviderTimeCheckResult = {
  requestId: string;
  sessionId: string;
  clockId: string;
  providerTime: IsoTimestamp;
};

type Connection<C extends Channel = Channel> = {
  checkTime?(request: ProviderTimeCheckRequest): Promise<ProviderTimeCheckResult>;
  snapshot(): Snapshot<C> | Promise<Snapshot<C>>;
  subscribe(listener: (envelope: ProviderEventEnvelope<C>) => void): Unsubscribe;
  refused(report: Refusal): void;
  setCapacity(capacity: AgentCapacity): Promise<CapacityResult>;
  execute(request: TaskCommandRequest<C>): Promise<TaskCommandResult>;
  disconnect(): Promise<void>;

  getUserDetails?(ids: UserId[]): Promise<User[]>;
  dial?(request: DialRequest): Promise<DialResult>;
  scheduleCall?(request: ScheduleCallRequest): Promise<ScheduleCallResult>;
  cancelScheduledCall?(request: CancelScheduledCallRequest): Promise<ScheduledCallChangeResult>;
  rescheduleCall?(request: RescheduleCallRequest): Promise<ScheduledCallChangeResult>;
  getCallHistory?(request: CallHistoryRequest): Promise<CallHistoryResult>;
  getTaskMessages?(request: TaskMessagesRequest): Promise<MessagesPage<TaskMessage<C>>>;
  getAttachment?(request: AttachmentRequest): Promise<AttachmentResult>;
  uploadAttachment?(request: UploadRequest): Promise<UploadResult>;
  findColleagues?(request: ColleagueSearchRequest): Promise<ColleagueSearchResult>;
  sendColleagueMessage?(request: ColleagueSendRequest): Promise<ColleagueSendResult>;
  getColleagueMessages?(request: ColleagueMessagesRequest): Promise<MessagesPage<ColleagueMessage>>;
  markColleagueRead?(request: ColleagueReadRequest): Promise<ColleagueReadResult>;
  setColleagueTyping?(request: ColleagueTypingRequest): Promise<ColleagueTypingResult>;

  requestBreak?(request: BreakRequest): Promise<BreakRequestResult>;
  commitBreak?(): Promise<BreakCommitResult>;
  cancelBreak?(): Promise<BreakCancelResult>;
  endBreak?(): Promise<BreakEndResult>;
  answerPrompt?(answer: PromptAnswer): Promise<PromptAnswerResult>;
  requestNextCall?(): Promise<NextCallResult>;
  cancelNextCall?(): Promise<NextCallCancelResult>;
  releaseLinedUp?(): Promise<LinedUpReleaseResult>;

  executeTeam?(request: TeamCommandRequest): Promise<TeamCommandResult>;
  openAudio?(request: OpenAudioRequest): Promise<OpenAudioResult>;
  setPreference?(request: SetPreferenceRequest): Promise<PreferenceResult>;
  recordStep?(report: HistoryReport): Promise<HistoryReportResult>;
};

type Adapter<C extends Channel = Channel> = {
  manifest: Manifest<C>;
  createAuthenticationSession(context: AuthenticationContext): Promise<AuthenticationSession> | AuthenticationSession;
  connect(context: ConnectContext): Promise<Connection<C>>;
};
```

### Published constants

```ts
const ALLOWED_BROWSER_URL_SCHEMES = ["http:", "https:"] as const;

const IDLE_CAPABILITIES = ["dial", "scheduleCall", "cancelScheduledCall", "rescheduleCall", "personalBrowser", "calendar", "contacts", "callHistory", "colleagueChat"] as const;
type IdleCapability = (typeof IDLE_CAPABILITIES)[number];

const IDLE_CAPABILITY_UI = {
  dial: "Dialpad",
  scheduleCall: "Schedule a call",
  cancelScheduledCall: "Cancel a scheduled call",
  rescheduleCall: "Reschedule a call",
  personalBrowser: "Browser",
  calendar: "Calendar",
  contacts: "Contacts",
  callHistory: "Call history",
  colleagueChat: "Colleague chat",
} as const;

const BREAK_KINDS = [
  "short-break",
  "meal",
  "rest",
  "training",
  "coaching",
  "meeting",
  "administrative",
  "technical",
  "personal",
  "other",
] as const;

type BreakKind = (typeof BREAK_KINDS)[number];

const HISTORY_STEPS_WITH_A_PERSON = [
  "offered",
  "answered",
  "held",
  "muted",
  "transferred",
  "added",
  "unanswered",
] as const;

const OMNI_FAILURE_CODES = [
  "omni.not-authenticated",
  "omni.capability-not-enabled",
  "omni.assignment-not-found",
  "omni.destination-not-permitted",
  "omni.phone-not-permitted",
  "omni.rate-limited",
  "omni.unavailable",
  "omni.break-already-committed",
  "omni.recording-unsettled",
  "omni.on-hold",
  "omni.banned",
  "omni.tools-not-ready",
  "omni.prompt-gone",
  "omni.closing-externally",
  "omni.activity-not-found",
] as const;
type OmniFailureCode = (typeof OMNI_FAILURE_CODES)[number];
```

`HISTORY_STEPS_WITH_A_PERSON` is every `HistoryStep` except `arrived`, `self-service` and `queued`, which nobody
takes part in, and `callback-requested`, which is the caller's own choice in the queue. `historyStepExpectsAPerson()` tests membership.

### Failure and validation

```ts
type ProtocolFailure = {
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
};

interface ProtocolViolation {
  rule: string;
  path: string;
  message: string;
}
```

## Presentation labels

**Each customer's admin chooses the words its agents see, in each language it serves**, in the
provider, and the provider publishes them for the signed-in customer as `Snapshot.labels`,
replaced whole by `labels-updated` when the admin changes them. Customer A's agents may read *New
call* where customer B's read *Entered*, on the same adapter. The manifest carries no labels.
`labels` is omitted, or `labels-updated` carries `{}`, when the customer set nothing, and the agent
application shows the protocol's defaults: `DEFAULT_TASK_PHASE_LABELS`, `DEFAULT_HISTORY_STEP_LABELS`
and `DEFAULT_TASK_TYPE_PRESENTATION`. The defaults are English. Like every word the agent application
shows of its own -- its buttons, and the sentences this guide gives it -- the agent application
translates them into the agent's languages.

```ts
labels: {
  phases: { "in-progress": { en: "On Call", hi: "कॉल पर" } },
  historySteps: { arrived: { en: "New call", hi: "नई कॉल" }, queued: { en: "Waiting" } },
  taskTypes: { Support: { singular: { en: "Support call" }, plural: { en: "Support calls" }, referenceLabel: { en: "Case" } } },
}
```

`validateLabels(value, path?)` checks one on its own.

**Every word is per language.** Every label is a
`LocalizedText`: one text per BCP 47 language tag, as `{ en: "On Call", hi: "कॉल पर" }`. The agent
application finds the agent's language with `localizedText(text, languages)`, which tries each of
the agent's languages in order, the tag whole and then without its last subtag, so `hi-IN` finds
`hi`. When the provider wrote none of them, it returns nothing and the agent application shows its
own word; it never shows another language in their place. A single string is
refused (`labels.phases.label`, `labels.historySteps.label`,
`labels.taskTypes.singular`), as are an empty text (`….text`), a key that is not a language tag
(`….language`) and one language given twice in different case (`….language.unique`).

The values underneath never change: a customer renames only what its agents see.

### Renaming a phase

`labels.phases` renames the canonical `TaskPhase` values for the agent. It never adds a
phase or removes one (`labels.phases.phase`).

`TaskPhaseLabels` is `Partial`: renaming one phase keeps the default wording for the rest.

**A task is labelled by the provider that owns it**, from that provider's `labels` merged over its
channel defaults. Two adapters may word the same phase differently and each is right about its own
tasks: a call reads as the voice platform names it while a chat beside it reads as its own does.
How Omni words a view spanning several providers is Omni's concern, not a provider's.

### Naming the history steps

`labels.historySteps` words the `HistoryStep` values the way `labels.phases` words phases: per
step, per language, and partial, so a customer that calls `arrived` *Entered* restates nothing
else. It never adds a step; a provider's own stages that the protocol has no step for are not
labelled into existence (`labels.historySteps.step`).

`DEFAULT_HISTORY_STEP_LABELS` is what Omni shows when the customer words a step in none of the
agent's languages:

```ts
const DEFAULT_HISTORY_STEP_LABELS = {
  arrived: "Incoming call",
  "self-service": "Self-service",
  queued: "Queued",
  offered: "Offered",
  answered: "Answered",
  held: "On hold",
  muted: "Muted",
  transferred: "Transferred",
  added: "Added",
  unanswered: "No answer",
  "connected-back": "Called back",
  "callback-requested": "Callback requested",
} as const satisfies Readonly<Record<HistoryStep, string>>;
```

### `DEFAULT_TASK_PHASE_LABELS`

What Omni shows when the customer renames nothing.

```ts
const DEFAULT_TASK_PHASE_LABELS = {
  voice: {
    pending: "Offered",
    confirmed: "Accepted",
    preview: "Preview",
    "in-progress": "On Call",
    paused: "On Hold",
    completing: "Wrap-up",
  },
  chat: {
    pending: "Incoming Chat",
    confirmed: "Accepted",
    "in-progress": "In Chat",
    paused: "On Hold",
    completing: "Wrap-up",
  },
  email: {
    pending: "Assigned",
    confirmed: "Accepted",
    "in-progress": "Working",
    paused: "Set Aside",
    completing: "Wrap-up",
  },
} as const satisfies {
  // Preview is voice only.
  voice: Readonly<Record<TaskPhase, string>>;
  chat: Readonly<Record<Exclude<TaskPhase, "preview">, string>>;
  email: Readonly<Record<Exclude<TaskPhase, "preview">, string>>;
};
```

### Naming a kind of work

`TaskTypePresentation` says what one kind of work is called, in `labels.taskTypes`. Unlike
`labels.phases`, an entry **replaces the channel default outright** rather than merging.
`singular` and `plural` are required together.

### `DEFAULT_TASK_TYPE_PRESENTATION`

The per-channel fallback, used for any `taskType` the customer does not name.

```ts
const DEFAULT_TASK_TYPE_PRESENTATION = {
  voice: {
    singular: "Call",
    plural: "Calls",
    referenceLabel: "Call ID",
  },
  chat: {
    singular: "Chat",
    plural: "Chats",
    referenceLabel: "Chat ID",
  },
  email: {
    singular: "Email",
    plural: "Emails",
    referenceLabel: "Email ID",
  },
} as const satisfies Readonly<
  Record<"voice" | "chat" | "email", { singular: string; plural: string; referenceLabel: string }>
>;
```

### Naming task types

`channel` is too coarse for agent-facing names. A sales call and a support call are both `voice`,
but the customer may name them differently:

```ts
const taskTypes = {
  Sales: {
    singular: { en: "Sales call", hi: "सेल्स कॉल" },
    plural: { en: "Sales calls", hi: "सेल्स कॉल" },
    referenceLabel: { en: "Lead ID" },
  },
} satisfies Record<string, TaskTypePresentation>;
```

The map key is the exact `Task.taskType`. When no entry exists, Omni uses the provider
channel's entry in `DEFAULT_TASK_TYPE_PRESENTATION`. A mixed-channel list falls back to the words
"Task" and "Tasks" when its items do not share one label.

`referenceLabel` labels `Task.reference`; it does not label `assignmentId`. Omni shows a
reference only when both values are present.

**Supply it whenever the task type has references.** An entry replaces the channel default
outright, so naming a task type and omitting `referenceLabel` removes the reference from the
agent's view.

## Protocol contract rules

Ten rules govern protocol data and behavior.

### 1. The protocol is authoritative

Adapters conform to the protocol. The protocol does not conform to adapters.

### 2. Never report a value you cannot observe

Report only values the provider can observe. Omit an unknown optional value; if a required value is
unknown, do not publish the structure that requires it. Never substitute a default, placeholder,
or inference.

### 3. Omitted and empty are different claims

Omitting a field says *I cannot see this*. An empty value says *I looked, and there is nothing*.

Send whichever is true. An agent application renders them differently.

The same distinction applies to nested fields. Omit a nested field only when its value is unknown;
use an explicit empty value when the provider knows it contains nothing.

### 4. Presence is the permission

A capability authorizes a control the provider **chooses** to offer. Omni may offer or issue one
only where the corresponding capability is declared; an absent capability means unavailable, and
there is no separate permission flag.

The commands every task has are authorized by other fields the provider declared — a task that was
offered can be accepted, one in `preview` can be called, any task under `agent-command` and one
with a wrap under `provider-automatic` can be completed.
Nothing is issuable that the provider did not publish; only
which field says so varies. See **Which commands need a capability** in `guide/agent.md`.

### 5. Snapshots establish state; events report transactions

Snapshots establish and replace provider state when an agent signs in, reconnects, or resynchronises.

**A snapshot is the provider's answer, and an adapter that got no answer publishes nothing.** A
state read that answers unknown — a session not yet associated, a backend mid-failover — is not an
empty state: the adapter keeps what it holds, stays `connecting`, and publishes a snapshot only
once the provider has actually answered for this session, exactly as `connect()` may not resolve
before it can provide a meaningful one. Emptiness is stated, never inferred: a snapshot with no
work says `tasks: []`.

Events report completed transactions after that baseline. Nothing is missed while the connection
holds; when it drops, the reconnect snapshot re-establishes the baseline before any further event
is applied.

### 6. An unsettled result is unknown, and unknown is not retried

A settled result is a fact. A promise that rejects with no result means *unknown*: the provider
may have done it or not, and neither Omni nor an adapter on the agent's PC can find out in time to
make a repeat safe. Omni does not retry; if the agent acts again it is a new command.

On a persistent ordered transport there is only one way a command goes unsettled: the connection
went away underneath it. **An adapter that cannot settle a command has lost its transport, and
says so** — `transport-status` `connecting`, reconnect, snapshot — whichever channel the command
actually travelled on. An unsettled promise is therefore always followed by a snapshot, and that
snapshot is the answer; Omni waits for it rather than calling `snapshot()` itself. While the
transport is up, a result says the provider accepted the command, and the event that follows —
`task-updated`, `break-state` — says what it did.

**Classify on the rejection, never on a connection status published separately from it.** The
status is a report about the wire and races the rejection; the rejection is the event. A rejection
is never the provider's answer: an answer travels only as a resolved `{ status: "failed", failure }`,
and every rejection is transport loss, whatever the last `transport-status` said and whatever the
rejection carries.

A command therefore carries no key. The provider names the assignment, the member's request and the
member, and Omni refers to them by those names; **Omni never asks a provider to remember a name
Omni made up.**

A command is never repeated without a person deciding to.

An agent dials. The provider places the call and the `dialling` answer is lost. Omni shows the dial
as unknown, not failed. The provider offers the resulting call through `task-offered` and reports
the dial's `dial-outcome` under the `dialId` Omni sent. Had nothing been placed, nothing arrives
and the agent dials again. Omni never dials again on the agent's behalf.

An agent presses Hold while the provider is reconnecting. Nothing is queued at either end: the
adapter answers `failed` with `omni.unavailable`, Omni shows the refusal, and the agent presses
again once the provider is `active`.

### 7. Work is pulled, never pushed

Assign only within the concurrent capacity Omni has stated for this agent.

An assignment beyond that capacity, or with none currently stated, is invalid and Omni rejects it
as a protocol violation. Work the agent was already working on when the connection came back is
reported in the snapshot; it is not an assignment.

### 8. State is authoritative at the provider

Each provider is authoritative for the state it owns. Omni composes that state with Omni-owned
policy and user actions. When provider-owned state diverges, Omni obtains a fresh snapshot and
replaces its local provider view; it does not overwrite the provider.

### 9. Define a vocabulary; do not merely list it

Every member of a closed set — break kinds, history steps, destination kinds — must have a
normative definition; matching names alone do not establish shared meaning.

### 10. Order on the wire is display order

A list the provider publishes — a destination directory, outcome codes, a task's custom
controls, its browsers — is in the order the provider wants it shown, and an agent application keeps that order.
Where the provider has an intention, an administrator's sequence, it lists in that order; where it
has none, it orders by the label, so the order does not move under the reader. A directory does not
reorder itself as colleagues become free. A record's steps are the exception with a stated order of their own, oldest first. Conversations are the other: the agent application orders them itself, by latest message, and the provider's order carries no meaning.

## Provider adapter requirements

### 1. One adapter is one provider

An adapter represents one independently connected system: one voice platform, one chat platform,
one mail platform. It owns its own authentication, transport, reconnection and internal state.

Omni composes providers into one agent. No adapter needs to know another exists.

### 2. The transport is a persistent ordered connection

An adapter reaches its platform over a WebSocket or a SignalR connection. Which of the two, which
library, which framing and how it reconnects are the adapter's business and reach nothing in this
contract — but that it is **one long-lived, ordered, bidirectional connection** is not optional.

Events arrive in the order the provider observed them, and loss shows up as the connection dropping
rather than as a message quietly going missing. There is no sequence number to reconcile and no
event log to replay: while the connection is up nothing has been lost, and when it comes back the
adapter sends a snapshot.

Request/response polling does not have those properties and is not a transport for this contract.

### 3. An adapter's memory is the platform's and the session's, never the connection's

Everything an adapter publishes about a task is derived from what the platform states, or kept in
the session's store where the platform cannot hold it. Per offer, the `assignmentId` comes from what
the offer itself states; per call, the audio follows `task-audio-started` and `task-audio-ended`,
never a flag set when the audio was opened; per session, the phone the agent holds is what the
platform restates on activation, not a mapping read once over HTTP. What the platform cannot hold
-- an agent application's muted leg -- goes in `ConnectContext.store`, keyed by the task and gone with it.

A fact read once over a connection and kept in the adapter object dies with the client. An agent
application reload is the first client dying and a second coming up for the same session, and the
second publishes the same truth about the same task as the first did. The test's `rebuild` tests
this: given a way to build the adapter again, the run hands the session over and holds the
second to what the first published (`test.reload.snapshot`, `.history`, `.openAudio`, and the
stream's own rules across the resync). An adapter that cannot be built twice against its platform
and publish the same task is not a conformant adapter yet, whatever a single run says.

## Package entry points

| Import | Purpose |
| --- | --- |
| `@xema/omni-protocol` | Provider adapter contract and shared domain types |
| `@xema/omni-protocol/testing` | Adapter conformance helpers |
| `@xema/omni-protocol/validation` | Runtime validators Omni and adapters both use to reject malformed data |

## Declaring an adapter

### `defineAdapter(adapter)`

Compile-time helper that preserves the adapter's inferred concrete type while checking that it
implements `Adapter`. It performs no connection and has no runtime side effects.

```ts
import { defineAdapter, OMNI_PROTOCOL_VERSION } from "@xema/omni-protocol";

export default defineAdapter({
  manifest: {
    id: "acme-voice",
    displayName: "Acme Voice",
    channel: "voice",
    supportedProtocolVersions: [OMNI_PROTOCOL_VERSION],
    authenticationMethods: ["browser-sso"],
    settleMs: 5000,
    orgLevels: [
      { id: "org", label: { en: "Your organisation", hi: "आपका संगठन" } },
      { id: "site", label: { en: "Your site", hi: "आपकी साइट" } },
      { id: "team", label: { en: "Your team", hi: "आपकी टीम" } },
      { id: "person", label: { en: "You", hi: "आप" } },
    ],
    idleCapabilities: {
      dial: { destinations: "any-number" },
    },
    dialOutcomes: ["answered", "no-answer"],
  },
  createAuthenticationSession: context => createAcmeAuthentication(context),
  connect: context => createConnection(context),
});
```

`dialOutcomes` is a compile error off voice, as `dial` is. An adapter written once over
`C extends Channel` therefore sets it the way it already sets `idleCapabilities`, with
`as Pick<Manifest<C>, "dialOutcomes">`; an adapter written for one channel needs no cast.

### `Adapter.manifest`

Static metadata that Omni can inspect before connecting.
`Manifest<C>` is discriminated by `channel`, so a voice manifest may declare voice idle
capabilities while `Manifest<"chat">` and `Manifest<"email">` reject `dial` at
compile time.

| Field | Contract |
| --- | --- |
| `id` | Required, stable and installation-wide unique. It must not change between launches. Omni refuses to load an adapter whose `id` a loaded adapter already claims — see below. |
| `displayName` | Human-readable provider label. |
| `channel` | Protocol-v1 value `voice`, `chat`, or `email`. New channels require a later protocol version. |
| `supportedProtocolVersions` | Required non-empty list of versions this adapter can speak. Must share at least one with Omni. |
| `authenticationMethods` | Required non-empty list of supported sign-in methods. |
| `idleCapabilities` | Declares actions Omni may offer while the agent has no active task, such as voice dialing. Task controls do not belong here. |
| `orgLevels` | The organisation's whole ladder as the provider calls it, each level with the label an agent computer shows for "who decided", one text per language as `{ en: "Your region", hi: "आपका क्षेत्र" }`, from which the agent application picks with `localizedText()` (`manifest.orgLevel.label`, `.language`, `.text`). Required of every provider (`manifest.orgLevels.required`), stated outright, `person` included: what it leaves out does not exist. There is no default ladder. See **Who decides what an agent may do**. |
| `phones` | Voice only, and required there: the phones this platform can put an agent on, `softphone` (the call's audio lands in the agent application) and/or `hardphone` (a handset the platform rings; the agent application shows the call and opens nothing). The agent application picks one per session. See **How the agent hears the call** in `guide/phone.md`. |
| `phoneStatus` | Voice only, declared by presence as `true`: the platform sees the phone itself -- its registration, its do-not-disturb, its hook, its calls -- and publishes it as `Snapshot.phone` and `phone-updated`. A platform that cannot see the phone omits it, and then publishes no phone (`manifest.phoneStatus`). See **The phone's own view** in `guide/phone.md`. |
| `dialOutcomes` | Voice only. How a dial can end on this platform, as it distinguishes them: `answered` and at least one way of not reaching the destination. Required of a provider that dials at all — an idle dialpad, or tasks that add to the call, call back or place a new call — and a `dial-outcome` carries only a declared member. See **Every dial has an outcome** in `guide/voice.md`. |
| `timeCheck` | `true`: implements `checkTime` and states `providerTime` on every snapshot. Required of a provider that publishes an instant the agent computer renders as a running duration -- a member's `since`, a break's `since`, a `listening[].since`, an `onCall.since`, a task's `completingSince`, a shift's `signedInAt`, the `answered` step of a call under way, or a hold or mute still running -- so every screen counts from the provider's clock (`manifest.timeCheck.required`). See **Every screen counts from the provider's clock** and **`checkTime`**. |
| `runningStepReports` | The provider takes running reports of an agent application-performed step — `recordStep` with `seconds` so far and no `ended`. Omitted, the agent application sends exactly two reports per leg, when it began and when it ended, and a running one is refused. See **The agent application records what it performs** in `guide/agent.md`. |
| `settleMs` | Required. How long after `applied` the wire shows what the provider did: the `task-ended` after a `complete`, the `calendar-updated` after a `schedule`, a `scheduleCall`, a `cancelScheduledCall` or a `rescheduleCall`. A positive whole number of milliseconds (`manifest.settleMs`). Stated per provider, since platforms settle at different speeds. See **`task-ended`**. |

### Authentication methods

A provider declares one or both protocol-v1 sign-in methods:

| Value | Contract |
| --- | --- |
| `browser-sso` | OAuth or OpenID Connect through the system browser or an Omni-managed browser. |
| `credentials` | Provider-specific username and password collected through an Omni-hosted form. |

```ts
authenticationMethods: [
  "browser-sso",
  "credentials",
]
```

The list must not be empty or contain duplicates. It declares available sign-in methods only;
credentials and tokens never belong in the manifest.

`manifest.id` partitions the `SecretStore`, so an id is first-claimed: an adapter whose id another
loaded adapter already holds fails to load and is reported. It is never renamed to make room.

### Idle capabilities

Idle capabilities are contributed by a provider but appear in Omni's idle workspace. They describe
work the agent may initiate when no task is active; they never grant controls over an assigned
task.

| Capability | Channel | Omni UI | Contract |
| --- | --- | --- | --- |
| `dial` | Voice | Dialpad | Contributes an idle-dashboard dialpad and declares whether destinations are restricted to known contacts. |
| `scheduleCall` | Voice | Schedule a call | Lets the agent book a call for later with no task open, from the calendar; declares whether destinations are restricted to known contacts. Needs `calendar`, and requires `scheduleCall`. See **Booking a call with no task open** in `guide/voice.md`. |
| `cancelScheduledCall` | Voice | Cancel a scheduled call | Lets the agent cancel a call on the calendar the provider marks `canCancel`. Needs `calendar`, and requires `cancelScheduledCall`. See **Changing a scheduled call** in `guide/voice.md`. |
| `rescheduleCall` | Voice | Reschedule a call | Lets the agent move a call on the calendar the provider marks `canReschedule` to another time. Needs `calendar`, and requires `rescheduleCall`. See **Changing a scheduled call** in `guide/voice.md`. |
| `personalBrowser` | Voice, chat, email | Browser | Contributes Omni's managed personal browser and its allowed URL patterns. |
| `calendar` | Voice, chat, email | Calendar | Contributes an idle-dashboard calendar of callbacks and other scheduled activities from this provider. |
| `contacts` | Voice, chat, email | Contacts | Contributes an idle-dashboard contact list populated by this provider. |
| `callHistory` | Voice | Call history | Contributes an idle-dashboard list of the agent's own past calls; requires `getCallHistory`. See **The agent's call history** in `guide/voice.md`. |
| `colleagueChat` | Voice, chat, email | Colleague chat | Contributes messaging between agents and leads, declared as `{}` or `{ history: true }`; requires `findColleagues`, `sendColleagueMessage`, `markColleagueRead` and `setColleagueTyping`, and `getColleagueMessages` with `history`. See `guide/colleague-chat.md`. |

They are published through `IDLE_CAPABILITIES`, with UI metadata in
`IDLE_CAPABILITY_UI`. Omni combines capabilities contributed by its active providers and removes a
provider's contribution when that provider becomes inactive.

**There is no `enabled` flag. Presence is the permission**, here as everywhere: a capability the
provider names is offered, and one it omits is not.

#### Dialpad (`dial`)

`dial` is available to voice providers. It contributes a dialpad to the idle dashboard and requires
a destination policy:

```ts
idleCapabilities: {
  dial: { destinations: "any-number" }
}
```

`destinations` is required and accepts one `DialDestinations`:

| Value | Contract |
| --- | --- |
| `contacts-only` | The destination must be selected from **this provider's own** contributed contacts, and only entries carrying a `number` can be selected. Manual entry cannot bypass the restriction. |
| `any-number` | The agent may enter any destination or select one from the contact list. |

**A contact restriction is scoped to the provider that declared it.** Omni's idle contact list is
aggregated from every provider, but a `contacts-only` dialpad offers only the entries this provider
contributed.

A declared dial capability requires `Connection.dial()` and a `dialOutcomes` declaration, since a
dialpad dials. Omni sends the destination as the agent selected or typed it, under a `dialId` of
its own minting, and the provider holds it to the declared `destinations`.

#### Personal Browser (`personalBrowser`)

`personalBrowser` is available to voice, chat, and email providers. It contributes Omni's managed
personal browser to the idle dashboard. Each enabling provider supplies a complete URL access
policy:

```ts
idleCapabilities: {
  personalBrowser: {
    access: {
      mode: "block-all",
      allowList: [
        "https://help.example.com/*",
        "https://*.example.com/*"
      ],
      blockList: ["https://help.example.com/private/*"]
    },
    accessAppliesTo: "all-navigation"
  }
}
```

| Field | Contract |
| --- | --- |
| `access.mode` | `allow-all` permits unmatched URLs; `block-all` denies unmatched URLs. |
| `access.allowList` | URL-pattern exceptions permitted when the mode is `block-all`. |
| `access.blockList` | Explicit denials. A match takes precedence over the same policy's allow list and mode. |
| `accessAppliesTo` | Required. `all-navigation`: every redirect and navigation is checked. `initial-url`: the starting URL alone. Stated, never defaulted (`manifest.personalBrowser.accessAppliesTo`). |

Patterns use the standard `URLPattern` syntax. Omni owns browser navigation, and the browser is
hidden when no active provider contributes one.

`accessAppliesTo: "all-navigation"` has every redirect and subsequent navigation validated
against the current combined policy, not only the starting URL. A provider may set
`initial-url` to check the first hop alone, but that has to be asked for.

##### Combining policies

The personal browser is one browser shared by every provider that contributes to it, so their
policies have to be combined. Omni does it in the order that fails closed:

1. **An explicit `blockList` match denies the URL, whoever wrote it.** A block is honoured across
   the whole combined policy, not only within the policy that declared it.
2. Otherwise a URL is available when **any** contributing provider allows it, by its `allowList`
   or by an `allow-all` mode.
3. Omni's own local policy denies on top of both.

Allow-lists are contributions and blocks are vetoes.

#### Calendar (`calendar`)

`calendar` is available to voice, chat, and email providers. It contributes a calendar to the idle
dashboard for callbacks and other scheduled activities associated with that provider. Calendar is
the provider's: Omni displays activities and asks the provider to create one -- where a task offers
`schedule`, see **Scheduling a follow-up** in `guide/agent.md`; with no task open, where the manifest
declares `scheduleCall`, see **Booking a call with no task open** in `guide/voice.md` -- and to
cancel or move a call it marks the agent may change, where the manifest declares
`cancelScheduledCall` or `rescheduleCall`, see **Changing a scheduled call** in `guide/voice.md`.
Omni never completes an activity, and changes none the provider has not marked.

```ts
idleCapabilities: { calendar: true }
```

Omit `calendar` to make no calendar contribution. Omni combines calendar
contributions from active providers into one agent-facing calendar while retaining the source
provider identity for each activity.

When declared, the provider publishes its authoritative list through
`Snapshot.calendar` and replaces it with a `calendar-updated` event when it
changes.

| Field | Contract |
| --- | --- |
| `id` | Required stable provider-local activity identity. It is what a replacement list is reconciled against. |
| `title` | Required agent-facing activity title. |
| `startsAt` | Required RFC-3339 start time with an explicit timezone. |
| `endsAt` | Optional RFC-3339 end time with an explicit timezone. |
| `party` | The person the activity reaches — a callback's customer — as a `Contact`. Optional. |
| `attributes` | Optional ordered `Attribute` entries. Keys must be non-empty. |
| `canCancel` | `true` where the agent may cancel this call, and only under a declared `cancelScheduledCall` (`activity.canCancel`, `activity.canCancel.capability`). Absent, Omni offers no cancel. |
| `canReschedule` | `true` where the agent may move this call to another time, and only under a declared `rescheduleCall` (`activity.canReschedule`, `activity.canReschedule.capability`). Absent, Omni offers no reschedule. |

**There is no `type` field.** Send the category as an attribute and Omni displays it.

#### Contacts (`contacts`)

`contacts` is available to voice, chat, and email providers. It contributes contacts to the idle
dashboard and can supply destinations to a contact-restricted dialpad.

```ts
idleCapabilities: { contacts: true }
```

Omit `contacts` to make no contact contribution. When declared, the provider
publishes its authoritative list through `Snapshot.contacts` and replaces it with a
`contacts-updated` event when it changes. The list is the agent computer's directory: each entry
carries a unique `id`, which is how the wire names that contact -- in an add to the call, on the call, in
its history and on a dial's outcome -- and the agent computer shows the name it holds for an id.
Every other field is optional:

> **Note:** Omni derives normalized number and email keys for indexing and deduplication while
> preserving the original values for display. A number supplied by multiple providers appears only once, with source icons indicating
> every provider that contributed it. Sources come from each `Manifest`; they are not repeated
> on `Contact`. If those providers supply different names, Omni keeps one as the display name
> and adds each distinct alternative to the merged attributes, labelled with its source provider.

| Field | Contract |
| --- | --- |
| `id` | Required on every entry of the list, unique within it (`contact.id`, `contact.id.unique`). A typed number the provider dials becomes an entry under an id of its own. A task's party is not a list entry and carries none. |
| `name` | Optional agent-facing display name. |
| `number` | Optional original dialable address, preserved for display, or `{ lockedBy, reason?, lastDigits? }` where the agent may not see it. `lastDigits` is one to four digits, the end of the number, and nothing else (`contact.number.locked.lastDigits`). |
| `numberMask` | Optional, beside a shown `number` alone (`contact.numberMask.number`): the agent may see the number, but the screen keeps it from anyone looking on. `visibleDigits` is how many trailing digits stay shown, a whole number, 0 or more (`contact.numberMask.visibleDigits`). See **Masking a number**. |
| `email` | Optional original email address, preserved for display. |
| `attributes` | Optional ordered `Attribute` entries. Keys must be non-empty. |

**Nothing on `Contact` is required.** Send what you can see, and never a placeholder such as
"Unknown caller". The one call that always has something to send is the agent's own dialpad
call: its party carries the number the agent entered (`task.party.dialpad`). The same shape serves a directory entry the agent reaches out to and the party
already on a task. Omni shows the `name` where there is one and falls back to the number or email
where there is not.

**Masking a number.** A number is locked when the agent may not see it, and masked when the agent
may see it but somebody looking over their shoulder should not. A masked number is sent whole. The
agent computer shows it as `maskContactNumber()` writes it, every digit but the last
`visibleDigits` as a dot -- `+•• ••••• •3210` -- and shows the whole number while the agent
hovers over it, and copies the whole number. Either side may mask: the provider by `numberMask`, and
the agent computer by a policy of its own, even where the provider asks for none. Where both do, the
fewer visible digits win. The agent computer may hide more than the provider asked, never less, and
a number the provider masked is never written out whole anywhere the agent is not looking at it on
purpose.

`normalizeContactNumber()` and `normalizeContactEmail()` produce the internal comparison keys.
Adapters may use these exported helpers when they need identical indexing behavior, but must keep
the original contact values for display.

`normalizeContactNumber()` applies NFKC, strips whitespace, brackets, slashes, periods, and every
Unicode dash, and rewrites a leading `00` to `+`. So `+1 (415) 555-0100`, `+1.415.555.0100`, and
`0014155550100` all merge.

> **Cross-provider merging is reliable only for E.164 input.** A national-format number such as
> `4155550100` carries no country context, and nothing in this protocol supplies one, so it will
> **not** merge with `+14155550100` from another provider. A provider that wants its contacts merged
> with another provider's must publish `+`-prefixed numbers.

**There is no `type` field, and Omni does not group the directory.** A category is an attribute
like any other: send it as one and it is displayed with the rest. Omni renders attribute keys and
values and does not compute on them.

Merging follows the rule already stated for names. Where providers disagree on an attribute for the
same contact, Omni keeps one value and adds each distinct alternative to the merged attributes,
labelled with its source provider.

```ts
{
  name: "Asha Rao",
  number: "+919876543210",
  email: "asha@example.com",
  attributes: [
    { key: "Category", value: "Lead" },
    { key: "Priority", value: "High" }
  ]
}
```

## Authenticating with a provider

After negotiating a protocol version, Omni creates an authentication session before it calls
`connect()`. The authentication session is
UI-facing and contains no task or provider transport state.

### `Adapter.createAuthenticationSession(context)`

Creates the provider-scoped authentication session.

| `AuthenticationContext` field | Contract |
| --- | --- |
| `protocolVersion` | The negotiated version, fixed for this session. |
| `sessionId` | Omni-generated identity for this session. The same value Omni later passes as `ConnectContext.sessionId`, and how an adapter ties a connection back to the session that authenticated it. |
| `timeZone` | The zone this session sees every day in, as an IANA name from the agent application's clock, stated before any identity exists so the first `authenticated` state already carries it. The same value Omni later passes as `ConnectContext.timeZone`. See **The agent's day**. |
| `languages` | The languages the agent reads, as BCP 47 tags, most preferred first, from the agent application's own setting: `["hi-IN", "en"]`. Never empty (`context.languages`), each a well-formed tag (`context.languages.tag`), none twice (`context.languages.unique`). The same value Omni later passes as `ConnectContext.languages`. See **The agent's languages**. |
| `phone` | How this session hears its calls, chosen by the agent application from the manifest's `phones`: required for a voice provider, absent for any other. The same value Omni later passes as `ConnectContext.phone`. See **How the agent hears the call** in `guide/phone.md`. |
| `secrets` | Omni-provided `SecretStore`, scoped to this provider's manifest id. |
| `signal` | Optional cancellation signal. |
| `log` | Optional structured logging callback. Never include credentials, tokens, or sensitive contact data. |

It carries no identity: who the agent is on this provider is the outcome of authentication, not an
input to it.

Closing this session releases observers and temporary flow state; it does not sign the agent out.
Omni keeps the session open while the provider connection is active so refresh, expiry, and
capability changes remain observable.

### Authentication state

`AuthenticationSession.state()` returns the current authoritative state. `subscribe()`
reports later changes.

| Status | Contract |
| --- | --- |
| `signed-out` | No usable provider session exists, because the agent signed out on this agent computer, or never signed in. Only the agent's own Sign out here leads to it. |
| `authenticating` | An interactive `browser-sso` or `credentials` flow is active. |
| `authenticated` | A usable session exists. Includes the provider identity, the user's `capabilities` for the session, and optional token expiry time. |
| `refreshing` | The adapter is refreshing its session. Existing provider identity and capabilities remain available, unchanged: a change to either is published as `authenticated`. |
| `expired` | The session's time ran out, or its refresh is failing. It may include an identity and typed failure. The agent signs in again on the same session, and the workspace stays. |
| `terminated` | The session was ended from outside this agent computer: by a lead, by the agent on another screen, or by the platform itself. `by` says who, a person by `UserId` or `provider` where no person was behind it (`authentication.terminated.by`), and `failure` says why and is never retryable (`authentication.terminated.failure`, `.retryable`). It is never reported as `expired` or `signed-out`. The agent application disposes the connection with `disconnect()` and shows `failure.message` on the sign-in, and the adapter reports no transport `error` beside it. |

Omni calls `connect()` only after authentication reaches `authenticated`. Token refresh remains
adapter-owned; the adapter publishes `refreshing`, followed by `authenticated` or `expired`.
`refreshing` asks nothing of the agent and Omni shows nothing for it. If authentication expires
during active work, Omni preserves the task workspace and shows reauthentication for that
provider, rendered apart from a provider Omni cannot reach. Commands meanwhile answer
`omni.not-authenticated`.

**Re-authentication restores the session; it does not replace it.** It runs on the session Omni
kept, under the same `sessionId` — the old `flowId` died with the expiry, so the adapter issues a
new challenge — and when the state returns to `authenticated` the connection and everything on it
carry on: Omni does not call `connect()` again. The exception is a transport that reported `error` with `recovery:
"reauthenticate"`: that connection is finished, and once the session is restored Omni disposes it and
calls `connect()` afresh, as for `reconnect` -- see **`transport-status`**. What "signing in again
replaces the session" describes is a new `AuthenticationSession` under a new `sessionId`, after
`signed-out`.

**A sign-in the platform no longer allows is ended, not restored.** A role changed mid-shift can
take away what the session was built on, such as a phone. The adapter deletes the secrets and publishes `terminated`, `by: "provider"`, with a failure
in the agent's words: `{ code: "phone-not-allowed", message: "Your sign-in no longer allows a phone.
Sign in again.", retryable: false }`. The agent application disposes the connection and shows that
message on the sign-in. A move to the other phone the manifest lists is not this: the session
stands, and the provider says so with `phone-changed` (**The platform moves the agent to the other
phone** in `guide/phone.md`).

### What the user may do

`capabilities` declares provider actions available to this user for the session rather than to one task: whether
the agent may ask for a break, and whether they lead a team. It is declared by presence, like every
capability in this contract, and it travels with the identity: the provider states the roles at
sign-in.

| Field | Contract |
| --- | --- |
| `breaks` | This session may request a break. Requires the four break methods on the connection. |
| `nextCall` | The platform lines calls up for this agent: pressing Next call while on a call puts the next queued call in the agent's own queue, to start when their wrap ends unless somebody else takes it first. Requires `requestNextCall`, `cancelNextCall` and `releaseLinedUp` on the connection. See **The agent's own queue** in `guide/queue.md`. |
| `lead` | This session leads a team, with the `LeadCapabilities` it holds for the whole session: one key per lead command it allows -- `join`, `decline`, `listen`, `coach`, `joinCall`, `takeOverCall`, `decideBreakRequest`, `setBreakPolicy`, `promptBreak`, `ban`, `setPolicy` -- each by presence, at least one (`authentication.capability.lead.*`). Switching the team feature and leaving a call are every lead's and are not listed. Its presence turns on the team feature in the agent application, which offers only the lead commands the lead holds; any other is refused before it is sent (`team.command.notGranted`). A team lead may hold listen, coach and break decisions, a floor manager all of them. While the lead has the feature on, the provider publishes a `TeamMembers` object to them on every snapshot — `members: []` when nobody is in it — and to nobody else. Requires `executeTeam`. See **Team leads** in `guide/lead.md`. |
| `preferences` | What the team left to this person, with where each stands and who set it. Omitted when nothing was. Requires `setPreference`. See **Who decides what an agent may do**. |

A session action is available only when both the capability and Omni local policy permit it.

**Capabilities are current, not fixed.** They describe the session as of its latest `authenticated`
state. A provider that reads roles live — a lead demoted mid-shift — republishes `authenticated`
with the new set through `subscribe()` on the authentication session, which Omni keeps open for
the life of the connection, and the next snapshot agrees with it. Omni
provisions what the capabilities call for at sign-in — a team panel for a lead, empty until the
team member list arrives, and nothing for anybody else — and withdraws it on the next render when the
capability goes. A command that arrives after its capability was withdrawn is answered `failed`
with `omni.capability-not-enabled`. A guard on a republish compares the capabilities field by
field, with `sameCapabilities()`, not the identity, which a demotion does not touch.
`assertCapabilityWithdrawal` tests this.

### Starting authentication

`AuthenticationSession.start(request)` starts one advertised authentication method. Every
request has a stable `requestId`. A successful start returns `interaction-required` with a
short-lived, opaque `flowId`; rejection returns `AuthenticationFailure`.

#### Browser SSO

**The redirect URI is fixed, never minted per flow.** The host states the URI once, for this host
and adapter, as `AuthenticationContext.redirectUri`, and the provider registers it on its public
client ahead of time. It takes one of the three forms RFC 8252 gives a native or browser app:

| Form | Example | When |
| --- | --- | --- |
| `https` | `https://agent.example.com/auth/acme-voice` | Omni in a browser tab, or a desktop app with a claimed https link. |
| Private-use scheme | `com.example.omni:/auth/acme-voice` | A desktop app. The scheme is a reverse domain name the host controls (RFC 8252 §7.1). |
| Loopback | `http://127.0.0.1:53127/auth/acme-voice` | A desktop app listening locally. Only the port varies between flows (§7.3); the host is the IP literal, never `localhost` (§8.3). |

`validateRedirectUri(uri)` refuses anything else: a scheme that is not a reverse domain, such as
`omni-agent:` (`redirectUri.scheme`), plain http to any host but the loopback literal
(`redirectUri.http`), and a fragment (`redirectUri.fragment`). Its path names the adapter, so one
host serves several providers on one scheme.

`start()` then carries nothing about the callback:

```ts
{ requestId: "auth-42", method: "browser-sso" }
```

The adapter creates the OAuth/OIDC request with its OAuth redirect URI set to the context's `redirectUri`,
PKCE, OIDC `nonce`, and a `state` that names this flow, and returns:

```ts
{
  status: "interaction-required",
  challenge: {
    flowId: "flow-42",
    method: "browser-sso",
    authorizationUrl: "https://identity.example.com/authorize?...",
    browser: "system"
  }
}
```

Omni opens the requested `system` or `omni` browser. After redirect, it passes the complete callback
URL, query included, to `complete()` as `{ method: "browser-sso", callbackUrl }`. The request names
no flow: **the flow is found by `state`**, which the adapter issued and alone can read, and a
`state` it never issued, or already used, is rejected. Omni routes the callback to the adapter by
the URI's path and never encodes a request id in it. The adapter validates the flow, exchanges the authorization code, and returns
the authenticated provider identity. Provider tokens never enter Omni UI or general protocol state.
An Omni-hosted SSO browser uses a dedicated temporary authentication session and never shares
cookies or storage with task or personal browsers.

#### Credentials

For `credentials`, `start()` returns the form fields Omni must render:

```ts
{
  status: "interaction-required",
  challenge: {
    flowId: "flow-43",
    method: "credentials",
    fields: [
      { name: "username", label: "Username", type: "text", required: true, autocomplete: "username" },
      { name: "password", label: "Password", type: "password", required: true, autocomplete: "current-password" }
    ]
  }
}
```

Omni submits a short-lived `values` record to `complete()` and does not retain it after the promise
settles. The adapter must not persist raw credentials. Field-specific failures may set
`AuthenticationFailure.field` to a declared field name.

### Cancelling authentication

`cancelAuthentication(flowId)` cancels an abandoned Browser SSO window or credentials form and
releases its temporary state. It does not sign out an already authenticated session. It answers
`applied`; a repeat, or a flow that already ended, is nothing to act on and answers `applied`
too, by the rule that a command asking for a state answers success when that state holds.

### Completion and failures

`complete()` returns either the authenticated state — identity and capabilities — or a typed
failure:

```ts
{ status: "authenticated", identity: { id: "1042", displayName: "Asha Rao", timeZone: "Asia/Kolkata" }, capabilities: { breaks: true } }
```

The `User` it carries is the **root of this provider's user namespace**. Every other person this
provider names — a team member, the lead who prompted a break, the agent on a history step —
is identified from the same directory and carries the same `UserId` type.

| Field | Contract |
| --- | --- |
| `id` | Required `UserId`. Unique within this provider and stable across sessions: it is what Omni scopes and stores, so a value that changes between sessions breaks every reference to this person. |
| `displayName` | Required agent-facing name. Presentation only — never an identifier, never compared. |

`AuthenticationFailure` contains a stable `code`, safe agent-facing `message`, `retryable` flag,
optional `retryAfterMs`, and optional credential `field`. It must never contain credentials,
authorization codes, tokens, or provider responses containing secrets.

### Sign-out

`signOut()` is the agent's own Sign out on this agent computer. It tells the provider where
supported, revoking or invalidating the session, then **deletes the stored session secrets
whatever happened**, and moves state to `signed-out`. Telling the provider may be retried within a
short bound the adapter states, and then given up: a provider that cannot be reached never keeps a
token on the agent's machine. If it was not told, `signOut()` still deletes and still reaches
`signed-out`, and answers `failed`, so the agent application can show that a session may remain at
the provider. `close()` stops authentication-state observation but does not sign the agent out.
The agent application ends the connection itself, with `disconnect()`: the sign-out is its own act,
so the adapter reports no transport `error` for it.

**The final moments are the agent application's to finish.** Its own steps before signing out --
stopping capacity, putting tasks down -- may be retried within a short bound it states, and then
given up; a step that failed never skips `signOut()`.

### How a session's secrets end

A token that can no longer start a session does not outlive it. The adapter deletes the stored
secrets **before** it publishes the ending, so that nothing is left for a reload to restore:

| Ending | Secrets | The provider |
| --- | --- | --- |
| `signed-out` | Deleted, whether or not the provider was told. | Told where supported, as above. |
| `terminated` | Deleted. | Never told. |
| `expired` with a failure that says `retryable: true` | Kept, for the retry. | Retried by the adapter. |
| `expired` otherwise | Deleted: the provider refused the token, or its time ran out. | Not told. |

**The agent application makes sure after the adapter.** Once a session is `signed-out`,
`terminated`, or `expired` with anything but a retryable failure, the agent application clears that
provider's partition of the store, and a sign-in after it always starts a fresh flow and never
resumes a stored token. The adapter deletes; the agent application makes sure. `testAdapter` holds
the adapter's half: when a published state ends the session, the store it handed the adapter must
already be empty (`authentication.secrets.retained`).

### Secure-storage boundary

The agent application provides the `SecretStore`, scoped to the provider manifest ID. It exposes
only `get`, `set`, and `delete`; adapters cannot enumerate another provider's secrets. **What backs
it is the agent application's, and depends on what it is**: a native agent application uses the
operating system's keychain; a browser agent application has none, and keeps the store in the
tab's session storage, which survives a reload and ends with the tab. A browser store is readable
by any script running on its page, so a browser agent application is only as safe as its own page.

Adapters may store refresh tokens or equivalent session material, but never raw submitted
credentials, and they put a secret nowhere but the `SecretStore`: never in manifests, logs,
events, snapshots, task attributes, errors, the session's `store`, or browser storage of their own.

## Connecting to a provider

### `Adapter.connect(context)`

Creates one live provider connection for the signed-in agent.

- Called by Omni after validating the manifest.
- Must resolve only when the connection can provide a meaningful snapshot.
- May reject for authentication, configuration, or startup failure.
- Must not create a second agent session merely because the underlying transport reconnects.
- **One client at a time per session, and the later one wins.** A second `connect()` on a session
  that already has a live client is the agent moving agent computers -- an agent computer left open at work, signed in
  from home. The provider takes the new connection, and ends the first with `transport-status`
  `error` and `recovery: "displaced"`, so the first agent computer stops stating capacity and reporting legs
  and shows the agent they are signed in elsewhere.
- The returned connection owns reconnect until Omni calls `disconnect()` or aborts `context.signal`.
- May be called again on the same session after that: once per `Connection`, not once per session.
  Omni disposes a connection whose `error` named `recovery: "reconnect"` with `disconnect()` and
  calls `connect()` afresh — see **`transport-status`**. `recovery: "reauthenticate"` ends the same
  way, after the authentication flow has run on the same session and `sessionId`: once the state
  returns to `authenticated`, Omni disposes the errored connection and calls `connect()` afresh.
  `expired` alone, with the transport not in `error`, keeps the connection.

### `ConnectContext`

| Field | Contract |
| --- | --- |
| `protocolVersion` | Version negotiated before authentication. Fixed for this session. |
| `sessionId` | Omni-generated identity for this session. It is the same value passed as `AuthenticationContext.sessionId`, so an adapter can correlate this connection with the session that authenticated it. Stable across transport reconnects and changed only by a new session. |
| `autoAcceptTasks` | The one piece of local policy relayed to the provider, at connect, stated by the agent application on every connection and never assumed from its absence. When `true`, a pending task states its `acceptance`; when `false`, every task requires agent acceptance. Fixed for this connection, like everything else here: the provider states or omits `acceptance` by the value it was sent, and Omni validates by that same value, not by a policy that has since moved — a change reaches the provider through a fresh `connect()`. |
| `timeZone` | The same value passed as `AuthenticationContext.timeZone`. The provider carries it on the identity and cuts every day-scoped figure this session reads by it. See **The agent's day**. |
| `languages` | The same value passed as `AuthenticationContext.languages`. See **The agent's languages**. |
| `phone` | How this session hears its calls: the value passed as `AuthenticationContext.phone`, or the phone the provider last moved the session to with `phone-changed`. The type ties `host.mute` to it: a `softphone` session's agent application states what its Mute does, and a hardphone or conversation session's agent application cannot, and the omission is a compile error. See **The station is the agent application's** in `guide/phone.md`. |
| `store` | The session's operational store, kept by the agent application for the life of the session, across a reload of the agent application, and cleared at sign-out: where an adapter that composes a record keeps what its platform cannot hold for it, such as the interaction legs an agent application reported. Three functions, by key. Never for anything sensitive, which is `AuthenticationContext.secrets`, a store an agent application may clear aggressively. **A task's keys carry its assignment id and go with the task**: a key written about a task names the assignment id in the key, and is deleted before the task's end is published, so that nothing of a closed task survives its ending. A session-scoped key carries no assignment id and outlives any task. The harness requires the store of every connection (`store.shape`, `store.get`, `.set`, `.delete`), watches the one it hands over, and names a task's key still held after `task-ended` (`test.store.retained`) or written about the task after its end (`test.store.late`). An agent application reports a leg without waiting for the answer, so an unmute can follow `complete` by a tick: the adapter answers a report about a task that has ended `failed` with `omni.assignment-not-found` and writes nothing. The agent application ends its own open legs at the task's end, reads every `recordStep` answer, and awaits the one for the leg it closes at a task's end. An adapter that names no task in its keys gets no cleanup check, but the obligation still holds: an adapter that keeps every open task in one session-scoped value removes a closed task from inside the value. Prefer one key per task, named for it. The store lists nothing, so an adapter that needs to find its tasks keeps a session-scoped index of ids beside them; at the task's end it deletes the body first and reindexes after. A reader of the index tolerates an id with no body as an ending that was underway, not as corruption. |
| `host` | The agent application's report of the agent's station — devices, permissions, network — to consult before declaring the agent ready to the platform, and on every change. See **The agent application reports, the adapter decides** in `guide/phone.md`. |
| `signal` | Optional cancellation signal: the agent application giving up on this sign-in. When it is aborted, stop startup promptly, begin no new work, and reject `connect()` with `signal.reason`. The harness hands `connect()` a signal already aborted and names a connection made anyway (`connect.signal.aborted`) or a failure with anything but `signal.reason` (`connect.signal.reason`). |
| `log` | Optional structured logging callback. Never include credentials, tokens, or sensitive contact data. |
| `transportStatus` | Optional. The `connecting` arm of **`transport-status`**, for while `connect()` is still pending: same shape, same rule that `message` is safe for the agent to see. Callable only until `connect()` settles. See **Before the connection exists**. |

### The agent's skills

**An agent wants to know what their skills are, and how much demand there is for each.** On one
platform a skill is something the agent holds -- *Billing*, *Hindi* -- and a queue needs it; on
another a skill is the bucket of work itself. Either way the agent's question is the same, so
`Snapshot.skills` lists each skill the agent holds with the demand on that skill, and
`skills-updated` replaces it whole. Omitted where the provider cannot say. **Which work a figure
counts is the provider's to decide, not the protocol's,** so two agents holding *Billing* may see
different *Billing* figures.

```ts
skills: {
  waiting: 5,
  skills: [
    { id: "billing", name: "Billing", waiting: 4, longestWaitSeconds: 192 },
    { id: "hindi", name: "Hindi", waiting: 2, longestWaitSeconds: 40 },
  ],
}
```

| Field | Contract |
| --- | --- |
| `skills[].id` | Unique in the list (`skills.skill.id`, `skills.skill.unique`). Where the person may switch a skill on or off, the preference is `skill:` and this id. |
| `skills[].name` | The name the administrator gave the skill, shown as it is, as an outcome code's label is (`skills.skill.name`). |
| `skills[].waiting` | The skill's demand: work waiting now that needs this skill, as the provider counts it for this agent, a whole number, zero or more (`skills.skill.waiting`). Absent where the provider cannot say. |
| `skills[].longestWaitSeconds` | How long the longest of that work has waited, in whole seconds as of this publication (`skills.skill.longestWaitSeconds`). The agent computer counts it on from receipt, so no clock is compared. Present only while something waits (`skills.skill.longestWaitSeconds.empty`). |
| `waiting` | The agent's own: work waiting now that could come to this agent, each item once however many of their skills it needs (`skills.waiting`). It is not derived from the skills' figures and need not agree with them either way: a skill's demand counts work this agent will not be offered, and this counts work that needs no particular skill. |

A skill the agent has switched off is still listed, so they see what they are leaving waiting. How
the skills route work, a skill's level, and service levels are the platform's and the lead's, not
the agent's, and are not carried.

### The agent's day

Every instant on this wire carries an explicit offset, so a moment is unambiguous everywhere and
an agent computer renders it in the viewer's clock without help. A **day** is different: hours toward
target, an answer streak, a per-queue count for today -- anything bucketed by day -- is bucketed
by somebody's day, and a platform that was never told whose uses its own.

**Every day is the viewer's.** Each person sees every figure cut in their own zone: an agent their
own day, and a lead a member's day cut by the lead's midnight, not the member's. The instants and
the count are the same for both; only the day they fall in follows whoever is looking.

So the agent application says which zone the session sees days in, and it says so first.
`AuthenticationContext.timeZone` is that zone as an IANA name -- `Asia/Kolkata`, `America/Chicago` --
never an offset (`context.timeZone`). It is stated before any identity exists, and
`ConnectContext.timeZone` is the same value again. The provider carries it as `identity.timeZone`
on every `authenticated` state, and cuts every day-scoped figure this session reads by it: the
agent's own `shift`, and every member's `shift` on a lead's team list.

**The zone is never absent from the signed-in identity.** An identity without one is refused
(`authentication.identity.timeZone`), and so is a zone that is not an IANA name, wherever it
appears. Nothing is ever assumed in its place -- not the viewer's browser, and not the provider's
clock. The harness holds a provider to the round trip: the identity carries the zone the agent
application stated (`authentication.identity.timeZone.republished`), judged by what the name
denotes: `Asia/Kolkata` and `Asia/Calcutta` are one zone, and a provider that keeps the canonical
name has kept the zone.

**A colleague's zone is information only.** On a `User` from `getUserDetails()`, `timeZone` is the
zone that person last signed in from, where the provider knows it, and absent where it does not.
No figure is cut by it.

### The agent's languages

Everything the provider writes for the agent to read is written for one person: a failure's
`message`, a transport `message`, a task's title, an outcome's or a custom control's label, a break
reason, a saved reply, a lock's reason, a calendar activity's title, and any other text it sends as a
plain string. The agent application says which
languages that person reads: `languages`, BCP 47 tags in order of preference, on both contexts and
the same value in each. It is stated, never assumed, as the zone is, and never empty. The
provider's own default is the fallback only when no tag it was given matches. The provider picks a language the way
`localizedText()` does -- each tag whole, then without its last subtag, in the agent's order -- and
words all of that text in the first it has. A message is a full, plain sentence for the agent and a
label is plain words; neither is a code or a system's internal name. The harness holds the host to the shape (`validateLanguages`).

**The snapshot says which language that is**, as `textLanguage` (`snapshot.textLanguage`), so the
agent application knows the direction of every text the provider writes for the agent -- Arabic,
Hebrew and Urdu run right to left -- and never guesses it. A provider:

- sends text in the order it is read, as plain Unicode: never stored reversed, and with no
  direction marks or markup of its own. Direction is the agent application's to set.
- keeps a number, an id, a phone number or an amount in the field the protocol gives it, not in a
  sentence, wherever there is one.
- states a customer's message's `language` where its platform knows it (`message.language`). A
  customer writes in their own language, whatever the agent reads.

The agent application lays its screen out in the agent's language, and its own words -- buttons,
defaults, the sentences this guide gives it -- run that way. It sets each text from the provider
or a customer apart from what is around it, so neither can scramble the other, and gives it the
direction of its language: `textLanguage`, a message's `language`, or a `LocalizedText`'s tag. A
message with no `language` takes its direction from its own text. Numbers, ids, phone numbers and
email addresses always read left to right.

### Who the agent is

`ConnectContext` names no agent. The adapter already knows who is connected: it authenticated them,
and `AuthenticationState.identity` holds the result. Omni has nothing to add — it holds no
identifier of its own, as **There is no Omni-wide user identity** sets out.

Omni may still prefill a username into a `credentials` form from the operating-system account,
because Omni renders that form itself. That is a local convenience and never reaches an adapter.

## Provider state

### `Snapshot`

What the user may do is declared on the `AuthenticationState` — see **What the user may do** —
not here. The snapshot carries what the provider holds for the agent now, and where that depends on
a capability it agrees with the user's capabilities: a lead's snapshot carries `team`, nobody else's does.

| Field | Contract |
| --- | --- |
| `transport` | Current `TransportStatus` — whether this provider's transport can serve the session. Defined under **`transport-status`**. |
| `sessionId` | Identity of this session. It must match the connection context. |
| `textLanguage` | Required. The language every text the provider writes for this agent is in: the first of the agent's `languages` it has, or its own default (`snapshot.textLanguage`). The agent application takes each text's direction from it. See **The agent's languages**. |
| `providerTime` | The provider's own instant of this read. Required of a provider that declares `timeCheck` (`snapshot.providerTime`), forbidden of one that does not (`snapshot.providerTime.unexpected`): a clock sample the agent computer counts durations from, saving it a `checkTime`. |
| `break` | Complete break state, including status, its type -- the agent's own break, a ban, or tools not ready -- whether the agent may ask, reasons, retry details, a ban's terms, and any lead's prompt. See **Breaks** in `guide/breaks.md`. |
| `tasks` | Complete set of tasks currently offered to or owned by this agent. |
| `contacts` | Required complete contact contribution when the manifest declares `contacts`; `[]` clears it. Omitted only when it does not. |
| `calendar` | Required complete calendar contribution when the manifest declares `calendar`; `[]` clears it. Omitted only when it does not. |
| `colleagueChat` | Required when the manifest declares `colleagueChat` (`snapshot.colleagueChat.required`), forbidden when it does not (`snapshot.colleagueChat.capability`): the people shown before the agent searches and every conversation they are in, `[]` for either when empty. See `guide/colleague-chat.md`. |
| `phone` | The phone as the platform sees it -- the device, whether it can take a call, its own mute where observed -- from a provider whose manifest declares `phoneStatus`; required there (`snapshot.phone.required`) and forbidden otherwise (`snapshot.phone.unexpected`). Replaced whole by `phone-updated`. See **The phone's own view** in `guide/phone.md`. |
| `nextCall` | The agent's standing ask for the next call, while it stands: `since`. It needs an assignment at work to be next after (`snapshot.nextCall.idle`) and the provider clears it when that assignment ends, when a call is lined up, and when the agent withdraws it. Replaced whole by `next-call`. See **The agent's own queue** in `guide/queue.md`. |
| `linedUp` | The call waiting in the agent's own queue, while one is: the caller as shown to this audience, the queue, the caller's wait, when it was lined up, and `release` where the provider lets the agent let it go. Not a task yet. Replaced whole by `lined-up`. See **The agent's own queue** in `guide/queue.md`. |
| `labels` | The signed-in customer's own words for phases, history steps and kinds of work, per language, as its admin set them in the provider. Replaced whole by `labels-updated`. Omitted where the customer set none. See **Presentation labels**. |
| `shift` | The agent's own day so far, as the provider counts it, cut in this session's zone -- the same instants and count their lead sees on the team member list, cut there by the lead's day. Replaced whole by `shift-updated`. Omitted only where the provider cannot say. See **The agent's day is on the wire** in `guide/lead.md`. |
| `skills` | The agent's skills and the work waiting now that each could bring them. Replaced whole by `skills-updated`. Omitted where the provider cannot say. See **The agent's skills**. |
| `demand` | For a lead: the overall demand, queue by queue, each with the work waiting in it and the agents who can take that work. Replaced whole by `demand-updated`. Omitted where the provider cannot say. See **The overall demand** in `guide/lead.md`. |
| `team` | Required `TeamMembers` when the user's capabilities include `lead` and the lead has the team feature on, `members: []` when nobody is in it. Forbidden otherwise — the user's capabilities are the permission, and a lead who turned the feature off gets nothing of the team. |

## Live connection

`Connection` is what `connect()` returns. Its methods are documented in the sections that follow
and under **Breaks** in `guide/breaks.md`, **Team leads** in `guide/lead.md`, **Real-time audio** in `guide/phone.md` and **Task commands** in `guide/agent.md`; this is the whole
surface in one place, and what obliges an adapter to implement each one.

| Method | Implement it when |
| --- | --- |
| `snapshot()` | Always. |
| `checkTime(request)` | The manifest declares `timeCheck: true`. Read-only clock check; no task command or accuracy guarantee. |
| `subscribe(listener)` | Always. |
| `disconnect()` | Always. |
| `refused(report)` | Always. The agent application tells the adapter what it would not take -- a snapshot it did not replace its state with, an event it dropped -- with every rule broken, so a refusal is visible on both sides. See **What the agent application does with what it refuses**. |
| `setCapacity(capacity)` | Always. Nothing may be assigned until a capacity is stated, so there is no connection that does not receive it. |
| `execute(request)` | Always. Every channel has commands no capability gates — see **Which commands need a capability** in `guide/agent.md`. |
| `getUserDetails(ids)` | The adapter publishes any `UserId`: on a lead's `PendingPrompt.by`, on `Ban.by` where a person placed it, a team member list, `history[].by`, colleague chat, or an agent who wrote a chat message. A `User` carries `timeZone` where the provider knows where that person last signed in from, and omits it where it does not. |
| `dial(request)` | The manifest declares `idleCapabilities.dial`, and with it `dialOutcomes`. |
| `scheduleCall(request)` | The manifest declares `idleCapabilities.scheduleCall`. See **Booking a call with no task open** in `guide/voice.md`. |
| `cancelScheduledCall(request)` | The manifest declares `idleCapabilities.cancelScheduledCall`. See **Changing a scheduled call** in `guide/voice.md`. |
| `rescheduleCall(request)` | The manifest declares `idleCapabilities.rescheduleCall`. See **Changing a scheduled call** in `guide/voice.md`. |
| `getCallHistory(request)` | The manifest declares `idleCapabilities.callHistory`. See **The agent's call history** in `guide/voice.md`. |
| `findColleagues(request)`, `sendColleagueMessage(request)`, `markColleagueRead(request)`, `setColleagueTyping(request)` | The manifest declares `idleCapabilities.colleagueChat`. The four stand together. |
| `getColleagueMessages(request)` | The manifest declares `idleCapabilities.colleagueChat` with `history`. See `guide/colleague-chat.md`. |
| `getTaskMessages(request)` | The manifest's `channel` is `chat` or `email`. See `guide/chat.md` and `guide/email.md`. |
| `getAttachment(request)` | A task declares `attachments`. |
| `uploadAttachment(request)` | A task declares `attachments` with `send`. |
| `requestBreak(request)` | The user's capabilities include `breaks`. |
| `commitBreak()` | The user's capabilities include `breaks`. Commit and cancel are not optional halves of it. |
| `cancelBreak()` | The user's capabilities include `breaks`. |
| `endBreak()` | The user's capabilities include `breaks`. |
| `answerPrompt(answer)` | The user's capabilities include `breaks`. |
| `requestNextCall()`, `cancelNextCall()`, `releaseLinedUp()` | The user's capabilities include `nextCall`. The three stand together. See **The agent's own queue** in `guide/queue.md`. |
| `executeTeam(request)` | The user's capabilities include `lead`: the lead commands its lead capabilities allow, on the team surface and nowhere else. See **Lead commands** in `guide/lead.md`. |
| `setPreference(request)` | The user's capabilities include `preferences`. |
| `recordStep(report)` | The manifest lists `softphone` among its `phones`. On a softphone the agent application mutes its own microphone on any call, and the provider's record has to have somewhere to take that leg; a hardphone's microphone is the phone's. See **The agent application records what it performs** in `guide/agent.md`. |
| `openAudio(request)` | The manifest lists `softphone` among its `phones`. On a softphone the call's audio lands in Omni, so the adapter has to open it; a platform of hardphones alone never does. |

**The four break methods stand or fall together.** `granted` is a promise to honour a later
commit; see **Coordinating a multi-provider break** in `guide/breaks.md`.

### `Connection.snapshot()`

Returns the provider's complete authoritative state at one point in time.

- Omni registers `subscribe()` before awaiting the initial snapshot. An event delivered while the
  snapshot is read is held until it lands, and what happens to it then depends on what it is. A
  snapshot restates state, so an event of a state-replacing kind -- `task-offered`, `task-updated`,
  `task-ended`, `task-audio-started`, `task-audio-ended`, `break-state`, `team-updated`,
  `team-member-updated`, `team-member-removed`, `team-policies-updated`, `shift-updated`, `skills-updated`, `demand-updated`, `labels-updated`,
  `contacts-updated`, `calendar-updated`, `colleagues-updated`, `conversation-updated`,
  `conversation-removed`, `transport-status`, `snapshot` -- is dropped, because the
  snapshot accounts for it. An event that reports a transaction no snapshot carries --
  `dial-outcome`, `diagnostic`, `announcement`, `queue-summary`, `task-message` -- is applied after the snapshot,
  in order: a dial's outcome delivered during a resync still ends the dial, and **Every dial has an
  outcome** holds through a snapshot. Events after it are applied in order.
- `tasks` must contain every task currently owned by this agent for this provider.
- A snapshot replaces Omni's state for this provider; it is not a partial patch.
- The adapter may return synchronously when it already holds current live values, or
  asynchronously when it must obtain state.

### `Connection.subscribe(listener)`

Registers a listener for provider changes and returns an idempotent unsubscribe function.

- Every delivery is a `ProviderEventEnvelope`.
- Delivery order must match the order in which the provider observes changes.
- Never replay an event. Recovery is a snapshot, and a re-sent event would apply state the snapshot
  has already superseded.
- On reconnect, the adapter must reactivate provider-side subscriptions and emit a `snapshot`
  event containing the complete refreshed state. This reconciles assignments or endings missed
  while disconnected without requiring a durable event log.
- After unsubscribe, the listener must receive no further events.

### `Connection.getUserDetails(ids)`

Turns `UserId` values into something an agent can read.

```ts
getUserDetails(ids: UserId[]): Promise<User[]>
```

Required of any adapter that publishes a `UserId` — on a lead's `PendingPrompt.by`, on `Ban.by` where a person placed it, a
team member list, `history[].by`, colleague chat, or an agent who wrote a chat message.

- **Omit an id you cannot resolve; do not invent a name for it.** A missing entry says *I do not
  know this person*, which Omni renders as such. Ordering is not significant and the response may
  be shorter than the request.
- **Take the whole list in one call.** Omni resolves a team member list or an interaction history as a batch.
- **Omni caches a result for one hour, then resolves it again.** An adapter must not depend on any
  particular value, or on Omni asking again at any particular moment.

This is the only place a name comes from. Task data carries identifiers alone —
`history[].by` is an id and nothing more — so a name is never copied into a task, never
duplicated across tasks, and never stale.

### `Connection.disconnect()`

Stops the connection and releases adapter-owned resources.

- Must be safe after partial startup and safe to call once during normal shutdown.
- Must stop automatic reconnect.
- Must remove event handlers and release audio resources owned by the adapter.
- Does not imply that active tasks were completed or removed.

## Event delivery

### `ProviderEventEnvelope`

| Field | Contract |
| --- | --- |
| `id` | Required identifier for this event, unique within the session. Omni does not act on it; it matches an agent application log line to an adapter log line. |
| `sessionId` | The session that produced the event. Omni rejects any other value. |
| `occurredAt` | Valid RFC-3339 timestamp with an explicit timezone, representing provider observation time. |
| `event` | Typed `ProviderEvent` payload. |

#### Timestamps

Every provider event envelope carries `occurredAt` as an ISO timestamp in the contract's RFC-3339
form, with `Z` or an explicit numeric timezone offset. Preserve the original instant. Payloads
carry their source event/observation instants wherever available and declared by their type;
publication and receipt time must not be substituted for a missing source instant. A required
instant that the source cannot establish makes that evidence unavailable, not permission to
invent a timestamp or silently omit a required field. A method's result, or the time a read
completed, is not an occurrence and bounds nothing.

**Each provider's instants are on that provider's clock.** Every instant on the wire is the
provider's, and the provider's record keeps its own: an agent application instant it receives is
advisory, and the provider may keep it or stamp its own receipt. No screen's wall clock is compared
with it, corrected against it, or used to order events. An agent working several providers has
several clocks: the agent computer keeps a sample per connection and counts each provider's
instants from that provider's own sample, never from another's.

#### Every screen counts from the provider's clock

Two screens watching the same agent -- their own computer, their lead's, a manager's on another floor
-- must show the same numbers. Delay between them is fine; arithmetic that differs is not. So
nothing the agent computer shows is its own count. **The one sum a screen does is the tick**: it
adds the seconds that have passed to a figure the provider stated, so a running duration moves
without a trip to the provider every second. The figure and the clock it ticks on are both the
provider's. The call under way is no exception: its timer counts from the provider's `answered`
step's `at` against the provider's clock, never from the moment a screen saw the call begin. A
voice call under way -- `in-progress` or `paused` -- therefore carries its `answered` step (`task.history.answered.required`), and a screen
with no answered step shows no timer rather than one of its own. A leg that has closed shows the
provider's `seconds` on every screen, never a count a screen kept. Everything else comes from the
wire.

Every running duration -- the call under way from its answer, a hold or mute still running from its
`at`, the time in wrap from `completingSince`, how long a member has been `on-break` from their `since`, how long a lead has been
listening, how long since `signedInAt` -- is counted from the provider's
clock, never the screen's. The agent computer keeps, for each connection, the latest reading of that provider's clock now --
a snapshot's `providerTime` or a `checkTime` result -- with the monotonic elapsed time since
receipt. An envelope's `occurredAt` is when its fact happened, which may be earlier than its
sending, so it is never taken as a reading. The agent computer renders every such duration from
its reading, and refreshes it with `checkTime` as often as it needs. Without a sample the agent computer shows the instant and no
count. A provider that publishes any of these instants therefore declares `timeCheck`
(`manifest.timeCheck.required`) and states `providerTime` on every snapshot
(`snapshot.providerTime`). Two screens then differ by their delay and nothing else. Nothing
assumes the screen's clock is set right, by NTP or otherwise: the screen's wall clock is never
read for a duration, only its monotonic timer since a provider sample.

**A countdown is the provider's arithmetic, ticked from receipt.** `expiresInSeconds`,
`previewEndsInSeconds`, `wrapEndsInSeconds`, `wrapOverSeconds` and a skill's `longestWaitSeconds`
are seconds from the publication that carried them; the agent computer counts them down -- or, for
the overrun and a wait, on -- from when it received it, so no clock is compared and the transport
delay is the only error. The countdown is for display; it does not establish that the provider
acted. The one exception is a preview the agent computer ends: it issues `dial` when
`previewEndsInSeconds` reaches zero, never before, and a reload restarts the count from the next
publication.

**Seconds left are worked out at each publication.** `expiresInSeconds`, `previewEndsInSeconds`,
`wrapEndsInSeconds` and `endsInSeconds` are each the provider's arithmetic at the instant
of the publication that carries them, never a value copied from an earlier one. The stream checks
it: between two publications of one countdown the value loses at least the seconds the
provider's own clock says passed, within a second of rounding (`stream.countdown.copied`, on an
update against the last publication, and on a snapshot from a provider with a clock against its
`providerTime`). Under `agent-command` the wrap's value reaches `0` and stays there while the agent
overruns; that is the true value, not a copy. From then on the task carries `wrapOverSeconds`, how
far past the expected wrap it is at that publication (`task.completing.wrapOverSeconds.required`).
It counts the other way and is held the other way: between two publications it gains at least the
seconds that passed, within a second of rounding (`stream.overrun.copied`).

**A deadline stated is a deadline kept.** The provider that says how long an offer has ends it
`expired` when it runs out, and the test holds it to that: where the first offer carries
`expiresInSeconds` within the test's timeout, the test leaves that offer unanswered and expects
the `expired` ending within the seconds plus `settleMs`, then tests the next offer
(`test.offer.expired`). A preview's deadline is held to its `atDeadline` the same way: under
`provider-dials` the provider dials when it runs out, under `host-dials` and `waits` the preview
stands until the agent computer dials (`test.preview.deadline`).

#### `checkTime`

A provider that declares `Manifest.timeCheck: true` implements `Connection.checkTime(request)`.
It samples its own clock after receiving the request and answers `providerTime` as an RFC-3339
instant, with the request's `requestId`, the authenticated `sessionId` and a `clockId`. No cached
sample or adapter-local time may stand in for provider time; a provider unable to sample its clock
does not declare `timeCheck`. A change of clock, or a discontinuity in it, changes `clockId`.
Validate both sides with `validateProviderTimeCheckRequest` and `validateProviderTimeCheckResult`.

The agent application decides when to check: on connect, and as often as it needs after. It keeps
one check outstanding, gives each a fresh `requestId`, and drops a result that arrives after it
has given up waiting, or after a disconnect or sign-out. A failed check is shown through the
agent application's diagnostics and leaves the last sample in use; it says nothing about the calls.

#### Nothing is lost until the connection drops

There is no sequence number and no gap to detect. The transport delivers in order and does not
silently lose a message, so while the connection is up Omni has seen everything the provider sent.

Loss has exactly one shape: the connection went away. The adapter reports `connecting` or `error`,
reconnects, and emits a `snapshot` event carrying complete state. That snapshot is the repair —
whatever was missed while the connection was down is in it, and Omni replaces its provider view
rather than reasoning about what it did not receive. A repair is an answer like any other: a
platform that has not yet answered for this session after a reconnect — a state read served empty by
a backend that does not know the session yet — yields no snapshot, and the adapter stays
`connecting` holding what it holds. See **Snapshots establish state; events report transactions**.

A snapshot must account for **everything the adapter has emitted before it resolves**, not merely
everything emitted when it was requested. Omni drops the state-replacing events held during the
read on that promise, and applies the rest after it (see **`Connection.snapshot()`**). Which kinds a
snapshot restates, and so supersedes, is exported from the testing module as
`SUPERSEDED_BY_A_SNAPSHOT`, so an agent application and the harness drop the same ones; an adapter
that serves a stale snapshot and then lets an earlier event through will have Omni apply state the
snapshot already superseded. The harness reads its connect snapshot the same way, and holds the
snapshot to accounting for every task event it superseded: a task published during the read and
missing from the snapshot, or ended during the read and still carried, is named
(`snapshot.accounts.task`, `snapshot.accounts.ended`).

#### Liveness

`transport-status` is the only signal Omni has that a transport died. An adapter must emit
`transport-status` with `connecting` or `error` as soon as it loses its transport, rather than
leaving a stale `active` in place while it retries internally. What Omni is told, the agent is shown — see **The status is
seen, not merely known** under `transport-status`.

#### Requesting a resync

Omni calls `snapshot()` at connect; after that, snapshots come to it — on reconnect, and when the
provider asks. It may still call `snapshot()` at any time, but never to learn a command's fate:
the reconnect snapshot already carries it. `reason: "provider-requested"` covers the opposite
direction — the provider asking Omni to reconcile — and neither replaces the other.

### `snapshot`

Carries a complete `Snapshot` after reconnect or when the provider explicitly requests
reconciliation. `reason` is `reconnected` or `provider-requested`. Omni replaces the provider's
current status, break state, tasks, contacts, scheduled activities, the agent's day and the team
member list with this snapshot. It carries what the session and its switches call for — the whole
team for a lead with the feature on, on every snapshot — and nothing they do not; a capability is withdrawn by a republished `authenticated`,
never by an omission from a snapshot.

### `transport-status`

Updates `TransportStatus`, and carries an optional `message` that may explain an error but must be
safe for the agent to see.

| Value | Contract |
| --- | --- |
| `connecting` | No usable transport right now, and the adapter expects to recover on its own. Nobody needs to act. Startup and every reconnect pass through this value. |
| `active` | The transport is up and the provider is serving this session. It is the only value under which work arrives. |
| `error` | The adapter cannot serve the session and is not simply mid-reconnect. Say why in `message` (`event.transportStatus.message.required`), and say what revives it in `recovery` — both required here, and `recovery` forbidden on any other status. It is not terminal: an adapter that recovers on its own still reports `connecting` and then `active`, and one that cannot is revived as `recovery` says. |

**An error names its recovery, and the agent application acts on that word:**

- **`reconnect`** — the session is good and this connection is not: a backend restart, a session the
  platform no longer recognises. Omni calls `disconnect()` on the dead connection and then
  `connect()` again on the same session — same `sessionId` — and the fresh connect snapshot
  re-establishes state exactly as a reconnect snapshot does. `connect()` is once per
  `Connection`, not once per session.
- **`reauthenticate`** — the provider's authorization lapsed and the same session can be restored: a
  token rejected, published as `expired`. A session ended from outside -- a remote sign-out, a
  permission withdrawn -- is `terminated`, which is the whole message and gets no transport `error`
  beside it (see **Authentication state**). Omni
  runs the authentication flow first, on the same session and `sessionId`, never through
  `signed-out`; the authentication session decides whether stored material refreshes it silently or
  the agent must act, exactly as at sign-in. Once the state returns to `authenticated`, Omni
  disposes the errored connection with `disconnect()` and calls `connect()` afresh, as for
  `reconnect`, and the fresh snapshot re-establishes state. The adapter tears nothing down itself
  and expects nothing to carry on: the connection that reported `error` is finished.
- **`displaced`** — another client connected on this session and took it: the agent moved agent computers.
  Nothing revives this connection on its own: Omni does not reconnect, and the agent computer shows the agent
  they are signed in elsewhere, with a way to take the session back, which is a `connect()` that
  displaces the other. See **`Adapter.connect(context)`**.

**Before the connection exists.** A provider can hold a sign-in back before any connection
stands: every agent licence on the site in use, a sign-in queue. The adapter retries as
**Patience is the agent application's** asks, but until `connect()` resolves the agent application
holds no `Connection` to hear `transport-status` from. The adapter reports through `ConnectContext.transportStatus` -- `{ status:
"connecting", message }`, the same arm and the same safety rule -- and the agent application
renders it exactly as it renders `connecting`. Only `connecting`: a sign-in that cannot succeed
rejects `connect()`. It is callable only until `connect()` settles, and from then on the
connection's own `transport-status` speaks; the harness names a call made later
(`connect.transportStatus.late`), a status other than `connecting` (`connect.transportStatus.status`)
and an empty message (`connect.transportStatus.message`). A host may omit it, so an adapter calls
it only where it is present.

**Patience is the agent application's.** An adapter in `connecting` retries for as long as it takes and never
has to decide when to stop. Omni owns giving up: after however long it chooses to wait, it may
call `disconnect()` and either `connect()` afresh or surface the failure.

**`transport` is about the transport, nothing else.** It does not say whether the agent is available,
whether they are on a break, or how much work they can take: capacity travels on `setCapacity`,
availability on `BreakState`. Nor does it carry authentication — a session that expired reports
`expired` on `AuthenticationState` and fails actions with `omni.not-authenticated`, while
the transport underneath may be perfectly `active`. Provider sign-in identity likewise belongs to
authentication state, not here.

**Only `active` means work can arrive.** Omni stops expecting assignments in any other value. See
**Liveness**.

**The status is seen, not merely known.** An agent application renders the transport's status where the agent
works — `connecting` from the moment it is reported, `error` with what revives it — and shows the
provider's `message` as written, never a generic "disconnected" in its place. The same holds
for the `failure.message` of an `expired` or `terminated` session. Never show a
healthy workspace over a transport that cannot serve it. The same obligation
covers a `diagnostic`: shown where the agent works, and counted.

### `break-state`

Replaces this provider's complete `break` object. Its `status` uses the canonical
`not-requested`, `awaiting-approval`, `granted`, `starting-after-task` and
`on-break` states defined under Breaks; the event also carries the corresponding may-ask state,
reasons, retry details, and any lead's prompt.

Each state is also held to the one before it. A commit's states, `starting-after-task` and
`on-break`, follow a grant when the break is the agent's own, `type: "break"` — an accepted prompt is a
grant — while a ban and tools not ready arrive unasked, and a ban may replace a break in effect; nothing
else becomes the agent's own break (`stream.breakState.commitBeforeGrant`); and a break never moves backwards —
from `on-break` or `starting-after-task` to a grant or a request, or from `granted` to
`awaiting-approval` — a new request passes through `not-requested` (`stream.breakState.backwards`).
`testAdapter` holds the stream to that from the connect snapshot on;
`assertBreakFollowsItsRequests` holds any sequence.

Adapters and hosts can call `validateBreakTransition(before, after)` from the package’s validation entry point
with two complete break objects before applying an event. It checks shape and the transition
rules above; it does not mutate either state or apply the event. Report a violation visibly,
retain the last accepted state without claiming it remains current, and reconcile from the
source. Continue to validate the full envelope/session and task/break consistency separately.
The conformance `BreakStream` validates its baseline, retains the last accepted state on a
rejected delta, and sets `needsRecovery`. Transport loss also requires reseeding; an `active` transport
notification alone does not restore a break baseline. Until a fresh validated snapshot is seeded, further
break deltas are refused (`stream.breakState.baseline`); the first delta is never an implicit
snapshot. `seed(snapshot)` returns violations, which callers must check. This is a conformance
tracker, not a complete production reducer: snapshot freshness, session/connection fencing and
full task consistency remain separately required.

**Both sides must enforce the order.** The agent application validates immediately before dispatch; the
provider rechecks current permission and state atomically before acting. The provider validates
the resulting break/task state before publication and serializes those publications. The agent application
validates the envelope, transition and full task consistency before replacing local state. A
request result does not optimistically advance break state, and a delayed command cannot apply
to a later attempt merely because its status happens to look compatible. Keep at most one
unresolved operation per provider/attempt; recovery must resolve uncertainty before another
operation is dispatched. The source must fence delayed operations against its own attempt state.

Normal order is `not-requested` → `awaiting-approval` → `granted` →
`starting-after-task` → `on-break` → `not-requested`. Auto-approval may go directly to
`granted`; a commit with no outstanding work may go directly to `on-break`. Denial/cancel
returns a precommit request to `not-requested`; an explicit agent end returns a committed
break there, a ban and tools not ready only as their own rules allow. Same-state restatements are
allowed. A ban and tools not ready are the exceptions to requesting and granting. An accepted ask
reaches `granted` without a request. Neither skipped
publication nor an agent application-local guess creates another exception. A later normal attempt starts
from `not-requested`, never by regressing an active break into a request.

A fresh authoritative snapshot establishes a new baseline; do not run this event-transition
check across it. A snapshot may legitimately establish a later request or an already active
break after reconnect. Its freshness must be established by the source/adapter's ordered
snapshot/publication boundary and fencing of obsolete callbacks and reads. A delayed old
snapshot is not detectable from break status alone. Neither envelope time nor event ID
supplies a break revision. Do not suppress all requests after an active break: a later attempt
passes through `not-requested`, and then may request again. Do not replay earlier ProviderEvents
after recovery. Raw backend break handlers must preserve source order too; this helper does
not implement or assume invocation of Protocol's two-phase request/commit coordinator.


For a multi-provider break attempt, "every provider" is the set of providers frozen when the
attempt entered `requesting-break`. Omni commits only after every asked provider reports
`granted`, unconditionally. It enters `on-break` once every kept provider reports `on-break`; the
commit bound decides who is kept, setting aside a provider that has not applied the commit.
Otherwise it follows the two-phase rules under **Coordinating a
multi-provider break**.

### `task-offered`

Offers a task to Omni without a separate offer acknowledgement. An offer does not accept
the task: when its phase is `pending`, Omni applies `autoAcceptTasks` and the task's
`acceptance`. `task-offered` must not introduce a task as `in-progress`; only a reconnect or
resync snapshot may report work already in progress. The provider includes the task in later
snapshots until it ends.

**Every offer is owed an ending.** An assignment the provider introduced is an assignment it ends,
with `task-ended` and an outcome, whatever became of the call: answered and completed, declined,
withdrawn, abandoned in the ring, lapsed, taken over. The test names an offer that never ends
(`stream.taskOffered.unended`). **Every dial is owed its outcome** the same way: a dial the test
placed and the provider answered `dialling` with no `dial-outcome` by the end of the run is named
(`stream.dialOutcome.missing`).

### `task-updated`

Replaces the current representation of one provider-local task. It is a full task value, not a
partial patch.

### `task-audio-started`

The provider's word that the task's audio should now attach. Omni calls `openAudio` on it — and on
a task carried with `audio: "started"`, which is how a reconnect snapshot reattaches audio an
earlier event brought — and renders the call as live from that word, never from its own senses. It
precedes `openAudio` and is never a reply to it: a provider whose audio state comes from the
platform, a station going in use the moment a call is answered, sends it then, before any agent application has
opened anything, and `openAudio` has its own answer for what the agent application did. It
names a task whose work has begun, and it alternates with `task-audio-ended`. A live call whose
provider says nothing about its audio is a provider in breach; an agent computer never fills that
in from its own devices.

The event is the transition and the task's `audio` field is the state. A `task-updated` re-states
the audio its task already holds — republishing `started` on a hold is a statement, not a second
arrival — but it does not move it: an update that itself flips the field is refused
(`stream.taskUpdated.audio`), and the pairing at the moment audio arrives is the phase change
without the field, then the event. Releasing `ended` is the one move an update may make.

### `task-audio-ended`

Signals that a task's real-time audio ended. For voice and similar channels, the `completing`
publication that follows carries `wrapEndsInSeconds` where a wrap allowance is stated: under
`provider-automatic` the provider ends the task when it runs out, under `agent-command` it is shown
and nothing more. It does not remove the task, and it ends only audio that `task-audio-started` — or
a task carried with `audio: "started"` — attached.

### `task-ended`

Every outcome ends the task for this agent. On `task-ended`, Omni:

- removes the task from its current provider view;
- clears the task workspace when it is selected;
- stops task timers and audio;
- releases task-scoped resources; and
- selects another task or returns to the idle workspace.

A `transferred` outcome ends the task of an agent who handed a chat on, naming the contact where
the provider knows it (`event.taskEnded.outcome.transferred`); see **Transfer and invite** in
`guide/chat.md`.

A `taken-over` outcome arrives at the member's own completion, after the wrap that follows a
take-over as it follows an `end-call` -- see **Lead assist** in `guide/lead.md`.

A successful `complete` command does not clear the task. Omni waits for `task-ended`,
and not for ever: `applied` to a `complete` says the
provider has completed the task, and its `task-ended` follows within the
manifest's `settleMs`. A provider never answers `applied` for a completion it has not yet
performed. Past the bound the agent application calls `snapshot()`: a snapshot still carrying the task is a task
held open by a provider that said it was done, and the agent computer shows it as unsettled -- "Closing this call...
not confirmed yet" -- naming the command; a snapshot no longer carrying it clears the
task. The test holds a provider to the same bound
(`test.completion.unsettled`). The `task-audio-ended` event and the `completing` phase are likewise
non-terminal. A replacement
snapshot that no longer contains the task also clears it. Repeated `task-ended` delivery with the
same envelope ID is harmless, and a `task-ended` naming an assignment that has already ended is
recognised as the late event it is, never applied to whatever assignment is open now.

### `dial-outcome`

How a dial the agent application placed ended, once, either way, named by the `dialId` the agent application sent: `answered`,
or one of the declared ways of not reaching the destination, with the switch's `reason` where it
gave one. `assignmentId` names the task the dial was on, where there was one, and that task may already
have ended. Omni shows it to the agent against the call it belonged to and does nothing else: no
audio moves, since the provider bridges the leg on its side, and no dial is repeated. See **Every
dial has an outcome**.

### `announcement`

Publishes an agent-facing message. `text` is always required and is the accessible fallback.
Optional HTML is sanitized by Omni. `announcedAt` and optional `expiresAt` are RFC-3339 times with
explicit timezones.

### `diagnostic`

The provider's report that something its platform answered broke a rule the adapter relies on — a
state read that contradicted itself, a `task-ended` naming a task nobody held, a party arriving
without a name. `expected` is the rule as a sentence, `observed` is what came instead, and
`assignmentId` names the task where there is one. **Informational, never behavioural**: the provider has
already done the safe thing before it speaks, and nothing in the task or break machinery reacts to
a diagnostic. An agent application renders each one where the agent works and keeps a count an
operator can read. One event per occurrence; the agent application counts, the provider does not
batch. `testAdapter` treats a diagnostic delivered during a run as a violation
(`diagnostic.raised`). A task published under `capabilitySource:
"not-yet-read"` is the same kind of fact, stated on the task instead, and fails a run the same way
(`capabilitySource.notYetRead`); see **Task capabilities** in `guide/agent.md`.

| Field | Contract |
| --- | --- |
| `expected` | Required. The rule that was broken, as a sentence a person can read. |
| `observed` | Required. What the platform answered instead. |
| `assignmentId` | Optional. The task concerned, where there is one, named by its assignment. |

### `queue-summary`

Publishes the provider's queue at a glance: how much work waits and figures about the queue itself.
Omni combines only the latest summary from each connected provider. **It is the queue's, never the
agent's day.** What the agent did today -- tasks handled and missed, talk, hold, wrap and break
time -- travels only in `Snapshot.shift` and `shift-updated`, where every desk words and formats it
the same way; a summary does not repeat it.

| Field | Contract |
| --- | --- |
| `title` | Required agent-facing heading for this provider's contribution, one text per language (`event.summary.title`, `.text`, `.language`). |
| `subtitle` | Optional second line, one text per language (`event.summary.subtitle`). |
| `waitingCount` | Required non-negative count of work waiting at this provider. `0` says the queue is empty; omit the summary entirely rather than guessing. |
| `updatedAt` | Required time the provider observed these figures, not the time it sent them. |
| `metrics` | Optional `SummaryMetric` entries about the queue that the provider chooses to display: each `label` one text per language (`event.summary.metric.label`), each `value` as the provider writes it. `id` values are stable and unique within that provider's summary. |

### `team-updated`

The whole `TeamMembers`, replacing what the lead had. It is emitted once, after the lead switches
the team feature on, and to nobody the provider does not publish a team to; every snapshot while
the feature is on carries the same whole team. The changes that follow arrive one member at a
time, below; the whole team is never resent for one of them. Nothing of the team goes to a session
that no longer declares `capabilities.lead` on a republished `authenticated`, or to a lead who
turned the feature off (`event.team.features`).

### `team-member-updated`

One member, whole, as they now stand: their availability, their tasks, their listening, their
shift, their request. It replaces the member of that `id` on the lead's list, or adds them where
the list did not carry them, so applying it twice changes nothing. It comes only after the whole
team has (`stream.team.baseline`), and it is what every publication of a member's task to the
member publishes to the lead, as **Team leads** in `guide/lead.md` sets out: never fewer.

### `team-member-removed`

One member taken off the lead's list, by `memberId`: somebody who left the team, not somebody who
signed out, which is an availability the member is published with. It names a member the list
carried (`stream.teamMember.unknown`).

### `team-policies-updated`

The team's policies, whole, replacing what the lead had -- as `TeamMembers.policies` carried them.
Emitted where the provider offers policy control, after the whole team has (`stream.team.baseline`).

### `contacts-updated`

Replaces this provider's complete contact contribution. It is emitted only when the manifest declares
the `contacts` idle capability.

### `calendar-updated`

Replaces this provider's complete scheduled-activity contribution. It is emitted only when the manifest
declares the `calendar` idle capability.

### `colleagues-updated`

Replaces the people shown before the agent searches, whole. It is emitted only when the manifest declares the
`colleagueChat` idle capability (`event.colleagueChat.capability`), as are the two below.

### `conversation-updated`

One conversation, whole: it replaces the conversation of that id, or adds it. `message`, where
present, is the message that changed it, whole: it replaces the message of that id, or adds it. A
change to a message's receipts arrives this way. See `guide/colleague-chat.md`.

### `conversation-removed`

Takes one conversation off the agent's list, by id.

### `task-message`

One message on a chat or an email task, whole: it replaces the message of that id, or adds it.
Only a chat or an email provider publishes it (`event.taskMessage.channel`), naming the task's assignment
(`event.taskMessage.assignmentId`); one naming an assignment that has ended, or one never seen, is
refused (`stream.assignment.ended`, `stream.assignment.unknown`). A snapshot does not carry
messages, so it is applied after one; see **Messages** in `guide/chat.md` and **The thread** in
`guide/email.md`.

### `next-call`

The agent's ask for the next call as it now stands, replacing `Snapshot.nextCall`: present while
the ask stands, absent once it was met by a lined-up call, withdrawn by the agent, or outlived by
the assignment it was pressed on. See **The agent's own queue** in `guide/queue.md`.

### `lined-up`

The agent's own queue as it now stands, replacing `Snapshot.linedUp`: the call lined up for them,
or nothing. It clears when the call becomes a task, on the ordinary `task-offered`, and when the
queue gave the call to somebody else, the caller gave up, or the agent let it go. See **The
agent's own queue** in `guide/queue.md`.

### `phone-updated`

The phone as the platform now sees it, whole, replacing `Snapshot.phone`: a registration lost or
back, do-not-disturb pressed or cleared, the handset lifted with no call or replaced, the agent computer
phone's own mute. Emitted only by a provider whose manifest declares `phoneStatus`
(`event.phone.capability`). The lead's member carries the same `PhoneState`, republished with the
member. See **The phone's own view** in `guide/phone.md`.

### `phone-changed`

The platform moved the agent to the other phone the manifest lists -- browser to desk phone, or
back -- and the session stands. The connection it arrives on is finished: the agent application
disposes it and calls `connect()` again on the same session with `phone` as
`ConnectContext.phone`, and runs the new phone's setup there. Voice only
(`event.phoneChanged.channel`), one of the manifest's `phones` (`event.phoneChanged.phone`,
`event.phoneChanged.unsupported`), and never the phone the session is on
(`event.phoneChanged.same`). See **The platform moves the agent to the other phone** in
`guide/phone.md`.

### `shift-updated`

The agent's own day, whole, replacing `Snapshot.shift`: emitted whenever a total moves -- a task
ended, a break ended, a sign-out -- and never to say nothing changed. It carries the same `Shift`
the agent's lead sees for them on the team member list, so the two screens show one day. See
**The agent's day is on the wire** in `guide/lead.md`.

### `skills-updated`

The agent's skills and the demand on them, whole, replacing `Snapshot.skills`: emitted as each
change happens -- a skill added or removed, a waiting figure moving -- idle agents included, and
never to say nothing changed. See **The agent's skills**.

### `demand-updated`

For a lead: the overall demand, whole, replacing `Snapshot.demand`, emitted as each change happens
-- work joining or leaving a queue, an agent who can take it changing state. It reaches a user whose
capabilities include `lead` and nobody else (`event.demand.capability`). See **The overall demand**
in `guide/lead.md`.

### `labels-updated`

The customer's words, whole, replacing `Snapshot.labels`: emitted when its admin changes them, and
carrying `{}` when the admin has cleared them all. See **Presentation labels**.

## Utilities

### `assignmentKey(providerId, assignmentId)`

Returns a collision-safe global task key by encoding and joining the provider id and the
assignment id. Use this key in Omni state; an assignment id is unique within its provider and
never across providers.

### `userKey(providerId, userId)`

The same treatment for a `UserId`, which each provider issues independently. Encode and join
before storing or comparing.

Use it for every `UserId` — `history[].by`, team members, `memberId` on a
lead command, `PendingPrompt.by`, and `Ban.by` where it names a person rather than `"provider"`. A bare one is only ever compared against another from the **same** provider; anything
wider goes through this key.

### `sameCapabilities(a, b)`

Whether two sessions declare the same capabilities, field by field — key order aside, and with
`lead: {}` distinct from `lead` absent. It is the comparison an adapter makes before republishing
`authenticated`, and the one `testAdapter` holds `refreshing` to.

### `historySpans(steps)`

Groups a record's consecutive entries of one step into a `HistorySpan` each — `step`, the first
entry's `at`, and the `entries` themselves — so every agent application shows *Self-service*
once where the record has two self-service entries in a row, with each entry's own `seconds`.
A span states no total. Only neighbours are grouped: a hold, an answer and another hold
are three spans. See **Shown as spans** in `guide/agent.md`.

## Runtime validation

Structural rules in this document are executable through the runtime validators Omni applies to
adapter output. Behavioral rules are exercised through deterministic conformance scenarios. The
same exported checks are used by Omni and adapter tests.

| Function | Validates |
| --- | --- |
| `validateManifest(manifest)` | Identity, protocol-version interoperability, authentication methods, and idle-capability shapes. |
| `validateTask(task, { channel, levels, locked? })` | Identity, channel agreement, phase, wrap allowance, capability shapes, custom controls, and browsers. Given `locked`, the values the queue locked, a task whose party stands locked carries none of them anywhere else (`task.locked.leak`). |
| `validateSnapshot(snapshot, manifest)` | Status, break state, break reasons, team member list, and every task, contact, and activity, including idle-capability gating both ways: a contribution the manifest never declared is refused, and one it declares is required, `[]` included. |
| `validateEventEnvelope(envelope, manifest)` | Envelope identity, timestamp, and the payload for each event type. |
| `validateContact(contact, levels)` | Contact field shapes and attribute keys, and a locked number or email locked by a level `levels` names. Every field is optional, so this checks what is present rather than what is missing. |
| `validateScheduledActivity(activity, levels)` | Required activity fields and start/end ordering, and its party as `validateContact` holds one. |
| `validateHostGuarantees(guarantees, path?, phone?)` | What an agent application promises: only the guarantees this contract names, each declared by presence and never `false`. Given the session's phone, the mute promise is held to it: `muteUnavailableOnHold` required of a softphone session's agent application and refused of any other (`host.guarantee.muteUnavailableOnHold.required` / `.unexpected`). The harness validates the guarantees of whatever agent application a test hands the adapter, against the phone it chose. |
| `validateProviderTimeCheckRequest(request)` | Fresh-request shape; the agent application enforces actual uniqueness and outstanding-request lifetime. |
| `validateProviderTimeCheckResult(result, request, sessionId)` | ISO timestamp, clock identity, exact request/session correlation; timing and source accuracy remain runtime checks. |
| `validateHistoryReport(report, path?, manifest?, task?)` | What the agent application reports of a leg it performed, for an adapter to check before forwarding: a task, a step, when it began, a positive `seconds` where stated, and an explicit `ended` that carries the final duration. Given the manifest, a running report is refused unless it declares `runningStepReports`. Given the task, the agent application's own mute beginning on a `paused` task is refused (`historyReport.muted.held`): the Mute waits for resume. |
| `validateHostReport(report)` | The agent application's own report as published to an adapter: `online`, and where there is audio, an input that is `available` with the microphone and `flowing`, or `unavailable` with a reason and the failure that says why, and an output that is `available` or `unavailable` with its failure. The harness validates whatever agent application a test hands the adapter; `stillHost(report)` builds one that never changes. |
| `validateNextCall(value)` | The agent's standing ask for the next call, on its own as `next-call` and `Snapshot.nextCall` carry it: since when, and nothing else (`nextCall.since`, `nextCall.field`). |
| `validateLinedUp(value, levels, path?)` | A call lined up in the agent's own queue, on its own as `lined-up` and `Snapshot.linedUp` carry it: the caller under the same contact rules as a task's party, the queue's label, the waits, and `release` by presence (`linedUp.*`). |
| `validateLabels(value, path?)` | The customer's words on their own, as `labels-updated` and `Snapshot.labels` carry them: renames of the protocol's phases and steps only, and every word one text per well-formed language tag (`labels.*`). |
| `validatePhoneState(value, path?, context?)` | The phone as the platform sees it, on its own as `phone-updated` and `Snapshot.phone` carry it: its status, its one active channel, its mute where a hardphone's is observed (`phone.*`). |
| `validateHostMute(mute, softphone)` | What the agent application's Mute does, stated on a softphone session and nowhere else: `stream` or `station` (`host.mute`), required where the agent application holds a microphone (`host.mute.required`) and refused where it does not (`host.mute.unexpected`). The harness holds `ConnectContext.host.mute` to it. |
| `validateLanguages(languages)` | The agent's languages a host states on both contexts: a non-empty list (`context.languages`) of well-formed BCP 47 tags (`context.languages.tag`), none twice ignoring case (`context.languages.unique`). The harness holds `ConnectContext.languages` to it. |
| `validateSessionStore(store)` | The session's store the agent application hands every connection: an object with `get`, `set` and `delete` (`store.shape`, `store.get`, `.set`, `.delete`). The harness holds `ConnectContext.store` to it. |
| `validateCapacity(capacity)` | What the agent application states as capacity: a whole number of zero or more (`capacity.count`), zero being stopped by the agent application. The harness states one on connect and two, one and zero after the test, each answered `applied`, and holds any offer to the count in force (`stream.taskOffered.overCapacity`). |
| `validateAuthenticationResult(result, method, path, { levels })` | What `start()` or `complete()` answered: a challenge or a rejection, a session or a rejection. A rejection's failure is held to its rules -- an `omni.` code the contract lists, and `omni.phone-not-permitted` never retryable. `validateAuthenticationFailure(failure)` is the same check on a failure alone. |
| `validateRedirectUri(uri, path?)` | A host's fixed redirect URI in one of RFC 8252's forms: `https`, a reverse-domain private-use scheme, or loopback http to `127.0.0.1` or `[::1]`, with no fragment (`redirectUri.*`). |
| `validateTaskCommand(command, task?, path, { levels })` | What a command needs to be issuable, against the task it names: its own shape -- a dial's `dialId`, an add's contact or number, a schedule's time, a remove naming exactly one person -- and, with the task, the capability the table above gates it on (`command.capability.<name>`, `.locked`), the phase it belongs to (`command.phase.*`, `command.phase.interaction` for every control on the call or the conversation, but for `end-call` while the agent application's own dial rings the party), and the state that has to stand: a lead requested, somebody else still on the call (`command.removeFromCall.alone`), the caller off hold before the agent's part ends (`command.endCall.held`). An agent application validates before sending and an adapter before acting. |
| `validateDialRequest(request, manifest?)` | A dial from the idle dialpad: a `dialId` and exactly one of `destination`, `pastCallId` or `contactId` (`dial.target`), and with the manifest, a declared `dial` (`dial.capability`). |
| `validateScheduleCallRequest(request, manifest?)` | A call booked with no task open: exactly one of `destination`, `pastCallId` or `contactId` (`scheduleCall.target`), a time and at most a note, and with the manifest, a declared `scheduleCall` (`scheduleCall.capability`). |
| `validateCancelScheduledCallRequest(request, manifest?)` | A scheduled call the agent cancels: an `activityId` and nothing else, and with the manifest, a declared `cancelScheduledCall` (`cancelScheduledCall.capability`). |
| `validateRescheduleCallRequest(request, manifest?)` | A scheduled call the agent moves: an `activityId` and a time, and with the manifest, a declared `rescheduleCall` (`rescheduleCall.capability`). |
| `validateResult(result, method)` | What a connection method answered: the status it gives, a failure where the status says so and nowhere else, the failure's shape, and that an `omni.` code is one this contract names. |
| `validateAuthenticationState(state, path, { levels })` | The identity each state must carry, the capabilities a usable state declares for the user, and the expiry that only `authenticated` may. Omni applies it to every state a session publishes — the republished as much as the first. |

Every check that reads a level — a `lockedBy`, a `setBy` — is given `levels`, the ids of the
manifest's `orgLevels`, and refuses any other; `validateSnapshot` and `validateEventEnvelope` take
them from the manifest they are given, and `validateTeamCommand` and `validateBreakCommand` from
their context's `levels` (`team.command.levels`, `break.command.levels`). No check guesses a ladder.

Each returns `ProtocolViolation[]` rather than throwing, so a caller can report every problem at
once. A violation carries a stable `rule` id such as `task.browser.url.scheme`, the `path` it was
found at such as `snapshot.tasks[0].browsers[1].url`, and a `message`.

Some rules need to know who is reading. `validateTeamMembers`, `validateSnapshot`, and
`validateEventEnvelope` take an optional final `{ self, capabilities, leadFeatures }` — the signed-in agent's
`AuthenticationState.identity.id` and their `capabilities` for the session. Given `self`, a team member list that
carries that agent reports `team.member.self`, on a `team-member-updated` and a `team-member-removed` as on the list. Given `capabilities`, a team member list published to a user who does not lead
reports `team.unentitled`, and a team event to such a session reports `event.team.capability`; given
`leadFeatures: true`, a snapshot without a team reports `team.required`, and given `leadFeatures: false`,
anything of the team reaching the lead reports `team.unexpected` or `event.team.features`. Without them those rules are not checked.
`testAdapter` passes all three, holding the switch off until it has sent it. Given the manifest, a
snapshot or event that carries an instant the agent computer renders as a running duration under a manifest
without `timeCheck` reports `manifest.timeCheck.required`.

`assertNoViolations(violations)` throws `ProtocolConformanceError` — which carries the full
`violations` array — when the list is non-empty.

**Omni must validate at runtime, not only in tests.** An adapter's output is untrusted input.
Omni validates a snapshot before it replaces provider state.

### What the agent application does with what it refuses

A refusal has an aftermath on the agent computer and a report to the provider, and both are stated.

- **A refused snapshot replaces nothing.** The agent application keeps the last state it took from this
  provider whole, and shows the provider as faulted -- the transport as it stands, and the words
  "last update refused" with the rule. It does not adopt the good half of a snapshot.
- **A refused event is dropped and counted.** The state the agent application holds does not move for it. The
  provider is told, and may republish a corrected state or raise a `diagnostic`; the agent application retries
  nothing. The agent computer shows nothing for it.
- **The provider is told, every time.** `refused(report)` carries the artefact, the envelope id for
  an event, and every violation with its rule and path. An adapter logs it at error and treats it as
  its own defect until shown otherwise. The harness tells an adapter under test exactly as an agent application does
  (`connection.refused.required`, `connection.refused.rejected`).

## Testing an adapter

### `testAdapter(adapter, context, options?)`

Adapter conformance exercise from `@xema/omni-protocol/testing`.

It validates the manifest, opens an authenticated session, connects, checks required capability
methods, subscribes, validates the snapshot, every delivered event, and every authentication state
the authentication session publishes during the run — each against the latest such state, since capabilities are
current, not fixed — states a capacity, then unsubscribes and disconnects. Provider packages should
run it with a deterministic test transport and authentication state.

By default it throws `ProtocolConformanceError` listing every violation. Pass
`{ collectOnly: true }` to receive them on the result instead:

```ts
const result = await testAdapter(adapter, context, { collectOnly: true });
expect(result.violations).toEqual([]);
expect(result.disconnectWasClean).toBe(true);
```

`result.authenticationState` is the state the authentication session was restored with; `result.signedIn` is the
latest it published during the run, which differs only when the adapter republished
`authenticated`. A published state that fails validation is reported and not adopted, and a
`refreshing` state must carry over the session it refreshes — a different identity is
`authentication.refreshing.identity`, a changed capability set `authentication.refreshing.capabilities`.
A capability granted by a later session requires its methods just as one declared at sign-in does.

`result.notTested` lists what the run never reached — one subject per family of rules: each
optional part of a task (`task.browsers`, `task.history`, `task.leadAssist`, …), the break's
`reasons`, `pendingPrompt`, a ban and tools not ready, the team member list's `members` and a member's `request`, each declared contribution, and
each event type (`event.task-ended`, …) — and so what a clean `violations` says nothing about.
Nothing there is a violation.

**A static run never answers a call.** It states a capacity and disconnects, so everything
downstream of `accept` -- the room, the stage, audio, every phase past `pending`, every dial
outcome -- stays in `notTested` for every adapter. With `{ withCall: true }` the test takes the first task the
provider offers through one ordinary lifecycle -- accept it, wait for its audio and open it on a
softphone, hold and resume where the task offers `hold`, end the call where it offers `endCall`,
complete it with an outcome where the agent completes -- and holds every step to the rules an
agent application holds a provider to. Each command is validated against the task as published
(`test.command.*`), each answer for its method, a refusal of a control the task offered is a
violation (`test.command.failed`), and an event the provider owes and never sends is one too
(`test.timeout`, after `timeoutMs`, 5000 by default). A first offer that says how long it has is left to
lapse and expected to end `expired`, and a preview's deadline is held to its `atDeadline`
(`test.offer.expired`, `test.preview.deadline`); see **Every screen counts from the provider's
clock**. Around the test the exercise holds
the run to what an agent application holds a provider to between commands: an offer before the agent application stated
capacity, or beyond the count with nothing dialled on it, is named
(`stream.taskOffered.beforeCapacity`, `.overCapacity`); every user the snapshot names is looked up
through `getUserDetails` and the answer held to the shape, nobody unasked, nobody described as
nothing (`getUserDetails.user.*`, `getUserDetails.unasked`, `connection.getUserDetails.empty`); and
the second adapter a `rebuild` gives comes up signed in as the same session from the secrets alone
before it reads anything (`test.reload.session`), and is then held to everything the first was on
connect: the methods its declarations call for, the agent application's report, a capacity stated to it, its
snapshot read as the connect snapshot was, and its audio opened afresh on a task carried with
`audio: "started"`. The result also says which rules the run evaluated, pass or fail, in
`rulesTested`: the validators' as each was applied, the stream's as each case was considered. A
test that needs a rule to have run asserts it there, not from an empty `violations`; a rule absent
from it was never looked at. With the audio open on a softphone,
the test mutes it for one second and reports the leg through `recordStep`, begun and then ended,
and with the task on hold sends a mute begun there past the validator and expects `failed`, naming an
adapter that records it (`test.recordStep.held`);
expecting each report `recorded` with the provider-selected history `at` (`test.recordStep.failed`, `.rejected`, `result.recordStep.at`); then it mutes again and
ends the call muted, so the leg is open when the audio ends, the provider closes it
in the completing publication or the open entry is refused (`task.history.muted.open`),
and the test's closing report after the audio ended is expected `recorded` and to change nothing:
a record restated afterwards with that leg's duration altered is named (`test.recordStep.overwritten`).
Where the provider restates the task's record afterwards, each leg is in it or the hole is named
(`test.recordStep.history`). Given `rebuild`, a way to build the adapter again as an agent application reload
does, the test reloads the agent application as a reload happens: the first client is unsubscribed,
disconnected and its session closed (`test.reload.handover`), and only then is a second adapter
built and connected for the same session with the same context and the same `store`; its snapshot
must carry the task with that leg at its acknowledged provider timestamp and the reported actor, and the run goes on with the second as its
connection to the end. An adapter that composed the record in memory is named
(`test.reload.snapshot`, `test.reload.history`, `.rejected`). The second adapter's snapshot is taken as any resync is: held to what the stream knew
before it replaces it, so a phase gone backwards, a record that shrank or audio forgotten on a task
still at work is named by the stream's own rules (`stream.snapshot.phase`, `.history`,
`.audio`). The second adapter is held to what the first was: the same provider
(`test.reload.manifest`), a snapshot that stands as any snapshot must, and a record that lost none
of the entries the first had published. Nothing about the reload is exempt from any rule. The
second adapter opens its session from the same `secrets`: an adapter that holds a session has
already put what would rebuild it into the secrets store, from the moment it was handed one, not
only when a flow completes. Once the task has ended, the store the test handed the adapter holds no
key naming the task's assignment id, delimited, never as a run of characters inside another id
(`test.store.retained`); an adapter whose keys never named the task leaves the rule unevaluated,
and the result says so. Outside the
interaction phases with `hold` still declared -- in
`confirmed`, where the provider publishes it, and in `completing` once this agent's interaction has ended -- the
test sends `hold` past the validator that would hold it back, and expects `failed`: an adapter
that applies it outside this task's current interaction is named (`test.command.interaction`). With the task on hold, the test sends `end-call` past the
validator the same way and expects `failed`, naming an adapter that ends the agent's part with the caller in the
hold (`test.command.held`). The test cannot put a task into a phase the provider
never publishes, so a provider that goes straight from `pending` to `in-progress` is checked in
`completing` alone. A task the agent completes is
completed from wherever it stands once the test has nothing left to do on it -- from `completing`
after an `end-call`, or from `in-progress` where there is no call to end, which is every chat and
email and a voice task offering no `endCall`.
The test stops where the task offers no way on and says nothing about what it could not reach. A
softphone adapter written for a browser needs its audio APIs supplied by whatever runs the
harness: the test opens audio outside a browser. It is off by default: it issues commands against
whatever platform the adapter is connected to. Turn it on against a test backend.

```ts
const tested = await testAdapter(adapter, context, { collectOnly: true, withCall: true });
expect(tested.violations).toEqual([]);
assertReached(tested, ["task.onCall", "task.audio", "event.task-ended"]);
```
`assertReached(result, subjects)` is the paired assertion: it throws naming every subject the run
never met. Pair it with a control: one subject the run cannot reach, asserted to throw.

Three properties of the harness matter to adapter authors:

- **Violations are collected, never thrown from inside the subscribe listener.**
- **Resources are released even when the adapter fails.** Every unsubscribe, `disconnect()`, and
  `close()` run in a `finally` block, and a throw from any of them is reported as
  `disconnectWasClean: false` rather than being hidden.
- **The session is read, never captured.** Everything is validated against the latest
  `authenticated` state, so a withdrawal published before a snapshot is held against that snapshot.

### Contract scenarios

The testing entry point also exports deterministic, reusable checks for lifecycle behavior that
cannot be established from TypeScript structure alone.

| Helper | Contract checked |
| --- | --- |
| `assertCapabilityWithdrawal(states, snapshot, manifest)` | A capability withdrawn by a later `authenticated` state is gone from the next snapshot: no team member list for a session that no longer leads. Every state is validated on the way, `refreshing` must carry the session over, and the sequence passes only through usable states. |
| `assertTaskCapabilityWithdrawal(tasks, manifest, command)` | A capability withdrawn by a republish of the task is gone from the task: every task in the sequence is validated, all carry the offer's id, at least one capability the offer declared is absent at the end (a locked control is present, not withdrawn), and `command` is clean against the first task and refused against the last for want of a withdrawn capability and nothing else. Pair it with `assertCommandRefusedAfterWithdrawal` on the provider's answer. |
| `assertCommandRefusedAfterWithdrawal(result)` | A command that arrives after its capability was withdrawn fails with `omni.capability-not-enabled`, named by the provider. The same assertion serves a command the provider never supported under a capability it declares. |
| `assertReached(result, subjects)` | The exercise met every subject named; throws listing those it did not. Pair it with a clean `testAdapter` result. |
| `assertAuthenticationRestoreAndExpiry(states, manifest)` | A restored authenticated session can refresh and ends in expiry. Every state is validated, against the manifest's levels. |
| `assertReconnectWithMissedAssignments(before, reconnect, ids)` | A reconnect snapshot restores assignments received while offline. |
| `stillHost(report?, guarantees?, mute?)` | An agent application that reports one thing and never changes, for a test context: `{ online: true }` by default, a report with audio for a softphone voice adapter, and never for a hardphone. |
| `TaskStream`, `BreakStream` | The cross-event models the harness applies after the connect snapshot, exported for an agent application that wants the same rules at its boundary: `seed(snapshot)`, then `apply(envelope)` returns the violations. `new BreakStream({ softphone: true })` also refuses a softphone session the platform's own break (`stream.breakState.softphone`). |
| `assertBreakFollowsItsRequests(envelopes, snapshot?)` | A break follows its requests: a commit's states only after a grant, never backwards, and only the platform's own break arriving in effect unasked. The harness applies the same rules after the connect snapshot. |
| `assertAudioFollowsTheTask(envelopes, snapshot?)` | The audio follows the task and never decides it: every task is introduced once, `task-audio-started` and `task-audio-ended` alternate on work that has begun, audio ends only where it arrived, and what follows the audio ending is `completing` or `task-ended`. The harness applies the same rules to every event after the connect snapshot (`stream.*`). A sequence with no audio satisfies it by never testing it — pair it with the assertion that the audio end is present. |
| `assertHistoryAgreesAcrossTasks(earlier, later)` | Two tasks of one call -- a hand-over, a take-over, a callback: the later restates every earlier step in order, with the same step, instant, person, dial and destination, and any duration already stated unchanged. Throws when either carries no history. |
| `assertBreakAttemptProviders(candidates, asked)` | A break attempt asks every usable provider holding capacity, `refreshing` included, and nothing of a provider whose session is `expired`. |
| `assertBreakBeginsAfterTask(steps)` | A break asked for on a task is committed as `starting-after-task` while work remains and reaches `on-break` only once nothing is outstanding — never beside a task, never later than the step that has none. |
| `assertDeniedAndRetriedBreak(states)` | A denial transitions directly to `not-requested`; a later request can still be granted. |
| `assertBrowserProfileIsolation(left, right, expected)` | Browser reuse follows only the declared isolation scheme. |
| `assertNoBrowserProfileKeyCollisions(scenarios)` | No two distinct scenarios derive the same profile key. Feed it adversarial names. |

Adapters should run the relevant scenarios against deterministic test state before publishing.

> **Assert both directions.** Each helper above rejects a violating input as well as accepting a
> conforming one. Pair every positive case with the violating twin.

## A provider does not style the workspace

How a deployment themes Omni is the agent application's concern and is specified with the agent application, not here. What
belongs in this contract is the boundary. A provider says what a control **is** through its
capabilities and what its work is **called** through the customer's `labels`; how
any of it is drawn is Omni's. A task cannot select a design language, inject a component, or
override the agent's theme and font preferences.
