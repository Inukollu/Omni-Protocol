// Compile-time checks: each `@ts-expect-error` marks a shape the contract must refuse.
import {
  ConnectContext,
  SessionStore,
  HistoryReport,
  HostAudioOutput,
  BROWSER_ISOLATION_SCHEMES,
  OMNI_PROTOCOL_VERSION,
  type AuthenticationState,
  type CompleteAuthenticationResult,
  type HostReport,
  type OpenAudioRequest,
  type Manifest,
  type ProviderEvent,
  type TaskOutcome,
  type Host,
  type HostAudioInput,
  type PersonalBrowser,
  type AgentPreference,
  type SetPreferenceRequest,
  type TeamPolicy,
  type Task,
  type TeamMembers,
  type Ban,
  type PendingPrompt,
  type MemberTask,
  type Shift,
  type PhoneState,
  type PhoneChannel,
  type LinedUpCall,
  type Snapshot,
  type TaskBrowser,
  type TaskCommand,
  type OnCall,
  type TeamCommand,
  type TaskCommandRequest,
} from "../src/index.js";
import { testAdapter, type TestAdapterOptions } from "../src/testing.js";

const EVERY_LEAD_CAPABILITY = { join: true, decline: true, listen: true, coach: true, joinCall: true, takeOverCall: true, decideBreakRequest: true, setBreakPolicy: true, promptBreak: true, ban: true, setPolicy: true } as const;

export const voiceManifest = {
  id: "voice-provider",
  displayName: "Voice Provider",
  channel: "voice",
  supportedProtocolVersions: [OMNI_PROTOCOL_VERSION],
  settleMs: 5000,
  orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }],
  authenticationMethods: ["browser-sso"],
  idleCapabilities: {
    dial: { destinations: "any-number" },
  },
  dialOutcomes: ["answered", "no-answer"],
  phones: ["softphone"],
} satisfies Manifest<"voice">;
// @ts-expect-error A chat provider has no call to hear and lists no phones.
export const chatPhones: Manifest<"chat">["phones"] = ["softphone"];

export const chatManifest = {
  id: "chat-provider",
  displayName: "Chat Provider",
  channel: "chat",
  supportedProtocolVersions: [OMNI_PROTOCOL_VERSION],
  settleMs: 5000,
  authenticationMethods: ["credentials"],
  idleCapabilities: {
    contacts: true,
    colleagueChat: { history: true },
    // @ts-expect-error Dial is available only to a voice provider.
    dial: { destinations: "any-number" },
  },
} satisfies Manifest<"chat">;

export const chatBooksNoCall = {
  ...voiceManifest,
  channel: "chat",
  dialOutcomes: undefined,
  phones: undefined,
  idleCapabilities: {
    calendar: true,
    // @ts-expect-error Booking a call is available only to a voice provider.
    scheduleCall: { destinations: "any-number" },
  },
} satisfies Manifest<"chat">;

export const ladderedManifest = {
  ...voiceManifest,
  orgLevels: [
    { id: "org", label: { en: "Your organisation" } },
    { id: "team", label: { en: "Your queue group" } },
    { id: "person", label: { en: "You" } },
  ],
} satisfies Manifest<"voice">;

export const emailTask = {
  title: "Reply to customer",
  channel: "email",
  taskType: "Customer Support",
  capabilities: { browsers: true, outcomes: true },
  capabilitySource: "queue",
  assignmentId: "alloc-1",
  phase: "in-progress",
  browsers: [],
  completionMode: "agent-command",
  wrapAllowance: 60,
  conversation: { subject: "Refund", unread: 0 },
} satisfies Task<"email">;

export const invalidEmailTask = {
  id: "email-2",
  title: "Reply to customer",
  channel: "email",
  taskType: "Customer Support",
  capabilities: {
    // @ts-expect-error Hold is not an email task capability.
    hold: true,
  },
  capabilitySource: "queue",
  assignmentId: "alloc-1",
  phase: "in-progress",
  browsers: [],
  completionMode: "agent-command",
  wrapAllowance: 60,
  conversation: { subject: "Refund", unread: 0 },
} satisfies Task<"email">;

// A reusing browser declares its scheme; a browser that does not reuse declares none.
export const reusingBrowser = {
  id: "crm", name: "CRM", purpose: "Contact record", url: "https://crm.example.com/contact/42",
  sharedProfile: true,
  isolationScheme: BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME,
} satisfies TaskBrowser;

export const isolatedBrowser = {
  id: "kb", name: "Knowledge", purpose: "Article lookup", url: "https://kb.example.com/",
  sharedProfile: false,
} satisfies TaskBrowser;

