# Feature list

What the protocol already carries, so a new design can find it under any name. Each section is one
family. A row is one capability a person would look for, not one type. "Where" names the types,
methods, commands and events, and the file that holds them: `src/index.ts` for shapes,
`src/validation.ts` and `src/testing.ts` for checks, and the guide file that sets the rules. "Also
called" carries the standard term and other names the same thing goes by, so a search by any of
them lands here. `GLOSSARY.md` says which platform uses which name.

## Declaring an adapter

How a provider's adapter says who it is, what it supports and how its words read on screen.

| Feature | Where | Also called |
| --- | --- | --- |
| Declare an adapter for one provider | `defineAdapter`, `Adapter`, `Manifest` (src/index.ts; guide.md **Declaring an adapter**) | plugin, connector, driver, integration, channel adapter |
| Protocol version negotiation | `OMNI_PROTOCOL_VERSION`, `Manifest.supportedProtocolVersions`, `negotiateProtocolVersion` (src/index.ts; guide.md **Versioning**) | version handshake, API versioning, capability negotiation |
| One channel per provider: voice, chat or email | `Channel`, `Manifest.channel` (src/index.ts) | media type, medium, interaction type |
| The organisation's levels, for "who decided" | `Manifest.orgLevels`, `LevelDeclaration`, `Level` (src/index.ts; guide.md **Who decides what an agent may do**) | org hierarchy, tenant / site / team / person, policy inheritance tiers |
| How long a result takes to show on the wire | `Manifest.settleMs` (src/index.ts) | settle time, eventual-consistency window, propagation delay |
| Provider's timestamps are final | guide.md **Timestamps** | source of truth for time, authoritative clock |
| Rename phases, history steps and kinds of work per customer | `Labels`, `labels-updated`, `TaskPhaseLabels`, `HistoryStepLabels`, `TaskTypePresentation`, `DEFAULT_TASK_PHASE_LABELS`, `DEFAULT_TASK_TYPE_PRESENTATION`, `localizedText` (src/index.ts; guide.md **Presentation labels**) | terminology overrides, white-labelling, localisation, i18n, custom status names |
| Text in the agent's languages, and right-to-left text | `LocalizedText`, `LanguageTag`, `ConnectContext.languages`, `Snapshot.textLanguage`, `MessageBase.language` (src/index.ts; guide.md **The agent's languages**) | BCP 47 language tag, locale, i18n, RTL, Arabic, Hebrew, text direction, bidi |

## Signing in and the session

How an agent signs in to a provider, what they may do once in, and how the session ends.

| Feature | Where | Also called |
| --- | --- | --- |
| Sign in through the provider's web page | `AuthenticationMethod` `browser-sso`, `createAuthenticationSession` (src/index.ts; guide.md **Browser SSO**) | single sign-on, SSO, OIDC / OAuth 2.0 authorization code, SAML login |
| Sign in with fields the provider asks for | `AuthenticationMethod` `credentials`, `CredentialField` (src/index.ts; guide.md **Credentials**) | username and password, extension and PIN, login form |
| Sign-in progress and failure | `AuthenticationSession`, authentication state `signed-out` / `expired` / `terminated` (src/index.ts; guide.md **Authentication state**) | login state, session state, re-authentication, token expiry |
| Session ended from outside, and by whom | `terminated` with `by` (src/index.ts; guide.md **Authentication state**) | forced logout, kicked out, remote sign-out, session revoked |
| Sign out here | `signOut()` (src/index.ts; guide.md **Sign-out**) | logout, log off |
| Secrets kept in the agent application's store | `SecretStore`, `memoryStore` (src/index.ts, src/testing.ts; guide.md **Secure-storage boundary**) | credential vault, keychain, token storage |
| What this user may do this session | `UserCapabilities` (src/index.ts; guide.md **What the user may do**) | permissions, roles, entitlements, feature flags per user |
| Who the agent is, and people by id | `UserId`, `User`, `getUserDetails`, `userKey` (src/index.ts; guide.md **Who the agent is**) | user directory lookup, identity, agent id, user profile |
| The agent's time zone and day | `ConnectContext.timeZone` (src/index.ts; guide.md **The agent's day**) | IANA time zone, business day, local day |
| Connect a session and drop it | `connect`, `ConnectContext`, `Connection`, `disconnect` (src/index.ts; guide.md **Connecting to a provider**) | open session, attach, teardown |

