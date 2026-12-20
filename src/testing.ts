import {
  browserProfileKey,
  sameCapabilities,
  type Adapter,
  type AuthenticationState,
  type ProviderEventEnvelope,
  type Connection,
  type Snapshot,
  type Task,
  type TaskHistoryStep,
  type BreakStatus,
  type BrowserProfileKeyInput,
  type Channel,
  type ConnectContext,
  type Host,
  type HostGuarantees,
  type HostMute,
  type SessionStore,
  type Refusal,
  type UserId,
  type SecretStore,
  type HostReport,
  type Manifest,
  type ProviderEvent,
  type UserCapabilities,
  type LeadCapabilities,
} from "./index.js";
import {
  assertNoViolations,
  validateAuthenticationState,
  validateBreakTransition,
  validateEventEnvelope,
  validateHostGuarantees,
  validateHostReport,
  validateUserDetails,
  validateCallHistory,
  validateColleagueMessages,
  validateTaskMessages,
  validateSendResult,
  validateColleagueRead,
  validateColleagueSendResult,
  validateColleagueTyping,
  observeRules,
  ruleTested,
  validateHostMute,
  validateSessionStore,
  validateHistoryReport,
  validateManifest,
  validateResult,
  validateSnapshot,
  validateTask,
  validateLanguages,
  validateTimeZone,
  validatePhone,
  validateTaskCommand,
  isTimeZone,
  sameTimeZone,
  type ProtocolViolation,
  type ReaderContext,
} from "./validation.js";

export { ProtocolConformanceError, assertNoViolations, type ProtocolViolation } from "./validation.js";

/** A state that knows who the agent is and what they may do. */
type SignedIn = Extract<AuthenticationState, { status: "authenticated" }>;

/** Parts of the contract a run may never reach; one subject per family of rules. */
const STATE_SUBJECTS = [
  "tasks",
  "task.browsers",
  "task.attributes",
  "task.history",
  "task.onCall",
  "task.leadAssist",
  "task.takenOver",
  "task.externalClosure",
  "task.audio",
  "task.acceptance",
  "task.outcomes",
  "task.destinations",
  "task.custom",
  "task.locked",
  "break.reasons",
  "break.pendingPrompt",
  "ban",
  "ban.signIn",
  "toolsNotReady",
  "team.members",
  "team.request",
  "team.tasks",
  "team.listening",
  "team.shift",
  "team.phone",
  "team.nextCall",
  "team.linedUp",
  "team.pendingPrompt",
  "team.ban",
  "team.toolsNotReady",
  "shift",
  "skills",
  "demand",
  "phone",
  "nextCall",
  "linedUp",
  "labels",
  "contacts",
  "calendar",
  "colleagueChat",
  "team.policies",
] as const;
// A type added to `ProviderEvent` without a row here is a compile error.
const EVENT_TYPES: Record<ProviderEvent["type"], true> = {
  snapshot: true, "transport-status": true, "break-state": true, "task-offered": true, "task-updated": true,
  "task-audio-started": true, "task-audio-ended": true, "task-ended": true, "dial-outcome": true, announcement: true, "queue-summary": true, diagnostic: true,
  "team-updated": true, "team-member-updated": true, "team-member-removed": true, "team-policies-updated": true,
  "contacts-updated": true, "calendar-updated": true, "shift-updated": true, "skills-updated": true, "demand-updated": true, "phone-updated": true, "phone-changed": true, "next-call": true, "lined-up": true,
   "labels-updated": true, "task-message": true, "colleagues-updated": true, "conversation-updated": true, "conversation-removed": true,
};
export type ContractSubject = (typeof STATE_SUBJECTS)[number] | `event.${ProviderEvent["type"]}`;
const CONTRACT_SUBJECTS: readonly ContractSubject[] = [
  ...STATE_SUBJECTS,
  ...(Object.keys(EVENT_TYPES) as ProviderEvent["type"][]).map(type => `event.${type}` as const),
];

// The input is untrusted and already reported on, so nothing here assumes its shape.
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const some = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
// A manifest without a ladder declares no level.
const declaredLevels = (manifest: unknown): readonly string[] =>
  isRecord(manifest) && Array.isArray(manifest.orgLevels)
    ? manifest.orgLevels.filter(isRecord).map(level => level.id).filter((id): id is string => typeof id === "string")
    : [];

function observeTask(value: unknown, seen: Set<ContractSubject>): void {
  if (!isRecord(value)) return;
  seen.add("tasks");
  if (some(value.browsers)) seen.add("task.browsers");
  if (some(value.attributes)) seen.add("task.attributes");
  if (isRecord(value.history) && some(value.history.steps)) seen.add("task.history");
  if (some(value.onCall)) seen.add("task.onCall");
  if (value.leadAssist !== undefined) seen.add("task.leadAssist");
  if (value.takenOver !== undefined) seen.add("task.takenOver");
  if (value.externalClosure !== undefined) seen.add("task.externalClosure");
  if (value.audio !== undefined) seen.add("task.audio");
  if (value.acceptance !== undefined) seen.add("task.acceptance");
  const capabilities = isRecord(value.capabilities) ? value.capabilities : {};
  if (isRecord(capabilities.outcomes)) seen.add("task.outcomes");
  if ([capabilities.addToCall, capabilities.newCall].some(declared => isRecord(declared) && typeof declared.destinations === "string")) seen.add("task.destinations");
  if (some(capabilities.custom)) seen.add("task.custom");
  if (Object.values(capabilities).some(declared => isRecord(declared) && declared.lockedBy !== undefined)) seen.add("task.locked");
}

function observeBreak(value: unknown, seen: Set<ContractSubject>): void {
  if (!isRecord(value)) return;
  if (some(value.reasons)) seen.add("break.reasons");
  if (value.pendingPrompt !== undefined) seen.add("break.pendingPrompt");
  if (value.type === "ban") seen.add("ban");
  if (value.type === "tools-not-ready") seen.add("toolsNotReady");
}

function observeMember(member: unknown, seen: Set<ContractSubject>): void {
  if (!isRecord(member)) return;
  if (some(member.tasks)) seen.add("team.tasks");
  if (some(member.listening)) seen.add("team.listening");
  if (member.shift !== undefined) seen.add("team.shift");
  if (member.request !== undefined) seen.add("team.request");
  if (member.phone !== undefined) seen.add("team.phone");
  if (member.nextCall !== undefined) seen.add("team.nextCall");
  if (member.linedUp !== undefined) seen.add("team.linedUp");
  if (member.pendingPrompt !== undefined) seen.add("team.pendingPrompt");
  if (member.ban !== undefined) seen.add("team.ban");
  if (member.availability === "tools-not-ready") seen.add("team.toolsNotReady");
}

function observePolicies(value: unknown, seen: Set<ContractSubject>): void {
  if (isRecord(value) && Object.keys(value).length > 0) seen.add("team.policies");
}

function observeTeam(value: unknown, seen: Set<ContractSubject>): void {
  if (!isRecord(value)) return;
  if (some(value.members)) seen.add("team.members");
  if (Array.isArray(value.members)) for (const member of value.members) observeMember(member, seen);
  observePolicies(value.policies, seen);
}

function observeSnapshot(value: unknown, seen: Set<ContractSubject>): void {
  if (!isRecord(value)) return;
  if (Array.isArray(value.tasks)) value.tasks.forEach(task => observeTask(task, seen));
  observeBreak(value.break, seen);
  observeTeam(value.team, seen);
  if (some(value.contacts)) seen.add("contacts");
  if (some(value.calendar)) seen.add("calendar");
  if (isRecord(value.colleagueChat) && some(value.colleagueChat.conversations)) seen.add("colleagueChat");
  if (value.shift !== undefined) seen.add("shift");
  if (value.skills !== undefined) seen.add("skills");
  if (value.demand !== undefined) seen.add("demand");
  if (value.phone !== undefined) seen.add("phone");
  if (value.nextCall !== undefined) seen.add("nextCall");
  if (value.linedUp !== undefined) seen.add("linedUp");
  if (value.labels !== undefined) seen.add("labels");
}

function observeEvent(envelope: unknown, seen: Set<ContractSubject>): void {
  const event = isRecord(envelope) ? envelope.event : undefined;
  if (!isRecord(event)) return;
  if (typeof event.type === "string" && event.type in EVENT_TYPES) seen.add(`event.${event.type as ProviderEvent["type"]}`);
  switch (event.type) {
    case "snapshot": observeSnapshot(event.snapshot, seen); break;
    case "break-state": observeBreak(event.break, seen); break;
    case "task-offered":
    case "task-updated": observeTask(event.task, seen); break;
    case "team-updated": observeTeam(event.team, seen); break;
    case "team-member-updated": seen.add("team.members"); observeMember(event.member, seen); break;
    case "team-policies-updated": observePolicies(event.policies, seen); break;
    case "contacts-updated": if (some(event.contacts)) seen.add("contacts"); break;
    case "calendar-updated": if (some(event.calendar)) seen.add("calendar"); break;
    case "shift-updated": seen.add("shift"); break;
    case "skills-updated": seen.add("skills"); break;
    case "demand-updated": seen.add("demand"); break;
    case "phone-updated": seen.add("phone"); break;
    case "next-call": if (event.nextCall !== undefined) seen.add("nextCall"); break;
    case "lined-up": if (event.linedUp !== undefined) seen.add("linedUp"); break;
    case "labels-updated": seen.add("labels"); break;
    case "conversation-updated": seen.add("colleagueChat"); break;
    default: break;
  }
}

export interface AdapterContractResult {
  events: ProviderEventEnvelope[];
  /** The state the session was restored with at sign-in. */
  authenticationState: AuthenticationState;
  /** The latest signed-in state the session published during the run. */
  signedIn: AuthenticationState;
  /** True only when every unsubscribe, `disconnect()`, and `close()` settled without throwing. */
  disconnectWasClean: boolean;
  /** Subjects the run never reached, about which a clean `violations` says nothing. */
  notTested: readonly ContractSubject[];
  /** Every violation observed. Non-empty only when `collectOnly` suppressed the throw. */
  violations: readonly ProtocolViolation[];
  /** Every rule the run evaluated, pass or fail. */
  rulesTested: ReadonlySet<string>;
}

export interface TestAdapterOptions {
  /** Return violations in the result instead of throwing. Defaults to `false`. */
  collectOnly?: boolean;
  /** Drive one ordinary lifecycle on the first task offered. It issues real commands, so use a test backend. */
  withCall?: boolean;
  /** How long the test waits for each thing the provider owes it. Defaults to 5000. */
  timeoutMs?: number;
  /** Builds a fresh adapter for the same session, as a host reload does. */
  rebuild?: () => Adapter<Channel>;
  /** Builds the adapter again after sign-out, to check that a ban survives signing in again. */
  signInAgain?: () => Adapter<Channel>;
  /** The values the queue locks on this session's tasks. Required once any task locks a party field. */
  lockedValues?: readonly string[];
}

/**
 * Adapter conformance exercise: validates the manifest, session, connection, snapshot and every event, then disconnects.
 * Violations are collected rather than thrown inside the adapter's dispatch path, so an async adapter cannot swallow them.
 */
