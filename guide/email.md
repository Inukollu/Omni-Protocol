# `@xema/omni-protocol`: Email

What is true of an email and of nothing else: its controls, and the thread with the party. Part of the contract in `guide.md`, which holds the terms, the shapes and the rules every file here relies on; a reference in bold names the file it points into where that is not this one.

## Email capabilities

| Capability | Omni UI | Contract |
| --- | --- | --- |
| `decline` | Pending-task button: Decline | The provider can decline a pending email offer. Omni shows it only when local policy also permits declining. |
| `schedule` | Secondary menu item: Schedule | Omni may put a follow-up for this party on the calendar, from the message or from its wrap. See **Scheduling a follow-up** in `guide/agent.md`. |
| `replyAll` | Composer button: Reply all | Omni may reply to everyone on a message, not only its sender. A plain reply needs no capability. |
| `forward` | Composer button: Forward | Omni may forward a message of the thread, to the listed `addresses` or, without a list, to any address. |
| `internalNotes` | Composer toggle: Note | Omni may write internal notes: messages agents see and the party never does. |
| `attachments` | Composer button: Attach | Files arrive on the party's messages; with `send`, the agent may send them too. See **Files** in `guide/chat.md`. |
| `transfer` | Secondary menu item: Transfer | Omni may hand the email to a listed contact; this agent's task ends `transferred`. See **Transfer and invite** in `guide/chat.md`. |
| `savedReplies` | Composer list: Saved replies | Wording the agent may send as it stands or edited. See **Saved replies** in `guide/chat.md`. |
| `outcomes` | Primary button: Complete | Omni may request task completion with a provider outcome and notes. |

Each control but `savedReplies` is `Lockable`. Files, internal notes, saved replies and transfer
work as they do on a chat: one shape and one rule set for both. An email has no `typing`,
`invite` or `endChat`: nobody watches an email being written, nobody works one together, and
there is no conversation to close.

## The thread

An email task carries its thread with the party. Its messages travel apart from the task, as a
chat's do: one at a time on `task-message` and a page at a time from `getTaskMessages`, newest
first. After any snapshot, the agent application reloads the newest page of each email it holds.
`mark-read` marks the thread read up to the newest message the agent has seen.

```ts
type EmailAddress = {
  address: string;
  name?: string;
};

type EmailEnvelope = {
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  subject: string;
};

type EmailAttachment = MessageAttachment & {
  contentId?: string;
};

type EmailMessage = MessageBase & {
  from: MessageSender;
  envelope?: EmailEnvelope;
  html?: string;
  internal?: true;
  attachments?: EmailAttachment[];
};

type EmailConversation = ConversationBase & {
  subject: string;
  lastMessage?: EmailMessage;
  dueBy?: IsoTimestamp;
};

type ForwardCapability = {
  addresses?: EmailAddress[];
};
```

| Field | Contract |
| --- | --- |
| `subject` | The thread's subject: a string, empty where the mail had none (`email.subject`). |
| `unread`, `waitingSince` | As on every conversation: see **Messages** in `guide.md`. |
| `lastMessage` | The newest message, where there is one: on an offer, the mail that arrived. |
| `dueBy` | When the provider wants this email answered by (`email.dueBy`). The agent application counts down to it, and past it shows it overdue, on the provider's clock, so a provider that publishes it declares `timeCheck` (`manifest.timeCheck.required`). |

## Messages

A message is a `MessageBase` with a sender, as on a chat (`message.from`): the `party`, an `agent`
by user id, or the `system` for the platform's own mail, such as an automatic acknowledgement.

- **The envelope.** Every message but an internal note carries the mail's `from`, `to`, `cc` and
  `subject` as the mail carried them; an internal note goes to nobody and has none
  (`email.envelope`). A message goes to at least one address (`email.envelope.to`). An address is
  local@domain, with a display name where the mail had one (`email.address`).
- **The body.** `text` is the body as plain text, always: where the mail came as HTML only, the
  provider derives the text from it. `html`, where the mail had it, is the body as HTML, as it
  came (`email.html`). The agent application renders it through its own sanitiser only, never
  runs a script from it, and loads no remote content the agent did not ask for. One sanitiser, in
  the agent application, renders every provider's mail alike.
- **Inline images.** A file the HTML shows in place has the `contentId` the HTML names it by, after cid:,
  once on its message (`email.attachment.contentId`). The agent application fetches it
  through `getAttachment`, as any file.

## Replying and forwarding

`send` on an email is one of four, in `in-progress` (`command.phase.conversation`):

- `mode: "reply"` answers the message `inReplyTo` names (`command.send.inReplyTo`). The provider
  addresses it to that message's sender; the agent may add `cc`.
- `mode: "reply-all"` answers everyone on that message, under `replyAll`.
- `mode: "forward"` sends that message on, under `forward`, `to` the addresses the agent names:
  at least one (`command.send.forward.to`), and among the capability's `addresses` where it lists
  them (`command.send.forward.unlisted`). Only a forward names `to`. Its `attachmentIds` may name
  files on the message forwarded as well as files uploaded for this task.
- `internal: true` is an internal note, under `internalNotes`, with no mode and no recipients
  (`command.send.mode`).

Each send carries a fresh `sendId`, `text`, and `html` where the agent application composed one,
with files and a saved reply as on a chat (`command.send.attachments`, `command.send.savedReply`).
It is answered `sent`, with the message as stored and its envelope as sent, held with
`validateSendResult`. A send whose result is unknown is not retried.

**One reply answers the email.** A reply or a reply to all that the platform accepts is the
provider's word that the email is answered: the task moves to `completing`, and its wrap starts
there; see **Completion timing** in `guide/agent.md`. A forward and an internal note leave the task
where it is. In `completing` no further reply is sent.

## Waiting on the customer

An email is not parked. Where the agent needs the customer to write back, the agent replies and
completes, with an outcome that says so. The customer's answer reaches an agent as a new email
task, routed by the provider, as a call that comes back is a new assignment; paging back through
its thread shows everything before it.

## History

An email's record uses the steps that fit it: `arrived` when the mail reached the provider,
`self-service` for an automatic acknowledgement or sorting before a queue, `queued`, `offered`,
`answered` when the agent's work on it began, and `transferred`. A step that belongs to a call or
a chat -- `held`, `muted`, `added`, `unanswered`, `connected-back`, `callback-requested` -- is never
on an email (`task.history.email`). The thread, not the history, records each reply.

## Failures and the harness

Each method answers `failed` with a `ProtocolFailure`: `omni.unavailable` where the provider cannot
reach the mailbox now, `omni.assignment-not-found` where the task has ended. Every email provider
implements `getTaskMessages` (`connection.getTaskMessages.required`).

On an email in `in-progress` whose thread has a newest message, the harness sends one reply to it
and holds its answer, then expects the task to move to `completing` within `settleMs`
(`test.email.reply.completing`). It reads the newest page (`validateTaskMessages`), and marks the
thread read up to the newest message.
