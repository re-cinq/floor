// From each rule of conversations.maude to the step of the replay that does it. The three rules are one call of the code, the brief of the open visit: the store decided the conversation when it opened it.
import { ConversationsReplay, type Given, type ModelVisit, type Stores } from "./conversations-replay.js";

export function conversationsTable(stores: Stores) {
  let replay: ConversationsReplay;

  // testModel matches a fact to a parameter of its own name, so the start takes one for each
  // eslint-disable-next-line max-params
  const start = async (visit: Given["visit"], recordOf: Given["recordOf"], conversationContinues: string[], conversationKeyed: string[], runRepo: Given["runRepo"], conversationKeyValue: Given["conversationKeyValue"]) => {
    await stores.reset();
    replay = await ConversationsReplay.open(stores, { visit, recordOf, conversationContinues, conversationKeyed, runRepo, conversationKeyValue });
  };

  const ask = (visit: ModelVisit) => replay.ask(visit);

  return {
    read: () => replay.read(),
    table: {
      start,
      "conversation-continues-in-run": ask,
      "conversation-continues-by-key": ask,
      "conversation-starts-new": ask,
    },
  };
}