// Each refused shape sits on one line so the directive covers it.
// @ts-expect-error A reusing browser with no isolation scheme does not compile.
export const reusingBrowserWithoutAScheme: TaskBrowser = { id: "crm", name: "CRM", purpose: "Contact record", url: "https://crm.example.com/contact/42", sharedProfile: true };
// @ts-expect-error A browser that does not reuse has no scheme to declare.
export const isolatedBrowserWithAScheme: TaskBrowser = { id: "kb", name: "Knowledge", purpose: "Article lookup", url: "https://kb.example.com/", sharedProfile: false, isolationScheme: BROWSER_ISOLATION_SCHEMES.TAB_NAME };

export const voiceHold: TaskCommand<"voice"> = { type: "hold" };
export const chatHold: TaskCommand<"chat"> = { type: "hold" };
// @ts-expect-error No channel has a mute command.
export const voiceMute: TaskCommand<"voice"> = { type: "mute", muted: true };
// @ts-expect-error No channel has a pause command.
export const chatPause: TaskCommand<"chat"> = { type: "pause" };
// @ts-expect-error DTMF is not a task command.
export const voiceDtmf: TaskCommand<"voice"> = { type: "dtmf", digits: "12" };

// provider-automatic completion needs a wrap allowance; agent-command may omit it.
export const untimedAgentCommandTask = { ...emailTask, assignmentId: "email-3", completionMode: "agent-command", wrapAllowance: undefined } satisfies Task<"email">;
export const timedProviderAutomaticTask = { ...emailTask, assignmentId: "email-4", completionMode: "provider-automatic", wrapAllowance: 0 } satisfies Task<"email">;
// @ts-expect-error provider-automatic completion needs an allowance to act on.
export const untimedProviderAutomaticTask: Task<"email"> = { ...emailTask, assignmentId: "email-5", completionMode: "provider-automatic", wrapAllowance: undefined };

// Connecting back is voice only.
export const connectBackCapableVoiceTask = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-9", channel: "voice", capabilities: { connectBack: true, outcomes: true } } satisfies Task<"voice">;
export const voiceConnectBack: TaskCommand<"voice"> = { type: "connect-back", dialId: "dial-1" };
// @ts-expect-error Connecting back dials, and every dial carries the host's dialId.
export const unplacedConnectBack: TaskCommand<"voice"> = { type: "connect-back" };
// @ts-expect-error Chat has nobody to connect back to.
export const chatConnectBackCapability: Task<"chat">["capabilities"] = { connectBack: true };
// @ts-expect-error Email has nobody to connect back to.
export const emailConnectBack: TaskCommand<"email"> = { type: "connect-back", dialId: "dial-1" };

// A chat carries its conversation, and its own commands; no other channel does.
export const chatReply: TaskCommand<"chat"> = { type: "send", sendId: "s-1", text: "Hello", savedReplyId: "hi" };
export const chatControls: Task<"chat">["capabilities"] = { endChat: true, typing: true, internalNotes: true, attachments: { send: true }, transfer: { contactIds: ["billing"] }, savedReplies: [] };
// @ts-expect-error Every send carries the agent application's sendId.
export const unnamedReply: TaskCommand<"chat"> = { type: "send", text: "Hello" };
// @ts-expect-error An email send is a reply, a reply to all, a forward, or a note.
export const emailReply: TaskCommand<"email"> = { type: "send", sendId: "s-1", text: "Hello" };
export const emailAnswer: TaskCommand<"email"> = { type: "send", sendId: "s-1", text: "Hello", mode: "reply", inReplyTo: "m-1", cc: [{ address: "lee@example.com" }] };
export const emailForward: TaskCommand<"email"> = { type: "send", sendId: "s-2", text: "FYI", mode: "forward", inReplyTo: "m-1", to: [{ address: "billing@example.com", name: "Billing" }] };
export const emailNote: TaskCommand<"email"> = { type: "send", sendId: "s-3", text: "Refund approved", internal: true };
// @ts-expect-error A forward names whom it goes to.
export const unaddressedForward: TaskCommand<"email"> = { type: "send", sendId: "s-2", text: "FYI", mode: "forward", inReplyTo: "m-1" };
// @ts-expect-error A note goes to nobody.
export const addressedNote: TaskCommand<"email"> = { type: "send", sendId: "s-3", text: "x", internal: true, to: [{ address: "a@example.com" }] };
export const emailControls: Task<"email">["capabilities"] = { replyAll: true, forward: { addresses: [{ address: "billing@example.com" }] }, internalNotes: true, attachments: {}, transfer: { contactIds: ["billing"] }, savedReplies: [] };
// @ts-expect-error An email has no conversation to end: it is answered and completed.
export const emailEndChat: TaskCommand<"email"> = { type: "end-chat" };
// @ts-expect-error A voice task has no conversation.
export const voiceConversation: Task<"voice">["conversation"] = { presence: { state: "present", since: "2026-08-21T09:00:00Z" }, unread: 0 };
// @ts-expect-error Saved replies are the queue's content: nobody locks them.
export const lockedReplies: Task<"chat">["capabilities"] = { savedReplies: { lockedBy: "team" } };
export const handedOn: TaskOutcome = { type: "transferred", contactId: "billing" };