export async function testAdapter<C extends Channel>(
  adapter: Adapter<C>,
  context: ConnectContext,
  options: TestAdapterOptions = {},
): Promise<AdapterContractResult> {
  const rulesTested = new Set<string>();
  const stopObserving = observeRules(rule => { rulesTested.add(rule); });
  const violations: ProtocolViolation[] = [...validateManifest(adapter.manifest)];
  const events: ProviderEventEnvelope<C>[] = [];
  const seen = new Set<ContractSubject>();
  const stream = new TaskStream();
  const breaks = new BreakStream({ softphone: adapter.manifest.channel === "voice" && context.phone === "softphone" });
  const team = new TeamStream();
  let seeded = false;
  const duringRead: ProviderEventEnvelope<C>[] = [];
  let lockedPartySeen = false;

  const storedSecrets = new Map<string, string>();
  const authenticationSecrets: SecretStore = {
    get: async key => storedSecrets.get(key),
    set: async (key, value) => { storedSecrets.set(key, value); },
    delete: async key => { storedSecrets.delete(key); },
  };
  let authentication = await adapter.createAuthenticationSession({ ...context, secrets: authenticationSecrets });

  let connection: Connection<C> | undefined;
  /** False between a reload's first client going down and its second standing. */
  let clientLive = true;
  let unsubscribe: (() => void) | undefined;
  let unsubscribeAuthentication: (() => void) | undefined;
  let unsubscribeHost: (() => void) | undefined;
  let authenticationState: AuthenticationState | undefined;
  let signedIn: SignedIn | undefined;
  let disconnectWasClean = false;

  try {
    authenticationState = await authentication.state();
    const levels = declaredLevels(adapter.manifest);
    violations.push(...validateAuthenticationState(authenticationState, "authentication", { levels }));
    if (authenticationState.status !== "authenticated") {
      throw new Error(
        `Adapter contract exercise requires authenticated test state, received ${authenticationState.status}`,
      );
    }

    // Capabilities can change, so the current session is read at each validation.
    signedIn = authenticationState;
    const current = (): SignedIn => {
      if (signedIn === undefined) throw new Error("unreachable: the exercise has an authenticated session");
      return signedIn;
    };
    // Off until the application switches the team feature on.
    let leadFeaturesOn = false;
    const reader = (): ReaderContext => ({
      self: current().identity.id,
      capabilities: current().capabilities,
      leadFeatures: leadFeaturesOn,
      phone: context.phone,
      sessionId: context.sessionId,
      autoAcceptTasks: context.autoAcceptTasks,
      locked: options.lockedValues,
    });

    const reported = new Set<string>();
    const requireMethod = (on: Connection<C>, name: keyof Connection<C>, because: string) => {
      if (typeof on[name] === "function" || reported.has(name)) return;
      reported.add(name);
      violations.push({
        rule: `connection.${name}.required`,
        path: `connection.${name}`,
        message: `${because}, but the connection does not implement ${name}()`,
      });
    };
    const requireCapabilityMethods = (on: Connection<C>, capabilities: UserCapabilities) => {
      if (capabilities.breaks === true) {
        // The five break methods stand or fall together.
        for (const method of ["requestBreak", "commitBreak", "cancelBreak", "endBreak", "answerPrompt"] as const) {
          requireMethod(on, method, "the user's capabilities include breaks");
        }
      }
      if (capabilities.lead !== undefined) requireMethod(on, "executeTeam", "the user's capabilities include lead");
      if (capabilities.nextCall === true) {
        // The ask, its withdrawal and the release stand together.
        for (const method of ["requestNextCall", "cancelNextCall", "releaseLinedUp"] as const) {
          requireMethod(on, method, "the user's capabilities include nextCall");
        }
      }
      if (some(capabilities.preferences)) requireMethod(on, "setPreference", "the user's capabilities include preferences");
    };

    const onAuthenticationState = (state: AuthenticationState): void => {
      const own = validateAuthenticationState(state, "authentication", { levels });
      violations.push(...own);
      if (own.length > 0) return;
      // An ended session's secrets are deleted before the ending is published.
      if (sessionEnded(state)) {
        ruleTested("authentication.secrets.retained");
        if (storedSecrets.size > 0) {
          violations.push({ rule: "authentication.secrets.retained", path: "authentication.status",
            message: `the session is ${state.status} and the adapter still holds ${storedSecrets.size} stored secret(s): ` +
              "an ended session's secrets are deleted before the ending is published, or a reload restores it" });
        }
      }
      if (state.status === "refreshing") {
        violations.push(...refreshingCarriesOver(current(), state, "authentication"));
      } else if (state.status === "authenticated") {
        signedIn = state;
        if (connection !== undefined) requireCapabilityMethods(connection, state.capabilities);
      }
    };
    unsubscribeAuthentication = authentication.subscribe(onAuthenticationState);

    // The host's reports are validated, and the host is wrapped to see whether the adapter consults it.
    violations.push(...validateHostGuarantees(context.host.guarantees, "context.host.guarantees", adapter.manifest.channel === "voice" ? context.phone : undefined));
    violations.push(...validateTimeZone(context.timeZone, "context.timeZone"));
    violations.push(...validateLanguages(context.languages, "context.languages"));
    violations.push(...validatePhone(context.phone, adapter.manifest, "context.phone"));
    const softphone = adapter.manifest.channel === "voice" && context.phone === "softphone";
    const first = context.host.report();
    violations.push(...validateHostReport(first, "context.host"));
    const hasAudio = isRecord(first) && first.audio !== undefined;
    if (softphone && !hasAudio) {
      violations.push({ rule: "context.host.audio.required", path: "context.host.audio", message: "a softphone session's host reports its audio" });
    }
    if (!softphone && hasAudio) {
      violations.push({ rule: "context.host.audio.unexpected", path: "context.host.audio",
        message: adapter.manifest.channel === "voice" ? "a hardphone session has no audio in the host to report" : `a ${adapter.manifest.channel} connection has no audio for the host to report` });
    }
    violations.push(...validateHostMute(context.host.mute, softphone, "context.host.mute"));
    const storeShape = validateSessionStore((context as { store?: unknown }).store, "context.store");
    violations.push(...storeShape);
    // The store is watched so what the adapter leaves behind is seen.
    const watched = storeShape.length === 0 ? watchStore(context.store) : { store: context.store, held: new Set<string>(), everHeld: new Set<string>() };
    unsubscribeHost = context.host.subscribe(report => {
      violations.push(...validateHostReport(report, "context.host"));
    });
    const consulted = { report: false, subscribe: false };
    const host = {
      guarantees: context.host.guarantees,
      ...(context.host.mute === undefined ? {} : { mute: context.host.mute }),
      report: () => { consulted.report = true; return context.host.report(); },
      subscribe: listener => { consulted.subscribe = true; return context.host.subscribe(listener); },
    } as ConnectContext["host"];

    // The probe connects on an already-aborted signal, with the host and store unwrapped.
    violations.push(...await cancelledConnect(adapter, context));
    const connecting = connectingReports({ ...context, host, store: watched.store } as ConnectContext, violations);
    const connected = connecting.context;
    try {
      connection = await adapter.connect(connected);
    } finally {
      connecting.settled();
    }
    // The standing client: the first connection, or the second after a reload.
    let live = connection;
    // What every connection owes on connect, the first and a reloaded second alike.
    const connectObligations = (on: Connection<C>): void => {
      if (adapter.manifest.timeCheck === true) requireMethod(on, "checkTime", "the manifest declares timeCheck");
      requireMethod(on, "refused", "every connection is told what the host refused");
      // Dial is declared by the capability's presence.
      if (adapter.manifest.idleCapabilities?.dial !== undefined) requireMethod(on, "dial", "the manifest declares dial");
      if (adapter.manifest.idleCapabilities?.scheduleCall !== undefined) requireMethod(on, "scheduleCall", "the manifest declares scheduleCall");
      if (adapter.manifest.idleCapabilities?.cancelScheduledCall === true) requireMethod(on, "cancelScheduledCall", "the manifest declares cancelScheduledCall");
      if (adapter.manifest.idleCapabilities?.rescheduleCall === true) requireMethod(on, "rescheduleCall", "the manifest declares rescheduleCall");
      if (adapter.manifest.idleCapabilities?.callHistory === true) requireMethod(on, "getCallHistory", "the manifest declares callHistory");
      if (adapter.manifest.channel !== "voice") requireMethod(on, "getTaskMessages", `a ${adapter.manifest.channel} provider pages back through each conversation`);
      const colleagueChat = adapter.manifest.idleCapabilities?.colleagueChat;
      if (colleagueChat !== undefined) {
        for (const method of ["findColleagues", "sendColleagueMessage", "markColleagueRead", "setColleagueTyping"] as const) {
          requireMethod(on, method, "the manifest declares colleagueChat");
        }
        if (colleagueChat.history === true) requireMethod(on, "getColleagueMessages", "the manifest declares colleagueChat with history");
      }
      if (softphone) requireMethod(on, "openAudio", "the session is on a softphone");
      if (softphone) requireMethod(on, "recordStep", "the session is on a softphone, whose microphone the host mutes");
    };
    connectObligations(live);
    const tellRefused = (report: Refusal): void => {
      if (typeof live.refused !== "function") return;
      ruleTested("connection.refused.rejected");
      try {
        live.refused(report);
      } catch (error) {
        violations.push({ rule: "connection.refused.rejected", path: "connection.refused", message: `told of a refusal, the adapter threw: ${String(error)}` });
      }
    };

    const eventPayloads = new Map<string, string>();
    let capacityStated: number | undefined;
    // Each waiter is offered every envelope as it lands.
    const waiters = new Set<(envelope: ProviderEventEnvelope<C>) => void>();
    const onEnvelope = (envelope: ProviderEventEnvelope<C>): void => {
      observeEvent(envelope, seen);
      const broken = validateEventEnvelope(envelope as ProviderEventEnvelope, adapter.manifest, "event", reader());
      violations.push(...broken);
      if (broken.length > 0) tellRefused({ artefact: "event", envelopeId: typeof envelope?.id === "string" ? envelope.id : undefined, violations: broken });
      // A diagnostic is a failure in a conformance run.
      if (isRecord(envelope?.event) && envelope.event.type === "diagnostic") {
        violations.push({ rule: "diagnostic.raised", path: "event.diagnostic",
          message: `the provider reported a diagnostic: expected ${String(envelope.event.expected)}; observed ${String(envelope.event.observed)}` });
      }
      violations.push(...notYetReadTasks(eventTasks(envelope), "event"));
      lockedPartySeen ||= eventTasks(envelope).some(locksParty);
      if (eventNamesUsers(envelope)) requireMethod(live, "getUserDetails", "an event publishes a UserId");
      // An offer needs a stated capacity, except a dial the host placed.
      if (isRecord(envelope?.event) && envelope.event.type === "task-offered") {
        if (capacityStated === undefined) {
          violations.push({ rule: "stream.taskOffered.beforeCapacity", path: "event.task",
            message: "a task was offered before the host stated any capacity: work is pulled, and nothing is assigned against a capacity nobody stated" });
        } else if (seeded && stream.openCount() >= capacityStated && !TaskStream.carriesDial(envelope.event.task)) {
          violations.push({ rule: "stream.taskOffered.overCapacity", path: "event.task",
            message: `a task was offered with ${stream.openCount()} already open against a stated capacity of ${capacityStated}` });
        }
      }
      // At count 0 the provider clears the ask and releases any lined-up call.
      if (capacityStated === 0 && isRecord(envelope?.event)) {
        if (envelope.event.type === "next-call" && envelope.event.nextCall !== undefined) {
          violations.push({ rule: "stream.nextCall.stopped", path: "event.nextCall", message: "an ask for the next call was published after the host stated count 0: the agent's capacity is elsewhere, and the ask is cleared with it" });
        }
        if (envelope.event.type === "lined-up" && envelope.event.linedUp !== undefined) {
          violations.push({ rule: "stream.linedUp.stopped", path: "event.linedUp", message: "a call was lined up after the host stated count 0: the agent's capacity is elsewhere, and the call goes back to the queue for anyone" });
        }
      }
      // A redelivered envelope is applied once; the same id with a different payload is named.
      if (typeof envelope?.id === "string") {
        const payload = JSON.stringify(envelope.event);
        const earlier = eventPayloads.get(envelope.id);
        if (earlier !== undefined) {
          if (earlier !== payload) {
            violations.push({ rule: "event.id.reused", path: "event.id",
              message: `envelope ${envelope.id} was delivered again with a different event: an id names one event for the life of the session` });
          }
          return;
        }
        eventPayloads.set(envelope.id, payload);
      }
      // Events delivered while the connect snapshot is read are held until it lands.
      if (seeded) violations.push(...stream.apply(envelope), ...breaks.apply(envelope), ...team.apply(envelope));
      else duringRead.push(envelope);
      events.push(envelope);
      for (const waiter of waiters) waiter(envelope);
    };
    unsubscribe = connection.subscribe(onEnvelope);
    // A host reload: the first client goes down fully before the second connects.
    const handOver = {
      isLive: (): boolean => clientLive,
      down: async (): Promise<boolean> => {
        let clean = true;
        try { unsubscribe?.(); } catch { clean = false; }
        unsubscribe = undefined;
        try { await connection?.disconnect(); } catch { clean = false; }
        try { await authentication.close(); } catch { clean = false; }
        clientLive = false;
        return clean;
      },
      up: async (session: Awaited<ReturnType<Adapter<C>["createAuthenticationSession"]>>, second: Connection<C>): Promise<void> => {
        authentication = session;
        connection = second;
        live = second;
        // The second client owes everything the first did on connect, including a fresh capacity.
        connectObligations(second);
        requireCapabilityMethods(second, current().capabilities);
        try { unsubscribeAuthentication?.(); } catch { /* the closed first session's subscription */ }
        unsubscribeAuthentication = session.subscribe(onAuthenticationState);
        unsubscribe = second.subscribe(onEnvelope);
        clientLive = true;
        // The lead-features switch is per connection, so it is sent again.
        leadFeaturesOn = false;
        const restated = await second.setCapacity({ count: capacityStated ?? 1 });
        violations.push(...validateResult(restated, "setCapacity", "test.reload.setCapacity"));
        await switchOnLeadFeatures(second, "test.reload");
      },
    };

    // Every snapshot the run reads, first or reloaded, is read the same way.
    const snapshotRead = async (source: Connection<C>, read: unknown, path: string): Promise<void> => {
      observeSnapshot(read as Snapshot, seen);
      const broken = validateSnapshot(read, adapter.manifest, path, reader());
      violations.push(...broken);
      if (broken.length > 0) tellRefused({ artefact: "snapshot", violations: broken });
      const tasks = isRecord(read) && Array.isArray(read.tasks) ? read.tasks : [];
      violations.push(...notYetReadTasks(tasks, `${path}.tasks`));
      lockedPartySeen ||= tasks.some(locksParty);
      if (publishesUserIds(read as Snapshot)) {
        requireMethod(source, "getUserDetails", "the snapshot publishes a UserId");
        // The users the snapshot names are looked up, and the answer validated.
        const named = userIdsIn(read as Snapshot);
        if (typeof source.getUserDetails === "function" && named.length > 0) {
          let described: unknown;
          try {
            described = await source.getUserDetails(named as UserId[]);
            violations.push(...validateUserDetails(described, named, "connection.getUserDetails"));
            if (Array.isArray(described) && described.length === 0) {
              violations.push({ rule: "connection.getUserDetails.empty", path: "connection.getUserDetails",
                message: `asked about ${named.join(", ")}, whom the snapshot itself named, the provider described nobody` });
            }
          } catch (error) {
            violations.push({ rule: "connection.getUserDetails.rejected", path: "connection.getUserDetails", message: `getUserDetails rejected rather than answered: ${String(error)}` });
          }
        }
      }
    };
    const snapshot = await connection.snapshot() as Snapshot;
    await snapshotRead(live, snapshot, "snapshot");
    // A declared history is read once, the last week a page at a time up to two pages, and each page held to the request.
    if (adapter.manifest.idleCapabilities?.callHistory === true && typeof live.getCallHistory === "function") {
      const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      let before: string | undefined;
      for (let page = 0; page < 2; page += 1) {
        let answered: unknown;
        try {
          answered = await live.getCallHistory({ since, limit: 20, ...(before === undefined ? {} : { before }) });
        } catch (error) {
          violations.push({ rule: "connection.getCallHistory.rejected", path: "connection.getCallHistory", message: `getCallHistory rejected rather than answered: ${String(error)}` });
          break;
        }
        violations.push(...validateCallHistory(answered, { since, limit: 20 }, declaredLevels(adapter.manifest), `connection.getCallHistory[${page}]`));
        before = isRecord(answered) && typeof answered.next === "string" ? answered.next : undefined;
        if (before === undefined) break;
      }
    }
    // A declared scheduleCall books one call for a published contact, and the calendar shows it within settleMs.
    const scheduling = adapter.manifest.idleCapabilities?.scheduleCall;
    const contactNumber = (Array.isArray(snapshot?.contacts) ? snapshot.contacts : [])
      .map(contact => (isRecord(contact) ? contact.number : undefined)).find((number): number is string => typeof number === "string" && number !== "");
    if (scheduling !== undefined && typeof live.scheduleCall === "function" && contactNumber !== undefined) {
      const from = Date.parse(String(snapshot?.providerTime ?? "2026-01-01T00:00:00Z"));
      const at = new Date((Number.isNaN(from) ? Date.now() : from) + 24 * 60 * 60 * 1000).toISOString();
      let applied: unknown;
      try {
        applied = await live.scheduleCall({ destination: contactNumber, at, note: "Conformance check" });
      } catch (error) {
        violations.push({ rule: "connection.scheduleCall.rejected", path: "connection.scheduleCall", message: `scheduleCall rejected rather than answered: ${String(error)}` });
      }
      if (applied !== undefined) violations.push(...validateResult(applied, "scheduleCall", "connection.scheduleCall"));
      if (isRecord(applied) && applied.status === "applied") {
        ruleTested("test.scheduleCall.unsettled");
        const settle = Number(adapter.manifest.settleMs);
        await new Promise<void>(resolve => setTimeout(resolve, settle));
        let after: unknown;
        try { after = await live.snapshot(); } catch (error) {
          violations.push({ rule: "connection.snapshot.rejected", path: "connection.snapshot", message: `snapshot() after a booked call rejected: ${String(error)}` });
        }
        const calendarOf = (read: unknown): Record<string, unknown>[] => (isRecord(read) && Array.isArray(read.calendar) ? read.calendar.filter(isRecord) : []);
        const booked = calendarOf(after).find(activity => activity.startsAt === at);
        if (after !== undefined && booked === undefined) {
          violations.push({ rule: "test.scheduleCall.unsettled", path: "connection.scheduleCall",
            message: `scheduleCall was applied and ${settle}ms later the calendar has no activity at ${at}: applied says the call is on the calendar, and it is not` });
        }
        // The call just booked is moved, then cancelled, where the provider lets the agent: each shows on the calendar within settleMs.
        const change = async (method: "rescheduleCall" | "cancelScheduledCall", request: Record<string, unknown>,
          settled: (calendar: Record<string, unknown>[]) => boolean, expected: string): Promise<void> => {
          const call = live[method] as ((request: never) => Promise<unknown>) | undefined;
          if (typeof call !== "function") return;
          let answered: unknown;
          try { answered = await call(request as never); } catch (error) {
            violations.push({ rule: `connection.${method}.rejected`, path: `connection.${method}`, message: `${method} rejected rather than answered: ${String(error)}` });
            return;
          }
          violations.push(...validateResult(answered, method, `connection.${method}`));
          if (!isRecord(answered) || answered.status !== "applied") return;
          ruleTested(`test.${method}.unsettled`);
          await new Promise<void>(resolve => setTimeout(resolve, settle));
          let read: unknown;
          try { read = await live.snapshot(); } catch (error) {
            violations.push({ rule: "connection.snapshot.rejected", path: "connection.snapshot", message: `snapshot() after ${method} rejected: ${String(error)}` });
            return;
          }
          if (!settled(calendarOf(read))) {
            violations.push({ rule: `test.${method}.unsettled`, path: `connection.${method}`,
              message: `${method} was applied and ${settle}ms later ${expected}: applied says the calendar has changed, and it has not` });
          }
        };
        if (booked !== undefined && typeof booked.id === "string") {
          const id = booked.id;
          if (booked.canReschedule === true) {
            const moved = new Date(Date.parse(at) + 60 * 60 * 1000).toISOString();
            await change("rescheduleCall", { activityId: id, at: moved },
              calendar => calendar.some(activity => activity.id === id && activity.startsAt === moved), `activity ${id} does not start at ${moved}`);
          }
          if (booked.canCancel === true) {
            await change("cancelScheduledCall", { activityId: id },
              calendar => !calendar.some(activity => activity.id === id), `activity ${id} is still on the calendar`);
          }
        }
      }
    }
    // A declared colleague chat is exercised once: a send and a stop-typing where the agent may post, the newest page of a conversation where there is history, and a read.
    const history = adapter.manifest.idleCapabilities?.colleagueChat?.history === true;
    if (adapter.manifest.idleCapabilities?.colleagueChat !== undefined && typeof live.sendColleagueMessage === "function"
      && typeof live.markColleagueRead === "function" && typeof live.setColleagueTyping === "function"
      && (!history || typeof live.getColleagueMessages === "function")) {
      const self = current().identity.id;
      const conversations = isRecord(snapshot?.colleagueChat) && Array.isArray(snapshot.colleagueChat.conversations)
        ? snapshot.colleagueChat.conversations.filter(isRecord) : [];
      const rejected = (method: string, error: unknown) =>
        violations.push({ rule: `connection.${method}.rejected`, path: `connection.${method}`, message: `${method} rejected rather than answered: ${String(error)}` });
      try {
        const postable = conversations.find(conversation => conversation.send === true && typeof conversation.id === "string");
        if (postable !== undefined) {
          const request = { sendId: `test-send-${Date.now()}`, to: { conversationId: postable.id as string }, text: "Conformance check" };
          violations.push(...validateColleagueSendResult(await live.sendColleagueMessage(request), request, self, "connection.sendColleagueMessage"));
          const typing = { conversationId: postable.id as string, typing: false };
          try {
            violations.push(...validateColleagueTyping(typing, await live.setColleagueTyping(typing), "connection.setColleagueTyping"));
          } catch (error) { rejected("setColleagueTyping", error); }
        }
      } catch (error) { rejected("sendColleagueMessage", error); }
      const paged = conversations.find(conversation => typeof conversation.id === "string");
      if (paged !== undefined) {
        const conversationId = paged.id as string;
        let newest: unknown = isRecord(paged.lastMessage) ? paged.lastMessage.id : undefined;
        if (history && typeof live.getColleagueMessages === "function") {
          try {
            const page: unknown = await live.getColleagueMessages({ conversationId, limit: 20 });
            violations.push(...validateColleagueMessages(page, { limit: 20 }, paged, self, "connection.getColleagueMessages"));
            newest = isRecord(page) && Array.isArray(page.messages) && isRecord(page.messages[0]) ? page.messages[0].id : undefined;
          } catch (error) { rejected("getColleagueMessages", error); }
        }
        if (typeof newest === "string") {
          const request = { conversationId, upTo: newest };
          try {
            violations.push(...validateColleagueRead(request, await live.markColleagueRead(request), "connection.markColleagueRead"));
          } catch (error) { rejected("markColleagueRead", error); }
        }
      }
    }
    stream.seed(snapshot);
    violations.push(...breaks.seed(snapshot));
    team.seed(snapshot);
    seeded = true;
    // Of the events held during the read, kinds a snapshot restates are dropped and the rest applied in order.
    const carried = new Set<string>();
    for (const task of Array.isArray(snapshot?.tasks) ? snapshot.tasks : []) {
      if (isRecord(task) && typeof task.assignmentId === "string") carried.add(task.assignmentId);
    }
    for (const held of duringRead) {
      const event = held.event as Record<string, unknown>;
      if (!SUPERSEDED_BY_A_SNAPSHOT.has(String(event.type))) {
        violations.push(...stream.apply(held), ...breaks.apply(held), ...team.apply(held));
        continue;
      }
      // Marked only when a superseded event was held.
      ruleTested("snapshot.accounts.task", "snapshot.accounts.ended");
      if ((event.type === "task-offered" || event.type === "task-updated") && isRecord(event.task) && typeof event.task.assignmentId === "string" && !carried.has(event.task.assignmentId)) {
        violations.push({ rule: "snapshot.accounts.task", path: "snapshot.tasks",
          message: `${String(event.task.assignmentId)} (${event.task.assignmentId}) was published while the snapshot was read and the snapshot does not carry it: a snapshot accounts for everything the adapter emitted before it resolved` });
      }
      if (event.type === "task-ended" && typeof event.assignmentId === "string" && carried.has(event.assignmentId)) {
        violations.push({ rule: "snapshot.accounts.ended", path: "snapshot.tasks",
          message: `${String(event.assignmentId)} (${event.assignmentId}) ended while the snapshot was read and the snapshot still carries it: a snapshot accounts for everything the adapter emitted before it resolved` });
      }
    }
    duringRead.length = 0;
    requireCapabilityMethods(live, current().capabilities);

    // A voice adapter must read the host's report and subscribe to it.
    ruleTested("connection.host.consulted", "connection.host.subscribed");
    if (adapter.manifest.channel === "voice" && !consulted.report) {
      violations.push({ rule: "connection.host.consulted", path: "connection.host",
        message: "a voice adapter reads the host's report before it declares the agent ready to its platform, and this one never asked" });
    }
    if (adapter.manifest.channel === "voice" && !consulted.subscribe) {
      violations.push({ rule: "connection.host.subscribed", path: "connection.host",
        message: "a voice adapter subscribes to the host's report so it hears of every change, and this one never did" });
    }
    capacityStated = 1;
    const capacity = await connection.setCapacity({ count: capacityStated });
    const malformed = validateResult(capacity, "setCapacity", "connection.setCapacity");
    violations.push(...malformed);
    // The identity must carry the zone the host sent; aliases of one zone count as equal.
    if (isTimeZone(context.timeZone) && !sameTimeZone(current().identity.timeZone, context.timeZone)) {
      violations.push({
        rule: "authentication.identity.timeZone.republished",
        path: "authentication.identity.timeZone",
        message: `the host sent ${context.timeZone} at connect and the identity says ${String(current().identity.timeZone)}: the provider republishes the agent's time zone on the identity`,
      });
    }

    // The team feature is off until switched on; once on, the whole team is owed once.
    const switchOnLeadFeatures = async (on: Connection<C>, at: string): Promise<void> => {
      if (current().capabilities.lead === undefined || typeof on.executeTeam !== "function") return;
      const from = events.length;
      let switched: unknown;
      // On before the call, since the provider may answer with the team at once.
      leadFeaturesOn = true;
      try {
        switched = await on.executeTeam({ command: { type: "lead-features", enabled: true } });
      } catch (error) {
        leadFeaturesOn = false;
        violations.push({ rule: "team.switch.rejected", path: `${at}.executeTeam`, message: `lead-features on was rejected: ${String(error)}` });
      }
      if (switched === undefined) return;
      violations.push(...validateResult(switched, "executeTeam", `${at}.executeTeam`));
      ruleTested("team.required");
      const ms = options.timeoutMs ?? 5000;
      const isBaseline = (envelope: ProviderEventEnvelope<C>): boolean => isRecord(envelope?.event) && envelope.event.type === "team-updated";
      const baseline = events.slice(from).some(isBaseline) || await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => { waiters.delete(waiter); resolve(false); }, ms);
        const waiter = (envelope: ProviderEventEnvelope<C>) => {
          if (!isBaseline(envelope)) return;
          clearTimeout(timer);
          waiters.delete(waiter);
          resolve(true);
        };
        waiters.add(waiter);
      });
      if (!baseline) violations.push({ rule: "team.required", path: "event.team",
        message: `the application switched the team feature on and no team-updated followed within ${ms}ms: the whole team is owed once it is on, members: [] when nobody is in it` });
    };
    await switchOnLeadFeatures(live, "connection");

    if (options.withCall) {
      const localAudio = isRecord(first) && isRecord(first.audio) && isRecord(first.audio.input) && first.audio.input.status === "available"
        ? first.audio.input.localAudio as MediaStream : undefined;
      violations.push(...await testOneCall({
        connection: live, manifest: adapter.manifest, channel: adapter.manifest.channel, softphone, snapshot, events, waiters, stream, localAudio,
        everHeldForTask: (assignment: string) => [...watched.everHeld].some(key => namesTask(key, assignment)), snapshotRead,
        timeoutMs: options.timeoutMs ?? 5000,
        context: connected, secrets: authenticationSecrets, reader, rebuild: options.rebuild, held: watched.held, handOver,
        streams: { stream, breaks, team },
      }));
      // Every offer is owed an ending.
      ruleTested("stream.taskOffered.unended");
      for (const id of stream.unended()) {
        violations.push({ rule: "stream.taskOffered.unended", path: "event.task-ended",
          message: `${id} was offered and never ended: every offer is owed a task-ended, whatever became of the call` });
      }
      // Every dial the test placed, and the provider answered dialling, is owed exactly one outcome.
      ruleTested("stream.dialOutcome.missing");
      for (const id of stream.dialsWithoutOutcome()) {
        violations.push({ rule: "stream.dialOutcome.missing", path: "event.dial-outcome",
          message: `${id} was answered dialling and never got its dial-outcome: every dial ends in exactly one, however it ended` });
      }
    }
    // Capacity is restated down to zero; any later offer is checked against the lower count.
    for (const count of clientLive ? [2, 1, 0] : []) {
      capacityStated = count;
      const restated = await connection.setCapacity({ count });
      violations.push(...validateResult(restated, "setCapacity", "connection.setCapacity"));
    }

    // A ban outlives the session, and its time left runs on while the agent is away.
    if (options.signInAgain !== undefined && clientLive) {
      const refuse = (rule: string, path: string, message: string) => violations.push({ rule, path, message });
      const fresh = await connection.snapshot() as unknown;
      const readAt = Date.now();
      const ban = isRecord(fresh) && isRecord(fresh.break) && isRecord(fresh.break.ban) ? fresh.break.ban : undefined;
      if (ban !== undefined) {
        seen.add("ban.signIn");
        ruleTested("test.signIn.rejected");
        let clean = true;
        try { unsubscribe?.(); } catch { clean = false; }
        unsubscribe = undefined;
        try { await connection.disconnect(); } catch { clean = false; }
        try {
          const out = await authentication.signOut() as unknown;
          ruleTested("test.signIn.signOut");
          if (!isRecord(out) || out.status !== "applied") refuse("test.signIn.signOut", "test.signIn.signOut",
            `the agent's Sign out answered ${JSON.stringify(out)}: the run cannot sign in again from a session that would not end`);
        } catch { clean = false; }
        try { await authentication.close(); } catch { clean = false; }
        clientLive = false;
        if (!clean) refuse("test.signIn.rejected", "test.signIn", "signing out threw: an unsubscribe, disconnect(), signOut() or close() failed");
        try {
          const again = options.signInAgain() as Adapter<C>;
          const session = await again.createAuthenticationSession({ ...context, secrets: authenticationSecrets });
          try {
            const state = await session.state() as unknown;
            ruleTested("test.signIn.session");
            if (!(isRecord(state) && state.status === "authenticated" && isRecord(state.identity) && state.identity.id === current().identity.id)) {
              refuse("test.signIn.session", "test.signIn.session",
                `signed in again, the session says ${String(isRecord(state) ? state.status : state)}; the run needs ${String(current().identity.id)} authenticated to read what the session carries`);
            } else {
              const reconnecting = connectingReports(connected, violations);
              let second: Connection<C>;
              try { second = await again.connect(reconnecting.context); } finally { reconnecting.settled(); }
              try {
                const after = await second.snapshot() as unknown;
                const gotAt = Date.now();
                await snapshotRead(second, after, "test.signIn.snapshot");
                violations.push(...banCarried(ban, after, { readAt, gotAt }));
              } finally {
                try { await second.disconnect(); } catch { refuse("test.signIn.rejected", "test.signIn", "disconnecting the signed-in-again client threw"); }
              }
            }
          } finally {
            try { await session.close(); } catch { refuse("test.signIn.rejected", "test.signIn", "closing the signed-in-again session threw"); }
          }
        } catch (error) {
          refuse("test.signIn.rejected", "test.signIn", `signing in again rejected rather than answered: ${String(error)}`);
        }
      }
    }
  } finally {
    let clean = true;
    try { unsubscribe?.(); } catch { clean = false; }
    try { unsubscribeAuthentication?.(); } catch { clean = false; }
    try { unsubscribeHost?.(); } catch { clean = false; }
    // A failed reload leaves nothing to close.
    if (clientLive) {
      try { await connection?.disconnect(); } catch { clean = false; }
      try { await authentication.close(); } catch { clean = false; }
    }
    disconnectWasClean = clean;
  }

  if (!disconnectWasClean) {
    violations.push({
      rule: "connection.disconnect.clean",
      path: "connection.disconnect",
      message: "an unsubscribe, disconnect(), or close() threw during shutdown",
    });
  }
  if (lockedPartySeen && options.lockedValues === undefined) {
    stopObserving();
    throw new TypeError("a task locks its party's number or email and the run states no lockedValues: task.locked.leak cannot be evaluated; pass the values the queue locked in options.lockedValues");
  }
  if (!options.collectOnly) assertNoViolations(violations);

  stopObserving();
  return {
    events: events as ProviderEventEnvelope[],
    authenticationState: authenticationState as AuthenticationState,
    signedIn: (signedIn ?? authenticationState) as AuthenticationState,
    notTested: CONTRACT_SUBJECTS.filter(subject => !seen.has(subject)),
    disconnectWasClean,
    violations,
    rulesTested,
  };
}

