# `@xema/omni-protocol`: Chat

What is true of a chat and of nothing else: its controls, and the conversation with the party. Part of the contract in `guide.md`, which holds the terms, the shapes and the rules every file here relies on; a reference in bold names the file it points into where that is not this one.

## Chat capabilities

| Capability | Omni UI | Contract |
| --- | --- | --- |
| `decline` | Pending-task button: Decline | The provider can decline a pending chat offer. Omni shows it only when local policy also permits declining. |
| `hold` | Primary toggle: Hold | Omni may hold and resume the agent’s interaction in the chat. |
| `schedule` | Secondary menu item: Schedule | Omni may put a follow-up for this party on the calendar, from the conversation or from its wrap. See **Scheduling a follow-up** in `guide/agent.md`. |
| `endChat` | Primary button: End chat | Omni may close the conversation for the party. See **Ending a chat**. |
| `typing` | None: sent as the agent types | Omni may tell the party the agent is typing. |
| `internalNotes` | Composer toggle: Note | Omni may send internal notes: messages agents see and the party never does. |
| `attachments` | Composer button: Attach | Files arrive from the party; with `send`, the agent may send them too. See **Files**. |
| `transfer` | Secondary menu item: Transfer | Omni may hand the chat to a listed contact. See **Transfer and invite**. |
| `invite` | Secondary menu item: Invite | Omni may bring a listed contact into the chat. |
| `savedReplies` | Composer list: Saved replies | Wording the agent may send as it stands or edited. See **Saved replies**. |
| `outcomes` | Primary button: Complete | Omni may request task completion with a provider outcome and notes. |

Each control but `savedReplies` is `Lockable`, as every task control is. `savedReplies` is what the
queue provides, so it is never locked (`task.capability.locked.unexpected`) and no team sets a
policy on it.

## The conversation

A chat task carries its conversation with the party: who is there, what waits, what is unread.
Its messages travel apart from the task, one at a time on `chat-message` and a page at a time from
`getChatMessages`, so a task republished on every change never carries the transcript.

```ts
type ChatSender =
  | { role: "party" }
  | { role: "agent"; userId: UserId }
  | { role: "bot"; name?: string }
  | { role: "system" };

type ChatAttachment = {
  id: string;
  name: string;
  bytes?: number;
  mediaType?: string;
};

type ChatMessage = MessageBase & {
  from: ChatSender;
  internal?: true;
  attachments?: ChatAttachment[];
};

type ChatPresence = "present" | "idle" | "left";

type ChatPartyPresence = {
  state: ChatPresence;
  since: IsoTimestamp;
};

type ChatConversation = {
  presence: ChatPartyPresence;
  waitingSince?: IsoTimestamp;
  unread: number;
  lastMessage?: ChatMessage;
  partyTyping?: true;
  deliveredUpTo?: string;
  readUpTo?: string;
};

type SavedReply = {
  id: string;
  label: string;
  text: string;
  group?: string;
};

type ChatAttachmentsCapability = {
  send?: true;
  maxBytes?: number;
  mediaTypes?: string[];
};

type ChatContactsCapability = {
  contactIds: string[];
};

type ChatMessagesRequest = MessagesPageRequest & {
  assignmentId: AssignmentId;
};

type ChatAttachmentRequest = {
  assignmentId: AssignmentId;
  attachmentId: string;
};

type ChatAttachmentResult =
  | { status: "ready"; url: string; expiresAt?: IsoTimestamp }
  | { status: "failed"; failure: ProtocolFailure };

type ChatUploadRequest = {
  assignmentId: AssignmentId;
  name: string;
  mediaType: string;
  data: ArrayBuffer;
};

type ChatUploadResult =
  | { status: "uploaded"; attachmentId: string }
  | { status: "failed"; failure: ProtocolFailure };
```

Every chat task the agent holds carries `conversation` (`chat.conversation.required`), and no
other task does (`chat.conversation.channel`). A lead's copy of a member's task leaves it out. It
is restated whole on every `task-updated`, like everything on the task.

| Field | Contract |
| --- | --- |
| `presence` | Whether the party is in the conversation, and since when (`chat.presence`): `present`; `idle`, there and quiet; or `left`, gone. A party who has left has not ended the task: the provider moves it to `completing`, or the agent ends the chat or completes it. |
| `waitingSince` | Since when the party's latest message has waited for an agent's reply (`chat.waitingSince`). Absent when nothing waits. The agent application counts the wait from it on the provider's clock, so a provider that publishes it declares `timeCheck` (`manifest.timeCheck.required`). |
| `unread` | Messages this agent has not read: a whole number, 0 or more (`chat.unread`). It is how the agent sees which of several chats needs them. |
| `lastMessage` | The newest message, where there is one: on an offer, what the party wrote first. |
| `partyTyping` | Present while the party is typing (`chat.partyTyping`), never once they have left. |
| `deliveredUpTo`, `readUpTo` | The id of the newest agent message the party's side has received, and the newest the party has read (`chat.receipt.upTo`). A message read was delivered, so `readUpTo` comes with `deliveredUpTo` (`chat.readUpTo.delivered`). Absent where the provider does not see it. |

## Messages

A message says who wrote it, when, and what (`chat.message.from`, `chat.message.sentAt`,
`chat.message.text`):

- `party` is the customer.
- `agent` is any agent, by user id: this agent, another one invited in, or a lead. Every such id
  obliges `getUserDetails`. The agent application knows its own messages by the signed-in user's id.
