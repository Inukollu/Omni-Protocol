# `@xema/omni-protocol`: The agent's work

What an agent does on any channel: the assignment from offer to wrap, the task and its record, the controls a task offers, the commands the agent computer sends. Part of the contract in `guide.md`, which holds the terms, the shapes and the rules every file here relies on; a reference in bold names the file it points into where that is not this one.

## Task assignment lifecycle

The task-assignment lifecycle has five ordered stages:

**1. The agent signs in.** Nothing on the wire says ready or not-ready: the agent is not ready
until the agent application has stated a capacity, and ready once it has. A provider assigns nothing before a
capacity is stated, and needs no other word for it.

**2. The agent becomes ready.** The agent application states the capacity when its local policy says: at once,
or when the agent presses Ready. A successful connection, a healthy provider, or the absence of a
break does not imply readiness. After that, an agent stops taking work on this provider only by a
break under `capabilities.breaks`, by a ban this provider places, or by the agent application
restating `count: 0`; a user whose capabilities include no breaks has no
not-ready of its own, and `count: 0` is the agent application's division of capacity, not the
agent's choice.

**3. Omni states their concurrent capacity.** Only now does Omni ask providers for work, saying how
much the agent can take at once. It is a standing declaration, not a poll. Omni restates the
capacity every time it changes, in either direction, and does not ask again while that value holds.
Silence keeps the last one in force. Hold the capacity and deliver when work arrives.

**4. A provider offers a task.** The provider emits `task-offered` within the stated capacity, and
the task is `pending`. It is the only phase an offer introduces (`event.taskOffered.phase`).
`confirmed`, `preview` and the rest are reached from it, or carried on a snapshot.

**5. Omni decides how the task is accepted.** When `autoAcceptTasks` is `false`, every task requires
agent acceptance. When it is `true`, the pending task's `acceptance` states the provider's
intent.

### Acceptance modes

During sign-in, Omni sends the agent's `autoAcceptTasks` value to the provider. When it is `true`, the
provider states `acceptance` on each pending task, so a reconnect snapshot says it too:

| Directive | Contract |
| --- | --- |
| `no-preference` | The provider leaves acceptance to Omni; with `autoAcceptTasks: true`, Omni accepts automatically. |
| `consent` | The provider requires the person's explicit consent: Omni presents **Accept** and waits, whatever its own policy would have done. An agent application that declares `guarantees.personConsent` promises exactly this; a provider checks it before offering work only a person may take. |
| `automatic` | Omni accepts immediately without agent interaction. |
| `device` | Voice on a hardphone session only: the agent takes the offer by answering the handset. Omni shows the offer with no **Accept** and sends no `accept` (`command.accept.device`); the provider moves the task on when the handset answers (`task.acceptance.device.channel`, `.phone`). |

When Omni sent `autoAcceptTasks: false`, the provider omits `acceptance` and every task the
queue routes requires agent acceptance, except a `device` offer, which the agent accepts on the
handset whatever the policy. `consent` is always the provider's requirement, stated
where Omni was willing to accept for the agent. Omni's own no-auto-accept policy puts no word on
the wire: the field is absent, and the **Accept** press is Omni's doing, not the provider's.

**The value is stated, never assumed.** `autoAcceptTasks` is required of every connection: an
agent application says which policy the deployment provisioned. A validator that is not told checks
neither rule (`task.acceptance.required` and `.unexpected` fire only against a stated value).
`acceptance` is the provider's own control and outranks the policy: `consent` puts the decision
in the agent's hands, whatever the agent application was configured with.

An automatically accepted task still arrives through `task-offered`.

**Work the agent originated is accepted by the command that created it.** A task born of the
agent's own act — a dialpad call or a connect-back, recognisable by the agent application's `dialId` on
`onCall`; a call a lead took over, carrying `takenOver` — arrives
through `task-offered` with `acceptance: "automatic"` whatever `autoAcceptTasks` says, and the
validator holds it there under either local policy and under none (`task.acceptance.originated`):
the agent computer shows no **Accept** for a call the agent placed. The local policy governs work the queue
routes to the agent, and nothing else.

### Pending

A task in the `pending` phase has been **offered to the agent and not yet accepted**. Omni applies
`autoAcceptTasks` and the task's `acceptance` to decide whether acceptance is
automatic or requires the agent. A provider that requires automatic acceptance still emits
`task-offered`; it does not introduce new work as `in-progress`.

```ts
declare const task: Task;

const assignment = {
  type: "task-offered",
  task: { ...task, phase: "pending", acceptance: "consent", expiresInSeconds: 30 },
} satisfies Extract<ProviderEvent, { type: "task-offered" }>;
```

**Nothing is acquired on the agent's behalf while a task is pending.** An agent application that
carries audio must not open the microphone until the task is accepted. Omni does not open the
task's browsers either.

When consent is required, Omni offers the agent an **Accept** control. The call is the
medium the task arrives on, not a separate decision.

**Once a task is accepted, the call that comes with it is answered.** Omni has no discretion
there and the provider is not consulted twice. Where the audio lands was settled at sign-in — in
Omni on a softphone, on the handset on a hardphone. See **How the agent hears the call** in `guide/phone.md`.

`expiresInSeconds` is how long the offer has left, in whole seconds from the publication that
carries it. It rides on the pending task, as `acceptance` does, so a reconnect snapshot restates
it from what is actually left. It belongs to `pending` alone and is gone once the task is accepted
(`task.pending.expiresInSeconds`, `.unexpected`). Where present, Omni counts down from receipt and
stops offering **Accept** once it runs out. The provider ends the lapsed offer with `task-ended`
and an `expired` outcome naming `pending`. **Omit it unless the provider can observe it.** A
provider that reports only elapsed ring time after the fact omits it.

**A deadline is seconds left, never an instant.** Seconds count from the publication that carries
them, and the agent computer counts them down from the moment they arrive. They are restated on
every publication that carries them, so a snapshot after a reconnect starts the countdown afresh
from what is actually left (`task.pending.expiresInSeconds`,
`task.preview.previewEndsInSeconds`: a whole number, zero or more).

A preview's deadline is not on the offer. It travels on the task, as `previewEndsInSeconds` with
`atDeadline`, so a snapshot carries it too -- see **Preview: the agent presses Call** in `guide/voice.md`.

A provider may withdraw a pending task by emitting `task-ended` with a `cancelled` outcome, `by:
"provider"`. **`cancelled` says who called the work off**, as `completed` says who completed it:
`agent` for a decline, `provider` for a withdrawal or a re-route, `party` for a caller who abandoned
the ring. `by` is required and closed (`event.taskEnded.outcome.cancelled.by`). An offer nobody acted on while
`expiresInSeconds` ran is not cancelled by anyone: it lapses, and ends `expired` naming `pending`.

### Tasks already in progress

The provider does not introduce new work as already `in-progress`.

A task appears already `in-progress` only in a snapshot taken after a reconnect or a resync,
reporting work that began earlier in this session and never stopped. A fresh session has none to
report: nothing has been assigned yet, and work the agent was working elsewhere is not carried
into a new session.

## Tasks

### `Task`

`Task` is the provider-owned description of one task presented to Omni.

`task-offered` introduces a new task and does not imply acceptance.

`Task<C>` is channel-discriminated. For example, `Task<"email">` accepts
`browsers` and `outcomes`, but rejects voice-only controls such as `hold` and `endCall` at compile
time. Runtime conformance checks also require the task channel to match its provider manifest.