/** Whether a snapshot carries any `UserId`, which obliges the adapter to describe users. */
function publishesUserIds(snapshot: Snapshot | undefined): boolean {
  if (snapshot?.break?.pendingPrompt?.by !== undefined) return true;
  if (snapshot?.break?.ban?.by !== undefined && snapshot.break.ban.by !== "provider") return true;
  if (teamNamesUsers(snapshot?.team)) return true;
  if (chatNamesUsers(snapshot?.colleagueChat)) return true;
  if (!Array.isArray(snapshot?.tasks)) return false;
  return snapshot.tasks.some(taskNamesUsers);
}

/** Every UserId a snapshot publishes: on the record, the room, a lead request, a prompt, a ban, the team member list. */
function userIdsIn(snapshot: Snapshot | undefined): string[] {
  const ids = new Set<string>();
  const add = (value: unknown) => { if (typeof value === "string" && value.length > 0) ids.add(value); };
  add(snapshot?.break?.pendingPrompt?.by);
  if (snapshot?.break?.ban?.by !== "provider") add(snapshot?.break?.ban?.by);
  const team = snapshot?.team as Record<string, unknown> | undefined;
  if (isRecord(team)) {
    for (const member of Array.isArray(team.members) ? team.members : []) {
      if (!isRecord(member)) continue;
      add(member.id);
      if (isRecord(member.pendingPrompt)) add(member.pendingPrompt.by);
      if (isRecord(member.ban) && member.ban.by !== "provider") add(member.ban.by);
      for (const entry of Array.isArray(member.listening) ? member.listening : []) if (isRecord(entry)) add(entry.leadId);
    }
  }
  const chat = snapshot?.colleagueChat as unknown;
  if (isRecord(chat)) {
    for (const id of Array.isArray(chat.colleagues) ? chat.colleagues : []) add(id);
    for (const conversation of Array.isArray(chat.conversations) ? chat.conversations : []) {
      if (!isRecord(conversation)) continue;
      for (const id of Array.isArray(conversation.members) ? conversation.members : []) add(id);
      if (isRecord(conversation.lastMessage)) add(conversation.lastMessage.from);
    }
  }
  for (const task of Array.isArray(snapshot?.tasks) ? snapshot.tasks : []) {
    const t = task as unknown as Record<string, unknown>;
    if (isRecord(t.history) && Array.isArray(t.history.steps)) for (const step of t.history.steps) if (isRecord(step)) add(step.by);
    if (Array.isArray(t.onCall)) for (const entry of t.onCall) if (isRecord(entry)) add(entry.userId);
    if (isRecord(t.leadAssist)) add(t.leadAssist.leadId);
    if (isRecord(t.takenOver)) add(t.takenOver.memberId);
    add(chatAuthor(isRecord(t.conversation) ? t.conversation.lastMessage : undefined));
  }
  if (isRecord(team)) {
    for (const member of Array.isArray(team.members) ? team.members : []) {
      if (!isRecord(member) || !Array.isArray(member.tasks)) continue;
      for (const task of member.tasks) {
        const t = task as Record<string, unknown>;
        if (isRecord(t.history) && Array.isArray(t.history.steps)) for (const step of t.history.steps) if (isRecord(step)) add(step.by);
        if (Array.isArray(t.onCall)) for (const entry of t.onCall) if (isRecord(entry)) add(entry.userId);
        if (isRecord(t.leadAssist)) add(t.leadAssist.leadId);
        if (isRecord(t.takenOver)) add(t.takenOver.memberId);
      }
    }
  }
  return [...ids];
}

const teamNamesUsers = (team: unknown): boolean =>
  isRecord(team) && some(team.members);

const chatNamesUsers = (chat: unknown): boolean =>
  isRecord(chat) && (some(chat.colleagues) || some(chat.conversations));

/** The user id of the agent who wrote a chat message, where an agent did. */
const chatAuthor = (message: unknown): unknown =>
  isRecord(message) && isRecord(message.from) && message.from.role === "agent" ? message.from.userId : undefined;

const taskNamesUsers = (task: unknown): boolean =>
  isRecord(task) && (
    chatAuthor(isRecord(task.conversation) ? task.conversation.lastMessage : undefined) !== undefined ||
    (isRecord(task.history) && Array.isArray(task.history.steps) && task.history.steps.some(step => isRecord(step) && step.by !== undefined)) ||
    (isRecord(task.leadAssist) && task.leadAssist.leadId !== undefined) ||
    isRecord(task.takenOver));


/** Whether an event publishes a `UserId`, on a team member list, a task, or the snapshot a reconnect carries. */
function eventNamesUsers(envelope: unknown): boolean {
  const event = isRecord(envelope) ? envelope.event : undefined;
  if (!isRecord(event)) return false;
  switch (event.type) {
    case "snapshot": return publishesUserIds(event.snapshot as Snapshot);
    case "break-state": return isRecord(event.break) && ((isRecord(event.break.pendingPrompt) && event.break.pendingPrompt.by !== undefined)
      || (isRecord(event.break.ban) && event.break.ban.by !== undefined && event.break.ban.by !== "provider"));
    case "task-offered":
    case "task-updated": return taskNamesUsers(event.task);
    case "team-updated": return teamNamesUsers(event.team);
    case "team-member-updated": return isRecord(event.member) && event.member.id !== undefined;
    case "team-member-removed": return true;
    case "colleagues-updated": return some(event.colleagues);
    case "conversation-updated": return true;
    case "task-message": return isRecord(event.message) && chatAuthor(event.message) !== undefined;
    default: return false;
  }
}

/**
 * `refreshing` carries the identity and capabilities of the session it refreshes. A change to
 * either is published as `authenticated`; a different identity is a new session.
 */
function refreshingCarriesOver(
  signedIn: SignedIn,
  state: Extract<AuthenticationState, { status: "refreshing" }>,
  path: string,
): ProtocolViolation[] {
  const found: ProtocolViolation[] = [];
  if (state.identity.id !== signedIn.identity.id) {
    found.push({
      rule: "authentication.refreshing.identity",
      path: `${path}.identity.id`,
      message: "refreshing carries the identity of the session it refreshes; a different identity is a new session",
    });
  }
  if (!sameCapabilities(state.capabilities, signedIn.capabilities)) {
    found.push({
      rule: "authentication.refreshing.capabilities",
      path: `${path}.capabilities`,
      message: "refreshing carries the capabilities of the session it refreshes; a change is published as authenticated",
    });
  }
  return found;
}

/** Calls `connect()` on an already-cancelled signal and names an adapter that connects anyway or fails for another reason. */
async function cancelledConnect<C extends Channel>(adapter: Adapter<C>, context: ConnectContext): Promise<ProtocolViolation[]> {
  const cancel = new AbortController();
  cancel.abort(new Error("the agent application cancelled this sign-in"));
  const { transportStatus: _unused, ...rest } = context;
  try {
    const stray = await adapter.connect({ ...rest, signal: cancel.signal } as ConnectContext);
    try { await stray.disconnect(); } catch { /* best effort */ }
    return [{ rule: "connect.signal.aborted", path: "connect.signal",
      message: "connect() resolved on a signal already aborted; a cancelled sign-in fails with signal.reason" }];
  } catch (error) {
    return error === cancel.signal.reason ? [] : [{ rule: "connect.signal.reason", path: "connect.signal",
      message: `connect() on an aborted signal failed with ${String(error)}, not with signal.reason` }];
  }
}

/**
 * The host's `transportStatus`, handed on so that each report is checked: the `connecting` arm,
 * and only while `connect()` is pending. After it settles the connection carries the status.
 */