export const scheduleFollowUp: TaskCommand<"voice"> = { type: "schedule", at: "2026-08-22T10:00:00Z", note: "Call back about the refund" };
export const scheduleCapability: Task<"voice">["capabilities"] = { schedule: true };
// @ts-expect-error A schedule names the time.
export const untimedSchedule: TaskCommand<"voice"> = { type: "schedule", note: "Call back" };
// Chat and email schedule too.
export const chatSchedule: TaskCommand<"chat"> = { type: "schedule", at: "2026-08-22T10:00:00Z" };
export const emailScheduleCapability: Task<"email">["capabilities"] = { schedule: true };
export const expiringOffer = { ...emailTask, assignmentId: "email-9", phase: "pending", acceptance: "consent", expiresInSeconds: 30 } satisfies Task<"email">;
// @ts-expect-error A preview does not expire.
export const expiredPreview: TaskOutcome = { type: "expired", phase: "preview" };
export const expiredConfirmed: TaskOutcome = { type: "expired", phase: "confirmed" };
// Who is on the call is voice only.
export const addingVoiceTask = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-10", channel: "voice", capabilities: { addToCall: { destinations: "contacts-only" } }, phase: "paused", onCall: [{ role: "added", contactId: "tier2", dialId: "dial-3", stage: "ringing", since: "2026-08-21T09:05:00Z" }] } satisfies Task<"voice">;
// @ts-expect-error A dialled entry says where it stands: ringing or joined.
export const unstagedAdded: OnCall = { role: "added", contactId: "tier2", since: "2026-08-21T09:05:00Z" };
// @ts-expect-error Email has nobody on a call.
export const addingEmailTask: Task<"email"> = { ...emailTask, assignmentId: "email-6", onCall: [{ role: "added", contactId: "tier2", stage: "joined", since: "2026-08-21T09:05:00Z" }] };
// @ts-expect-error A party was dialled from nowhere and names no destination.
export const misplacedParty: OnCall = { role: "party", contactId: "tier2", since: "2026-08-21T09:05:00Z" };
// A party's dialId and stage come together.
export const partyRinging: OnCall = { role: "party", dialId: "dial-9", stage: "ringing", since: "2026-08-21T09:05:00Z" };
// A platform callback: stage without a host dial.
export const partyCalledBack: OnCall = { role: "party", stage: "ringing", since: "2026-08-21T09:05:00Z" };
// @ts-expect-error A dial with no stage is half a claim.
export const partyDialledStageless: OnCall = { role: "party", dialId: "dial-9", since: "2026-08-21T09:05:00Z" };
// @ts-expect-error An agent on the call is named by user id, not by a destination.
export const misplacedAgent: OnCall = { role: "agent", contactId: "tier2", since: "2026-08-21T09:05:00Z" };

export const addToTheCall: TaskCommand<"voice"> = { type: "add-to-call", dialId: "dial-4", contactId: "tier2" };
export const removeFromTheCall: TaskCommand<"voice"> = { type: "remove-from-call", contactId: "tier2" };
export const removeTheCustomer: TaskCommand<"voice"> = { type: "remove-from-call", party: true };
export const callSomebodyElse: TaskCommand<"voice"> = { type: "new-call", dialId: "dial-3", contactId: "c-17" };
// @ts-expect-error A new call names a contact or a typed number, never both.
export const callBoth: TaskCommand<"voice"> = { type: "new-call", dialId: "dial-3", contactId: "c-17", number: "+914023456789" };
// @ts-expect-error A new call is voice only.
export const chatNewCall: TaskCommand<"chat"> = { type: "new-call", dialId: "dial-3", contactId: "c-17" };
// @ts-expect-error A remove names one person, not both.
export const removeEverybody: TaskCommand<"voice"> = { type: "remove-from-call", party: true, contactId: "tier2" };
// @ts-expect-error A remove names one person.
export const removeNobody: TaskCommand<"voice"> = { type: "remove-from-call" };
export const endTheCall: TaskCommand<"voice"> = { type: "end-call" };
// @ts-expect-error An add to the call is a dial, so it carries the host's dialId.
export const unplacedAdd: TaskCommand<"voice"> = { type: "add-to-call", contactId: "tier2" };

