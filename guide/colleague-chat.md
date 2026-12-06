# `@xema/omni-protocol`: Colleague chat

Agents and leads messaging each other inside the desk: who may be messaged, conversations, sending, paging and reading. Part of the contract in `guide.md`, which holds the terms, the shapes and the rules every file here relies on; a reference in bold names the file it points into where that is not this one.

## Colleague chat

Colleague chat is not a task and not the `chat` channel. Nothing in it is offered, assigned or
wrapped, and it reaches no customer. A provider on any channel that carries it declares it:

```ts
idleCapabilities: { colleagueChat: true }
```

Declared, every snapshot carries `colleagueChat` (`snapshot.colleagueChat.required`), and the
connection implements `sendColleagueMessage`, `getColleagueMessages` and `markColleagueRead`
together. Undeclared, none of it appears (`snapshot.colleagueChat.capability`,
`event.colleagueChat.capability`).

```ts
type ConversationId = string;
type ColleagueSendId = string;

type ColleagueMessage = {
  id: string;
  from: UserId;
  sentAt: IsoTimestamp;
  text: string;
  sendId?: ColleagueSendId;
};

type Conversation = {
  id: ConversationId;
  kind: "direct" | "group" | "team";
  title?: string;
  members: UserId[];
  unread: number;
  lastMessage?: ColleagueMessage;
  send?: true;
};

type ColleagueChat = {
  colleagues: UserId[];
  conversations: Conversation[];
};

type ColleagueTarget =
  | { conversationId: ConversationId; userId?: never }
  | { userId: UserId; conversationId?: never };

type ColleagueSendRequest = {
  sendId: ColleagueSendId;
  to: ColleagueTarget;
  text: string;
};

type ColleagueSendResult =
  | { status: "sent"; conversationId: ConversationId; message: ColleagueMessage }
  | { status: "failed"; failure: ProtocolFailure };

type ColleagueMessagesRequest = {
  conversationId: ConversationId;
  before?: string;
  limit: number;
};

type ColleagueMessagesResult =
  | { status: "page"; messages: ColleagueMessage[]; next?: string }
  | { status: "failed"; failure: ProtocolFailure };

type ColleagueReadRequest = {
  conversationId: ConversationId;
  upTo: string;
};

type ColleagueReadResult =
  | { status: "marked" }
  | { status: "failed"; failure: ProtocolFailure };
```

### Who may be messaged

`colleagues` is the provider's list of the people the signed-in user may message, by user id: each
once (`colleagueChat.colleague.unique`), never the user themself (`colleagueChat.colleague.self`).
`colleagues-updated` replaces it whole. Every `UserId` here -- a colleague, a member, a sender --
obliges `getUserDetails`, as it does elsewhere.

### Conversations

| Field | Contract |
| --- | --- |
| `id` | Required. The provider's id, unique in the list (`colleagueChat.conversation.id.unique`). |
| `kind` | `direct` with one colleague, `group`, or `team`: a lead's posts to their whole team. |
| `title` | The name of a group or team. Never on a direct conversation. |
| `members` | Everyone in it except the signed-in user, by user id: at least one, never the user (`colleagueChat.conversation.members`). A direct conversation has exactly one and no title (`colleagueChat.conversation.direct`). |
| `unread` | Messages the user has not read: a whole number, 0 or more (`colleagueChat.conversation.unread`). |
| `lastMessage` | The newest message, where there is one. |
| `send` | Present where the user may post here. On a team conversation only its lead has it (`colleagueChat.conversation.send.team`): a member reads the team's posts and replies to the lead directly. |

The agent application orders conversations itself, by latest message. The provider's order carries
no meaning.

`conversation-updated` carries one conversation whole, replacing the one of that id or adding it,
with the message that changed it where a message did. `conversation-removed` takes one off.

A message names who sent it: a member, or the user (`colleagueChat.message.from`). It has a
timestamp (`colleagueChat.message.sentAt`) and text (`colleagueChat.message.text`).

### Sending

`sendColleagueMessage` posts to a conversation the user may post in
(`colleagueChat.send.notGranted`), or to a colleague by `userId` (`colleagueChat.send.colleague`). A
send to a colleague with no direct conversation yet creates it, and `conversation-updated` adds it.

Every send carries a fresh `sendId`. `sent` carries the message as stored, with that `sendId`
(`colleagueChat.send.sendId`), and the same `sendId` is on the message wherever it arrives on this
desk, so the agent application matches its own message. A send whose result is unknown is not
retried; see **An unsettled result is unknown, and unknown is not retried**.

### Reading

`getColleagueMessages` reads one conversation a page at a time, newest first
(`colleagueChat.page.order`).

- `limit` is the most messages to return, 1 or more (`colleagueChat.limit`).
- `before` is the previous page's `next`, passed back untouched. The newest page has none.
- A page is `{ status: "page", messages, next? }`. `next` is absent on the last page.

After any snapshot, the agent application reloads the newest page of a conversation it has open. A
message dropped while the snapshot was read, or missed while the transport was down, comes back
that way.

`markColleagueRead` marks a conversation read `upTo` the id of the newest message the agent has
seen (`colleagueChat.read.upTo`), and answers `marked`. The `unread` that follows arrives on
`conversation-updated`.

### Failures

Each method answers `failed` with a `ProtocolFailure`: `omni.capability-not-enabled` where the
platform has colleague chat switched off, `omni.unavailable` where it cannot reach it now.

The harness sends one message where the user may post, reads the newest page of a conversation, and
marks it read, and holds each answer to its request (`validateColleagueSendResult`,
`validateColleagueMessages`, `validateColleagueRead`). An agent application holds its own send to
the chat as published with `validateColleagueSend`.