| Field | Contract |
| --- | --- |
| `assignmentId` | Required `AssignmentId`: the assignment this task is the record of, and its one identity. Issued by the provider, unique within the provider, never reused. Every event, command and report that names a task names it by this, so a late dial outcome or a late history report for one customer never lands on the next. The stream refuses an assignment introduced twice (`stream.taskOffered.duplicate`) and an audio or ending event naming one that has ended or that nobody has seen (`stream.assignment.ended`, `.unknown`); a `dial-outcome` may name an ended assignment, since a dial placed late routinely outlives its call, and the agent application routes it there. See **A task's life on the wire**. |
| `title` | Agent-facing task title. |
| `channel` | Channel used for this task. It must equal the source provider's manifest channel. |
| `taskType` | Required provider-defined source or category of work, such as a voice `Queue Name`, `Mailbox Folder`, `Chat Source`, `Support`, `Billing`, or `Returns`. |
| `capabilities` | Controls and workspace features available for this specific task. |
| `capabilitySource` | Required. Who chose the capabilities: `queue` when the queue that handed the work over carries these terms, `dialer` when the dialer that declared outbound work does -- a manual dialer may permit everything, another state narrower terms -- `nobody` when nothing handed the work over -- an agent's own outbound -- and `not-yet-read` when a queue was named and its terms could not be read, in which case `capabilities` is what the provider will honour, not what the platform permits. An agent application shows `not-yet-read` where the agent works. See **Task capabilities**. |
| `browsers` | Named browser definitions for the task workspace: at least one when the task declares the `browsers` capability, empty when it does not. |
| `party` | The person or entity on the other end of this task, as a `Contact`: often a name and one address; a withheld caller ID may leave nothing to send at all. Optional, and the provider decides what of it to send -- shown, locked or left out -- on every call but one: a dialpad call's party always carries its number (`task.party.dialpad`) -- as the agent entered it, shown and never locked, or, dialled from a past call or a contact, as that entry shows it. A `name` travels beside the number where the provider has one, never in its place. The party is who the task is *with*; `contacts` is the directory. |
| `phase` | Current canonical task phase: `pending`, `confirmed`, `preview`, `in-progress`, `paused`, or `completing`. `preview` is voice only. |
| `direction` | Voice only, and required there. Which way the call went, as the provider states it: `inbound`, a call that came in to the agent, or `outbound`, a call that went out -- placed by the agent, a preview, or the platform's own dialler. It says how the call began and stays the same for the task's life, a connect-back on an inbound call included (`stream.taskUpdated.direction`). The agent application labels the call by it, *Incoming call* or *Outgoing call*, and never works it out from the phase or the room. A preview, and a dialpad call still `pending` with the agent application's `dialId` on its party, are `outbound` (`task.direction.outbound`). A chat or an email carries none (`task.direction.channel`). |
| `audio` | Voice only. The task's real-time audio as the provider holds it: `started` while audio is attached, `ended` once it ended, omitted while none is. The provider's word — see **`task-audio-started`** in `guide.md`. Audio names a task whose work has begun, or whose party the agent application is dialling: on a `pending`, `confirmed` or `preview` task with nobody ringing it is refused (`task.audio.beforeWork`), on a snapshot as on the event, since an agent application opens the microphone on it; with the party ringing by an agent application dial or provider-triggered preview dial, actual ring-back audio may precede answer. |
| `acceptance` | How this offer is accepted — `no-preference`, `consent`, or `automatic` — stated on the pending task so a reconnect snapshot says it too. Required while `pending` when `autoAcceptTasks` was `true`, forbidden when it was `false`, and absent past `pending`. See **Acceptance modes**. |
| `expiresInSeconds` | In `pending` only: how long the offer has left, in whole seconds from this publication, restated on every publication that carries it. Absent, the offer stands until the provider says otherwise. See **Pending**. |
| `previewEndsInSeconds` | Voice only, in `preview`: how long the preparation has left, in whole seconds from this publication, restated on every publication that carries it. Absent, the agent has as long as they need without a preparation countdown. Always with `atDeadline`. See **Preview: the agent presses Call** in `guide/voice.md`. |
| `atDeadline` | Voice only, in `preview`, with `previewEndsInSeconds`: what the system does when it runs out -- `provider-dials` makes the provider initiate dialing, `host-dials` makes the agent application issue Call, `waits` keeps the task in preview awaiting the agent. |
| `reference` | Optional agent-facing reference such as a case, call, conversation, ticket, or message number. It is distinct from the protocol `id`. |
| `lentFrom` | Present only on borrowed work: another group's task lent to this agent. `name` is that group as agents know it, never empty (`task.lentFrom.name`). Work that is not borrowed carries no `lentFrom`. |
| `completionMode` | `agent-command` waits for the channel's `complete` command; `provider-automatic` completes without one, and takes the agent's `complete` as finishing early. A required outcome binds the agent's `complete` under either mode. |
| `wrapAllowance` | Fixed time allowed to complete the task after primary interaction ends. For real-time audio, it begins after `task-audio-ended`. Required under `provider-automatic`, where the provider acts on it. Optional under `agent-command`: omitted says the provider imposes no deadline, and Omni counts nothing down; stated, it is the expected wrap, shown and never acted on. `0` under `provider-automatic` is no wrap at all, so such a task publishes no `outcomes` (`task.outcomes.wrapAllowance`). |
| `wrapEndsInSeconds` | In `completing`, wherever `wrapAllowance` is stated: how much of the wrap is left, in whole seconds from this publication, restated on every publication that carries it (`task.completing.wrapEndsInSeconds`, `.required`, `.unexpected`). A reloaded agent computer and a lead's screen count down the same number. See **Completion timing**. |
| `completingSince` | In `completing` only: when the task entered it, on the provider's clock (`task.completingSince`, `.unexpected`). The agent computer counts the time in wrap on from it, as it counts any running duration. Stated once the provider knows the instant, never a time from another clock; until then the screen shows no time in wrap. |
| `externalClosure` | In `completing` only: another system will close this task, so the agent is not offered Complete. `system` is its name as agents know it. See **Closed by another system**. |
| `attributes` | Optional ordered, typed `TaskAttribute` entries with keys unique within the task. Each contact or timestamp is a separate array item; new attribute shapes require new union members. |
| `history` | The call record: `steps` — the ordered interaction history of this open task, one entry per occurrence, oldest first — and what they add up to before this agent, `interactionSeconds`, `holdSeconds`, `queueSeconds`, `transfers`, each present when the provider knows it. Live task data restated with the task, not a permanent archive. See **Interaction history**. |
| `onCall` | Voice only. Who is on the call, or being brought onto it, as the provider states it, replaced whole with the task: `party` is the customer -- carrying a `stage` while being dialled again on the same task, a connect-back with the agent application's `dialId` or a platform's callback without, ringing from the moment the dial is placed and joined on its answered outcome --, `agent` a person by user id -- marked `coaching: true` while a lead coaches the agent, heard by the agent alone --, `added` somebody a dial is bringing in, listed from the moment the dial is placed -- with the `contactId` of the contact dialled, a typed number's included, the `dialId` where an agent application placed it, the `stage` reached (`ringing` until answered, `joined` after), and `held: true` on anyone joined and parked. `label` names a destination -- a person, a queue -- not a phrase; the agent application supplies the verb. Present when the provider knows the room, absent when it does not. See **Every dial has an outcome** in `guide/voice.md`. |
| `leadAssist` | Voice only. Present from the agent's request for a lead until the lead leaves or the request ends: `requested` while nobody has joined, `joined` with the lead's `leadId` once somebody has. See **Lead assist** in `guide/lead.md`. |
| `takenOver` | Voice only, on a task that reached this agent by a lead's take-over: which member the call was taken from, and when. It is an ordinary assignment with the call's history, offered whatever break the lead is on and counted against their capacity like any other call. See **Lead assist** in `guide/lead.md`. |

`TaskAttribute` entries carry typed detail alongside the task:

```ts
const attributes: TaskAttribute[] = [
  {
    key: "related-contact",
    label: "Related contact",
    type: "contact",
    party: { name: "Asha Rao", number: "+919876543210" },
  },
  {
    key: "answered",
    label: "Answered",
    type: "timestamp",
    at: "2026-08-27T09:30:00.000Z",
  },
];
```

`key` is the stable machine identifier and must be unique within the task's `attributes` array.
`label` is the optional agent-facing name.

The canonical task transitions are:

| From | Decision or event | To |
| --- | --- | --- |
| No task | Provider assigns a task | `pending` |
| `pending` | Task is accepted | `confirmed` |
| `confirmed` | The customer's record is put in front of the agent before any call goes out (voice) | `preview` |
| `confirmed` | Work begins | `in-progress` |
| `preview` | Agent presses Call (`dial`) and the customer answers, or the deadline `provider-dials` and they answer | `in-progress` |
| `preview` | The call goes out and nobody answers | `completing` |
| `preview` | The preparation target passes with `atDeadline: "waits"` | Remains `preview`, waiting for the agent to press Call |
| `pending` | Provider withdraws the assignment, the agent declines, or the party abandons the ring | Removed by `task-ended` with `cancelled` outcome, `by` saying which |
| `pending` | The offer's `expiresInSeconds` runs out | Removed by `task-ended` with `expired` outcome naming `pending` |
| No task | Snapshot reports work already underway | `in-progress` |
| `in-progress` | Provider or agent pauses the task | `paused` |
| `paused` | Provider or agent resumes the task | `in-progress` |
| `in-progress` or `paused` | Contact interaction ends and follow-up work remains | `completing` |
| `completing` | Agent connects back to the party (`connect-back`) | `in-progress` |
| Any phase | Provider emits `task-ended` | Removed |