- `bot` is the provider's automated reply, with the name the party saw where it has one.
- `system` is the platform's own line: the party joined, the chat was transferred.

A message has text. One that carries files may have empty text. `internal` marks an internal
note, which only an agent writes (`chat.message.internal`) and the party never sees. A message the
agent application sent carries its `sendId`.

`chat-message` carries one message whole: it replaces the message of that id, or adds it. A
message the provider changes -- a correction, a file now ready -- arrives again the same way.

## Reading and paging back

`getChatMessages` reads one chat task's conversation a page at a time, answering a `MessagesPage`
of `ChatMessage`: newest first (`chat.page.order`), at most `limit` (`chat.limit`), each message
once (`chat.message.id.unique`). Every chat provider implements it
(`connection.getChatMessages.required`).

A snapshot carries no messages. After any snapshot, the agent application reloads the newest page
of each chat it holds and merges by message id. A message missed while the transport was down,
or published while the snapshot was read, comes back that way; this is how a reload shows the
transcript.

`mark-read` marks the conversation read `upTo` the id of the newest message the agent has seen
(`command.markRead.upTo`), in any phase. The `unread` that follows arrives on `task-updated`.

## Sending

`send` is a reply to the party, or with `internal` a note for agents only. It belongs to
`in-progress` (`command.phase.conversation`): a chat on hold or in wrap takes no reply.

- `sendId` is fresh for every send (`command.send.sendId`).
- `text` is the message. It may be empty only where `attachmentIds` carries files
  (`command.send.text`, `command.send.attachmentIds`).
- `internal` needs `internalNotes` (`command.capability.internalNotes`).
- `attachmentIds` needs `attachments` with `send` (`command.send.attachments`).
- `savedReplyId` names the saved reply the text came from (`command.send.savedReply`).

`send` is the one command answered `sent`, with the message as stored. The message carries the
`sendId` back (`chat.send.sendId`), is from this agent (`chat.send.from`), and is internal exactly
when the send was (`chat.send.internal`). `validateChatSendResult` holds the answer to the
command. A send whose result is unknown is not retried; the snapshot that follows, and the page
reloaded after it, show whether it went.

## Typing and receipts

`typing` tells the party the agent started or stopped typing, carrying the state it wants
(`command.typing.typing`), under `typing`, in `in-progress`. How often the provider passes it on is
its own. The party's typing and receipts arrive on the conversation as `partyTyping`,
`deliveredUpTo` and `readUpTo`.

## Files

`attachments` declares files on this chat. Present, the party's files arrive on messages, and a
message with files on a task without it is refused (`chat.attachment.capability`). With `send`,
the agent may send files too, within `maxBytes` and `mediaTypes` where stated; both limit what the
agent sends, so they come only with `send` (`task.attachments.send`).

A file on a message is `{ id, name, bytes?, mediaType? }`, each id once on the message
(`chat.attachment`, `chat.attachment.id.unique`). Its contents are fetched when the agent opens it:
`getChatAttachment` answers a short-lived `url`, http or https (`chat.attachment.url`), with
`expiresAt` where it has one. The agent application never stores the link and asks again when it
needs the file again.

To send a file, the agent application uploads it with `uploadChatAttachment`, held to the task
first with `validateChatUpload` (`chat.upload.capability`, `chat.upload.maxBytes`,
`chat.upload.mediaType`), and sends the `attachmentId` it answers on a `send`. A chat task that
declares `attachments` obliges `getChatAttachment`, and with `send`, `uploadChatAttachment`.

## Ending a chat

The conversation and the task end separately, as a call and its task do.

- **The party leaves.** `presence` says `left`. The task stays, so the agent can finish.
- **The agent ends the chat.** `end-chat`, under `endChat`, in `in-progress`, closes the
  conversation for the party. The task moves to `completing`, and its wrap starts there.
- **The provider closes it.** The task moves to `completing`: the provider's word that the
  conversation is closed on its side. See **Completion timing** in `guide/agent.md`.
- **The agent completes.** `complete` ends the task from `in-progress` or `completing`, closing the
  conversation if it is still open.

## Transfer and invite

`transfer` hands the chat to a contact and `invite` brings one in. Each capability lists the
contact ids the agent may pick (`task.chatContacts.contactIds`), each once; the command names one
of them (`command.transfer.contactId.unlisted`, `command.invite.contactId.unlisted`), in
`in-progress`. A transfer may carry a `note` for whoever takes it.

A transfer ends this agent's task `transferred`, with the `contactId` where the provider names it.
An invited agent writes as an `agent` on the conversation, and this agent's task goes on.

## Saved replies

`savedReplies` is wording the queue provides, in the order to show it, grouped by `group` where
there is one; each has an id, a label and text (`task.savedReplies`), each id once
(`task.savedReplies.id.unique`). The agent picks one, may edit it, and sends it; `savedReplyId` on
the `send` says which it came from.

## Failures and the harness

Each method answers `failed` with a `ProtocolFailure`: `omni.unavailable` where the provider cannot
reach the chat now, `omni.assignment-not-found` where the task has ended.

On a chat in `in-progress`, the harness sends one reply and holds its answer, reads the newest page
(`validateChatMessages`), and marks the conversation read up to the newest message.
`validateChatAttachment` holds a file's link, and `validateChatUpload` an upload.