## Live state and events

How the agent application learns what the provider holds, and keeps it current.

| Feature | Where | Also called |
| --- | --- | --- |
| Whole state at one moment | `Snapshot`, `snapshot()`, `snapshot` event (src/index.ts; guide.md **Provider state**) | full sync, state dump, resync, baseline |
| Changes as they happen, in order | `subscribe`, `ProviderEventEnvelope`, `ProviderEvent` (src/index.ts; guide.md **Event delivery**) | event stream, push notifications, webhook-like feed, CTI events |
| Connection to the platform up, reconnecting or failed | `transport-status`, `TransportStatus`, `TransportRecovery` (src/index.ts; guide.md **Live connection**) | websocket status, link state, heartbeat, liveness |
| Ask the provider for a fresh snapshot | `snapshot` event with `reason`, guide.md **Requesting a resync** | resync, refresh, reconcile |
| Every screen counts from the provider's clock | `checkTime`, `Snapshot.providerTime`, `Manifest.timeCheck` (src/index.ts; guide.md **Every screen counts from the provider's clock**) | clock skew correction, server time, NTP-style offset |
| Tell the provider what was refused | `refused`, `Refusal` (src/index.ts; guide.md **What the agent application does with what it refuses**) | rejection report, NACK, protocol error report |
| Provider reports its own mismatch | `diagnostic` event (src/index.ts; guide.md **`diagnostic`**) | fault report, self-check, telemetry warning |
| Message to every agent | `announcement` event (src/index.ts; guide.md **`announcement`**) | broadcast, banner, supervisor message, notice board |
| Queue figures for the agent | `queue-summary`, `QueueSummary`, `SummaryMetric` (src/index.ts; guide.md **`queue-summary`**) | wallboard, real-time queue stats, calls waiting, ACD stats |
| Failures with a code and whether to retry | `ProtocolFailure`, `OMNI_FAILURE_CODES` (src/index.ts; guide/agent.md **`ProtocolFailure`**) | error codes, retryable error, fault |
| Common refusals: not signed in, no such task, not enabled, not permitted, busy | `omni.not-authenticated`, `omni.assignment-not-found`, `omni.capability-not-enabled`, `omni.destination-not-permitted`, `omni.phone-not-permitted`, `omni.on-hold`, `omni.rate-limited`, `omni.unavailable`, `omni.recording-unsettled`, `omni.break-already-committed` (src/index.ts; guide/agent.md) | 403 forbidden, 404 not found, 429 too many requests, 503 service unavailable |

## Tasks

The unit of work on every channel: one assignment, from offer through wrap.