#### A task's life on the wire

A task has one name, the assignment it is the record of, and the provider issues it. The
assignment id is unique within the provider and never reused. Where the platform's handle never
comes back, the adapter passes it through. Where it does, the adapter mints the assignment id and
keeps the mapping, and the agent computer never learns which. A late event -- a dial outcome, an
audio event, an ending, a history report, a command -- finds the assignment it belongs to or is
refused. A task-scoped browser profile (`PROVIDER_NAME__ASSIGNMENT_ID__TAB_NAME`) lives one
assignment. A dial's outcome is placed by the agent application's own `dialId`; everything the
agent application does not mint -- `task-audio-started`, `task-audio-ended`, `task-ended`, a
`recordStep` naming a task -- is placed by the assignment. A minted id is part of the task the
adapter keeps, not a field held in memory beside it. It lives in the session's `store` with the
task, or is derived from a platform handle that itself never reuses, so a rebuilt adapter comes
back with the same assignment on the same task (`test.reload.snapshot`).

Assignment, acceptance, and progress are distinct. Acceptance follows `autoAcceptTasks` and the
task's `acceptance`, moving the task from `pending` to `confirmed`. The provider reports
subsequent transitions to `preview` or `in-progress`; Omni does not infer them from the acceptance
command.

#### Completion timing

`completionMode` determines how completion is triggered. With `agent-command`, the provider keeps
the task open until Omni sends the channel's `complete` command. With `provider-automatic`, the
provider may complete the task without receiving that command.

**The agent may finish early under either mode.** `complete` is issuable wherever there is a wrap
to cut short: under `agent-command` it is the end, and under `provider-automatic` it says the agent
is done before the allowance ran out, and the provider is free to end the task at once. Only a task
with no wrap at all -- `provider-automatic` with `wrapAllowance: 0` -- has nothing to complete, and
the command is refused there (`command.complete.wrapAllowance`). An ending the agent asked for says
so, `completed` with `by: "agent"`, whichever mode the task was under.

**A required outcome binds the agent's close.** `required: true` says the agent's `complete`
carries a code from the list (`command.complete.outcome.required`): a person who closes the task
chooses how it went. It says nothing about the provider's own close. Under `agent-command` the
task waits for the agent, so every close carries a code. Under `provider-automatic` the agent may
still close early, with a code, and when the wrap runs out the provider closes it with none, since
nobody chose one. The agent computer reads `required` and asks for a code before it sends
`complete`. Optional outcomes ride on either mode. A code is given in wrap, so a
`provider-automatic` task with `wrapAllowance: 0` publishes no `outcomes` at all
(`task.outcomes.wrapAllowance`).

**The allowance means one thing per mode.** Under `provider-automatic` it is what the provider
acts on: the task ends when it runs out. Under `agent-command` it is the expected wrap, stated so
the agent can see it: the agent computer counts it down and, past zero, shows how far over they are,
counting on from the task's `wrapOverSeconds`, and nothing acts on it -- the task waits for `complete` however long that takes, with its outcomes
collected whenever the agent gives them. A provider that would end the task at a time is
`provider-automatic`.

**What is left travels with the task.** The allowance is the length; `wrapEndsInSeconds` is how
much of it remains, stated on the `completing` task and restated on every publication that
carries it, as `previewEndsInSeconds` is on a preview. An agent computer that reloads mid-wrap finds the
number on the snapshot; a lead's screen finds it on the member; neither starts a clock of its own,
and both count down from receipt. Under `provider-automatic` the provider ends the task when it
reaches zero; under `agent-command` it is the expected wrap left, `0` once overrun, and nothing
acts on it. Once it is `0` under `agent-command`, the task also carries `wrapOverSeconds`: how far
past the expected wrap it is, restated on every publication the same way, so a reloaded screen
does not start the overrun from nought (`task.completing.wrapOverSeconds.required`, `.unexpected`). Off voice, where `completing` is the provider's word that interaction ended, the field
arrives with that word, so the clock starts nowhere else.

`wrapAllowance` is fixed, and when it starts depends on whether the channel carries real-time
audio:

| Channel | Wrap allowance starts at |
| --- | --- |
| Voice and any channel with real-time audio | The `task-audio-ended` event |
| Chat | The `task-updated` that moves the task to `completing`: the provider's word that the conversation is closed on its side, whether the provider closed it or the agent's `end-chat` did; what is left arrives on that publication as `wrapEndsInSeconds` and is counted down from receipt |
| Email | The `task-updated` that moves the task to `completing`: the provider's word that the platform has accepted the agent's reply; what is left arrives on that publication as `wrapEndsInSeconds` and is counted down from receipt |
| Other non-audio channels | The `task-updated` that moves the task to `completing` |

**Off voice, `completing` is the provider's word that interaction ended.** There is no audio event to
carry it, so the phase does; an agent application starts the wrap clock at that publication and nowhere else. It
is optional: a conversation with nothing to wrap moves from `in-progress` to `task-ended` and
`completing` is never published. Under `provider-automatic` with a non-zero `wrapAllowance` it is
required, because the clock has to start somewhere: a chat or email task the provider completes
from `in-progress` with an allowance to run gave the agent none of it, and the stream refuses the
ending (`stream.taskEnded.unwrapped`); an ending the agent's own `complete` brought forward says
`by: "agent"` and is not that. Under `agent-command` the agent's `complete` is the end, from
`in-progress` or from `completing` alike.

```ts
const emailCompletion = {
  completionMode: "agent-command",
  wrapAllowance: 120,
} satisfies Pick<Task<"email">, "completionMode" | "wrapAllowance">;
```

In this example, the agent has two minutes after sending the email to add notes, select a
outcome, and complete the task.

`0` means no wrap under `provider-automatic`: the provider completes the task at the end of the
interaction, and `complete` has nothing to cut short. Under `agent-command` it is an expected wrap
of nothing -- the agent computer shows the overrun from the start, from `wrapOverSeconds` -- and the task still waits for `complete`.

No value means "unlimited". A provider that imposes no deadline says so by **omitting**
`wrapAllowance`, which only `agent-command` permits, and Omni counts nothing down. **Omitted and
empty are different claims** applies -- omitted says there is no deadline to see, where `0` says
the deadline is now. Under `provider-automatic` the field is required.

```ts
const untimedWrap = {
  completionMode: "agent-command",
} satisfies Pick<Task<"voice">, "completionMode" | "wrapAllowance">;
```

Here the customer has hung up, `task-audio-ended` has been sent on time, the task is `completing`,
and the agent takes as long as the work needs. On an audio channel the provider never delays
`task-audio-ended` or the move to `completing` to avoid a deadline.

#### Closed by another system

Some queues leave the close to another system, such as the customer's CRM: when that system has
finished with the call, the provider closes the task for it, with any outcome it sent. The agent is
not asked. The task says so in wrap-up as `externalClosure` (`task.externalClosure.phase`):

```ts
const closedByTheCrm = {
  externalClosure: { system: "the CRM" },
} satisfies Pick<Task<"voice">, "externalClosure">;
```

While it stands:

- **The agent sees no Complete, and is told why.** The agent application shows "Waiting for the CRM
  to close this call", with `system` as agents know it. Without a name it shows "Waiting for another
  system to close this call". The name is never empty (`task.externalClosure.system`), and the field
  carries nothing else (`task.externalClosure.field`).
- **A `complete` is refused before it is sent** (`command.complete.externalClosure`). One that
  raced the field answers `failed` with `omni.closing-externally`.
- **The provider ends it.** When the other system closes the call, the task ends `completed` with
  `by: "provider"`. If that system does not answer in time, the provider either closes the task
  itself, also `by: "provider"`, or removes `externalClosure`, and the agent is offered Complete
  again. How long it waits, and which of the two it does, are the provider's own: the agent
  application counts nothing down and decides nothing.

### History

`Task.history` is the call record: the steps that brought the task to the agent, oldest
first, and what they add up to before this agent:

```ts
history: {
  steps: [
    { step: "arrived",     at: "2026-08-21T00:58:40Z", seconds: 2 },
    { step: "self-service", at: "2026-08-21T00:58:42Z", seconds: 18 },
    { step: "queued",      at: "2026-08-21T00:59:00Z", seconds: 41 },
    { step: "answered",    at: "2026-08-21T00:59:41Z", seconds: 312, by: "a-17" },
    { step: "held",        at: "2026-08-21T01:02:10Z", seconds: 35, by: "a-17" },
    { step: "transferred", at: "2026-08-21T01:04:53Z", by: "a-17" },
    { step: "answered",    at: "2026-08-21T01:05:02Z", by: "a-23" },
  ],
  interactionSeconds: 312,   // handled by others before this agent
  holdSeconds: 35,      // holds others put the caller on
  queueSeconds: 41,     // waiting before anyone answered
  transfers: 1,         // hands the call has changed
}
```

**This is not an archive.** It is live data about a task that is still open: it travels with the task
to whoever holds it next and ends when the task does. A record of *completed* contacts is not
folded in here.

It rides in the snapshot and is replaced whole like everything else there.

Steps are `arrived`, `self-service`, `queued`, `offered`, `answered`, `held`, `muted`, `transferred`, `added`,
`unanswered`, `connected-back`, `callback-requested`, and each is defined on `TaskHistoryStep`.

**An email's record holds the steps that fit it.** `answered` is when the agent's work on it
began. A step that belongs to a call or a chat -- `held`, `muted`, `added`, `unanswered`,
`connected-back`, `callback-requested` -- is never on an email (`task.history.email`).

**The record starts where the call started.** `arrived` is the instant the call reached the
provider, before any menu or queue, and its `seconds`, when the provider measured them, are how
long it took to move on to the next step. Nobody takes part in it, so it never has `by`. It is the
first step and appears once (`task.history.arrived.first`); a provider that did not see the call
arrive omits it rather than guessing an instant. Omni shows it as *Incoming call* unless the
customer words it in `labels.historySteps`. It belongs to an `inbound` call alone: a call that went
out never arrived, and its record starts at its first real step (`task.history.arrived.outbound`).

**Time the platform handles the customer before a queue is `self-service`.** The caller pressing
through a menu, talking to a voice bot, hearing an announcement, or waiting while the platform
looks them up; a chat customer with a bot before a person takes over: one step for all of them, on
every channel. It also takes in routing time before a queue, so a provider that measures the gap
before each queue without knowing what played in it reports it here. It is therefore not evidence
that the customer used a menu. Nobody from the provider takes
part, so it has no `by`. `at` is when it began and `seconds`, once it ended, how long it lasted; a
customer routed again after a transfer has a second entry, one per visit, as a second queue is a
second `queued`. A customer that words it *IVR* for its agents does so in `labels.historySteps`.

**A reconnect is a dial on the same call.** When the agent dials a dropped caller back into the same
interaction -- the `connect-back` command, shown as *Reconnect* -- the provider writes a
`connected-back` step: `by` is the agent, `dialId` the command's, and `contactId` the contact dialled
where the provider has one. The step is written when the dial is placed, so Omni shows it as *Called
back*: it says the agent called, not that the customer picked up. Its `outcome` is absent while the
party rings on `onCall` and stated once the dial ends. A reconnect that rings out reads as any dial
does: its outcome, and an `unanswered` step with the same `dialId` and the same `outcome`.

**A queue callback carries the call it comes back to.** When a waiting caller asks to be called back
once an agent is free, the provider writes a `callback-requested` step. It is the caller's own choice,
so it never names anyone (`task.history.by.unexpected`). The callback reaches an agent as a new task,
and that task's history carries the earlier call's steps, oldest first, the `callback-requested` step
among them, then the callback's own -- as a hand-over carries the steps before it. A call booked for later is a scheduled call: the
`schedule` command, on the calendar, and never a `callback-requested` step.

**One call has one history.** Every task the call reaches restates the earlier steps exactly as they
stood: the same step, instant, person, dial and destination, and a duration once stated never
changes. `assertHistoryAgreesAcrossTasks(earlier, later)` holds two tasks of one call to that, for an
adopter's own test that drives a hand-over, take-over or callback.

**The record is one entry per occurrence, oldest first.** Each hold is its own `held` entry — `at`
when it began, `seconds` once it ended and omitted while it runs — and a second hold is a second
entry after the first, never a revision of it. A leg that has ended states its duration, and the
task says whether a leg can still be running: a hold runs only while the task is `paused`, a mute
only while its audio is up and the agent application's own never begins on hold (`historyReport.muted.held`), so a `held` entry without `seconds` on a task that is not paused, or a
`muted` one on a call that is over, is a leg nobody closed and reads exactly like a leg running now
(`task.history.held.open`, `.muted.open`). Whoever performs the leg closes it — the
provider whose platform parks the caller, the agent application whose microphone it is — by restating the entry
with its duration. **An entry that cannot be closed is not written.** **A leg still open when the
audio ends is closed by the provider**, at that instant, in the same publication that says the
audio ended. The provider closes it with the duration from the leg's `at` to the audio's end. The
agent application's own closing report for that leg is answered `recorded` and changes nothing:
the entry stands as the provider closed it. There is no resumed step; a resume is the end of a
hold, at the entry's `at` plus its `seconds`. The same goes for every step: two mutes are two
`muted` entries, and a call that joined two queues -- a menu's, then this one -- has two `queued`
entries, one per join. Order is enforced: an entry earlier than the one before it is refused
(`task.history.order`).

**Shown as spans.** The record keeps one entry per occurrence: two holds are two holds, and two
queues say which queue the call waited in. The agent sees consecutive entries of one step as one
span: `historySpans(steps)` groups them. A provider never merges entries to get that look. **A
screen shows the instants and the provider's own figures, and works out no interval between
steps.** A wait such as *time to offer* is shown only where the provider states it.
`queueSeconds` is the whole wait until somebody answered.

**The second is the record's grain.** A duration is a positive whole number of seconds, and nought
is refused. A leg that happened is rounded to the nearest second, and a leg that rounds to nought
is stated as `1`.

**A record once read is not unread.** Every restatement of a task's record -- on `task-updated`,
on a resync snapshot -- carries every entry the agent application has already read, by step and instant, and
may add to them. It never has fewer, and never drops the record while the task is open. The
stream refuses a record that lost an entry (`stream.taskUpdated.history`,
`stream.snapshot.history`). A provider whose
platform cannot hold a leg the agent application reported keeps it in the session's `store` for the life of the
task, so a reload of the agent application restates the same record; the entry is keyed by `step` and `at`, so
a running hold restated with its final `seconds` is the same entry.

**The provider owns the timestamps in its record.** Agent application timestamps are advisory. The provider
may retain an agent application instant it accepts or assign its own observation/receipt instant; it need not
copy the agent application clock. Receipt time is an observation boundary, not a claim about when the physical
agent application action happened. Records are ordered by their published provider-selected instants, with no
rewriting of an already-published entry when a later agent application report arrives.

The incoming agent application `step` and `at`, scoped to the task and its current life, identify one reported
leg for correlation only. The provider retains a binding from that key to its chosen history
`at`. Every successful `recordStep` returns `{ status: "recorded", at }` with that same canonical
history instant, even for subsequent duration/end reports. The agent application keeps sending the original
report key, never the returned history timestamp. A changed agent application timestamp is not a correction
to the same report: it names a different leg. Bindings survive reconnect/reload for the retained
task lifetime. The agent application renders provider-published history unchanged. It never compares the
provider instant back to its own clock, substitutes its own timestamp, or adjusts later messages
to match an earlier agent application estimate. The acknowledgment identifies the provider record for
correlation/conformance only; it is not an application-side timestamp reconciliation instruction. Conflicting reuse is refused visibly, not paired by arrival time or nearest instant.
If two distinct entries would collide under the history's `(step, at)` key, do not invent a time
or combine them: report the representation conflict. No ambiguous event is silently accepted.

**Interaction time is anchored, not restarted.** It runs from the
`answered` step's `at` until the task's audio ends, and a hold neither pauses nor resets it: the hold's own
duration is the `held` entry's `seconds`. An agent computer does not restart its counter on
resume. There is no fallback to the moment a screen first saw the task in progress. So a voice
call under way -- `in-progress` or `paused` -- carries its
`answered` step (`task.history.answered.required`), and the provider that publishes it declares
`timeCheck`, as any provider publishing a running instant does. See **Every screen counts from the
provider's clock** in `guide.md`.