export const voiceDialOutcomes: Manifest<"voice">["dialOutcomes"] = ["answered", "no-answer"];
// @ts-expect-error Chat dials nothing and declares no dial outcomes.
export const chatDialOutcomes: Manifest<"chat">["dialOutcomes"] = ["answered", "no-answer"];

// Preview is voice only.
export const previewTask = { ...emailTask, conversation: undefined, direction: "outbound", assignmentId: "call-13", channel: "voice", capabilities: {}, phase: "preview", previewEndsInSeconds: 120, atDeadline: "provider-dials" } satisfies Task<"voice">;
export const pressCall: TaskCommand<"voice"> = { type: "dial", dialId: "dial-6" };
// @ts-expect-error Pressing Call dials, and every dial carries the host's dialId.
export const unplacedCall: TaskCommand<"voice"> = { type: "dial" };
export const waitingDeadline: Task<"voice">["atDeadline"] = "waits";
// @ts-expect-error Preparation expiry must not withdraw the task.
export const expiredPreviewDeadline: Task<"voice">["atDeadline"] = "expires";

// Lead acts are team commands that name the member.
export const startListen: TeamCommand = { type: "listen", memberId: "A-1" };
export const coach: TeamCommand = { type: "coach", memberId: "A-1", assignmentId: "alloc-42" };
export const listenTakeOver: TeamCommand = { type: "take-over-call", memberId: "A-1" };
export const answerRequest: TeamCommand = { type: "join", memberId: "A-1", assignmentId: "alloc-42" };
export const leadFeaturesOff: TeamCommand = { type: "lead-features", enabled: false };
// @ts-expect-error Every act on a member's call names the member.
export const unnamedCoach: TeamCommand = { type: "coach" };
// @ts-expect-error Unknown listening mode.
export const eavesdropper: TeamCommand = { type: "monitor", memberId: "A-1" };
// @ts-expect-error A task carries no listening state.
export const listeningLeadTask: Task<"voice"> = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-12", channel: "voice", capabilities: {}, listening: { memberId: "A-1", assignmentId: "alloc-42", mode: "coach", since: "2026-08-21T09:04:00Z" } };

// Lead assist on the task is voice only.
export const askLead: TaskCommand<"voice"> = { type: "lead-assist", action: "request", note: "Refund dispute" };
export const withdrawLead: TaskCommand<"voice"> = { type: "lead-assist", action: "cancel" };
// @ts-expect-error Take-over is a team command.
export const leadTakesOver: TaskCommand<"voice"> = { type: "lead-assist", action: "take-over-call" };
// @ts-expect-error A chat has no call for a lead to join.
export const chatAskLead: TaskCommand<"chat"> = { type: "lead-assist", action: "request" };
export const leadRequestedTask = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-11", channel: "voice", capabilities: { leadAssist: true }, leadAssist: { stage: "requested", since: "2026-08-21T09:04:00Z" } } satisfies Task<"voice">;
export const takenOverTask = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-11", channel: "voice", capabilities: {}, takenOver: { memberId: "A-1", since: "2026-08-21T09:05:00Z" } } satisfies Task<"voice">;
export const endMyPart: TaskCommand<"voice"> = { type: "end-call" };
export const terminateCaller: TaskCommand<"voice"> = { type: "terminate-call" };
export const terminable = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-14", channel: "voice", capabilities: { endCall: true, terminateCall: true } } satisfies Task<"voice">;
// @ts-expect-error A chat has no caller channel to terminate.
export const chatTerminate: TaskCommand<"chat"> = { type: "terminate-call" };
export const liveAudioTask = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-12", channel: "voice", capabilities: {}, audio: "started" } satisfies Task<"voice">;
export const audiolessEmailTask = { ...emailTask, assignmentId: "email-9",
  // @ts-expect-error An email task carries no audio state.
  audio: "started" } satisfies Task<"email">;