| Feature | Where | Also called |
| --- | --- | --- |
| A piece of work offered to the agent, and its changes | `Task`, `task-offered`, `task-updated`, `assignmentId`, `assignmentKey` (src/index.ts; guide/agent.md **Task assignment lifecycle**) | interaction, contact, work item, AgentWork, conversation, reservation, ACD offer, alerting |
| Accept or decline an offer | `accept`, `decline` task commands, `expiresInSeconds`, `expired` outcome (src/index.ts; guide/agent.md **Pending**) | answer / reject, ring no answer (RONA), offer timeout |
| Automatic or explicit acceptance | `AcceptanceMode`, `ConnectContext.autoAcceptTasks` (src/index.ts; guide/agent.md **Acceptance modes**) | auto-answer, auto-accept, forced acceptance |
| Take a call on the desk phone | `acceptance: "device"` (src/index.ts; guide/agent.md **Acceptance modes**, guide/phone.md) | answer on handset, off-hook answer, manual answer at the phone |
| Incoming or outgoing call | `Task.direction`, `CallDirection`, `CALL_DIRECTIONS` (src/index.ts; guide/agent.md **Tasks**) | call direction, inbound / outbound, call type |
| Where the work stands | `TaskPhase`: `pending`, `confirmed`, `preview`, `in-progress`, `paused`, `completing` (src/index.ts; guide/agent.md **Tasks**) | state, status, alerting / connected / wrap-up |
| Wrap-up after the work, and who ends it | `completing`, `CompletionMode`, `wrapAllowance`, `wrapEndsInSeconds`, `wrapOverSeconds`, `complete` command, `task-ended` (src/index.ts; guide/agent.md **Completion timing**) | after-call work (ACW), wrap time, disposition time, auto-wrap |
| Another system closes the task, not the agent | `Task.externalClosure`, `ExternalClosure`, `omni.closing-externally` (src/index.ts; guide/agent.md **Closed by another system**) | disposed by integration, CRM disposition, auto-disposition, external wrap-up |
| Codes and notes when finishing | `TaskCapabilities.outcomes`, `OutcomeRules`, `OutcomeCode`, `OutcomePayload` (src/index.ts; guide/agent.md **`outcomes`**) | disposition, wrap-up code, contact disposition, call result, notes |
| How the work ended | `TaskOutcome`: `completed`, `cancelled`, `expired`, `failed`, `taken-over` (src/index.ts) | end reason, abandon, disconnect cause |
| Who the work is with | `Task.party`, `Contact` (src/index.ts; guide/agent.md **`Task`**) | customer, caller, ANI / caller ID, contact, end user |
| Work borrowed from another group | `Task.lentFrom`, `LentFrom` (src/index.ts; guide/agent.md) | overflow, borrowed agent, lent call, cross-site routing |
| Facts about the work shown to the agent | `Task.attributes`, `TaskAttribute` of kind `text`, `contact` or `timestamp`, `Task.reference` (src/index.ts) | call-attached data, CAD, screen pop data, case number |
| Where the work has been | `Task.history`, `TaskHistory`, `HistoryStep`, `TaskHistoryStep.outcome`, `HISTORY_STEPS_WITH_OUTCOME`, `recordStep`, `historySpans`, `Manifest.runningStepReports` (src/index.ts; guide/agent.md **History**) | call detail record (CDR), contact trace record, conversation segments, call journey, audit trail |
| Web pages opened with the work | `Task.browsers`, `TaskBrowser`, `BROWSER_ISOLATION_SCHEMES` (src/index.ts; guide/agent.md **Browser capability**) | screen pop, CRM pop, embedded browser, agent desktop tabs |
| Provider-defined buttons | `TaskCapabilities.custom`, `CustomCapability`, `CustomTaskCommand` (src/index.ts; guide/agent.md **Custom capabilities**) | custom actions, scripted buttons, agent script |
| Schedule a follow-up from the work | `schedule` command, `ScheduleCommand` (src/index.ts; guide/agent.md **Scheduling a follow-up**) | callback scheduling, follow-up, reminder |
| Cancel or move a scheduled call | `IdleCapabilities.cancelScheduledCall`, `.rescheduleCall`, `ScheduledActivity.canCancel`, `.canReschedule`, `cancelScheduledCall()`, `rescheduleCall()` (src/index.ts; guide/voice.md **Changing a scheduled call**) | cancel callback, reschedule callback, move appointment |
| Book a call with no task open | `IdleCapabilities.scheduleCall`, `scheduleCall()`, `ScheduleCallRequest` (src/index.ts; guide/voice.md **Booking a call with no task open**) | schedule a callback, book a call, follow-up from the calendar |
| What the agent may do on this work, and who allowed it | `TaskCapabilities`, `capabilitySource`, `Lockable`, `Locked` (src/index.ts; guide/agent.md **Task capabilities**) | permissions per interaction, queue settings, locked setting |
| Send a command on the work | `execute`, `TaskCommandRequest`, `TaskCommandResult` (src/index.ts; guide/agent.md **Task commands**) | CTI command, call control, agent action |
| Hold and resume a chat | `hold`, `resume` chat commands (src/index.ts; guide/chat.md) | pause chat, park conversation |
| A chat's conversation with the customer | `Task.conversation`, `ChatConversation`, `ChatMessage`, `MessageSender`, `task-message`, `getTaskMessages()` (src/index.ts; guide/chat.md **The conversation**, **Messages**) | chat transcript, message history, customer waiting time, unread count |
| Reply, internal note, saved reply | `send` chat command, `ChatSendCommand`, `internalNotes`, `savedReplies`, `SavedReply` (src/index.ts; guide/chat.md **Sending**, **Saved replies**) | send message, whisper, private note, canned response, quick reply, templates |
| Files in a chat | `attachments`, `MessageAttachment`, `getAttachment()`, `uploadAttachment()` (src/index.ts; guide/chat.md **Files**) | attachments, file transfer, image upload |
| Typing and read receipts in a chat | `typing` chat command, `ChatConversation.partyTyping`, `deliveredUpTo`, `readUpTo` (src/index.ts; guide/chat.md **Typing and receipts**) | typing indicator, seen, delivered |
| End, transfer or invite on a chat | `end-chat`, `transfer`, `invite` chat commands, `TaskContactsCapability`, `transferred` outcome (src/index.ts; guide/chat.md **Ending a chat**, **Transfer and invite**) | close chat, end conversation, chat transfer, conference, consult |
| Email work | `EmailTaskCommand` (src/index.ts; guide/email.md) | email routing, mailbox queue |
| An email's thread with the customer | `Task.conversation`, `EmailConversation`, `EmailMessage`, `EmailEnvelope`, `EmailAddress`, `ConversationBase`, `dueBy` (src/index.ts; guide/email.md **The thread**, **Messages**) | email thread, mail history, SLA due time, unread mail |
| Reply, reply to all, forward, internal note on an email | `send` email command, `EmailSendCommand`, `replyAll`, `forward`, `ForwardCapability` (src/index.ts; guide/email.md **Replying and forwarding**) | respond, reply all, forward mail, private note |
| Files and inline images in an email | `attachments`, `EmailAttachment`, `contentId` (src/index.ts; guide/email.md **Messages**) | email attachments, embedded images |
| Kind of work and its label | `Task.taskType`, `Labels.taskTypes` (src/index.ts) | queue, skill, mailbox folder, chat source, line of business |