function connectingReports(context: ConnectContext, violations: ProtocolViolation[]): { context: ConnectContext; settled(): void } {
  const report = context.transportStatus;
  if (report === undefined) return { context, settled: () => {} };
  let settled = false;
  return {
    context: {
      ...context,
      transportStatus: (update: unknown) => {
        const at = "connect.transportStatus";
        if (settled) {
          violations.push({ rule: "connect.transportStatus.late", path: at,
            message: "reported through the context after connect() settled; the connection's own transport-status speaks from then on" });
        }
        if (!isRecord(update) || update.status !== "connecting") {
          violations.push({ rule: "connect.transportStatus.status", path: `${at}.status`,
            message: `before a connection exists the only status is connecting, not ${JSON.stringify(isRecord(update) ? update.status : update)}` });
        } else if (update.message !== undefined && (typeof update.message !== "string" || update.message.trim() === "")) {
          violations.push({ rule: "connect.transportStatus.message", path: `${at}.message`, message: "a message must not be empty when present" });
        }
        report(update as { status: "connecting"; message?: string });
      },
    } as ConnectContext,
    settled: () => { settled = true; },
  };
}

/** Validates each state of a published sequence, and that every `refreshing` carries over the session before it. */
function assertSignedInSequence(states: readonly AuthenticationState[], levels: readonly string[], summary: string): void {
  const found: ProtocolViolation[] = [];
  let signedIn: SignedIn | undefined;
  states.forEach((state, index) => {
    const path = `states[${index}]`;
    const own = validateAuthenticationState(state, path, { levels });
    found.push(...own);
    if (own.length > 0) return;
    if (state.status === "authenticated") signedIn = state;
    else if (state.status === "refreshing" && signedIn !== undefined) found.push(...refreshingCarriesOver(signedIn, state, path));
  });
  assertNoViolations(found, summary);
}

/**
 * Validates restored authentication followed by a refresh failure or expiry. Every state is
 * validated against the manifest's levels, and a `refreshing` state must carry over the session it refreshes.
 */
export function assertAuthenticationRestoreAndExpiry(
  states: readonly AuthenticationState[],
  manifest: Manifest,
): void {
  assertSignedInSequence(states, declaredLevels(manifest), "Authentication scenario");
  if (states.length < 2 || states[0]?.status !== "authenticated") {
    throw new Error("Authentication scenario must start with a restored authenticated state");
  }
  const expiredIndex = states.findIndex(state => state.status === "expired");
  if (expiredIndex < 1 || states.at(-1)?.status !== "expired") {
    throw new Error("Authentication scenario must end in an expired state");
  }
  const refreshingIndex = states.findIndex(state => state.status === "refreshing");
  if (refreshingIndex >= 0 && refreshingIndex > expiredIndex) {
    throw new Error("Refreshing state must occur before expiry");
  }
}

/** The failure code of a failed answer, as the provider stated it. */
function failureCode(answer: Record<string, unknown>): unknown {
  return isRecord(answer.failure) ? answer.failure.code : undefined;
}

/** Whether a published state ends the session, so its stored secrets must already be gone. */
function sessionEnded(state: AuthenticationState): boolean {
  return state.status === "signed-out" || state.status === "terminated"
    || (state.status === "expired" && state.failure?.retryable !== true);
}

/** Whether a store key names the task: the id as a delimited token, never as a run of characters inside another id. */
function namesTask(key: string, assignment: string): boolean {
  return key.split(/[^A-Za-z0-9_-]+/).includes(assignment);
}

/** Whether a task's party stands locked on its number or email, which is what obliges a run to state the locked values. */
function locksParty(task: unknown): boolean {
  if (!isRecord(task) || !isRecord(task.party)) return false;
  const locked = (value: unknown) => isRecord(value) && value.lockedBy !== undefined;
  return locked(task.party.number) || locked(task.party.email);
}

/** The tasks an envelope carries: the one a task event names, or a snapshot event's list. */
function eventTasks(envelope: unknown): unknown[] {
  if (!isRecord(envelope) || !isRecord(envelope.event)) return [];
  const event = envelope.event;
  if (event.type === "task-offered" || event.type === "task-updated") return [event.task];
  if (event.type === "snapshot" && isRecord(event.snapshot) && Array.isArray(event.snapshot.tasks)) return event.snapshot.tasks;
  return [];
}

/** A task published under `not-yet-read` terms fails a conformance run. */
function notYetReadTasks(tasks: readonly unknown[], path: string): ProtocolViolation[] {
  return tasks.flatMap((task, index) => isRecord(task) && task.capabilitySource === "not-yet-read"
    ? [{ rule: "capabilitySource.notYetRead", path: `${path}[${index}].capabilitySource`,
        message: `task ${String(task.assignmentId)} was published under terms the provider could not determine` }]
    : []);
}

/**
 * Asserts a withdrawn capability: `states` begin and end `authenticated` for one identity with a capability gone,
 * and `snapshot`, the first after the last state, agrees with the last.
 */
export function assertCapabilityWithdrawal(
  states: readonly AuthenticationState[],
  snapshot: Snapshot,
  manifest: Manifest,
): void {
  assertSignedInSequence(states, declaredLevels(manifest), "Capability withdrawal");
  const stray = states.findIndex(state => state.status !== "authenticated" && state.status !== "refreshing");
  if (stray >= 0) {
    throw new Error(`Capability withdrawal passes only through usable states; states[${stray}] is ${states[stray]?.status}, which ends the session`);
  }
  const first = states[0];
  const last = states.at(-1);
  if (first?.status !== "authenticated" || last?.status !== "authenticated") {
    throw new Error("Capability withdrawal must begin and end with an authenticated session");
  }
  if (first.identity.id !== last.identity.id) {
    throw new Error("Capability withdrawal must keep the identity: a different identity is a new session");
  }
  const before = first.capabilities;
  const after = last.capabilities;
  const withdrawn =
    (before.breaks === true && after.breaks !== true) ||
    Object.keys(before.lead ?? {}).some(name => after.lead?.[name as keyof LeadCapabilities] !== true) ||
    (before.preferences ?? []).some(was => !(after.preferences ?? []).some(now => now.id === was.id));
  if (!withdrawn) {
    throw new Error("Capability withdrawal must end with at least one capability the first session declared withdrawn");
  }
  assertNoViolations(
    validateSnapshot(snapshot, manifest, "snapshot", { self: last.identity.id, capabilities: after }),
    "Capability withdrawal: the snapshot after the last session must agree with it",
  );
}

/** A command after its capability was withdrawn fails with `omni.capability-not-enabled`. */
export function assertCommandRefusedAfterWithdrawal(result: { status: string; failure?: { code: string } }): void {
  if (result.status !== "failed") {
    throw new Error(`A command after its capability was withdrawn must fail; received ${result.status}`);
  }
  if (result.failure?.code !== "omni.capability-not-enabled") {
    throw new Error(`A command after its capability was withdrawn fails with omni.capability-not-enabled, not ${result.failure?.code}`);
  }
}

/**
 * Asserts a task capability withdrawn mid-task: `tasks` is one task's offer and its republishes, and `command`
 * must pass against the first and be refused against the last only for the withdrawn capability.
 */
export function assertTaskCapabilityWithdrawal(
  tasks: readonly Task[],
  manifest: Manifest,
  command: Record<string, unknown>,
): void {
  const first = tasks[0];
  const last = tasks.at(-1);
  if (tasks.length < 2 || first === undefined || last === undefined) {
    throw new Error("Task capability withdrawal needs the task as offered and at least one republish of it");
  }
  const context = {
    channel: manifest.channel,
    levels: declaredLevels(manifest),
    dialOutcomesDeclared: manifest.dialOutcomes !== undefined,
  };
  tasks.forEach((task, index) => {
    assertNoViolations(validateTask(task, context, `tasks[${index}]`), `Task capability withdrawal: tasks[${index}] must be a task the wire could carry`);
    if (task.assignmentId !== first.assignmentId) {
      throw new Error(`Task capability withdrawal must keep the task: tasks[${index}] is ${task.assignmentId}, and the offer was ${first.assignmentId}`);
    }
  });
  const withdrawn = Object.keys(first.capabilities).filter(name => (last.capabilities as Record<string, unknown>)[name] === undefined);
  if (withdrawn.length === 0) {
    throw new Error("Task capability withdrawal must end with at least one capability the offer declared withdrawn; a locked control is present without permission, not withdrawn");
  }
  const before = validateTaskCommand(command, first, "command", context);
  if (before.length > 0) {
    throw new Error(`Task capability withdrawal: the command must be issuable against the task as offered, or its later refusal proves nothing (${before.map(v => v.rule).join(", ")})`);
  }
  const after = validateTaskCommand(command, last, "command", context);
  const forWant = after.filter(v => withdrawn.some(name => v.rule === `command.capability.${name}`));
  if (forWant.length === 0) {
    throw new Error(`Task capability withdrawal: the command must be refused against the republished task for want of ${withdrawn.join(" or ")}; it was ${after.length === 0 ? "accepted" : `refused for ${after.map(v => v.rule).join(", ")}`}`);
  }
  const other = after.filter(v => !forWant.includes(v));
  if (other.length > 0) {
    throw new Error(`Task capability withdrawal: the republished task refuses the command for more than the withdrawal (${other.map(v => v.rule).join(", ")}); change one thing at a time`);
  }
}

/** Throws unless the run reached every subject named. */
export function assertReached(result: AdapterContractResult, subjects: readonly ContractSubject[]): void {
  const missed = subjects.filter(subject => result.notTested.includes(subject));
  if (missed.length > 0) {
    throw new Error(`The exercise never reached ${missed.join(", ")}: its clean result says nothing about them`);
  }
}

/** Validates duplicate delivery and returns the event sequence Omni applies once per ID. */
export function assertDuplicateEventDelivery<C extends Channel>(
  envelopes: readonly ProviderEventEnvelope<C>[],
): ProviderEventEnvelope<C>[] {
  const byId = new Map<string, ProviderEventEnvelope<C>>();
  let duplicateFound = false;
  for (const envelope of envelopes) {
    const existing = byId.get(envelope.id);
    if (!existing) {
      byId.set(envelope.id, envelope);
      continue;
    }
    duplicateFound = true;
    if (JSON.stringify(existing) !== JSON.stringify(envelope)) {
      throw new Error(`Duplicate event ID '${envelope.id}' changed its payload`);
    }
  }
  if (!duplicateFound) throw new Error("Duplicate delivery scenario requires a repeated event ID");
  return [...byId.values()];
}

/** Validates an authoritative reconnect snapshot containing assignments missed while offline. */
export function assertReconnectWithMissedAssignments<C extends Channel>(
  before: Snapshot<C>,
  reconnect: ProviderEventEnvelope<C>,
  missedAssignmentIds: readonly string[],
): void {
  if (reconnect.event.type !== "snapshot" || reconnect.event.reason !== "reconnected") {
    throw new Error("Reconnect scenario requires a reconnected snapshot event");
  }
  const beforeIds = new Set(before.tasks.map(task => task.assignmentId));
  const refreshedIds = new Set(reconnect.event.snapshot.tasks.map(task => task.assignmentId));
  for (const assignment of missedAssignmentIds) {
    if (beforeIds.has(assignment)) throw new Error(`Task '${assignment}' was not missed before reconnect`);
    if (!refreshedIds.has(assignment)) throw new Error(`Reconnect snapshot is missing task '${assignment}'`);
  }
}

/** Validates a refused break, which returns to `not-requested`, followed by a later granted request. */
export function assertDeniedAndRetriedBreak(approvals: readonly BreakStatus[]): void {
  const asked = approvals.findIndex(approval => approval === "awaiting-approval" || approval === "granted");
  if (asked < 0) throw new Error("Break retry scenario requires an initial request");
  const refused = approvals.indexOf("not-requested", asked + 1);
  if (refused < 0) throw new Error("A refused break must return to not-requested, leaving nothing pending");
  const granted = approvals.findIndex((approval, index) =>
    index > refused && (approval === "granted" || approval === "on-break"));
  if (granted < 0) throw new Error("Break retry scenario must grant a later request");
  const last = approvals.at(-1);
  if (last !== "granted" && last !== "on-break") {
    throw new Error(`Break retry scenario must end granted or in effect, ended ${String(last)}`);
  }
}

// ---------------------------------------------------------------------------
// The task stream: rules that span events.
// ---------------------------------------------------------------------------

const WORK_BEGUN = new Set(["in-progress", "paused", "completing"]);
/** Phases where audio can arrive. */
const AT_WORK = new Set(["in-progress", "paused"]);

const TASK_PHASES_ORDERED = ["pending", "confirmed", "preview", "in-progress", "paused", "completing"] as const;
/** Where a task may be next, by the guide's transition table. */
const REACHABLE_PHASES: Record<string, Set<string>> = {
  pending: new Set(["pending", "confirmed", "preview", "in-progress", "paused", "completing"]),
  confirmed: new Set(["confirmed", "preview", "in-progress", "paused", "completing"]),
  preview: new Set(["preview", "in-progress", "paused", "completing"]),
  "in-progress": new Set(["in-progress", "paused", "completing"]),
  paused: new Set(["paused", "in-progress", "completing"]),
  completing: new Set(["completing"]),
};

/** Event kinds a snapshot restates, and so supersedes when delivered while it is read. */
export const SUPERSEDED_BY_A_SNAPSHOT: ReadonlySet<string> = new Set([
  "snapshot", "transport-status", "break-state", "task-offered", "task-updated", "task-ended",
  "task-audio-started", "task-audio-ended", "team-updated", "team-member-updated", "team-member-removed", "team-policies-updated",
  "contacts-updated", "calendar-updated", "shift-updated", "skills-updated", "demand-updated", "phone-updated", "next-call", "lined-up", "labels-updated",
  "colleagues-updated", "conversation-updated", "conversation-removed",
]);

/** What a stream has said about its tasks, and the rules across events. */
export class TaskStream {
  private readonly tasks = new Map<string, ReturnType<typeof TaskStream.stated>>();
  // An assignment is introduced once; an event naming an ended one is late and not applied.
  private readonly assignments = new Set<string>();
  private readonly endedAssignments = new Set<string>();
  /** Every assignment a `task-offered` introduced, as against one a snapshot carried: each is owed its ending. */
  private readonly offered = new Set<string>();
  /** The last seconds-left value the stream read per task and field, with the provider instant it was published at. */
  private readonly countdowns = new Map<string, Map<string, { value: number; atMs: number }>>();

  /** A countdown must fall by at least the seconds that passed on the provider's clock, within a second. */
  private holdCountdowns(id: string, task: unknown, publishedAt: unknown, at: string, refuse: (rule: string, where: string, message: string) => void): void {
    const atMs = typeof publishedAt === "string" ? Date.parse(publishedAt) : Number.NaN;
    if (!isRecord(task) || Number.isNaN(atMs)) return;
    const known = this.countdowns.get(id) ?? new Map<string, { value: number; atMs: number }>();
    for (const field of ["expiresInSeconds", "previewEndsInSeconds", "wrapEndsInSeconds"] as const) {
      const value = task[field];
      if (typeof value !== "number") { known.delete(field); continue; }
      const before = known.get(field);
      if (before !== undefined) {
        ruleTested("stream.countdown.copied");
        const elapsed = Math.floor((atMs - before.atMs) / 1000);
        // A countdown stops at zero.
        if (elapsed > 0 && value > Math.max(0, before.value - elapsed) + 1) {
          refuse("stream.countdown.copied", `${at}.${field}`,
            `${id} said ${field} ${before.value} at ${new Date(before.atMs).toISOString()} and ${value} at ${new Date(atMs).toISOString()}: ${elapsed}s passed on the provider's clock and the countdown lost fewer; seconds left are worked out at each publication, never copied from the one before`);
        }
      }
      known.set(field, { value, atMs });
    }
    // An overrun grows by at least the seconds that passed.
    const over = task.wrapOverSeconds;
    if (typeof over !== "number") known.delete("wrapOverSeconds");
    else {
      const before = known.get("wrapOverSeconds");
      if (before !== undefined) {
        ruleTested("stream.overrun.copied");
        const elapsed = Math.floor((atMs - before.atMs) / 1000);
        if (elapsed > 0 && over < before.value + elapsed - 1) {
          refuse("stream.overrun.copied", `${at}.wrapOverSeconds`,
            `${id} said wrapOverSeconds ${before.value} at ${new Date(before.atMs).toISOString()} and ${over} at ${new Date(atMs).toISOString()}: ${elapsed}s passed on the provider's clock and the overrun gained fewer; it is worked out at each publication, never copied from the one before`);
        }
      }
      known.set("wrapOverSeconds", { value: over, atMs });
    }
    this.countdowns.set(id, known);
  }
  // Every dial an outcome may name, and whether its outcome has arrived.
  private readonly dials = new Map<string, "placed" | "answered" | "ended">();
  private readonly placedHere = new Set<string>();

  /** The host placed a dial: its outcome, whenever it arrives, is one the stream expects. */
  dialled(dialId: string): void {
    if (!this.dials.has(dialId)) this.dials.set(dialId, "placed");
  }

  /** A dial the test placed itself and the provider answered dialling: it is owed exactly one outcome. */
  placedByTest(dialId: string): void {
    this.dialled(dialId);
    this.placedHere.add(dialId);
  }

  /** The dials the test placed that never got their outcome. */
  dialsWithoutOutcome(): string[] { return [...this.placedHere].filter(id => this.dials.get(id) === "placed"); }

