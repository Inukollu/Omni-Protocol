# `@xema/omni-protocol`: Colleague chat

Agents and leads messaging each other inside the desk: finding people, conversations, sending, receipts, typing, paging and reading. Part of the contract in `guide.md`, which holds the terms, the shapes and the rules every file here relies on; a reference in bold names the file it points into where that is not this one.

## Colleague chat

Colleague chat is not a task and not the `chat` channel. Nothing in it is offered, assigned or
wrapped, and it reaches no customer. A provider on any channel that carries it declares it by
presence, as an object:

```ts
idleCapabilities: { colleagueChat: {} }                 // no history
idleCapabilities: { colleagueChat: { history: true } }  // keeps past messages and pages them back
```

`colleagueChat` is an object (`manifest.colleagueChat.shape`), and `history`, where present, is
`true` (`manifest.colleagueChat.history`). Declared, every snapshot carries `colleagueChat`
(`snapshot.colleagueChat.required`), and the connection implements `findColleagues`,
`sendColleagueMessage`, `markColleagueRead` and `setColleagueTyping` together, and
`getColleagueMessages` with `history`. Undeclared, none of it appears
(`snapshot.colleagueChat.capability`, `event.colleagueChat.capability`).

```ts
type ConversationId = string;
type ColleagueSendId = string;

type ColleagueChatCapability = {
  history?: true;
};

type ColleagueReceipt =
  | { userId: UserId; state: "delivered" | "read"; reason?: never }
  | { userId: UserId; state: "not-delivered"; reason?: string };

type ColleagueMessage = {
  id: string;
  from: UserId;
  sentAt: IsoTimestamp;
  text: string;
  sendId?: ColleagueSendId;
  receipts?: ColleagueReceipt[];
};

type Conversation = {
  id: ConversationId;
  kind: "direct" | "group" | "team";
  title?: string;
  members: UserId[];
  unread: number;
  lastMessage?: ColleagueMessage;
  send?: true;
  typing?: UserId[];
};

type ColleagueChat = {
  colleagues: UserId[];
  conversations: Conversation[];
};

type ColleagueSearchRequest = {
  query: string;
  limit: number;
};

type ColleagueSearchResult =
  | { status: "found"; colleagues: UserId[] }
  | { status: "failed"; failure: ProtocolFailure };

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

type ColleagueTypingRequest = {
  conversationId: ConversationId;
  typing: boolean;
};

type ColleagueTypingResult =
  | { status: "applied" }
  | { status: "failed"; failure: ProtocolFailure };
```

### Finding people

The agent may message anyone the provider lets them find. `colleagues` is the people shown before
the agent searches, by user id, and may be empty: each once (`colleagueChat.colleague.unique`),
never the user themself (`colleagueChat.colleague.self`). `colleagues-updated` replaces it whole.

`findColleagues` answers a `query` with up to `limit` people (`colleagueChat.search.limit`), held
to the same rules: `{ status: "found", colleagues }`, `[]` when nobody matches. Who a search may
find is the provider's.

Every `UserId` here -- a colleague, a member, a sender, a recipient -- obliges `getUserDetails`, as
it does elsewhere.

### Conversations

| Field | Contract |
| --- | --- |
| `id` | Required. The provider's id, unique in the list (`colleagueChat.conversation.id.unique`). |
| `kind` | `direct` with one colleague, `group`, or `team`: a lead's team, with its members. |
| `title` | The name of a group or team. Never on a direct conversation. |
| `members` | Everyone in it except the signed-in user, by user id: at least one, never the user (`colleagueChat.conversation.members`). A direct conversation has exactly one and no title (`colleagueChat.conversation.direct`). |
| `unread` | Messages the user has not read: a whole number, 0 or more (`colleagueChat.conversation.unread`). |
| `lastMessage` | The newest message, where there is one. |
| `send` | Present where the user may post here, on any kind. Where it is absent, as for a member of a team where only the lead posts, the user reads and does not post. |
| `typing` | The members typing now, restated whole (`colleagueChat.conversation.typing`), never the user (`colleagueChat.conversation.typing.self`). The provider clears it when typing stops or expires. |

The agent application orders conversations itself, by latest message. The provider's order carries
no meaning.

`conversation-updated` carries one conversation whole, replacing the one of that id or adding it.
Its `message`, where present, is the message that changed it, whole: it replaces the message of
that id, or adds it. `conversation-removed` takes one off.

A message names who sent it: a member, or the user (`colleagueChat.message.from`). It has a
timestamp (`colleagueChat.message.sentAt`) and text (`colleagueChat.message.text`).

### Receipts

`receipts` says how each recipient stands with the user's own message, and is on no other message
(`colleagueChat.receipt.own`). It has one entry per recipient that has a state: a member
(`colleagueChat.receipt.userId`), once (`colleagueChat.receipt.unique`), `delivered`, `read` or
`not-delivered` (`colleagueChat.receipt.state`). `reason` is display-ready text, such as
"Expired", and only on `not-delivered` (`colleagueChat.receipt.reason`). A recipient with no state
yet has no entry.

When a receipt changes, the provider publishes the message again, whole, as the `message` of a
`conversation-updated`. The message is the unit the desk holds receipts on, and it is already
replaced by id.

### Sending

`sendColleagueMessage` posts to a conversation the user may post in
(`colleagueChat.send.notGranted`), or to anyone by `userId`, found or shown, but never the user
(`colleagueChat.send.self`). A send to someone with no direct conversation yet creates it, and
`conversation-updated` adds it.

Every send carries a fresh `sendId`. `sent` carries the message as stored, with that `sendId`
(`colleagueChat.send.sendId`), and the same `sendId` is on the message wherever it arrives on this
desk, so the agent application matches its own message. A provider may use the `sendId` as the
message's `id`. A send whose result is unknown is not retried; see **An unsettled result is
unknown, and unknown is not retried**.

### Typing

`setColleagueTyping` tells the provider the agent started or stopped typing in a conversation, and
answers `applied`. How often it passes that on is the provider's own.

### Reading

`markColleagueRead` marks a conversation read `upTo` the id of the newest message the agent has
seen (`colleagueChat.read.upTo`), and answers `marked`. The `unread` that follows arrives on
`conversation-updated`.

With `history`, `getColleagueMessages` reads one conversation a page at a time, newest first
(`colleagueChat.page.order`).

- `limit` is the most messages to return, 1 or more (`colleagueChat.limit`).
- `before` is the previous page's `next`, passed back untouched. The newest page has none.
- A page is `{ status: "page", messages, next? }`. `next` is absent on the last page.

After any snapshot, the agent application reloads the newest page of a conversation it has open. A
message dropped while the snapshot was read, or missed while the transport was down, comes back
that way.

Without `history`, there are no pages: the agent application keeps the messages it has received.
After a reconnect, the provider publishes again, on `conversation-updated`, every message the desk
has not yet been shown, and the desk drops any it already holds by message id.

### Failures

Each method answers `failed` with a `ProtocolFailure`: `omni.capability-not-enabled` where the
platform has colleague chat switched off, `omni.unavailable` where it cannot reach it now.

The harness sends one message where the user may post and then says the agent stopped typing there,
reads the newest page of a conversation where there is `history`, and marks it read. It holds each
answer to its request (`validateColleagueSendResult`, `validateColleagueTyping`,
`validateColleagueMessages`, `validateColleagueRead`). `validateColleagueSearch` holds a search the
same way, and an agent application holds its own send to the chat as published with
`validateColleagueSend`.