## Voice calls

What is true of a call and of nothing else.

| Feature | Where | Also called |
| --- | --- | --- |
| Answer a ringing call | `accept` command (src/index.ts; guide/voice.md) | pick up, accept call, SIP 200 OK |
| Hold and resume | `hold`, `resume` commands, `TaskCapabilities.hold` (src/index.ts; guide/voice.md) | SIP re-INVITE hold, music on hold, park |
| Hang up the agent's part, or the whole call | `end-call`, `terminate-call`, `TaskCapabilities.endCall`, `terminateCall` (src/index.ts; guide/voice.md **Ending a call, and removing one person from it**) | release, disconnect, SIP BYE, hang up for all |
| Look at the case before calling out | `preview` phase, `dial` command, `PreviewDeadline`, `previewEndsInSeconds` (src/index.ts; guide/voice.md **Preview: the agent presses Call**) | preview dialling, outbound preview, prep time |
| Call the caller back during wrap | `connect-back` command, `TaskCapabilities.connectBack` (src/index.ts; guide/voice.md **Connecting back during completion**) | callback, call back, redial |
| Add someone to the call | `add-to-call`, `AddToCallCapability` (src/index.ts; guide/voice.md **`addToCall`**) | conference, three-way call, consult and conference, warm transfer leg |
| Remove one person from the call | `remove-from-call`, `TaskCapabilities.removeFromCall` (src/index.ts; guide/voice.md) | drop participant, leave conference, complete transfer |
| Call somebody else while the party is on hold | `new-call`, `TaskCapabilities.newCall`, `OnCall.consulting` (src/index.ts; guide/voice.md **A new call from a call**) | consult call, consultation, make a new call while on a call |
| Who is on the call now | `Task.onCall`, `OnCall` (src/index.ts) | participants, conference roster, legs |
| How a dial ended | `dial-outcome`, `DialOutcome`, `Manifest.dialOutcomes` (src/index.ts; guide/voice.md **Every dial has an outcome**) | call result, SIP final response: 486 Busy Here, 480/408 no answer, 603 Decline, CANCEL / 487 |
| Ask a lead onto the call | `lead-assist` command, `TaskLeadAssist`, `TaskCapabilities.leadAssist` (src/index.ts; guide/lead.md **Lead assist**) | raise hand, help request, supervisor assist, escalation |
| Call handed to the lead | `Task.takenOver`, `TaskTakenOver` (src/index.ts; guide/lead.md) | takeover, intercept, supervisor takeover |
| Control the provider's call recording | `recording` command, `Recording`, `RecordingSide`, `RecordingActions` (src/index.ts; guide/voice.md **Task recording**) | call recording, pause and resume recording, PCI pause, dual-channel recording |