export const hiddenUrlBrowser = { id: "crm", name: "CRM", url: "https://crm.example.com/42", purpose: "Customer record", sharedProfile: false, urlVisibility: "hidden" } satisfies TaskBrowser;
export const plainUrlBrowser = { id: "kb", name: "Knowledge", url: "https://kb.example.com/", purpose: "Article lookup", sharedProfile: false } satisfies TaskBrowser;
export const partialUrlBrowser = { id: "kb", name: "Knowledge", url: "https://kb.example.com/", purpose: "Article lookup", sharedProfile: false,
  // @ts-expect-error Unknown URL visibility.
  urlVisibility: "partial" } satisfies TaskBrowser;
export const agentsOwnTab = { id: "tab-1", name: "Intranet", url: "https://intranet.example.com/" } satisfies PersonalBrowser;
export const promisingHost: Host = { guarantees: { browserUrlVisibility: true, personConsent: true }, report: () => noAudioHere, subscribe: () => () => undefined };
export const reticentHost: Host = { guarantees: {}, report: () => noAudioHere, subscribe: () => () => undefined };
export const streamMutingHost: Host = { guarantees: {}, mute: "stream", report: () => noAudioHere, subscribe: () => () => undefined };
// Only a softphone session states the host's mute.
const store: SessionStore = { get: async () => undefined, set: async () => undefined, delete: async () => undefined };
const seatless = { guarantees: {}, report: () => noAudioHere, subscribe: () => () => undefined };
export const softphoneSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, store, phone: "softphone", host: { ...reticentHost, mute: "stream" } };
export const hardphoneSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, store, phone: "hardphone", host: seatless };
export const chatSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, store, host: seatless };
// @ts-expect-error A softphone session's host states what its Mute does.
export const silentSoftphoneSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, store, phone: "softphone", host: seatless };
// @ts-expect-error A hardphone session states no mute.
export const mutingHardphoneSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, store, phone: "hardphone", host: { ...reticentHost, mute: "stream" } };
// @ts-expect-error Every connection carries the session's store.
export const storelessSession: ConnectContext = { protocolVersion: 1, sessionId: "s1", timeZone: "Pacific/Chatham", languages: ["en"], autoAcceptTasks: true, phone: "hardphone", host: seatless };
export const stationMutingHost: Host = { guarantees: {}, mute: "station", report: () => noAudioHere, subscribe: () => () => undefined };
// @ts-expect-error Unknown mute kind.
export const softMutingHost: Host = { guarantees: {}, mute: "soft", report: () => noAudioHere, subscribe: () => () => undefined };
export const headsetMuted: HostAudioInput = { status: "available", localAudio: {} as MediaStream, flowing: false, mutedBy: "station" };
// @ts-expect-error A microphone that is not flowing says who silenced it.
export const silencedByNobody: HostAudioInput = { status: "available", localAudio: {} as MediaStream, flowing: false };
// @ts-expect-error A flowing microphone was silenced by nobody.
export const flowingYetMuted: HostAudioInput = { status: "available", localAudio: {} as MediaStream, flowing: true, mutedBy: "host" };
export const speakerOff: HostAudioOutput = { status: "available", flowing: false, mutedBy: "station" };
export const speakerUnknown: HostAudioOutput = { status: "available" };
export const hostMutedLeg: HistoryReport = { assignmentId: "alloc-1", step: "muted", at: "2026-08-21T09:00:00Z", mutedBy: "host" };
// @ts-expect-error A muted leg says whose the silence was.
export const anonymousMutedLeg: HistoryReport = { assignmentId: "alloc-1", step: "muted", at: "2026-08-21T09:00:00Z" };
// @ts-expect-error Only a muted leg has anyone to name for the silence.
export const mutedHold: HistoryReport = { assignmentId: "alloc-1", step: "held", at: "2026-08-21T09:00:00Z", mutedBy: "host" };
export const lyingHost: Host = {
  // @ts-expect-error A guarantee is present or omitted, never false.
  guarantees: { personConsent: false }, report: () => noAudioHere, subscribe: () => () => undefined };
export const consentOffer = { type: "task-offered", task: { ...emailTask, assignmentId: "email-12", phase: "pending", acceptance: "consent" } } satisfies ProviderEvent<"email">;
export const spokenDiagnostic = { type: "diagnostic", expected: "a party arrives with a name", observed: "party 4471 arrived id-only", assignmentId: "alloc-42" } satisfies ProviderEvent<"voice">;
// @ts-expect-error A diagnostic says what was observed.
export const halfDiagnostic = { type: "diagnostic", expected: "a party arrives with a name" } satisfies ProviderEvent<"voice">;
export const recordedTask = { ...emailTask, assignmentId: "email-14", history: { steps: [{ step: "answered", at: "2026-08-21T00:59:41Z", by: "a-17" }], interactionSeconds: 312, transfers: 1 } } satisfies Task<"email">;
export const bareStepsTask = { ...emailTask, assignmentId: "email-15", history: { steps: [] } } satisfies Task<"email">;
export const arrayRecordTask = { ...emailTask, assignmentId: "email-16",
  // @ts-expect-error History is an object, not an array.
  history: [{ step: "answered", at: "2026-08-21T00:59:41Z" }] } satisfies Task<"email">;