`muted` records a period the agent could not be heard. The mute is the agent application's and
never the provider's — see **The station is the agent application's**. Each `muted` entry carries `mutedBy`, as the agent application
reported it: `host` for the agent's own Mute, `station` for a headset or system mute the agent application
observed. No other step has it (`task.history.mutedBy`, `.mutedBy.unexpected`).

**A step that dialled says which dial and where.** `added` and `unanswered` each end a dial,
and `transferred` a hand-over on the platform's own routing, so the entry carries the `contactId`
it went to and, where an agent application placed the dial, the `dialId` the agent application minted; no other step dialled, and either field on one is refused
(`task.history.dialId.unexpected`). This is how a dial made before a take-over is placeable
by whoever holds the task now: a `dial-outcome` naming a `dialId` the agent application never minted is looked
up in the record, not discarded.

**A step that ends a dial says how it ended.** `added`, `unanswered` and `connected-back` each carry
`outcome`, the same word the dial's `dial-outcome` said (`task.history.outcome`,
`stream.history.outcome`). The event is gone after a reload, and the record is what an agent
application reads then. `added` is always `answered` (`task.history.outcome.added`), and `unanswered`
never is (`task.history.outcome.unanswered`). A dial ends once, so every step naming its `dialId`
states the same outcome (`task.history.outcome.agrees`). The outcome is required
(`task.history.outcome.required`), with one exception: it is absent while a reconnect still rings,
which `onCall` shows as the party at `stage: "ringing"` with that `dialId`
(`task.history.outcome.ringing`). The provider then restates the step with its outcome, as it
restates a hold with its `seconds`. `transferred` is the platform's routing, not a dial, and has no
outcome (`task.history.outcome.unexpected`).

Four rules a provider has to keep:

- **Report `seconds`; never expect Omni to derive it.** Omni does not subtract one timestamp from
  the next. Once stated, `seconds` is what every screen shows for that leg: a count a screen kept
  while the leg ran is replaced by it, never kept beside it.
- **Omit `seconds` while it is unknown. Never send `0`.** A zero is rejected.
- **`by` is a bare `UserId`, and not necessarily an agent.** A lead or a manager takes part
  during an interaction too — a call taken over, someone added to a call — so the field names whoever it was,
  from the same directory `PendingPrompt.by` names a lead from. It comes from this provider's own directory, the same
  namespace as `AuthenticationState.identity.id` and the team member list, so entries pair
  within a provider and never across one.
- **A task carries no names.** Omni resolves what to display with `getUserDetails()`. Nothing
  pairs entries on a display name.

**An absent `by` means different things on different steps, and both are legitimate.** On
`arrived`, `self-service` and `queued` nobody takes part, so there is nothing to name. On every other step somebody did — see
`HISTORY_STEPS_WITH_A_PERSON` and `historyStepExpectsAPerson()` — so an absent `by` there says
*this was handled and the provider cannot say by whom*. The one step that is never unattributed is
`muted`: the agent application has exactly one agent and the provider knows who, so `by` is required there
(`task.history.muted.by`).

A leg answered on a shared phone, a manager's handset, or a device the provider cannot resolve to
a person is such a case. **Report the step without `by` rather than dropping it.**

An agent application must render the two differently. Showing an unattributed `answered` the same way as
`queued`, `self-service` or `arrived` tells the agent nobody was involved, which is not what was said. Omni renders it as
*"not recorded"* in the place the name would go.

Omit `history` entirely when the provider cannot observe the steps. Empty `steps` is a
different claim — it says the task has had none.

**What the record adds up to is stated, not summed.** A call that has changed hands arrives
carrying what others already used of it. The totals are the provider's own, never an agent
computer's sum. Each is present when the provider knows it and absent when it does not, never a
plausible nought. A fresh call from the queue has `steps` with no prior `answered` and no totals
to state, and an agent computer shows nothing rather than zeros. The record is restated with the
task on every `task-updated` and snapshot, so an entry that arrives late corrects the sums.

#### The agent application records what it performs

`muted` is the one leg the agent application performs rather than the provider. The agent
application reports it through `recordStep`, and the provider writes it into its record as it
writes every other leg:

```ts
declare const connection: Connection<"voice">;
declare const assignmentId: AssignmentId;
declare const at: IsoTimestamp;

void connection.recordStep?.({ assignmentId, step: "muted", at, mutedBy: "host" });                          // the moment the agent mutes
void connection.recordStep?.({ assignmentId, step: "muted", at, mutedBy: "host", seconds: 15 });             // still running, if the agent application chooses to say
void connection.recordStep?.({ assignmentId, step: "muted", at, mutedBy: "host", seconds: 42, ended: true }); // the moment they unmute
```

Every report about one leg repeats its original `step` and agent application `at` as a correlation key;
the published history uses the provider-selected `at` returned by `recordStep`. The agent application reports
the action it performed and its measured duration, not an authoritative provider timestamp. It may say how long so far — `seconds` is
elapsed while the leg runs and final once it has ended — and **the end is stated, never
inferred**: `ended: true` marks the last report, and it carries the final duration. **What a
provider never asked for never crosses.** The running report is sent only to a provider whose
manifest declares `runningStepReports`; every other provider receives exactly two reports per
leg, when it began and when it ended, and `validateHistoryReport(report, path, manifest)` refuses
a running one it was never asked for (`historyReport.running.unexpected`). What a provider that
did ask for them forwards upstream, and how often, is its own business. The step appears in
`history` when the *provider* publishes it: Omni never writes the record itself.
`recordStep` is required of every softphone session's connection, since every call on a softphone
can be muted by the agent application, and answers `recorded` with the canonical history `at`. A `muted` report says whose the silence was,
`mutedBy: "host"` or `"station"`, and no other report has the word (`historyReport.mutedBy`,
`.mutedBy.unexpected`). On a hardphone the microphone is the phone's:
the agent application mutes nothing and records nothing.

**The record is a record.** The microphone is the agent application's, and nothing in the
history moves it: a `muted` entry the provider publishes, or closes with a final `seconds`, is the
provider's account of a leg the agent application reported, and the mute itself ends only when the
agent, or the station, ends it. The agent application keeps its own mute state, reports each leg
as it begins and ends, and takes the provider's published entry as the closed account of that leg:
it does not reopen the leg, replace the provider's timestamp, or overwrite the provider's final
duration with a later report. A later agent mute is a new leg, never a reopening of the ended one.

**The provider assigns the instant.** `HistoryReportResult.at` is the provider's own instant for the
leg, on its own clock, written when the provider takes the leg into its record, never an echo of
the `at` the host reported: the host keeps the answer as the leg's identity from then on and names
it on the closing report, and a provider that echoes the host's instant has assigned nothing
(`test.recordStep.identity`). Correlate the provider-published `muted` entry using that
provider-selected `at` acknowledged for the current report key; a final `seconds` closes that leg
under the history contract.
This is identity matching, not reconciliation between clocks. An old closed entry, an unrelated
task, or a stale connection cannot end a newer local mute. If publication precedes the acknowledgment,
retain the current provider view and apply the matching closure once correlation is available;
never guess a match from arrival order or nearest timestamp. Failure to release an agent application-controlled
mute is reported visibly; local device reports still describe the actual device state.

At a provider-confirmed task/audio end, the agent application also stops the associated local mute and reports
its observed ending where the report is still accepted. An agent application closing report repeats its original
key and may include its measured duration, but cannot reverse an already confirmed provider end.
The provider acknowledges a known closed leg without rewriting its final record; after the task
has been completed, it may refuse the report as assignment-not-found. The agent application reads that response rather
than retrying or recreating the task. An observed agent application end before a provider closure is still
reported normally; the provider decides the final timestamp and publishes the record.

### Browser capability

`browsers` is available to voice, chat, and email tasks. When declared, Omni renders the task's
`TaskBrowser` entries as named browsers in the task workspace. A task that supplies one or more
browser definitions must declare:

```ts
capabilities: { browsers: true }
```

Tasks without browser definitions omit the capability and provide an empty `browsers` array.

**A browser is one tab, and each workspace keeps its own.** `Browser` is what a tab is — an id, a
name, a URL. The task workspace shows the task's `TaskBrowser` entries, one tab each, fixed at the
task's definition: their count and their details, `urlVisibility` included, arrive with the task,
and nothing adds a tab to a task later. The personal workspace is the agent's: as many
`PersonalBrowser` tabs as they open, never on the wire, and no provider says anything about what
they may see there.

#### `TaskBrowser` and isolation

Each `TaskBrowser` defines one named browser in the task workspace.