## The phone and audio

How the agent hears the call, and the state of the device.

| Feature | Where | Also called |
| --- | --- | --- |
| Softphone or desk phone, chosen per session | `Phone`, `PHONES`, `Manifest.phones`, `AuthenticationContext.phone` (src/index.ts; guide/phone.md **How the agent hears the call**) | hardphone = desk phone, SIP phone, physical phone, IP phone; softphone = WebRTC phone, browser phone |
| The phone's own status | `PhoneState`, `PhoneStatus`, `PhoneChannel`, `phone-updated`, `Manifest.phoneStatus` (src/index.ts; guide/phone.md **The phone's own view**) | registration state (SIP REGISTER), do-not-disturb (DND), off-hook, line state |
| Open the call's audio in the agent application | `openAudio`, `OpenAudioRequest`, `task-audio-started`, `task-audio-ended`, `TaskAudioState` (src/index.ts; guide/phone.md **Opening the audio**) | media session, WebRTC audio, RTP stream |
| Microphone and speaker state | `HostAudioInput`, `HostAudioOutput`, `HostAudioUnavailableReason` (src/index.ts; guide/phone.md) | device permissions, mic access, headset status |
| Mute | `HostMute`, `HostGuarantees` (src/index.ts; guide/phone.md **The station is the agent application's**) | mute, privacy, mic off |
| The agent application reports what it did | `recordStep`, `HistoryReport` (src/index.ts; guide/agent.md **The agent application records what it performs**) | client-side events, CTI report |

## Working while idle

What a provider adds to the screen when no task is selected.

| Feature | Where | Also called |
| --- | --- | --- |
| Dialpad and outbound calls | `IdleCapabilities.dial`, `DialCapability`, `DialDestinations`, `dial()`, `DialRequest` (src/index.ts; guide/voice.md **Idle actions**) | manual dial, click to dial, outbound call, agent-initiated call |
| Show the end of a locked number | `LockedNumber.lastDigits` (src/index.ts; guide.md **Who decides what an agent may do**) | last four digits, partial caller ID, number privacy |
| Call back or book a locked number | `CallTarget`: `pastCallId`, `contactId` on `DialRequest` and `ScheduleCallRequest` (src/index.ts; guide/voice.md **Idle actions**) | redial from history, click to call, call back hidden number |
| Move a signed-in agent to the other phone | `phone-changed` (src/index.ts; guide/phone.md **The platform moves the agent to the other phone**) | switch softphone to deskphone, change phone mode, no sign-out |
| Hide a number from onlookers | `Contact.numberMask`, `NumberMask`, `maskContactNumber()` (src/index.ts; guide.md **Masking a number**) | number masking, privacy mode, partial display, PII masking |
| Call history and missed calls | `IdleCapabilities.callHistory`, `getCallHistory()`, `PastCall`, `isMissedCall()` (src/index.ts; guide/voice.md **The agent's call history**) | recent calls, call log, CDR, missed calls |
| Messaging between agents and leads | `IdleCapabilities.colleagueChat`, `ColleagueChat`, `Conversation`, `findColleagues()`, `sendColleagueMessage()`, `getColleagueMessages()`, `markColleagueRead()`, `conversation-updated` (src/index.ts; guide/colleague-chat.md) | internal chat, team chat, agent-to-agent messaging, supervisor broadcast, people search |
| Delivery and read receipts, typing | `ColleagueReceipt`, `Conversation.typing`, `setColleagueTyping()` (src/index.ts; guide/colleague-chat.md **Receipts**, **Typing**) | read receipts, seen, delivered, typing indicator |
| Contacts | `IdleCapabilities.contacts`, `ContactEntry`, `contacts-updated` (src/index.ts; guide.md **Contacts**) | phonebook, directory, speed dials, address book |
| Calendar | `IdleCapabilities.calendar`, `ScheduledActivity`, `calendar-updated` (src/index.ts; guide.md **Calendar**) | scheduled callbacks, appointments, follow-ups |
| A browser for the agent, under an access policy | `IdleCapabilities.personalBrowser`, `PersonalBrowserCapability`, `BrowserAccess` (src/index.ts; guide.md **Personal Browser**) | embedded browser, allow-list / block-list, URL filtering |

## The agent's own queue

The next call lined up for this agent while they finish the one they are on.

| Feature | Where | Also called |
| --- | --- | --- |
| Ask for the next call while on one | `UserCapabilities.nextCall`, `requestNextCall`, `cancelNextCall`, `Snapshot.nextCall`, `next-call` (src/index.ts; guide/queue.md) | request next, ready for next, call reservation, auto-in |
| A call lined up for this agent | `LinedUpCall`, `Snapshot.linedUp`, `lined-up` (src/index.ts; guide/queue.md) | agent queue, personal queue, direct routing, reserved call |
| Let a lined-up call go | `releaseLinedUp` (src/index.ts; guide/queue.md) | release reservation, decline reserved call |

## Breaks, bans and capacity

Time away from work, and how much work the agent takes at once.

| Feature | Where | Also called |
| --- | --- | --- |
| How many tasks at once | `setCapacity`, `AgentCapacity`, `CapacityResult` (src/index.ts; guide/breaks.md **Capacity and break actions**) | concurrency, utilization, multi-session, slots, max interactions, ready / not ready |
| Ask for a break, and wait for approval | `UserCapabilities.breaks`, `requestBreak`, `BreakRequest`, `BreakState`, `break-state` (src/index.ts; guide/breaks.md **`requestBreak(request)`**) | aux, auxiliary code, not-ready, presence, agent status, unavailable code, break request |
| Cancel, start and end a break | `cancelBreak`, `commitBreak`, `endBreak` (src/index.ts; guide/breaks.md) | resume, back to ready, go available |
| Kinds of break the provider offers | `BreakReason`, `reasons`, `activeReasonId`, `alwaysAvailable`, `providerOnly` (src/index.ts; guide/breaks.md **Break reasons**) | aux codes, not-ready reason codes, mandatory rest |
| One break across several providers | guide/breaks.md **One break across several providers**, `assertBreakAttemptProviders`, `assertBreakBeginsAfterTask` (src/testing.ts) | global not-ready, cross-channel aux, two-phase commit |
| Break starts after the current task | `starting-after-task` (src/index.ts; guide/breaks.md) | pending aux, break after call, deferred not-ready |
| Three kinds of time away | `BreakType`: `break`, `ban`, `tools-not-ready` (src/index.ts; guide/breaks.md **Three kinds of time away**) | aux vs lockout vs system not-ready |
| The platform's hold after a missed call on a desk phone | `type: "break"` on a `providerOnly` reason (guide/breaks.md **A lead prompts a break**) | no answer, missed-call hold, RONA aux, auto not-ready |
| The agent's tools are not ready | `type: "tools-not-ready"`, `omni.tools-not-ready` (src/index.ts; guide/breaks.md **Tools not ready**) | system not-ready, technical not-ready, setup hold, phone not registered, missed call on a softphone |
| Keep an agent off this provider's work | `type: "ban"`, `Ban`, `ban` and `lift-ban` lead commands, `omni.banned` (src/index.ts; guide/breaks.md **Bans**) | lockout, suspension, block, disable agent |
| A lead prompts a break, the agent accepts or declines | `prompt-break` and `withdraw-prompt` under `promptBreak`, `answerPrompt`, `PendingPrompt`, `MemberPendingPrompt`, `omni.prompt-gone` (src/index.ts; guide/breaks.md **A lead prompts a break**) | supervisor-requested break, send to training, scheduled activity, offline work |
| How long the agent has been on break, and their own words for it | `BreakState.since`, `BreakState.reason` (src/index.ts; guide/breaks.md) | aux duration, time in state, not-ready timer, break note |
| Break time and count today | `Shift.breakSeconds`, `ShiftBreak` (src/index.ts; guide/lead.md **The agent's day is on the wire**) | aux time, not-ready time |

## Team leads

The lead's own surface: the team, their calls, their breaks and their settings.

| Feature | Where | Also called |
| --- | --- | --- |
| Turn the team view on | `UserCapabilities.lead`, `LeadCapabilities`, `lead-features` command (src/index.ts; guide/lead.md) | supervisor mode, team view |
| The team and where each member stands | `TeamMembers`, `TeamMember`, `TeamMemberAvailability`, `team-updated`, `team-member-updated`, `team-member-removed` (src/index.ts; guide/lead.md) | real-time agent state, agent board, team monitor, presence |
| A member's calls as the lead sees them | `MemberTask` (src/index.ts; guide/lead.md) | live interactions, agent activity |
| Listen to a member's call | `listen` command, `MemberListening`, `ListeningMode` (src/index.ts; guide/lead.md **Listening to a call**) | monitor, silent monitor, eavesdrop |
| Speak to the member only | `coach` command (src/index.ts; guide/lead.md) | whisper, coaching |
| Join the call for everyone | `join-call` command, `joinCall` capability (src/index.ts; guide/lead.md) | barge, barge-in, conference in |
| Answer or turn down a member's request for help | `join`, `decline` commands, `MemberRequest` (src/index.ts; guide/lead.md **Lead assist**) | accept help request, raise-hand response |
| Leave a member's call | `leave` command (src/index.ts; guide/lead.md) | stop monitoring, drop out |
| Take the call over | `take-over-call` command, `takeOverCall` capability (src/index.ts; guide/lead.md) | takeover, intercept |
| Approve or deny a member's break | `decide-break-request` command, `decideBreakRequest` capability (src/index.ts; guide/lead.md **A member waiting for a break**) | aux approval, break approval |
| How break requests are handled for the team | `set-break-policy` under `setBreakPolicy`: `approval-required`, `automatically-approved`, `requests-suspended` (src/index.ts; guide/lead.md) | break policy, aux approval mode |
| Set what the team may do | `set-policy` under `setPolicy`, `PolicyKey`, `TeamPolicySetting`, `team-policies-updated` (src/index.ts; guide/lead.md) | team settings, permissions, queue settings |
| Which lead commands this lead may send | `LeadCapabilities`, `LEAD_COMMAND_CAPABILITY`, `executeTeam`, `TeamCommandRequest`, `TeamCommandResult` (src/index.ts; guide/lead.md **Lead commands**) | supervisor permissions, role-based access |

## The agent's day

The agent's own figures for today, the same ones their lead sees.

| Feature | Where | Also called |
| --- | --- | --- |
| The agent's skills and the work waiting on each | `Skills`, `AgentSkill`, `Snapshot.skills`, `skills-updated` (src/index.ts; guide.md **The agent's skills**) | skills, my queues, calls in queue per skill, longest wait, agent queue stats |
| The overall demand for a lead | `Demand`, `DemandQueue`, `QueueStaffing`, `Snapshot.demand`, `demand-updated` (src/index.ts; guide/lead.md **The overall demand**) | supervisor queue activity, skill stats, real-time staffing, agents available per skill, wallboard |
| Today's totals as the provider counts them | `Shift`, `Snapshot.shift`, `shift-updated`, `TeamMember.shift` (src/index.ts; guide/lead.md **The agent's day is on the wire**) | agent state history, schedule adherence data, agent statistics, KPIs |
| Talk, hold, wrap, preview, ring, break, ban, tools-not-ready and signed-in time | `ShiftFigure`, `SHIFT_FIGURES`, `talkSeconds` and the other `*Seconds` (src/index.ts) | talk time, hold time, ACW time, aux time, logged-in time, ring time, alert time, AHT inputs |
| The day is approximate | `Shift.approximate` (src/index.ts; guide/lead.md **The agent's day is on the wire**) | estimated stats, data not exact |
| Offers missed today | `Shift.tasksMissed` (src/index.ts; guide/lead.md **The agent's day is on the wire**) | missed calls, ring no answer, RONA, agent non-response |
| Sign-in, sign-out and break events | `ShiftEvent`, `Shift.events` (src/index.ts) | agent state log, login/logout history, adherence events |

## The agent's own choices

Settings the team leaves to the person, kept by the provider across sessions.

| Feature | Where | Also called |
| --- | --- | --- |
| Choices the person may set, and who locked the rest | `UserCapabilities.preferences`, `AgentPreference`, `PreferenceId`, `Resolved` (src/index.ts; guide.md **Who decides what an agent may do**) | agent preferences, user settings, inherited settings |
| Set or clear a choice | `setPreference`, `SetPreferenceRequest`, `PreferenceResult` (src/index.ts) | update preference, reset to default |
| Opt in or out of a skill | `PreferenceId` `skill:<id>` (src/index.ts) | skill opt-in, queue opt-in, skill self-selection |

## Checking an adapter

How an adapter, or an agent application, holds the contract at run time and in tests.

| Feature | Where | Also called |
| --- | --- | --- |
| Run the whole contract against an adapter | `testAdapter`, `AdapterContractResult`, `TestAdapterOptions` (src/testing.ts; guide.md **Testing an adapter**) | conformance suite, contract test, certification test |
| Focused scenario checks | `assertAuthenticationRestoreAndExpiry`, `assertCapabilityWithdrawal`, `assertCommandRefusedAfterWithdrawal`, `assertTaskCapabilityWithdrawal`, `assertReached`, `assertDuplicateEventDelivery`, `assertReconnectWithMissedAssignments`, `assertDeniedAndRetriedBreak`, `assertBreakFollowsItsRequests`, `assertAudioFollowsTheTask`, `assertHistoryAgreesAcrossTasks`, `assertBrowserProfileIsolation`, `assertNoBrowserProfileKeyCollisions` (src/testing.ts; guide.md **Contract scenarios**) | scenario tests, regression checks |
| The same stream rules at the agent application's boundary | `TaskStream`, `BreakStream`, `TeamStream` (src/testing.ts) | stream validator, state machine check |
| Check any shape or command before it is used | `validateManifest`, `validateBreakTransition`, `validateBreakCommand`, `validateTeamCommand` and the other `validate*` (src/validation.ts; guide.md **Runtime validation**) | schema validation, input validation, guard |
| Compare two sets of capabilities | `sameCapabilities` (src/index.ts; guide.md **Utilities**) | capability diff, equality check |