export const revivableError = { type: "transport-status", status: "error", recovery: "reconnect", message: "The session ended on the server." } satisfies ProviderEvent<"voice">;
// @ts-expect-error An error carries a message.
export const unexplainedError = { type: "transport-status", status: "error", recovery: "reconnect" } satisfies ProviderEvent<"voice">;
// @ts-expect-error An error names its recovery.
export const silentError = { type: "transport-status", status: "error" } satisfies ProviderEvent<"voice">;
export const plainActive = { type: "transport-status", status: "active",
  // @ts-expect-error Only an error has a recovery.
  recovery: "reconnect" } satisfies ProviderEvent<"voice">;
// @ts-expect-error An email task cannot be a call a lead took over.
export const emailTakenOver: Task<"email"> = { ...emailTask, assignmentId: "email-7", takenOver: { memberId: "A-1", since: "2026-08-21T09:05:00Z" } };

const asha = { id: "1042", displayName: "Asha Rao", timeZone: "Asia/Kolkata" };
export const leadSession: AuthenticationState = { status: "authenticated", identity: asha, capabilities: { breaks: true, lead: EVERY_LEAD_CAPABILITY } };
// @ts-expect-error No per-action team permission.
export const controlledLead: AuthenticationState = { status: "authenticated", identity: asha, capabilities: { team: { breakControl: true } } };
export const plainSession: AuthenticationState = { status: "refreshing", identity: asha, capabilities: {} };
// @ts-expect-error A usable session says what it may do, {} included.
export const silentSession: AuthenticationState = { status: "authenticated", identity: asha };
// @ts-expect-error A state that is not usable has nothing to declare.
export const expiredWithCapabilities: AuthenticationState = { status: "expired", identity: asha, capabilities: {} };
export const completed: CompleteAuthenticationResult = { status: "authenticated", identity: asha, capabilities: { breaks: true } };
// @ts-expect-error Completion states capabilities.
export const completedSilently: CompleteAuthenticationResult = { status: "authenticated", identity: asha };
export const bareSnapshot: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [] };
export const teamMembers: TeamMembers = { members: [] };
export const askingMember: TeamMembers = { members: [{ id: "A-2", availability: "on-task", request: { assignmentId: "alloc-7", note: "Refund dispute", since: "2026-08-21T09:04:00Z" } }] };
export const providerBlock: Ban = { by: "provider", reason: "Phone not registered" };
export const leadBlock: Ban = { by: "L-9", reason: "Compliance review", endsInSeconds: 3600 };
export const trainingAsk: PendingPrompt = { id: "prompt-1", by: "L-9", reasonId: "training", durationSeconds: 1800, since: "2026-11-25T14:00:00Z" };
// @ts-expect-error a prompt names the lead who prompted it, never the provider.
export const providerAsk: PendingPrompt = { id: "prompt-2", by: undefined, since: "2026-11-25T14:00:00Z" };
export const twoLeadsListening: TeamMembers = { members: [{ id: "A-2", availability: "on-task", listening: [{ leadId: "L-9", assignmentId: "alloc-7", mode: "coach", since: "2026-08-21T09:04:00Z" }, { leadId: "L-4", assignmentId: "alloc-7", mode: "listen", since: "2026-08-21T09:05:00Z" }] }] };
export const lining: AuthenticationState = { status: "authenticated", identity: asha, capabilities: { nextCall: true } };
export const askedForNext: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", break: { status: "not-requested", canRequestBreak: true }, tasks: [], nextCall: { since: "2026-08-21T09:04:00Z" } };
export const nextLinedUp: ProviderEvent<"voice"> = { type: "lined-up", linedUp: { party: { name: "Priya S" }, queue: "Billing", queuedSince: "2026-08-21T09:02:00Z", since: "2026-08-21T09:04:30Z", release: true } };
export const queueEmptied: ProviderEvent<"voice"> = { type: "lined-up" };
// @ts-expect-error A lined-up call has no assignment.
export const linedUpTask: LinedUpCall = { since: "2026-08-21T09:04:30Z", assignmentId: "alloc-57" };
// @ts-expect-error release is present or omitted, never false.
export const heldFast: LinedUpCall = { since: "2026-08-21T09:04:30Z", release: false };
export const busyPhone: PhoneState = { phone: "hardphone", status: "ready", muted: true, channels: [{ state: "active", since: "2026-08-21T09:00:04Z", assignmentId: "alloc-42" }, { state: "held", since: "2026-08-21T09:05:20Z" }] };
export const phoneMoved: ProviderEvent<"voice"> = { type: "phone-updated", phone: { phone: "hardphone", status: "unregistered", channels: [] } };
export const seesThePhone: Manifest<"voice"> = { id: "acme", displayName: "Acme", channel: "voice", supportedProtocolVersions: [1], authenticationMethods: ["credentials"], settleMs: 5000, orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }], phones: ["hardphone"], phoneStatus: true };
// @ts-expect-error A chat provider has no phone to see.
export const chatSeesThePhone: Manifest<"chat"> = { id: "acme", displayName: "Acme", channel: "chat", supportedProtocolVersions: [1], authenticationMethods: ["credentials"], settleMs: 5000, orgLevels: [{ id: "org", label: { en: "Your organisation" } }, { id: "site", label: { en: "Your site" } }, { id: "team", label: { en: "Your team" } }, { id: "person", label: { en: "You" } }], phoneStatus: true };
// @ts-expect-error A channel is one of ringing, active or held.
export const parkedChannel: PhoneChannel = { state: "parked", since: "2026-08-21T09:00:00Z" };
export const myDay: Snapshot<"voice"> = { transport: "active", sessionId: "session-1", textLanguage: "en", providerTime: "2026-08-21T09:00:00Z", break: { status: "not-requested", canRequestBreak: true }, tasks: [], shift: { signedInAt: "2026-08-21T08:58:12Z", talkSeconds: 4210, tasksHandled: 12 } };
export const skillsMoved: ProviderEvent<"voice"> = { type: "skills-updated", skills: { waiting: 5, skills: [{ id: "billing", name: "Billing", waiting: 4, longestWaitSeconds: 192 }] } };
export const demandMoved: ProviderEvent<"voice"> = { type: "demand-updated", demand: { queues: [{ id: "billing", name: "Billing", waiting: 6, longestWaitSeconds: 240, staffing: { ready: 0, "on-task": 7 } }] } };
export const dayMoved: ProviderEvent<"voice"> = { type: "shift-updated", shift: { signedInAt: "2026-08-21T08:58:12Z", talkSeconds: 4482, tasksHandled: 13 } };
export const memberDay: Shift = { signedInAt: "2026-08-21T08:58:12Z" };
export const leadsCopy: MemberTask<"voice"> = { assignmentId: "alloc-7", title: "Billing call", channel: "voice", taskType: "Billing", phase: "completing", completionMode: "provider-automatic", wrapAllowance: 60, wrapEndsInSeconds: 20 };
// @ts-expect-error A lead's copy of a task has no browsers.
export const leadsWorkspace: MemberTask<"voice"> = { ...leadsCopy, browsers: [] };
export const displaced: ProviderEvent<"voice"> = { type: "transport-status", status: "error", recovery: "displaced", message: "Signed in from another agent computer" };
export const wrapping: Task<"voice"> = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-15", channel: "voice", capabilities: {}, phase: "completing", completionMode: "provider-automatic", wrapAllowance: 60, wrapEndsInSeconds: 20 };
// @ts-expect-error A ban names who placed it.
export const anonymousBlock: Ban = {};
// @ts-expect-error Lead capabilities are on the session.
export const teamMembersWithControl: TeamMembers = { members: [], breakControl: true };