  // How each dial ended, as its dial-outcome said and as the record says.
  private readonly announced = new Map<string, unknown>();
  private readonly recorded = new Map<string, unknown>();

  private noteDials(task: unknown, at?: string, refuse?: (rule: string, where: string, message: string) => void): void {
    if (!isRecord(task)) return;
    const steps = isRecord(task.history) && Array.isArray(task.history.steps) ? task.history.steps : [];
    for (const entry of [...(Array.isArray(task.onCall) ? task.onCall : []), ...steps]) {
      if (isRecord(entry) && typeof entry.dialId === "string") this.dialled(entry.dialId);
    }
    steps.forEach((entry, index) => {
      if (!isRecord(entry) || typeof entry.dialId !== "string" || entry.outcome === undefined) return;
      const said = this.announced.get(entry.dialId);
      if (refuse !== undefined && said !== undefined && said !== entry.outcome) {
        refuse("stream.history.outcome", `${at}.history.steps[${index}].outcome`,
          `${entry.dialId} ended as ${String(said)} on its dial-outcome, and the record says ${String(entry.outcome)}: they say the same`);
      }
      this.recorded.set(entry.dialId, entry.outcome);
    });
  }

  /** Names an event's assignment as ended or unknown; either way the event is not applied. */
  private notOpen(event: Record<string, unknown>, id: string, at: string, refuse: (rule: string, where: string, message: string) => void): void {
    if (this.endedAssignments.has(id)) {
      refuse("stream.assignment.ended", `${at}.assignmentId`,
        `${String(event.type)} names ${id}, an assignment that has ended: a late event lands on the assignment it names, never on another`);
    } else {
      refuse("stream.assignment.unknown", `${at}.assignmentId`, `${id} is not an assignment this stream has seen`);
    }
  }

  /** How many tasks the stream currently holds open. */
  openCount(): number { return this.tasks.size; }

  /** The assignments an offer introduced that are still open: each was owed a `task-ended` that has not come. */
  unended(): string[] { return [...this.offered].filter(id => this.tasks.has(id)); }

  /** Whether an offered task is a dial arriving, which counts against no capacity. */
  static carriesDial(task: unknown): boolean {
    if (!isRecord(task) || !Array.isArray(task.onCall)) return false;
    return task.onCall.some(entry => isRecord(entry) && typeof entry.dialId === "string");
  }

  /** Whether the party is being dialled again, the one thing that brings a completing task back. */
  private partyDialled(task: unknown): boolean {
    if (!isRecord(task) || !Array.isArray(task.onCall)) return false;
    return task.onCall.some(entry => isRecord(entry) && entry.role === "party"
      && (entry.stage === "ringing" || (entry.stage === "joined" && typeof entry.dialId === "string" && this.dials.get(entry.dialId) === "answered")));
  }

  /** The entries of a task's record, each by step and instant, or undefined where the task carries no record. */
  private static record(task: unknown): Set<string> | undefined {
    if (!isRecord(task) || !isRecord(task.history) || !Array.isArray(task.history.steps)) return undefined;
    return new Set(task.history.steps.filter(isRecord).map(entry => `${String(entry.step)}@${String(entry.at)}`));
  }

  /** What a restated record lost of the one read before it: nothing, or the entries by step and instant. */
  private static lost(was: Set<string> | undefined, now: Set<string> | undefined): string[] {
    if (was === undefined || was.size === 0) return [];
    if (now === undefined) return [...was];
    return [...was].filter(key => !now.has(key));
  }

  private static stated(task: unknown): { phase: string; audio: string; source: string; stages: Map<string, string>; record: Set<string> | undefined; assignment: string; channel: string; completionMode: string; wrapAllowance: number | undefined; partyRingingBeforeWork: boolean; direction: unknown } {
    const audio = isRecord(task) && (task.audio === "started" || task.audio === "ended") ? task.audio : "none";
    // The stage of each dialled entry, by dial.
    const stages = new Map<string, string>();
    if (isRecord(task) && Array.isArray(task.onCall)) {
      for (const entry of task.onCall) {
        if (isRecord(entry) && typeof entry.dialId === "string" && typeof entry.stage === "string") stages.set(entry.dialId, entry.stage);
      }
    }
    const partyRingingBeforeWork = isRecord(task) && Array.isArray(task.onCall)
      && task.onCall.some(entry => isRecord(entry) && entry.role === "party" && entry.stage === "ringing" && (typeof entry.dialId === "string" || (task.phase === "preview" && task.atDeadline === "provider-dials" && entry.dialId === undefined)));
    return { partyRingingBeforeWork, direction: isRecord(task) ? task.direction : undefined, channel: String(isRecord(task) ? task.channel : undefined), completionMode: String(isRecord(task) ? task.completionMode : undefined),
      wrapAllowance: isRecord(task) && typeof task.wrapAllowance === "number" ? task.wrapAllowance : undefined,
      phase: String(isRecord(task) ? task.phase : undefined), audio, source: String(isRecord(task) ? task.capabilitySource : undefined), stages, record: TaskStream.record(task), assignment: String(isRecord(task) ? task.assignmentId : undefined) };
  }

  /** Holds a resync snapshot to what the stream knew, then takes it as the state now. */
  resync(snapshot: unknown, at: string): ProtocolViolation[] {
    const found: ProtocolViolation[] = [];
    const refuse = (rule: string, where: string, message: string) => found.push({ rule, path: where, message });
    ruleTested("stream.snapshot.capabilitySource", "stream.snapshot.history", "stream.snapshot.phase", "stream.snapshot.audio");
    if (isRecord(snapshot) && Array.isArray(snapshot.tasks)) {
      snapshot.tasks.forEach((task, index) => {
        if (!isRecord(task) || typeof task.assignmentId !== "string") return;
        // Countdowns are held to the snapshot's providerTime.
        if (typeof snapshot.providerTime === "string") this.holdCountdowns(task.assignmentId, task, snapshot.providerTime, `${at}.tasks[${index}]`, refuse);
        else this.countdowns.delete(task.assignmentId);
        const was = this.tasks.get(task.assignmentId);
        if (was === undefined) return;
        if ((was.source === "queue" || was.source === "nobody") && task.capabilitySource === "not-yet-read") {
          refuse("stream.snapshot.capabilitySource", `${at}.tasks[${index}].capabilitySource`,
            `${task.assignmentId} was published under ${was.source} terms and the snapshot says not-yet-read: terms once read stay read`);
        }
        // A resync may not lose a record entry.
        const lost = TaskStream.lost(was.record, TaskStream.record(task));
        if (lost.length > 0) {
          refuse("stream.snapshot.history", `${at}.tasks[${index}].history`,
            `${task.assignmentId}'s record lost ${lost.join(", ")} on the snapshot: an entry read by the host stays in the record until the task ends`);
        }
        const to = String(task.phase);
        const reachable = REACHABLE_PHASES[was.phase];
        if (reachable !== undefined && (TASK_PHASES_ORDERED as readonly string[]).includes(to) && !reachable.has(to)) {
          const connectingBack = was.phase === "completing" && this.partyDialled(task) && (to === "in-progress" || to === "paused");
          if (!connectingBack) {
            refuse("stream.snapshot.phase", `${at}.tasks[${index}].phase`,
              `${task.assignmentId} was ${was.phase} and the snapshot says ${to}: a task does not go backwards, on an update or on a resync`);
          }
        }
        if (was.audio === "started" && (to === "in-progress" || to === "paused") && task.audio !== "started") {
          refuse("stream.snapshot.audio", `${at}.tasks[${index}].audio`,
            `${task.assignmentId}'s audio was up and the snapshot carries it ${to} without it: audio ends on task-audio-ended and the call moves on, so a snapshot that forgets the audio lost state`);
        }
      });
    }
    this.seed(snapshot);
    return found;
  }

  /** Replaces what is known with a snapshot's tasks, as a snapshot replaces Omni's state. */
  seed(snapshot: unknown): void {
    this.tasks.clear();
    if (!isRecord(snapshot) || !Array.isArray(snapshot.tasks)) return;
    for (const task of snapshot.tasks) {
      if (isRecord(task) && typeof task.assignmentId === "string") {
        this.tasks.set(task.assignmentId, TaskStream.stated(task));
        if (typeof task.assignmentId === "string") this.assignments.add(task.assignmentId);
      }
      this.noteDials(task);
    }
  }

  /** Applies one envelope and returns what it may not say given what came before. */
  apply(envelope: unknown, path = "event"): ProtocolViolation[] {
    const found: ProtocolViolation[] = [];
    const event = isRecord(envelope) ? envelope.event : undefined;
    if (!isRecord(event)) return found;
    const at = `${path}.event`;
    const refuse = (rule: string, where: string, message: string) => found.push({ rule, path: where, message });
    const id = typeof event.assignmentId === "string" ? event.assignmentId : isRecord(event.task) && typeof event.task.assignmentId === "string" ? event.task.assignmentId : undefined;
    const known = id === undefined ? undefined : this.tasks.get(id);
    switch (event.type) {
      case "snapshot":
        found.push(...this.resync(event.snapshot, `${at}.snapshot`));
        break;
      case "task-offered": {
        ruleTested("stream.taskOffered.duplicate");
        if (id === undefined) break;
        if (this.assignments.has(id)) {
          refuse("stream.taskOffered.duplicate", `${at}.task.assignmentId`,
            known !== undefined ? `${id} is already on the stream; an offer introduces an assignment once` : `${id} was already an assignment on this stream: an assignment is named once per offer and never reused, whatever the platform does with its own handle`);
        }
        this.assignments.add(id);
        this.offered.add(id);
        this.tasks.set(id, TaskStream.stated(event.task));
        this.noteDials(event.task, `${at}.task`, refuse);
        this.holdCountdowns(id, event.task, isRecord(envelope) ? envelope.occurredAt : undefined, `${at}.task`, refuse);
        break;
      }
      case "task-updated":
        if (id === undefined) break;
        ruleTested("stream.taskUpdated.unknown");
        if (known === undefined) {
          refuse("stream.taskUpdated.unknown", `${at}.task.assignmentId`, `${id} was never offered or carried on a snapshot`);
          break;
        }
        this.holdCountdowns(id, event.task, isRecord(envelope) ? envelope.occurredAt : undefined, `${at}.task`, refuse);
        ruleTested("stream.taskUpdated.capabilitySource", "stream.taskUpdated.phase", "stream.taskUpdated.audioOpen",
          "stream.taskUpdated.history", "stream.taskAudioEnded.follow", "stream.taskUpdated.audio", "stream.taskUpdated.stage", "stream.taskUpdated.stage.lingering",
          "stream.taskUpdated.direction");
        if (typeof known.direction === "string" && isRecord(event.task) && event.task.direction !== known.direction) {
          refuse("stream.taskUpdated.direction", `${at}.task.direction`,
            `${id} was offered ${known.direction} and the update says ${String(event.task.direction)}: a call's direction is how it began, and stays for the task's life`);
        }
        if ((known.source === "queue" || known.source === "nobody") && isRecord(event.task) && event.task.capabilitySource === "not-yet-read") {
          refuse("stream.taskUpdated.capabilitySource", `${at}.task.capabilitySource`,
            `${id} was published under ${known.source} terms and now says not-yet-read: terms once read stay read, and a re-read that fails is a diagnostic, not a republish`);
        }
        // The stream sees publications, not transitions, so only an unreachable phase is refused.
        {
          const from = known.phase;
          const to = isRecord(event.task) ? String(event.task.phase) : "";
          const reachable = REACHABLE_PHASES[from];
          if (reachable !== undefined && (TASK_PHASES_ORDERED as readonly string[]).includes(to) && !reachable.has(to)) {
            const connectingBack = from === "completing" && this.partyDialled(event.task) && (to === "in-progress" || to === "paused");
            if (!connectingBack) {
              refuse("stream.taskUpdated.phase", `${at}.task.phase`,
                `${id} was ${from} and the update says ${to}: a task does not go backwards, and ${from === "completing" ? "only the party being dialled again, a connect-back or a callback, with its stage on the call, brings a completing task back" : `${to} is not reachable from ${from}`}`);
            }
          }
        }
        {
          const lost = TaskStream.lost(known.record, TaskStream.record(event.task));
          if (lost.length > 0) {
            refuse("stream.taskUpdated.history", `${at}.task.history`,
              `${id}'s record lost ${lost.join(", ")} on the update: an entry read by the host stays in the record until the task ends`);
          }
        }
        {
          const to = isRecord(event.task) ? String(event.task.phase) : "";
          if (to === "completing" && known.audio === "started" && known.phase !== "completing") {
            refuse("stream.taskUpdated.audioOpen", `${at}.task.phase`,
              `${id} moves to completing with its audio still started: the audio ends first, on task-audio-ended, and a wrap-up with the call still up is audio that never ended`);
          }
        }
        // A connect-back is the one exception.
        if (known.audio === "ended") {
          const phase = isRecord(event.task) ? String(event.task.phase) : "";
          if (phase !== "completing" && !(known.phase === "completing" && this.partyDialled(event.task))) {
            refuse("stream.taskAudioEnded.follow", `${at}.task.phase`,
              `after its audio ended, ${id} completes or ends; ${phase} is a phase the audio does not decide`);
          }
        }
        // Only task-audio events move audio; an update may release ended to none.
        {
          const next = TaskStream.stated(event.task);
          if (known.audio !== next.audio && !(known.audio === "ended" && next.audio === "none")) {
            refuse("stream.taskUpdated.audio", `${at}.task.audio`,
              `a task-updated re-states audio, it does not move it: ${id} held ${known.audio} and the update says ${next.audio}; audio arrives on task-audio-started and ends on task-audio-ended`);
          }
          // Only an answered dial-outcome moves a dialled entry to joined.
          for (const [dialId, stage] of next.stages) {
            if (stage === "joined" && known.stages.get(dialId) === "ringing" && this.dials.get(dialId) !== "answered") {
              refuse("stream.taskUpdated.stage", `${at}.task.onCall`,
                `a task-updated re-states a stage, it does not move it: ${dialId} was ringing and the update says joined before any answered dial-outcome for it`);
            }
            // joined is stated once, on the publication after the answered outcome.
            if (stage === "joined" && known.stages.get(dialId) === "joined") {
              refuse("stream.taskUpdated.stage.lingering", `${at}.task.onCall`,
                `${dialId} was already published joined and the update says it again: joined is transient, stated once on the publication after the answered outcome, and a party with no stage is on the call`);
            }
          }
          this.tasks.set(id, next);
        }
        this.noteDials(event.task, `${at}.task`, refuse);
        break;
      case "task-audio-started":
        ruleTested("stream.taskAudioStarted.beforeWork", "stream.taskAudioStarted.duplicate", "stream.taskAudio.channel", "stream.assignment.ended", "stream.assignment.unknown");
        if (id === undefined) break;
        if (known === undefined) {
          this.notOpen(event, id, at, refuse);
          break;
        }
        // Ring-back is audio, so a party being dialled may have audio before work begins.
        if (known.channel !== "voice") {
          refuse("stream.taskAudio.channel", `${at}.type`, "only a voice task has audio transitions");
          break;
        }
        if (!AT_WORK.has(known.phase) && !known.partyRingingBeforeWork) {
          refuse("stream.taskAudioStarted.beforeWork", `${at}.assignmentId`,
            `audio cannot arrive on ${id} while it is ${known.phase}: a task is never its audio, and its work has not begun`);
        }
        if (known.audio === "started") {
          refuse("stream.taskAudioStarted.duplicate", `${at}.assignmentId`, `audio already started on ${id}; started and ended alternate`);
        }
        known.audio = "started";
        break;
      case "task-audio-ended":
        ruleTested("stream.taskAudioEnded.beforeWork", "stream.taskAudioEnded.silent", "stream.taskAudio.channel", "stream.assignment.ended", "stream.assignment.unknown");
        if (id === undefined) break;
        if (known === undefined) {
          this.notOpen(event, id, at, refuse);
          break;
        }
        if (known.channel !== "voice") {
          refuse("stream.taskAudio.channel", `${at}.type`, "only a voice task has audio transitions");
          break;
        }
        if (!WORK_BEGUN.has(known.phase) && !known.partyRingingBeforeWork) {
          refuse("stream.taskAudioEnded.beforeWork", `${at}.assignmentId`,
            `audio cannot end on ${id} while it is ${known.phase}: a task is never its audio, and its work has not begun`);
        }
        if (known.audio !== "started") {
          refuse("stream.taskAudioEnded.silent", `${at}.assignmentId`,
            `audio cannot end on ${id} where none arrived: audio attaches on task-audio-started, or on a task carried with audio started`);
        }
        known.audio = "ended";
        break;
      case "task-ended":
        ruleTested("stream.assignment.ended", "stream.assignment.unknown");
        if (id === undefined) break;
        if (known === undefined) {
          this.notOpen(event, id, at, refuse);
          break;
        }
        ruleTested("stream.taskEnded.audioOpen");
        if (known.audio === "started") {
          refuse("stream.taskEnded.audioOpen", `${at}.assignmentId`,
            `${id} ended with its audio still started: the audio ends first, on task-audio-ended, whatever the outcome`);
        }
        // Off voice, completing marks the end of interaction and starts the wrap allowance.
        ruleTested("stream.taskEnded.unwrapped");
        // An agent's own complete is exempt.
        if (known.channel !== "voice" && known.completionMode === "provider-automatic" && known.wrapAllowance !== undefined && known.wrapAllowance > 0
          && known.phase !== "completing" && isRecord(event.outcome) && event.outcome.type === "completed" && event.outcome.by === "provider") {
          refuse("stream.taskEnded.unwrapped", `${at}.outcome`,
            `${id} was completed from ${known.phase} with a wrap allowance of ${known.wrapAllowance}s under provider-automatic: off voice, completing is the provider's word that interaction ended and the allowance's start, and it was never published`);
        }
        this.endedAssignments.add(id);
        this.tasks.delete(id);
        break;
      case "task-message":
        // A message lands on the chat it names, and on no other.
        ruleTested("stream.assignment.ended", "stream.assignment.unknown");
        if (id !== undefined && known === undefined) this.notOpen(event, id, at, refuse);
        break;
      case "dial-outcome": {
        // A dial can outlive its call, so its outcome may name an ended task.
        ruleTested("stream.assignment.unknown");
        if (typeof event.assignmentId === "string" && !this.assignments.has(event.assignmentId)) {
          refuse("stream.assignment.unknown", `${at}.assignmentId`, `${event.assignmentId} is not an assignment this stream has seen`);
        }
        if (typeof event.dialId !== "string") break;
        const dial = this.dials.get(event.dialId);
        if (dial === undefined) {
          refuse("stream.dialOutcome.unknown", `${at}.dialId`,
            `${event.dialId} is not a dial the host placed or a task carried: an outcome ends a dial somebody made`);
        } else if (dial !== "placed") {
          refuse("stream.dialOutcome.duplicate", `${at}.dialId`, `${event.dialId} already has its outcome; a dial ends once`);
        }
        this.dials.set(event.dialId, event.outcome === "answered" ? "answered" : "ended");
        ruleTested("stream.history.outcome");
        const recorded = this.recorded.get(event.dialId);
        if (recorded !== undefined && recorded !== event.outcome) {
          refuse("stream.history.outcome", `${at}.outcome`,
            `the record says ${event.dialId} ended as ${String(recorded)}, and its dial-outcome says ${String(event.outcome)}: they say the same`);
        }
        this.announced.set(event.dialId, event.outcome);
        break;
      }
      default:
        break;
    }
    return found;
  }
}