| Field | Contract |
| --- | --- |
| `id` | Stable internal selection and update identity within the task. |
| `name` | Agent-facing tab label, unique within the task, and an input to schemes containing `TAB_NAME`. |
| `purpose` | Human-readable explanation of the browser's role. |
| `url` | Initial URL. Must use `http:` or `https:`; see below. Later navigation comes from Chromium. |
| `sharedProfile` | Required. `false` creates a task-specific browser profile. |
| `isolationScheme` | **Required when `sharedProfile` is `true`**, and rejected when it is `false`. There is no default: see below. |
| `urlVisibility` | What the agent sees of this tab's URL in Omni's chrome: `hidden`, `domain`, or `full`. Omitted, the URL shows as any browser's does; a provider says `hidden` where the URL carries what the agent may not read — a caller's number, a CRM token. Per browser, on the provider's word; an agent application that declares `guarantees.browserUrlVisibility` honours it tab by tab, and a provider checks that guarantee before it sends such a URL at all. |

##### Choosing an isolation scheme

Every scheme is supported and the provider picks the one its deployment needs. There is no
default, and a `sharedProfile: true` browser that declares none is invalid — the type will not compile
it and `validateSnapshot` reports `task.browser.isolationScheme.required`.

`TAB_NAME` keys on the tab label alone, so two providers that each publish a browser named "CRM"
share one signed-in profile.

`browserProfileKey` fails closed: given a reusing browser with no scheme it returns `undefined`
and the browser is isolated.

##### Permitted URL schemes

`TaskBrowser.url` is provider-supplied and is loaded inside Omni's managed browser, so it is
restricted to the schemes in `ALLOWED_BROWSER_URL_SCHEMES` — currently `http:` and `https:`.
`file:`, `chrome:`, `javascript:`, and every other scheme are rejected. Omni substitutes a blank
page rather than following a disallowed URL, and `isAllowedBrowserUrl()` is the shared predicate.

##### Reuse and isolation

With `sharedProfile: true`, definitions producing the same isolation key share one **storage profile**:
cookies, local storage, session storage, permissions, and cached credentials. Different keys are
isolated from one another.

Sharing a profile is not sharing a window. Two browsers in the same task keep their own tab, their
own visible label, and their own navigation state and history even when their keys match — a
scheme that omits `TAB_NAME`, such as `PROVIDER_NAME__TASK_TYPE_NAME`, deliberately places every
named browser of that task type in one signed-in profile without merging them into one page.

`browserProfileKey()` derives the key. Every part is escaped before the `.` separator is applied,
`.` included, so no value can forge another key. Hosts that must flatten the key further — for a
native window label or a partition name with a restricted charset — must keep the mapping
injective, for example by appending a fingerprint of the exact key.

```ts
browsers: [
  {
    id: "crm",
    name: "CRM",
    purpose: "Contact record",
    url: "https://crm.example.com/contact/42",
    sharedProfile: true,
    isolationScheme: BROWSER_ISOLATION_SCHEMES.PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME,
  }
]
```

The supported `BrowserIsolationScheme` values, declared under **Shapes** in `guide.md`, key as follows:

| Enum member | Example session key |
| --- | --- |
| `PROVIDER_NAME__ASSIGNMENT_ID__TAB_NAME` | `mailflow.EMAIL-829102%2Ea1.CRM` -- the task's assignment id, so one assignment, never the next customer's cookies |
| `TAB_NAME` | `CRM` |
| `PROVIDER_NAME__TASK_TYPE_NAME__TAB_NAME` | `mailflow.Support.CRM` |
| `PROVIDER_NAME__TAB_NAME` | `mailflow.CRM` |
| `PROVIDER_NAME__TASK_TYPE_NAME` | `mailflow.Support` |
| `TASK_TYPE_NAME__TAB_NAME` | `Support.CRM` |

`TASK_TYPE_NAME` refers to the mandatory `Task.taskType`. The isolation scheme never changes
the browser tab label. Serialized values are stable protocol values and must not be renamed or
reused.

**`PROVIDER_NAME` is `manifest.id`, never `manifest.displayName`.** Only the id is unique across
an installation and stable across launches.

### Task capabilities

Task capabilities belong to each `Task`. If `hold` is omitted on one task, Omni
must not show or issue hold for that task even if another task from the same provider supports it.

**A capability is a property of the task, and of nothing the task names.** An agent application
reads capabilities from the task alone -- not the queue the task came from, not the session, not
the provider's configuration. The provider puts on the task what the platform permits for it, and
says in `capabilitySource` who chose those terms. `queue` says somebody configured them. `nobody`
says nothing handed the work over: an agent's own outbound call has no queue behind it, and the
provider states what it permits for such a call. The source lets an agent application tell a fact
from a fault (see below).

**Completing the task is not a capability, and no capability set withholds it.** `complete` is
governed by `completionMode` alone: under `agent-command` it is always available, whatever the set
says, and the `outcomes` capability decides only whether a code travels with it. Likewise
Answer on a pending task and Call on a preview are the phase's controls, not the set's. The
capability set governs what the agent may do *with* the task; completing it is never on the
list.

**A permission that changes while the task is open is republished on the task at the moment it
changes.** A lead joining a call may add a control, and the lead leaving removes it. A transfer to
another queue brings that queue's terms, restated on the task at the hand-over, not inferred from
the queue it left. The provider republishes the task with its capabilities as they now stand, and
an agent application treats the last statement as current rather than re-deriving anything. A
provider whose platform can change a permission mid-task and does not republish is in breach.
A capability set can shrink as well as grow. A command that arrives after its capability was
withdrawn is refused with a reason, never acted on. `assertTaskCapabilityWithdrawal` is the test
for that direction: the task as offered and as republished, and one command that was issuable
under the first and is refused under the last for want of the capability withdrawn -- and nothing
else.

**An empty capability set is a statement, not a shrug.** `capabilities: {}` under `queue` or
`nobody` says the platform permits nothing capability-gated on this task, and an agent application draws
nothing beyond what the phase and `completionMode` require. A provider that has not yet learned
what the platform permits -- a queue's configuration that has not reached it -- must not publish
the task as if it did, neither as `{}` nor as every control it has. It publishes the task under
`capabilitySource: "not-yet-read"`, with the capabilities it will honour until it knows. What a
provider honours under not-yet-read terms is its own call, and the protocol chooses no default set
for it. The fault is also reported as a `diagnostic` naming the task, one per occurrence. When
the terms arrive, the task is republished under `queue` with the set as it now stands. The move
goes one way. A re-read that fails mid-task leaves the last statement standing, and the failure
is a `diagnostic`.

The stream holds a task to these rules, on an update and on a resync snapshot:

- A task published under `queue` or `nobody` never returns to `not-yet-read`
  (`stream.taskUpdated.capabilitySource`, `stream.snapshot.capabilitySource`).
- A record once read never loses an entry (`stream.taskUpdated.history`, `stream.snapshot.history`).
- A snapshot carrying a task still at work does not forget the audio the stream held up, since
  audio ends on `task-audio-ended` (`stream.snapshot.audio`).
- A voice task ends after its audio ends, never around it, whatever the outcome
  (`stream.taskEnded.audioOpen`).
- A task does not go backwards (`stream.taskUpdated.phase`, `stream.snapshot.phase`). The stream
  sees publications, not transitions, so `pending` to `in-progress` stands with `confirmed` between
  them. What is refused is a phase unreachable from the last one read by the transition table --
  back to `pending`, back to `confirmed` or `preview` once work began, out of `completing` except
  by the party being dialled again, a connect-back or a platform's callback. The update itself
  shows that: the party ringing, or joined by a dial whose answered outcome the stream saw in this
  life.
- Audio arrives only on a task at work: `task-audio-started` on a `completing` task is refused as
  it is on a pending one (`stream.taskAudioStarted.beforeWork`). A connect-back returns the task to
  `in-progress` before any audio.
- A task completes after its audio ends: an update moving a task to `completing` while the stream
  holds its audio as started is refused (`stream.taskUpdated.audioOpen`), whoever caused the
  ending. A task stating `completing` with `audio: "started"` contradicts itself on any snapshot or
  update (`task.audio.completing`).

Under `queue` and `nobody` the agent sees controls and nothing about where they came from. Under
`not-yet-read` the agent is told, beside the controls, that these are what the provider will honour
until the queue's terms arrive, and that the controls may change when they do. The notice stays
for as long as the set is provisional, beside the controls it qualifies.