export const openWithoutHostAudio: OpenAudioRequest = { assignmentId: "alloc-42" };
export const endedEvent: ProviderEvent<"voice"> = { type: "task-ended", assignmentId: "alloc-42", outcome: { type: "completed", by: "agent" } };
// @ts-expect-error An ending names the assignment it ends.
export const endedByIdAlone: ProviderEvent<"voice"> = { type: "task-ended", outcome: { type: "completed", by: "agent" } };
// @ts-expect-error A command request names the assignment.
export const commandByIdAlone: TaskCommandRequest<"voice"> = { command: { type: "hold" } };
export const noMicrophone: HostReport = { online: true, audio: { input: { status: "unavailable", reason: "in-use", failure: { code: "host.in-use", message: "Another application holds the microphone", retryable: true } }, output: { status: "unavailable", reason: "no-device", failure: { code: "host.no-speaker", message: "No speaker", retryable: true } } } };
export const noAudioHere: HostReport = { online: true };
// @ts-expect-error An available input carries its audio and flow.
export const readyWithoutAudio: HostReport = { online: true, audio: { input: { status: "available" }, output: { status: "available" } } };

// A control may be locked by a level; only hold and skills are the person's.
export const lockedRecording: Task<"voice"> = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-12", channel: "voice", capabilities: { hold: true, recording: { lockedBy: "team", reason: "Nobody on this team records" } }, party: { name: "Asha", number: { lockedBy: "org" }, email: { lockedBy: "site" } } };
// @ts-expect-error An email task has no recording to lock.
export const emailLockedRecording: Task<"email"> = { ...emailTask, capabilities: { recording: { lockedBy: "team" } } };
// @ts-expect-error Mute is not a capability.
export const lockedMute: Task<"voice"> = { ...emailTask, conversation: undefined, direction: "inbound", assignmentId: "call-13", channel: "voice", capabilities: { mute: { lockedBy: "team" } } };
export const skillChoice: AgentPreference = { id: "skill:billing", label: "Billing", enabled: true, setBy: "person" };
// @ts-expect-error Connect back is not the person's.
export const connectBackChoice: AgentPreference = { id: "connectBack", label: "Connect back", enabled: false, setBy: "team" };
export const inheritAgain: SetPreferenceRequest = { id: "hold", inherit: true };
// @ts-expect-error Mute is not a preference.
export const muteChoice: AgentPreference = { id: "mute", label: "Mute", enabled: true, setBy: "person" };
export const teamHold: TeamPolicy = { setting: "off", setBy: "team" };
export const siteRecording: TeamPolicy = { setting: "on", setBy: "site", lockedBy: "site" };