// ---------------------------------------------------------------------------
// Driving one call.
// ---------------------------------------------------------------------------

interface CallTest<C extends Channel> {
  connection: Connection<C>;
  manifest: Manifest<C>;
  context: ConnectContext;
  secrets: SecretStore;
  reader: () => ReaderContext;
  rebuild: (() => Adapter<Channel>) | undefined;
  /** Every key the watched store currently holds. */
  held: ReadonlySet<string>;
  /** Whether the store ever held a key naming the task. */
  everHeldForTask: (assignment: string) => boolean;
  /** Takes the first client down and brings the second up, as a host reload does. */
  handOver: { isLive: () => boolean; down: () => Promise<boolean>; up: (session: Awaited<ReturnType<Adapter<C>["createAuthenticationSession"]>>, second: Connection<C>) => Promise<void> };
  /** Reads a snapshot the way the connect snapshot was read. */
  snapshotRead: (source: Connection<C>, snapshot: unknown, path: string) => Promise<void>;
  /** The streams the run holds its events to, re-seeded from the reloaded client's snapshot. */
  streams: { stream: TaskStream; breaks: BreakStream; team: TeamStream };
  channel: Channel;
  softphone: boolean;
  snapshot: unknown;
  events: readonly ProviderEventEnvelope<C>[];
  waiters: Set<(envelope: ProviderEventEnvelope<C>) => void>;
  stream: TaskStream;
  localAudio: MediaStream | undefined;
  timeoutMs: number;
}