`testAdapter` treats a task published under `not-yet-read` as a violation
(`capabilitySource.notYetRead`), as it treats a diagnostic. So an agent application tests its
`not-yet-read` rendering against a fixture, never against an adapter: a task published under
`not-yet-read` shows the notice, the same task under `queue` shows none.

```ts
const taskCapabilities = {
  channel: "voice",
  capabilities: {
    hold: true,
    outcomes: true,
  },
  browsers: [],
} satisfies Pick<Task<"voice">, "channel" | "capabilities" | "browsers">;
```

A capability says the control may be offered; the task's phase says whether there is anything to use
it on. Every control below that acts on the call or the conversation -- everything but `decline`,
`connectBack`, `schedule` and `outcomes` -- is offered only while the task is `in-progress` or `paused`.
See **Which commands need a capability**.

### Publishing codes and destinations

Two capabilities accept an object when the provider wants Omni to render real choices. For
`outcomes`, `true` remains valid and means "offer the control with nothing published"; the one
directory control, `addToCall`, carries its directory or is refused, since once nothing is typed
the directory is the control.

#### `outcomes`

An outcome describes what happened; completion finishes the task. Outcome codes are selected
from the task's own published list. They are distinct from `DialOutcome`, which reports the
result of a dial attempt.

```ts
capabilities: {
  outcomes: {
    required: true,
    notes: "optional",
    codes: [
      { id: "resolved", label: "Resolved" },
      { id: "callback", label: "Callback needed", group: "Follow-up" },
    ],
  },
}
```

| Field | Contract |
| --- | --- |
| `required` | When `true`, Omni must collect a code before issuing `complete`. A required policy must publish at least one code. |
| `notes` | `required`, `optional`, or `none`; controls the free-text field beside the code. |
| `codes` | Codes Omni offers. `id` values are non-empty and unique; Omni sends the chosen `id` as `TaskCommand.complete.outcome`. |

With `outcomes: true` Omni shows a Complete control and sends `complete` with no code, because
the provider published none.

#### Scheduling a follow-up

`schedule` asks the provider to put a follow-up on the platform's calendar. The control is on
every channel.

```ts
// From the call or the conversation, or from its wrap: the time, and a note where the agent wrote one.
{ type: "schedule", at: "2026-08-28T10:00:00Z", note: "Call back about the refund" }
```

`schedule` is gated by the `schedule` capability and issuable in `in-progress`, `paused` or
`completing` (`command.phase.interaction`): a follow-up is promised on the call and written up in
wrap alike, and the task names the party it is for. It lands on the calendar, so a task may offer
it only under a manifest that declares the `calendar` idle capability
(`task.capability.calendar.required`), as a control that dials needs `dialOutcomes`; a locked
`schedule` is still a declared one. The command carries a time and a note and nothing else
(`command.schedule.at`, `command.schedule.note`, `command.field`): what the platform makes of a
follow-up -- a campaign record, a reminder, a scheduled dial -- is its own, and the agent sees it
on the calendar. With no task open, the agent books a call from the calendar instead: see
**Booking a call with no task open** in `guide/voice.md`.

**`applied` says the follow-up is on the calendar**, and the `calendar-updated` that shows it
follows within the manifest's `settleMs`, as a `task-ended` follows an applied `complete`. Past
the bound the agent application calls `snapshot()`: a calendar carrying an activity at that instant
clears the wait; one without it shows the follow-up as unsettled -- "Follow-up booked... not on the
calendar yet" -- naming the command. The test schedules one follow-up where the task offers it,
at a time it takes from the provider's own publication, and holds the provider to the same bound
(`test.schedule.unsettled`).

### Custom capabilities

Every task may publish additional provider-specific controls in `capabilities.custom`:

```ts
capabilities: {
  hold: true,
  custom: [
    { id: "send-survey", ui: { control: "button", label: "Send survey", placement: "secondary", render: "inline" } },
    { id: "mark-vip", ui: { control: "toggle", label: "Mark as VIP", placement: "overflow", render: "inline" } },
  ],
}
```

Custom capability IDs must be non-empty and unique within the task. `ui.control` is `button`, `toggle`,
or `menu-item`; `ui.placement` is `primary`, `secondary`, or `overflow`. `ui.render` says where the
control's work appears: `inline`, in the workspace beside the task, or `page`, as a page of its own
— a tab in the same work area as the task's browsers, beside them, and alone on a task that has
none; stated on every control, never defaulted (`task.custom.ui.render`). `prompt.fields` are what the agent supplies before the action runs — a
destination number, a reference — as `CredentialField`s Omni renders as a form; the values travel
on the custom command under the fields' names, as strings, and Omni sends the command only once
every `required` field has a value. The provider validates what arrives as it validates any
command; a form is a declaration, not a contract for what the agent typed. Omni renders the
control and invokes it with the shared custom task command:

```ts
{
  type: "custom",
  name: "send-survey",
}
```

`name` is the `id` of the custom capability the agent used. There is no `assignmentId` here: like every
other command it travels on the `TaskCommandRequest` around it. A `toggle` carries the state it
wants — `{ type: "custom", name: "mark-vip", on: true }` — never a flip, for the reason under
**Task commands**.

Custom capabilities must not redefine the meaning of a standard channel capability.

## Task commands

Command names follow the channel's operational vocabulary, and each channel's command is a union
discriminated by `type` — the same discriminant `executeTeam` and `custom` already use. The
unions are declared under **Shapes** in `guide.md`.

`assignmentId` is not repeated on the command. It travels on the `TaskCommandRequest` around it.

**A toggle carries the state it wants, not a flip.** A custom `toggle` control carries its own boolean. `hold` and `resume` need no flag, being a pair rather than a toggle.

**`complete` sends an outcome only where one was published.** `outcome` is a
`OutcomeCode.id` from the task's own `outcomes` capability, and `notes` obeys that
capability's `notes` setting. A task publishing no codes still receives `complete`, with neither.

### Where a command executes

Every command reaches the provider through `execute`, with no branch at the call site, and every
command asks the provider to **perform** something: `hold`, `addToCall`, `schedule`, `end-call`,
Provider-targeted `recording` commands and the rest act on the platform's own call leg, its bridge, or its record of the
task. Nothing has happened until the provider applies them, and `failed` means nothing happened.

**The provider performs every action; the agent application only offers it.** A control drawn on the agent application is
an affordance, never the enforcement: the agent application asks, and the provider does or declines. A provider
answers `failed` for a command whose capability it did not publish. An agent application does not
refuse a command on its own reading of a queue's flag. What a command means on the platform is the
provider's to work out: `end-call` disconnects the caller channel, and which legs on which bridge
that touches is the provider's, never the agent application's.
The one thing the agent application performs physically is the microphone, and that is not a command at all.

### Which commands need a capability

**Presence is the permission** gates the controls a provider chooses to offer. Each command below
is authorized by what the provider declared, or by the phase it is issued in:

| Command | What makes it available |
| --- | --- |
| `accept` | Nothing. A task that was offered can be accepted, or offering it meant nothing. |
| `hold`, `resume` | The `hold` capability. `resume` waits until a new call has ended (`command.resume.consulting`). |
| `end-call` | The `endCall` capability: ends my part, the caller continues. Never from hold: a `paused` task is resumed first (`command.endCall.held`), or the caller is left in the hold. While the agent application's own dial still rings the party, it calls that dial off in any phase. |
| `terminate-call` | The `terminateCall` capability: ends the whole call, every channel on it. |
| `remove-from-call` | The `removeFromCall` capability, and somebody else on the call: a remove that would leave the agent alone is `end-call`, and a provider answers it `failed`. Ending a new call needs `newCall` alone. |
| `decline` | The `decline` capability on any channel, **and** Omni local policy permitting it. One word for refusing an offer, whatever the channel. |
| `dial` | The `preview` phase. A record put in front of an agent is there to be called, so the phase is the gate and there is no capability. It is a dial, with a `dialId` and a `dial-outcome`. |
| `complete` | A wrap to cut short: any task but a `provider-automatic` one with `wrapAllowance: 0`, under either completion mode (`command.complete.wrapAllowance`), and none that another system is closing (`command.complete.externalClosure`). The `outcomes` capability decides whether a code travels with the command, never whether the command exists — a task Omni cannot complete never ends. What travels is what the capability published: a code from its list where it has one (`command.complete.outcome.unknown`), a code at all where it requires one (`.outcome.required`), notes as it said (`.notes.required`, `.notes.unexpected`), and neither where the task declares no outcomes (`.outcome.unexpected`). |
| `connect-back` | The `connectBack` capability **and** the `completing` phase. It exists to reach the party again after the call, so it has no meaning while the call is up. |
| `schedule` | The `schedule` capability, on any channel, in `in-progress`, `paused` or `completing`: a follow-up is promised on the call and written up in wrap alike. The manifest declares `calendar` for it to land on. |
| `lead-assist` with `action: "request"` or `"cancel"` | The `leadAssist` capability. `cancel` needs a request standing -- `Task.leadAssist` with `stage: "requested"`. |
| `add-to-call` | The `addToCall` capability, and a `contactId` from the provider's contacts, or a typed `number` where the capability says `any-number` (`command.addToCall.number.contactsOnly`), never both (`command.addToCall.number.both`). |
| `new-call` | The `newCall` capability, from a `paused` call (`command.newCall.held`), one at a time (`command.newCall.single`), and a `contactId` from the provider's contacts, or a typed `number` where the capability says `any-number` (`command.newCall.number.contactsOnly`), never both (`command.newCall.number.both`). |
| `custom` | A control the task published under `capabilities.custom`, by its `id` (`command.capability.custom`), carrying a non-empty string for each `required` prompt field and strings for any optional fields supplied (`command.custom.prompt`). A toggle carries its target `on` boolean (`command.custom.on`). |
| `send` | Nothing, in `in-progress` (`command.phase.conversation`): a chat or an email is there to be answered. A note needs `internalNotes`, a file `attachments` with `send`, and a `savedReplyId` a reply the task published. On an email, a reply to all needs `replyAll` and a forward `forward`. See **Sending** in `guide/chat.md` and **Replying and forwarding** in `guide/email.md`. |
| `mark-read` | Nothing, in any phase, on a chat or an email. |
| `typing`, `end-chat` | The `typing` or `endChat` capability, in `in-progress`, on a chat. |
| `transfer`, `invite` | The capability of that name, in `in-progress`, and a `contactId` it lists. An email has `transfer` only. |
| Everything else | Its own named capability. |

**A control on the contact belongs to the interaction phases**, `in-progress` and `paused`:
`hold` and `resume`, `end-call` and `terminate-call`, `add-to-call`, `remove-from-call` and `new-call`, and
every `lead-assist` action; `schedule` alone reaches into `completing`, and `end-call` alone stops
short of `paused` (`command.endCall.held`), since ending my part from hold leaves the caller in it. These controls act within this agent's current interaction.
In `completing`, that interaction has ended and its wrap work remains. The caller may still be in
an IVR, queue or another agent's interaction, and other channels may remain connected. Completion
of this interaction does not establish that the caller or bridge ended. The capability stays
declared while the task remains open; the phase prevents this task from controlling an interaction
it no longer owns. Omni shows these controls only in the two interaction phases, and
`validateTaskCommand` refuses them outside those phases (`command.phase.interaction`). The one
exception is the agent's own dial: while the `party` entry is `ringing` under the agent application's
`dialId`, `end-call` calls it off whatever the phase -- a dialpad call still `pending`, a preview Call
still `preview`. That is the Cancel on any phone.
The commands with a phase of their own -- `accept` and `decline` in `pending`,
`dial` in `preview`, `connect-back` in `completing`, `complete` in any -- are not among them.

`validateTaskCommand(command, task, path, { levels })` holds a command to this table at runtime, both ways: the
capability it needs, the phase it belongs to, and the state that has to stand. The task it wants
is the one the provider published, not an agent application's own mapping of it. Without it, the
validator checks shape alone. A task handed in that is not one the wire published is named
(`command.task`) rather than checked against.

Declining a pending offer ends it without accepting or completing it. The provider confirms the
end with `task-ended` and a `cancelled` outcome, `by: "agent"`.

### `execute(request)`

Applies a `TaskCommandRequest` to one provider-local task.

- Omni serializes commands per task and sends the next only after the previous settled or was
  given up as unknown; it stops sending when `task-ended` arrives.
- `applied` confirms the side effect completed. `failed` confirms it did **not**, with a typed
  `ProtocolFailure`; a provider that will not and one that cannot report the same shape, and `code`
  says which.
- A command sent while `transport-status` is not `active` answers `failed` with `omni.unavailable`.
  Neither Omni nor the adapter queues it.
- **A command that asks for a state answers `applied` when that state holds, whoever brought it
  about; a command that acts answers `failed` when it cannot act.** Declining a lead request
  already gone is `applied`; joining one already gone is `failed`, since nobody joined. A lead
  deciding a member's break that another lead has already decided is `applied` when the decisions
  agree and `failed`, saying so in `message`, when they differ. `commitBreak()` on a break already
  in effect is `committed` for the same reason.
- **A result is untrusted for the same reason a snapshot is.** It comes from an adapter that may be
  compiled against another version, and Omni shows the agent what it says. Omni validates it at
  the boundary with `validateResult(result, "execute")` — a status the method does not answer, a
  `failed` without its failure, a success carrying one, or an `omni.` code this contract lacks is
  refused, and the command is treated as unsettled.
- **A settled result is a fact; an unsettled promise is not.** Transport uncertainty may reject the
  promise with no result at all, and that means *unknown*, not *failed*, and a snapshot follows —
  see **An unsettled result is unknown**. `failed` must never be returned for something the
  provider is unsure of, because Omni will show the agent it did not happen.

### `ProtocolFailure`

| Field | Contract |
| --- | --- |
| `code` | Required stable machine-readable value. See the reserved codes below. |
| `message` | Required, and safe for logs or agent display. |
| `retryable` | Whether repeating the action can succeed at all. |
| `retryAfterMs` | Optional minimum suggested delay before a retry. A suggestion, not a guarantee. |

The `omni.` prefix is **reserved**. Adapters must not invent codes under it; every other value is
provider-private and Omni treats it as opaque. Using a reserved code where it applies lets Omni
react rather than only display the message:

| Code | Meaning |
| --- | --- |
| `omni.not-authenticated` | The provider session is no longer usable. The adapter has published `expired` at or before this answer — the state is what Omni surfaces reauthentication from; the code says why this action failed, and is never the only signal. |
| `omni.capability-not-enabled` | The action targets a capability this task, manifest, or session did not declare — including a lead command from a session whose `capabilities` no longer carry it. |
| `omni.assignment-not-found` | The assignment named is not one the provider holds, typically after the task already ended. |
| `omni.phone-not-permitted` | The agent application declared a `phone` the platform does not permit for this agent -- a softphone for an agent configured for a hardphone, or the reverse. The session is refused at authentication, and the provider never reconfigures the agent to make the declaration true. See **How the agent hears the call** in `guide/phone.md`. |
| `omni.destination-not-permitted` | The dialled number, or the `contactId` named, is not one the provider offers this agent. |
| `omni.rate-limited` | The action was throttled. Pair with `retryAfterMs`. |
| `omni.unavailable` | The provider is temporarily unable to serve the action, including any command sent while `transport-status` is not `active`. |
| `omni.break-already-committed` | Cancellation lost the commit/cancel race; Omni must finish commit recovery. |
| `omni.recording-unsettled` | A recording command the provider could not settle either way: a settled `failed`, never a promise left unresolved. See **Independent task recording** in `guide/voice.md`. |
| `omni.on-hold` | Refused because the caller is on hold: the agent application's own Mute begun on a `paused` task, or `end-call` there. The agent application says resume first. The test expects this code on both (`test.recordStep.held`, `test.command.held`). |
| `omni.banned` | The agent is banned on this provider: a dial, a break request, a prompt accepted, or an offer that raced the ban. Also a lead lifting a ban the platform placed, which the platform lifts. See **Bans** in `guide/breaks.md`. |
| `omni.tools-not-ready` | The agent's tools are not ready for this provider's work: a dial, or an offer that raced it. See **Tools not ready** in `guide/breaks.md`. |
| `omni.closing-externally` | The agent pressed Complete on a task another system is closing. See **Closed by another system**. |
| `omni.activity-not-found` | The calendar activity named is not one the provider holds: already called, cancelled or gone. See **Changing a scheduled call** in `guide/voice.md`. |
| `omni.prompt-gone` | The agent answered a prompt that no longer stands: answered already, withdrawn, or overtaken by a break of their own. See **A lead prompts a break** in `guide/breaks.md`. |

They are published as `OMNI_FAILURE_CODES`.