export const joinCallListenCommand = { type: "join-call", memberId: "A-1" } satisfies TeamCommand;
export const askedBreakState: import("../src/index.js").BreakState = { status: "not-requested", canRequestBreak: true, pendingPrompt: { id: "prompt-1", by: "lead-1", since: "2026-11-25T14:00:00Z" } };
export const askMemberBreak: import("../src/index.js").TeamBreakCommand = { type: "prompt-break", memberId: "member-1", reasonId: "training", durationSeconds: 1800 };
export const withdrawMemberAsk: import("../src/index.js").TeamBreakCommand = { type: "withdraw-prompt", memberId: "member-1" };
export const blockMember: import("../src/index.js").TeamBreakCommand = { type: "ban", memberId: "member-1", reason: "Compliance review" };
export const unblockMember: import("../src/index.js").TeamBreakCommand = { type: "lift-ban", memberId: "member-1" };
export const decideMemberBreak: import("../src/index.js").TeamBreakCommand = { type: "decide-break-request", memberId: "member-1", decision: "granted" };
export const setTeamBreakPolicy: import("../src/index.js").TeamBreakCommand = { type: "set-break-policy", policy: "automatically-approved" };
export const requireBreakStatus: import("../src/index.js").TeamBreakCommand = { type: "set-break-policy", policy: "approval-required" };
export const suspendBreakRequests: import("../src/index.js").TeamBreakCommand = { type: "set-break-policy", policy: "requests-suspended" };
export const unavailableBreakRequest: import("../src/index.js").BreakState = { status: "not-requested", canRequestBreak: false, requestUnavailableReason: "Busy hours" };
export const breakRequestRetry: import("../src/index.js").BreakState = { status: "not-requested", canRequestBreak: true, retryRequestInSeconds: 300 };
export type UserDetailsMethod = import("../src/index.js").Connection["getUserDetails"];
export const testOptions: TestAdapterOptions = { withCall: true, timeoutMs: 5000 };
export const testEntry: typeof testAdapter = testAdapter;
export const dialPastCall: import("../src/index.js").DialRequest = { dialId: "dial-1", pastCallId: "call-9" };
export const bookContact: import("../src/index.js").ScheduleCallRequest = { contactId: "c-17", at: "2026-12-22T10:00:00Z" };
// @ts-expect-error A dial names whom it is for once.
export const dialTwice: import("../src/index.js").DialRequest = { dialId: "dial-1", destination: "+919876543210", pastCallId: "call-9" };
// @ts-expect-error A booking names whom it is for.
export const bookNobody: import("../src/index.js").ScheduleCallRequest = { at: "2026-12-22T10:00:00Z" };
export const lockedTail: import("../src/index.js").Contact = { number: { lockedBy: "org", lastDigits: "3210" } };
// @ts-expect-error A locked email shows no last digits.
export const lockedEmailTail: import("../src/index.js").Contact = { email: { lockedBy: "org", lastDigits: "3210" } };