/** Drives one ordinary lifecycle on the first task offered and validates each step. It stops where the task offers no way on. */
async function testOneCall<C extends Channel>(call: CallTest<C>): Promise<ProtocolViolation[]> {
  const found: ProtocolViolation[] = [];
  const refuse = (rule: string, path: string, message: string) => found.push({ rule, path, message });
  const isTask = (value: unknown): value is Record<string, unknown> => isRecord(value) && typeof value.assignmentId === "string";

  // Wait for an envelope that satisfies `matches`, looking first at what already arrived.
  const waitFor = <T>(what: string, matches: (envelope: ProviderEventEnvelope<C>) => T | undefined, from: number,
    within: { ms: number; onExpiry: () => void } = { ms: call.timeoutMs, onExpiry: () => refuse("test.timeout", "test", `the provider owed ${what} within ${call.timeoutMs}ms and it never arrived`) }): Promise<{ found: T; at: number } | undefined> =>
    new Promise(resolve => {
      for (let index = from; index < call.events.length; index += 1) {
        const hit = matches(call.events[index]!);
        if (hit !== undefined) { resolve({ found: hit, at: index + 1 }); return; }
      }
      const timer = setTimeout(() => {
        call.waiters.delete(waiter);
        within.onExpiry();
        resolve(undefined);
      }, within.ms);
      const waiter = (envelope: ProviderEventEnvelope<C>) => {
        const hit = matches(envelope);
        if (hit === undefined) return;
        clearTimeout(timer);
        call.waiters.delete(waiter);
        resolve({ found: hit, at: call.events.length });
      };
      call.waiters.add(waiter);
    });

  // The call's audio session, opened on the first client and opened again on a reloaded second.
  let session: Record<string, unknown> | undefined;
  const recordSurvivesReload = async (at: string): Promise<void> => {
    // Each reload rule is marked where it is decided.
    ruleTested("test.reload.rejected");
    let again: Adapter<C>;
    try {
      again = call.rebuild!() as Adapter<C>;
    } catch (error) {
      refuse("test.reload.rejected", "test.reload", `building the adapter again threw: ${String(error)}`);
      return;
    }
    // A different manifest is a different adapter.
    ruleTested("test.reload.manifest");
    if (again.manifest.id !== call.manifest.id) {
      refuse("test.reload.manifest", "test.reload.manifest",
        `rebuild returned an adapter for ${String(again.manifest.id)}; the reload is of ${String(call.manifest.id)}`);
      return;
    }
    // The first client goes down before the second connects.
    ruleTested("test.reload.handover");
    if (!await call.handOver.down()) {
      refuse("test.reload.handover", "test.reload", "taking the first client down threw: an unsubscribe, disconnect() or close() failed");
    }
    try {
      const restoredSession = await again.createAuthenticationSession({ ...call.context, secrets: call.secrets });
      // The second session must restore the same identity from the secrets alone.
      const restored = await (restoredSession as unknown as { state(): Promise<unknown> }).state();
      found.push(...validateAuthenticationState(restored, "test.reload.session", { levels: declaredLevels(call.manifest) }));
      ruleTested("test.reload.session");
      const same = isRecord(restored) && restored.status === "authenticated" && isRecord(restored.identity) && restored.identity.id === call.reader().self;
      if (!same) {
        refuse("test.reload.session", "test.reload.session",
          `a second adapter built from the same session and secrets did not restore it: the authentication session says ${String(isRecord(restored) ? restored.status : restored)}${isRecord(restored) && isRecord(restored.identity) ? ` as ${String(restored.identity.id)}` : ""}, and the session is ${String(call.reader().self)}`);
        // Without a restored session the run ends here.
        try { await restoredSession.close(); } catch { /* best effort */ }
        return;
      }
      const reconnecting = connectingReports(call.context, found);
      let second: Connection<C>;
      try {
        second = await again.connect(reconnecting.context);
      } finally {
        reconnecting.settled();
      }
      await call.handOver.up(restoredSession, second);
      call.connection = second;
      const snapshot = await second.snapshot() as unknown;
      // The reloaded snapshot is read and resynced like any other.
      await call.snapshotRead(second, snapshot, "test.reload.snapshot");
      found.push(...call.streams.stream.resync(snapshot, "test.reload.snapshot"));
      found.push(...call.streams.breaks.seed(snapshot));
      call.streams.team.seed(snapshot);
      const carried = isRecord(snapshot) && Array.isArray(snapshot.tasks)
        ? snapshot.tasks.find(task => isRecord(task) && task.assignmentId === assignment) as Record<string, unknown> | undefined : undefined;
      ruleTested("test.reload.snapshot");
      if (carried === undefined) {
        refuse("test.reload.snapshot", "test.reload.snapshot",
          `a second adapter built from the same session does not carry ${assignment} on its snapshot, and the task is still open`);
        return;
      }
      ruleTested("test.reload.history");
      const history = carried.history;
      const steps: unknown[] = isRecord(history) && Array.isArray(history.steps) ? history.steps : [];
      // Every entry the first adapter published must survive the reload.
      const before = latestTask().history;
      const wasRead = isRecord(before) && Array.isArray(before.steps) ? before.steps.filter(isRecord) : [];
      const lost = wasRead.filter(entry => !steps.some(now => isRecord(now) && now.step === entry.step && now.at === entry.at))
        .map(entry => `${String(entry.step)}@${String(entry.at)}`);
      if (lost.length > 0) {
        refuse("test.reload.history", "test.reload.history",
          `a second adapter built from the same session carries ${assignment} without ${lost.join(", ")}, which the first had published: a record once read is not unread`);
      }
      const leg = steps.find(entry => isRecord(entry) && entry.step === "muted" && entry.at === at) as Record<string, unknown> | undefined;
      if (leg === undefined) {
        refuse("test.reload.history", "test.reload.history",
          `a second adapter built from the same session carries ${assignment} without the muted leg at ${at}: the record was composed in memory and died with the adapter; the session's store is where it lives`);
      } else if (leg.mutedBy !== "host") {
        refuse("test.reload.history", "test.reload.history",
          `the reloaded record's muted leg at ${at} says mutedBy ${String(leg.mutedBy)}; the host reported host`);
      }
      // The first audio session died with the first client, so the audio is opened again.
      task = carried;
      if (call.softphone && carried.audio === "started") {
        if (session !== undefined && typeof session.close === "function") {
          try { (session.close as () => void)(); } catch { refuse("test.openAudio.close", "test.openAudio", "the first client's audio session threw on close"); }
        }
        session = undefined;
        ruleTested("test.reload.openAudio");
        const reopened = await second.openAudio?.({ assignmentId: assignment, localAudio: call.localAudio });
        const malformed = validateResult(reopened, "openAudio", "test.reload.openAudio");
        found.push(...malformed);
        if (malformed.length === 0 && isRecord(reopened) && reopened.status === "opened") session = reopened.audio as unknown as Record<string, unknown>;
        else if (malformed.length === 0) refuse("test.reload.openAudio", "test.reload.openAudio",
          `a second adapter built from the same session could not open the audio of ${assignment}, which its own snapshot carries with audio started`);
      }
    } catch (error) {
      refuse("test.reload.rejected", "test.reload", `the second adapter rejected rather than answered: ${String(error)}`);
    }
  };

  // A task's store keys must be gone when the task ends.
  let retainedAtEnd: Set<string> | undefined;
  const storeReleased = async (): Promise<void> => {
    await Promise.resolve(); await Promise.resolve();
    // Evaluated only where the store was ever seen to hold a key naming the task.
    const retained = [...call.held].filter(key => namesTask(key, assignment));
    retainedAtEnd = new Set(retained);
    if (call.everHeldForTask(assignment)) ruleTested("test.store.retained");
    if (retained.length > 0) {
      refuse("test.store.retained", "test.store",
        `${assignment} has ended and the session's store still holds ${retained.join(", ")}: a task's keys go with the task, or the next offer of the same id inherits them`);
    }
  };
  // Checks for keys written about the task after its end.
  const nothingLate = (): void => {
    if (retainedAtEnd === undefined) return;
    ruleTested("test.store.late");
    const late = [...call.held].filter(key => namesTask(key, assignment) && !retainedAtEnd!.has(key));
    if (late.length > 0) {
      refuse("test.store.late", "test.store",
        `${assignment} had ended with its keys gone, and the session's store now holds ${late.join(", ")}: something wrote about the task after its end`);
    }
  };

  // The task, as first seen: on the snapshot, or on the first offer.
  let cursor = 0;
  let task: Record<string, unknown> | undefined =
    isRecord(call.snapshot) && Array.isArray(call.snapshot.tasks) ? call.snapshot.tasks.find(isTask) : undefined;
  if (task === undefined) {
    const offered = await waitFor("a task-offered", envelope => {
      const event = envelope.event as Record<string, unknown>;
      return event.type === "task-offered" && isTask(event.task) ? event.task : undefined;
    }, 0);
    if (offered === undefined) return found;
    task = offered.found; cursor = offered.at;
  }
  let assignment = task.assignmentId as string;
  const latestTask = (): Record<string, unknown> => task!;
  const updated = (until: (task: Record<string, unknown>) => boolean, what: string, within?: { ms: number; onExpiry: () => void }) =>
    waitFor(what, envelope => {
      const event = envelope.event as Record<string, unknown>;
      if ((event.type === "task-updated" || event.type === "task-offered") && isTask(event.task) && event.task.assignmentId === assignment) {
        task = event.task;
        return until(event.task) ? event.task : undefined;
      }
      return undefined;
    }, cursor, within).then(hit => { if (hit) cursor = hit.at; return hit; });
  const ended = (within?: { ms: number; onExpiry: () => void }) => waitFor("a task-ended for the tested task", envelope => {
    const event = envelope.event as Record<string, unknown>;
    return event.type === "task-ended" && event.assignmentId === assignment ? event : undefined;
  }, cursor, within);

  // Every command the test sends is validated against the task as published, and its answer for its method.
  ruleTested("test.timeout");
  const send = async (command: Record<string, unknown>, dialId?: string): Promise<Record<string, unknown> | undefined> => {
    const own = validateTaskCommand(command, latestTask(), `test.command.${String(command.type)}`, {
      levels: declaredLevels(call.manifest),
      dialOutcomesDeclared: call.manifest.dialOutcomes !== undefined,
      calendarDeclared: call.manifest.idleCapabilities?.calendar === true,
      autoAcceptTasks: call.context.autoAcceptTasks,
    });
    found.push(...own);
    if (own.length > 0) return undefined;
    ruleTested("test.command.rejected");
    let result: unknown;
    try {
      result = await call.connection.execute({ assignmentId: assignment, command } as never);
    } catch (error) {
      refuse("test.command.rejected", `test.command.${String(command.type)}`, `execute rejected rather than answered: ${String(error)}`);
      return undefined;
    }
    ruleTested("test.command.failed");
    found.push(...(command.type === "send"
      ? validateSendResult(result, command as { sendId: string; internal?: true }, call.channel === "email" ? "email" : "chat", call.reader().self, `test.command.send.result`)
      : validateResult(result, "execute", `test.command.${String(command.type)}.result`, dialId)));
    if (isRecord(result) && result.status === "failed") {
      refuse("test.command.failed", `test.command.${String(command.type)}`,
        `the provider refused ${String(command.type)} on a task that offered it: ${String(isRecord(result.failure) ? result.failure.code : result.failure)}`);
      return undefined;
    }
    return isRecord(result) ? result : undefined;
  };
  const offers = (name: string): boolean => {
    const capabilities: Record<string, unknown> = isRecord(latestTask().capabilities) ? latestTask().capabilities as Record<string, unknown> : {};
    const declared = capabilities[name];
    return declared !== undefined && !(isRecord(declared) && declared.lockedBy !== undefined);
  };

  // 0. An offer whose deadline falls within the timeout must end expired; the next offer is the one tested.
  const settleMs = Number(call.manifest.settleMs);
  const lapse = latestTask().phase === "pending" ? latestTask().expiresInSeconds : undefined;
  if (typeof lapse === "number" && lapse * 1000 <= call.timeoutMs) {
    ruleTested("test.offer.expired");
    const lapsedId = assignment;
    let missed = false;
    const ending = await waitFor(`the expired ending of ${lapsedId}`, envelope => {
      const event = envelope.event as Record<string, unknown>;
      return event.type === "task-ended" && event.assignmentId === lapsedId ? event : undefined;
    }, cursor, { ms: lapse * 1000 + settleMs, onExpiry: () => { missed = true; } });
    if (ending === undefined) {
      if (missed) refuse("test.offer.expired", "test.offer", `${lapsedId} was offered with ${lapse}s to answer and ${lapse * 1000 + settleMs}ms later it has not ended: a deadline stated is a deadline kept, and the offer ends expired naming pending`);
      return found;
    }
    const outcome = isRecord(ending.found.outcome) ? ending.found.outcome : {};
    if (!(outcome.type === "expired" && outcome.phase === "pending")) {
      refuse("test.offer.expired", "test.offer", `${lapsedId} lapsed unanswered and ended ${String(outcome.type)}: an offer nobody answered before its deadline ends expired naming pending`);
    }
    const next = await waitFor("a task-offered after the lapsed one", envelope => {
      const event = envelope.event as Record<string, unknown>;
      return event.type === "task-offered" && isTask(event.task) && event.task.assignmentId !== lapsedId ? event.task : undefined;
    }, ending.at);
    if (next === undefined) return found;
    task = next.found; cursor = next.at; assignment = task.assignmentId as string;
  }
  // Audio may arrive any time after the accept, so it is looked for from here.
  const acceptedAt = call.events.length;
  // 1. Accept the offer, if it is one.
  if (latestTask().phase === "pending") {
    // A device offer is taken on the handset: nothing is sent, and the task moves on when it answers.
    if (latestTask().acceptance !== "device" && await send({ type: "accept" }) === undefined) return found;
    if (await updated(t => t.phase !== "pending", "the task leaving pending after it was accepted") === undefined) return found;
  }
  // 2. A preview: its deadline is held to its atDeadline, then Call is pressed if still needed.
  if (latestTask().phase === "preview") {
    const left = latestTask().previewEndsInSeconds;
    const atDeadline = latestTask().atDeadline;
    let pressCall = true;
    if (typeof left === "number" && left * 1000 <= call.timeoutMs && typeof atDeadline === "string") {
      ruleTested("test.preview.deadline");
      const ringing = (t: Record<string, unknown>): boolean => t.phase !== "preview"
        || (Array.isArray(t.onCall) && t.onCall.some(who => isRecord(who) && who.role === "party" && who.stage === "ringing"));
      if (atDeadline === "provider-dials") {
        let missed = false;
        const dialled = await updated(ringing, "the provider dialling at the preview's deadline", { ms: left * 1000 + settleMs, onExpiry: () => { missed = true; } });
        if (dialled === undefined) {
          if (!missed) return found;
          refuse("test.preview.deadline", "test.preview", `${assignment} is a preview under provider-dials with ${left}s left, and the provider did not dial when it ran out: the party rings on onCall, or the task leaves preview`);
          return found;
        }
        pressCall = false;
      } else {
        // Under host-dials or waits, nothing may move the preview before its deadline.
        const moved = await updated(t => t.phase !== "preview", "nothing", { ms: left * 1000, onExpiry: () => undefined });
        if (moved !== undefined) {
          refuse("test.preview.deadline", "test.preview", `${assignment} is a preview under ${atDeadline} with ${left}s left, and the provider moved it to ${String(moved.found.phase)} before the deadline: under ${atDeadline} the preview stands until the agent computer dials, or for as long as the agent needs`);
          return found;
        }
      }
    }
    if (pressCall && latestTask().phase === "preview") {
      const dialId = `test-${assignment}`;
      call.stream.dialled(dialId);
      if (await send({ type: "dial", dialId }, dialId) === undefined) return found;
      call.stream.placedByTest(dialId);
    }
    if (latestTask().phase === "preview" && await updated(t => t.phase === "in-progress" || t.phase === "completing", pressCall ? "the task leaving preview after Call" : "the task leaving preview after the provider's dial") === undefined) return found;
  }
  // A host never sends hold outside the interaction phases; an adapter that gets one must refuse it.
  const holdRefusedOutsideInteraction = async (): Promise<void> => {
    ruleTested("test.command.rejected", "test.command.interaction");
    const phase = String(latestTask().phase);
    let answer: unknown;
    try {
      answer = await call.connection.execute({ assignmentId: assignment, command: { type: "hold" } } as never);
    } catch (error) {
      refuse("test.command.rejected", "test.command.hold", `execute rejected rather than answered: ${String(error)}`);
    }
    if (isRecord(answer) && answer.status !== "failed") {
      refuse("test.command.interaction", "test.command.hold",
        `the provider applied hold on a ${phase} task: a control on the contact belongs to in-progress or paused, and the adapter is the second gate`);
    }
  };
  if (latestTask().phase === "confirmed") {
    if (offers("hold")) await holdRefusedOutsideInteraction();
    if (await updated(t => t.phase !== "confirmed", "the task leaving confirmed") === undefined) return found;
  }
  // 3. On a softphone, the audio arrives and the host opens it.
  if (call.softphone && latestTask().phase === "in-progress") {
    if (latestTask().audio !== "started") {
      const started = await waitFor("task-audio-started for the tested task", envelope => {
        const event = envelope.event as Record<string, unknown>;
        return event.type === "task-audio-started" && event.assignmentId === assignment ? event : undefined;
      }, acceptedAt);
      if (started === undefined) return found;
      cursor = Math.max(cursor, started.at);
    }
    const opened = await call.connection.openAudio?.({ assignmentId: assignment, localAudio: call.localAudio });
    const malformed = validateResult(opened, "openAudio", "test.openAudio");
    found.push(...malformed);
    if (malformed.length === 0 && isRecord(opened) && opened.status === "opened") session = opened.audio as unknown as Record<string, unknown>;
    else if (malformed.length === 0 && isRecord(opened)) refuse("test.openAudio.unavailable", "test.openAudio", "a softphone session's adapter could not open the call's audio");
  }
  // 3b. The test mutes the host's microphone briefly and reports the leg.
  const canonicalTimes = new Map<string, string>();
  const reportedLegs: { at: string | undefined; task: Record<string, unknown>; closedAs?: number }[] = [];
  /** The duration the provider's record states for the leg at `at`, as the task stands now. */
  const closedAs = (at: string): number | undefined => {
    const history = latestTask().history;
    const leg = isRecord(history) && Array.isArray(history.steps)
      ? history.steps.find(entry => isRecord(entry) && entry.step === "muted" && entry.at === canonicalTimes.get(at)) as Record<string, unknown> | undefined : undefined;
    return typeof leg?.seconds === "number" ? leg.seconds : undefined;
  };
  const canRecordMute = session !== undefined && typeof session.setMuted === "function" && typeof call.connection.recordStep === "function";
  const report = async (body: Record<string, unknown>): Promise<void> => {
      ruleTested("test.recordStep.rejected", "test.recordStep.failed");
      const leg = { assignmentId: assignment, step: "muted", mutedBy: "host", ...body };
      const own = validateHistoryReport(leg, "test.recordStep.report", call.manifest, latestTask());
      found.push(...own);
      if (own.length > 0) return;
      let answer: unknown;
      try {
        answer = await call.connection.recordStep!(leg as never);
      } catch (error) {
        refuse("test.recordStep.rejected", "test.recordStep", `recordStep rejected rather than answered: ${String(error)}`);
        return;
      }
      const resultErrors = validateResult(answer, "recordStep", "test.recordStep.result");
      found.push(...resultErrors);
      if (!resultErrors.length && isRecord(answer) && answer.status === "recorded" && typeof answer.at === "string" && typeof body.at === "string") {
        const prior = canonicalTimes.get(body.at);
        if (prior !== undefined && prior !== answer.at) refuse("test.recordStep.identity", "test.recordStep.result.at", "one reported leg must retain its provider-assigned history instant");
        else canonicalTimes.set(body.at, answer.at);
      }
      if (isRecord(answer) && answer.status === "failed") {
        refuse("test.recordStep.failed", "test.recordStep",
          `the provider refused to record the host's muted leg: ${String(isRecord(answer.failure) ? answer.failure.code : answer.failure)}`);
      }
    };
  const setMuted = (muted: boolean) => {
      // No session means nothing to mute.
      if (session === undefined) return;
      try { (session.setMuted as (muted: boolean) => void)(muted); }
      catch { refuse("test.openAudio.setMuted", "test.openAudio", `the audio session threw on setMuted(${String(muted)})`); }
    };
  if (canRecordMute) {
    const at = new Date().toISOString();
    const began = Date.now();
    setMuted(true);
    await report({ at });
    // A leg is stated in whole seconds, so the mute lasts one.
    await new Promise<void>(resolve => setTimeout(resolve, 1000));
    setMuted(false);
    await report({ at, seconds: Math.round((Date.now() - began) / 1000), ended: true });
    reportedLegs.push({ at: canonicalTimes.get(at), task: latestTask() });
    // 3c. A reload must keep the task and its muted leg.
    if (call.rebuild !== undefined && canonicalTimes.has(at)) {
      await recordSurvivesReload(canonicalTimes.get(at)!);
      // A reload with no standing client ends the run.
      if (!call.handOver.isLive()) return found;
    }
  }
  // A mute begun on hold must be refused by the adapter.
  const muteRefusedOnHold = async (): Promise<void> => {
    ruleTested("test.recordStep.rejected", "test.recordStep.held");
    const leg = { assignmentId: assignment, step: "muted", mutedBy: "host", at: new Date().toISOString() };
    let answer: unknown;
    try {
      answer = await call.connection.recordStep!(leg as never);
    } catch (error) {
      refuse("test.recordStep.rejected", "test.recordStep", `recordStep rejected rather than answered: ${String(error)}`);
      return;
    }
    if (isRecord(answer) && answer.status !== "failed") {
      refuse("test.recordStep.held", "test.recordStep",
        "the provider recorded the host's mute begun with the caller on hold: the Mute waits for resume, and the adapter is the second gate");
    } else if (isRecord(answer) && failureCode(answer) !== "omni.on-hold") {
      refuse("test.recordStep.held", "test.recordStep",
        `the provider refused the mute begun on hold as ${String(failureCode(answer))}: a refusal because the caller is on hold answers omni.on-hold, so the agent application can say resume first`);
    }
  };
  // An end-call on hold must be refused by the adapter.
  const endCallRefusedOnHold = async (): Promise<void> => {
    ruleTested("test.command.rejected", "test.command.held");
    let answer: unknown;
    try {
      answer = await call.connection.execute({ assignmentId: assignment, command: { type: "end-call" } } as never);
    } catch (error) {
      refuse("test.command.rejected", "test.command.end-call", `execute rejected rather than answered: ${String(error)}`);
      return;
    }
    if (isRecord(answer) && answer.status !== "failed") {
      refuse("test.command.held", "test.command.end-call",
        "the provider ended the agent's part with the caller on hold: end-call waits for resume, and the adapter is the second gate");
      // If applied, the task leaves paused.
      await updated(t => t.phase !== "paused", "the task after an end-call applied from hold");
    } else if (isRecord(answer) && failureCode(answer) !== "omni.on-hold") {
      refuse("test.command.held", "test.command.end-call",
        `the provider refused end-call on hold as ${String(failureCode(answer))}: a refusal because the caller is on hold answers omni.on-hold, so the agent application can say resume first`);
    }
  };
  // 4. Hold and resume, where offered.
  if (latestTask().phase === "in-progress" && offers("hold")) {
    if (await send({ type: "hold" }) !== undefined) {
      if (await updated(t => t.phase === "paused", "the task pausing after hold") !== undefined) {
        if (canRecordMute) await muteRefusedOnHold();
        if (call.channel === "voice" && offers("endCall")) await endCallRefusedOnHold();
        // An end-call applied from hold leaves nothing to resume.
        if (latestTask().phase === "paused" && await send({ type: "resume" }) !== undefined) {
          await updated(t => t.phase === "in-progress", "the task resuming after resume");
        }
      }
    }
  }
  // 4a. Schedule a follow-up a day after the offer, by the provider's clock, and expect it on the calendar.
  // 4b. A chat or an email: one reply, one page back, and a read up to the newest message.
  if (call.channel !== "voice" && latestTask().phase === "in-progress") {
    const email = call.channel === "email";
    const files = isRecord(latestTask().capabilities) ? (latestTask().capabilities as Record<string, unknown>).attachments : undefined;
    const owed = (name: "getAttachment" | "uploadAttachment", because: string) => {
      if (typeof call.connection[name] !== "function") refuse(`connection.${name}.required`, `connection.${name}`, `${because}, but the connection does not implement ${name}()`);
    };
    if (files !== undefined) owed("getAttachment", "the task declares attachments");
    if (isRecord(files) && files.send === true) owed("uploadAttachment", "the task lets the agent send files");
    const conversation = isRecord(latestTask().conversation) ? latestTask().conversation as Record<string, unknown> : {};
    const answering = isRecord(conversation.lastMessage) ? conversation.lastMessage.id : undefined;
    let newest: unknown = answering;
    // An email reply answers a message; with none to answer, nothing is sent.
    const reply = email ? (typeof answering === "string" ? { mode: "reply", inReplyTo: answering } : undefined) : {};
    const sent = reply === undefined ? undefined : await send({ type: "send", sendId: `test-send-${assignment}`, text: "Conformance check", ...reply });
    if (isRecord(sent) && isRecord(sent.message)) newest = sent.message.id;
    // One reply is an email's: the platform accepting it moves the task to completing.
    if (email && isRecord(sent)) {
      ruleTested("test.email.reply.completing");
      let late = false;
      const moved = await waitFor("the email completing after its reply", envelope => {
        const event = envelope.event as Record<string, unknown>;
        if (event.type === "task-ended" && event.assignmentId === assignment) return event;
        return (event.type === "task-updated" && isTask(event.task) && event.task.assignmentId === assignment && event.task.phase === "completing") ? event : undefined;
      }, cursor, { ms: settleMs, onExpiry: () => { late = true; } });
      if (moved === undefined && late) {
        refuse("test.email.reply.completing", "test.command.send",
          `the reply was sent and ${settleMs}ms later ${assignment} has not moved to completing: a reply the platform accepts is the provider's word that the email is answered`);
      } else if (moved !== undefined && isRecord(moved.found) && moved.found.type === "task-updated") {
        task = moved.found.task as Record<string, unknown>; cursor = moved.at;
      }
    }
    if (typeof call.connection.getTaskMessages === "function") {
      try {
        const page: unknown = await call.connection.getTaskMessages({ assignmentId: assignment, limit: 20 });
        found.push(...validateTaskMessages(page, { limit: 20 }, email ? "email" : "chat", "connection.getTaskMessages"));
        if (isRecord(page) && Array.isArray(page.messages) && isRecord(page.messages[0])) newest = page.messages[0].id;
      } catch (error) {
        refuse("connection.getTaskMessages.rejected", "connection.getTaskMessages", `getTaskMessages rejected rather than answered: ${String(error)}`);
      }
    }
    if (typeof newest === "string") await send({ type: "mark-read", upTo: newest });
  }
  if (latestTask().phase === "in-progress" && offers("schedule")) {
    const publishedAt = call.events.slice(0, cursor).reverse().find(envelope => {
      const event = envelope.event as Record<string, unknown>;
      return (event.type === "task-offered" || event.type === "task-updated") && isTask(event.task) && event.task.assignmentId === assignment;
    })?.occurredAt;
    const at = new Date(Date.parse(String(publishedAt ?? "2026-01-01T00:00:00Z")) + 24 * 60 * 60 * 1000).toISOString();
    if (await send({ type: "schedule", at, note: "Follow-up promised on the call" }) !== undefined) {
      ruleTested("test.schedule.unsettled");
      const settle = Number(call.manifest.settleMs);
      const carries = (calendar: unknown): boolean => Array.isArray(calendar) && calendar.some(activity => isRecord(activity) && activity.startsAt === at);
      let unsettled = false;
      const shown = await waitFor("a calendar-updated carrying the follow-up", envelope => {
        const event = envelope.event as Record<string, unknown>;
        return event.type === "calendar-updated" && carries(event.calendar) ? event : undefined;
      }, cursor, { ms: settle, onExpiry: () => { unsettled = true; } });
      if (shown === undefined && unsettled) {
        let resync: unknown;
        try { resync = await call.connection.snapshot(); } catch (error) { refuse("test.command.rejected", "test.schedule", `snapshot() after an unsettled schedule rejected: ${String(error)}`); }
        if (!(isRecord(resync) && carries(resync.calendar))) {
          refuse("test.schedule.unsettled", "test.schedule",
            `schedule was applied and ${settle}ms later no calendar-updated carries a follow-up at ${at}, and a snapshot does not either: applied says the follow-up is on the calendar, and it is not`);
        }
      }
    }
  }
  // 5. End the call with the microphone muted; the provider closes the open leg at audio end.
  if (call.channel === "voice" && latestTask().phase === "in-progress" && offers("endCall")) {
    let openLeg: { at: string; began: number; task: Record<string, unknown> } | undefined;
    if (canRecordMute && session !== undefined) {
      // The task as published before the call ends.
      openLeg = { at: new Date().toISOString(), began: Date.now(), task: latestTask() };
      setMuted(true);
      await report({ at: openLeg.at });
    }
    if (await send({ type: "end-call" }) !== undefined) {
      // Stops on audio end, or on completing, which the stream already refuses while audio is up.
      const audioEnded = await waitFor("task-audio-ended after end-call", envelope => {
        const event = envelope.event as Record<string, unknown>;
        if (event.type === "task-audio-ended" && event.assignmentId === assignment) return "ended" as const;
        if (event.type === "task-updated" && isTask(event.task) && event.task.assignmentId === assignment && event.task.phase === "completing") return "completing" as const;
        return undefined;
      }, cursor);
      if (audioEnded?.found === "ended") cursor = audioEnded.at;
      const completing = await updated(t => t.phase === "completing", "the task completing after its audio ended");
      if (openLeg !== undefined) {
        setMuted(false);
        // The host's closing report must not change the duration the provider stated.
        const before = closedAs(openLeg.at);
        await report({ at: openLeg.at, seconds: Math.max(1, Math.round((Date.now() - openLeg.began) / 1000)), ended: true });
        reportedLegs.push({ at: canonicalTimes.get(openLeg.at), task: openLeg.task, closedAs: before });
      }
      if (completing !== undefined && offers("hold")) {
        await holdRefusedOutsideInteraction();
      }
    }
  }
  if (typeof (session as { close?: unknown } | undefined)?.close === "function") {
    try { (session as { close: () => void }).close(); } catch { refuse("test.openAudio.close", "test.openAudio", "the audio session threw on close"); }
  }
  // 6. Complete from where the task stands, unless it has no wrap and the provider ends it.
  const completable = latestTask().phase === "completing" || latestTask().phase === "in-progress" || latestTask().phase === "paused";
  if (!(latestTask().completionMode === "provider-automatic" && latestTask().wrapAllowance === 0) && completable) {
    const command: Record<string, unknown> = { type: "complete" };
    const outcomes = isRecord(latestTask().capabilities) ? (latestTask().capabilities as Record<string, unknown>).outcomes : undefined;
    if (isRecord(outcomes) && outcomes.required === true && Array.isArray(outcomes.codes) && isRecord(outcomes.codes[0])) {
      command.outcome = (outcomes.codes[0] as Record<string, unknown>).id;
    }
    if (await send(command) !== undefined) {
      // An applied complete owes a task-ended within settleMs.
      ruleTested("test.completion.unsettled");
      const settle = Number(call.manifest.settleMs);
      let unsettled = false;
      const end = await ended({ ms: settle, onExpiry: () => { unsettled = true; } });
      if (end !== undefined) await storeReleased();
      else if (unsettled) {
        let resync: unknown;
        try { resync = await call.connection.snapshot(); } catch (error) { refuse("test.command.rejected", "test.completion", `snapshot() after an unsettled completion rejected: ${String(error)}`); }
        const still = isRecord(resync) && Array.isArray(resync.tasks) && resync.tasks.some(t => isRecord(t) && t.assignmentId === assignment);
        refuse("test.completion.unsettled", "test.completion",
          still
            ? `complete was applied and ${settle}ms later the task-ended has not come and a snapshot still carries ${assignment}: applied says the provider completed the task, and it has not`
            : `complete was applied and ${settle}ms later the task-ended has not come; a snapshot no longer carries ${assignment}, so the ending was owed and never sent`);
      }
    }
  } else if (latestTask().phase === "completing") {
    if (await ended() !== undefined) await storeReleased();
  }
  // The last publication of the task must keep every leg the host reported.
  const lastPublished = (): Record<string, unknown> => {
    for (let index = call.events.length - 1; index >= 0; index -= 1) {
      const event = call.events[index]!.event as Record<string, unknown>;
      if ((event.type === "task-updated" || event.type === "task-offered") && isTask(event.task) && event.task.assignmentId === assignment) return event.task;
    }
    return latestTask();
  };
  for (const reported of reportedLegs) {
    if (reported.at === undefined) continue; // A refused report has no history instant.
    const published = lastPublished();
    if (published === reported.task) continue;
    const history = published.history;
    if (isRecord(history) && Array.isArray(history.steps)) {
      const { at } = reported;
      const leg = history.steps.find(entry => isRecord(entry) && entry.step === "muted" && entry.at === at) as Record<string, unknown> | undefined;
      if (leg === undefined) {
        refuse("test.recordStep.history", "test.recordStep",
          `the provider restated the task's record after the host reported a muted leg at ${at}, and the leg is not in it`);
      } else if (leg.mutedBy !== "host") {
        refuse("test.recordStep.history", "test.recordStep",
          `the record's muted leg at ${at} says mutedBy ${String(leg.mutedBy)}; the host reported host, and the record keeps the host's word`);
      } else if (reported.closedAs !== undefined) {
        ruleTested("test.recordStep.overwritten");
        if (leg.seconds !== reported.closedAs) {
          refuse("test.recordStep.overwritten", "test.recordStep",
            `the provider closed the leg at ${at} with ${reported.closedAs}s at audio end and the record now says ${String(leg.seconds)}s: the host's closing report changes nothing`);
        }
      }
    }
  }
  // One timer turn lets a late write show itself.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  nothingLate();
  return found;
}

/** The team as the events left it. A member event before the whole team is refused. */
export class TeamStream {
  private members: Set<string> | undefined;

  private static ids(team: unknown): Set<string> | undefined {
    if (!isRecord(team) || !Array.isArray(team.members)) return undefined;
    return new Set(team.members.filter(isRecord).map(member => String(member.id)));
  }

  /** A snapshot carrying a team is the team whole; one carrying none leaves the lead with none. */
  seed(snapshot: unknown): void {
    this.members = TeamStream.ids(isRecord(snapshot) ? snapshot.team : undefined);
  }


  apply(envelope: unknown, path = "event"): ProtocolViolation[] {
    const event = isRecord(envelope) ? envelope.event : undefined;
    if (!isRecord(event)) return [];
    const at = `${path}.event`;
    switch (event.type) {
      case "snapshot": this.seed(event.snapshot); return [];
      case "team-updated": this.members = TeamStream.ids(event.team); return [];
      case "team-member-updated": case "team-member-removed": case "team-policies-updated": {
        ruleTested("stream.team.baseline");
        if (this.members === undefined) {
          return [{ rule: "stream.team.baseline", path: `${at}.type`,
            message: `${event.type} arrived before the team: team-updated carries the whole team first, and it changes one member at a time after that` }];
        }
        if (event.type === "team-member-updated") {
          if (isRecord(event.member) && typeof event.member.id === "string") this.members.add(event.member.id);
          return [];
        }
        if (event.type === "team-member-removed") {
          ruleTested("stream.teamMember.unknown");
          const id = String(event.memberId);
          if (!this.members.has(id)) {
            return [{ rule: "stream.teamMember.unknown", path: `${at}.memberId`, message: `${id} is not a member the team carried: a removal takes off somebody the lead was given` }];
          }
          this.members.delete(id);
        }
        return [];
      }
      default: return [];
    }
  }
}

/** What a stream has said about the agent's break, and the moves it may not make. */
export class BreakStream {
  private state: unknown;
  private recovery = true;
  private readonly softphone: boolean;

  /** On a softphone the agent had no say in a missed offer, so the platform's own break is tools not ready. */
  constructor(session: { softphone?: boolean } = {}) {
    this.softphone = session.softphone === true;
  }

  private onThisPhone(state: unknown, path: string): ProtocolViolation[] {
    if (!this.softphone || !isRecord(state) || state.type !== "break") return [];
    const reasons = Array.isArray(state.reasons) ? state.reasons : [];
    const placed = reasons.some(r => isRecord(r) && r.id === state.activeReasonId && r.providerOnly === true);
    return placed ? [{ rule: "stream.breakState.softphone", path: `${path}.type`,
      message: "on a softphone the agent could not answer or not answer, so the platform's hold after a missed offer is tools-not-ready, not a break" }] : [];
  }

  /** True until a validated authoritative snapshot establishes a usable baseline. */
  get needsRecovery(): boolean { return this.recovery; }

  /** Malformed state never replaces the baseline. */
  seed(snapshot: unknown): ProtocolViolation[] {
    const state = isRecord(snapshot) ? snapshot.break : undefined;
    const found = validateBreakTransition(state, state, "snapshot.break");
    found.push(...this.onThisPhone(state, "snapshot.break"));
    if (found.length) { this.recovery = true; return found; }
    this.state = state;
    this.recovery = false;
    return [];
  }

  /** Rejected transitions keep accepted state and require snapshot recovery before further deltas. */
  apply(envelope: unknown, path = "event"): ProtocolViolation[] {
    const event = isRecord(envelope) ? envelope.event : undefined;
    if (!isRecord(event)) return [];
    if (event.type === "transport-status" && event.status !== "active") { this.recovery = true; return []; }
    if (event.type === "snapshot") return this.seed(event.snapshot);
    if (event.type !== "break-state") return [];
    if (this.recovery) return [{ rule: "stream.breakState.baseline", path: `${path}.event.break`,
      message: "a validated authoritative snapshot is required before accepting break updates" }];
    const found = validateBreakTransition(this.state, event.break, `${path}.event.break`);
    found.push(...this.onThisPhone(event.break, `${path}.event.break`));
    if (found.length) this.recovery = true;
    else this.state = event.break;
    return found;
  }
}

/** Asserts every `break-state` moves the way the guide describes, given a stream and an optional first snapshot. */
export function assertBreakFollowsItsRequests(envelopes: readonly ProviderEventEnvelope[], snapshot?: Snapshot): void {
  const stream = new BreakStream();
  const found: ProtocolViolation[] = snapshot === undefined ? [] : stream.seed(snapshot);
  envelopes.forEach((envelope, index) => found.push(...stream.apply(envelope, `envelopes[${index}]`)));
  assertNoViolations(found, "A break follows its requests");
}

/** Asserts the audio follows the task and never decides it. */
export function assertAudioFollowsTheTask(envelopes: readonly ProviderEventEnvelope[], snapshot?: Snapshot): void {
  const stream = new TaskStream();
  if (snapshot !== undefined) stream.seed(snapshot);
  const found: ProtocolViolation[] = [];
  envelopes.forEach((envelope, index) => found.push(...stream.apply(envelope, `envelopes[${index}]`)));
  assertNoViolations(found, "The audio follows the task");
}

/** The ban the agent signed out under, held to the one the next session carries: the same ban, its time left having run on. */
function banCarried(ban: Record<string, unknown>, after: unknown, at: { readAt: number; gotAt: number }): ProtocolViolation[] {
  const found: ProtocolViolation[] = [];
  const left = typeof ban.endsInSeconds === "number" ? ban.endsInSeconds : undefined;
  const whole = Math.floor((at.gotAt - at.readAt) / 1000);
  // A ban that could have run out while the agent was away may rightly be gone.
  if (left !== undefined && left - whole <= 1) return found;
  ruleTested("test.signIn.ban");
  const carried = isRecord(after) && isRecord(after.break) && after.break.type === "ban" && isRecord(after.break.ban) ? after.break.ban : undefined;
  if (carried === undefined || carried.by !== ban.by) {
    found.push({ rule: "test.signIn.ban", path: "test.signIn.snapshot.break.ban",
      message: `the agent signed out under a ban placed by ${String(ban.by)}, and the next session's snapshot carries ${carried === undefined ? "none" : `one placed by ${String(carried.by)}`}: signing out does not end a ban` });
    return found;
  }
  const fault = timeLeftRanOn(left, carried.endsInSeconds, whole, "ban");
  if (fault !== undefined) found.push({ rule: "test.signIn.ban", path: "test.signIn.snapshot.break.ban.endsInSeconds", message: fault });
  return found;
}

/** What is left of a clock that runs on while the agent is away, `whole` seconds later: never more, and never what it was. */
function timeLeftRanOn(left: number | undefined, now: unknown, whole: number, what: string): string | undefined {
  const leftNow = typeof now === "number" ? now : undefined;
  return left === undefined
    ? (leftNow === undefined ? undefined : `it had no end and now ends in ${leftNow}s`)
    : leftNow === undefined ? `it had ${left}s left and now states none`
    : leftNow > left ? `it had ${left}s left and now has ${leftNow}s: time left never grows`
    : leftNow > left - whole + 1 ? `it had ${left}s left, ${whole}s passed, and it has ${leftNow}s: a ${what}'s time runs on while the agent is away`
    : undefined;
}

/** The store as handed to the adapter, and the keys it holds at any moment, seen rather than reported. */
function watchStore(store: SessionStore): { store: SessionStore; held: Set<string>; everHeld: Set<string> } {
  const held = new Set<string>();
  const everHeld = new Set<string>();
  return {
    held,
    everHeld,
    store: {
      get: key => store.get(key),
      set: async (key, value) => { await store.set(key, value); held.add(key); everHeld.add(key); },
      delete: async key => { await store.delete(key); held.delete(key); },
    },
  };
}

/** A session store that lives in memory for the test: what most adapter tests hand `testAdapter` as `context.store`. */
export function memoryStore(): SessionStore {
  const kept = new Map<string, string>();
  return {
    get: async key => kept.get(key),
    set: async (key, value) => { kept.set(key, value); },
    delete: async key => { kept.delete(key); },
  };
}

/**
 * A host that reports one thing and never changes: what most adapter tests hand `testAdapter`.
 * A softphone host states what its Mute does; a hardphone or conversation host has no microphone and states nothing.
 */
export function stillHost(report: HostReport, guarantees: HostGuarantees, mute: HostMute): Host & { mute: HostMute };
export function stillHost(report?: HostReport, guarantees?: HostGuarantees): Host & { mute?: never };
export function stillHost(report: HostReport = { online: true }, guarantees: HostGuarantees = {}, mute?: HostMute): Host {
  return { guarantees, ...(mute === undefined ? {} : { mute }), report: () => report, subscribe: () => () => undefined };
}

/** Asserts a later task of the same call restates every earlier history step unchanged. Throws if either has no history. */
export function assertHistoryAgreesAcrossTasks(earlier: Task, later: Task): void {
  const steps = (task: Task, which: string): TaskHistoryStep[] => {
    const history = (task as { history?: { steps?: TaskHistoryStep[] } }).history;
    if (history === undefined || !Array.isArray(history.steps)) {
      throw new Error(`The ${which} task ${task.assignmentId} carries no history to compare`);
    }
    return history.steps;
  };
  const before = steps(earlier, "earlier");
  const after = steps(later, "later");
  if (after.length < before.length) {
    throw new Error(`${later.assignmentId} restates ${after.length} step(s) of the call and ${earlier.assignmentId} already had ${before.length}: a later task carries every earlier step`);
  }
  before.forEach((step, index) => {
    const restated = after[index]!;
    for (const field of ["step", "at", "by", "dialId", "contactId", "mutedBy"] as const) {
      if (step[field] !== restated[field]) {
        throw new Error(`steps[${index}].${field} is ${String(step[field])} on ${earlier.assignmentId} and ${String(restated[field])} on ${later.assignmentId}: one call has one history`);
      }
    }
    if (step.seconds !== undefined && restated.seconds !== step.seconds) {
      throw new Error(`steps[${index}].seconds is ${step.seconds} on ${earlier.assignmentId} and ${String(restated.seconds)} on ${later.assignmentId}: a stated duration does not change`);
    }
  });
}

/** One provider as the host sees it when freezing the providers a break attempt asks. */
export interface BreakCandidate {
  id: string;
  authentication: AuthenticationState["status"];
  /** Whether the agent can currently receive work from it: connected, with a capacity stated. */
  holdsCapacity: boolean;
}

const usableSession = (status: AuthenticationState["status"]): boolean =>
  status === "authenticated" || status === "refreshing";

/** Asserts a break attempt asks exactly the providers with a usable session and capacity. */
export function assertBreakAttemptProviders(candidates: readonly BreakCandidate[], asked: readonly string[]): void {
  const chosen = new Set(asked);
  for (const id of asked) {
    if (!candidates.some(candidate => candidate.id === id)) throw new Error(`${id} is not a provider the host knows`);
  }
  for (const candidate of candidates) {
    const expected = usableSession(candidate.authentication) && candidate.holdsCapacity;
    if (expected && !chosen.has(candidate.id)) {
      throw new Error(`${candidate.id} can give the agent work and must be asked`);
    }
    if (!expected && chosen.has(candidate.id)) {
      const why = usableSession(candidate.authentication) ? "holds no capacity" : `is ${candidate.authentication}`;
      throw new Error(`${candidate.id} ${why} and is not asked: nothing can be asked of it`);
    }
  }
}

/** One published moment of a break asked for on a task: the approval, and how many tasks were outstanding. */
export interface BreakOnTaskStep {
  approval: BreakStatus;
  outstanding: number;
}

/** Asserts a break asked for on a task begins only when no work is outstanding. */
export function assertBreakBeginsAfterTask(steps: readonly BreakOnTaskStep[]): void {
  const asked = steps.findIndex(step => step.approval === "awaiting-approval" || step.approval === "granted");
  if (asked < 0) throw new Error("Break-on-task scenario requires a request");
  if ((steps[asked]?.outstanding ?? 0) < 1) throw new Error("Break-on-task scenario requires the request to be made while a task is outstanding");
  const committed = steps.findIndex((step, index) => index > asked && step.approval === "starting-after-task");
  if (committed < 0) throw new Error("A break committed on a task is reported as starting-after-task while the work remains");
  steps.forEach((step, index) => {
    if (step.approval === "on-break" && step.outstanding > 0) {
      throw new Error(`steps[${index}] reports on-break with ${step.outstanding} task(s) outstanding: a break begins when the work ends`);
    }
    if (step.approval === "starting-after-task" && step.outstanding < 1) {
      throw new Error(`steps[${index}] reports starting-after-task with nothing outstanding: the break should have begun`);
    }
  });
  if (steps.at(-1)?.approval !== "on-break") {
    throw new Error(`Break-on-task scenario must end in effect, ended ${String(steps.at(-1)?.approval)}`);
  }
}


/** One browser in one task of one provider. `providerId` is `Manifest.id`, never `displayName`. */
export type BrowserIsolationScenario = BrowserProfileKeyInput;

/** The session key one scenario derives, or `undefined` where the browser shares nothing. */
const profileKeyFor = (scenario: BrowserIsolationScenario): string | undefined => browserProfileKey(scenario);

/** Validates whether two task-browser definitions should share one browser profile. */
export function assertBrowserProfileIsolation(
  left: BrowserIsolationScenario,
  right: BrowserIsolationScenario,
  expectedReuse: boolean,
): void {
  const leftKey = profileKeyFor(left);
  const rightKey = profileKeyFor(right);
  // A browser with no session key shares nothing.
  const actualReuse = leftKey !== undefined && leftKey === rightKey;
  if (actualReuse !== expectedReuse) {
    throw new Error(
      `Browser profile sharing mismatch: expected ${expectedReuse}, received ${actualReuse} (${String(leftKey)} vs ${String(rightKey)})`,
    );
  }
}

/** Asserts no two scenarios derive the same session key. A collision shares cookies between backends. */
export function assertNoBrowserProfileKeyCollisions(scenarios: readonly BrowserIsolationScenario[]): void {
  const byKey = new Map<string, BrowserIsolationScenario>();
  for (const scenario of scenarios) {
    const key = profileKeyFor(scenario);
    if (key === undefined) continue;
    const existing = byKey.get(key);
    if (existing) {
      throw new Error(
        `Browser profile key collision on '${key}': ` +
        `${JSON.stringify({ provider: existing.providerId, taskType: existing.taskType, tab: existing.browser.name })} and ` +
        `${JSON.stringify({ provider: scenario.providerId, taskType: scenario.taskType, tab: scenario.browser.name })}`,
      );
    }
    byKey.set(key, scenario);
  }
}
