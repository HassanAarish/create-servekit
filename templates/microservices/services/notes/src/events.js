import { EVENTS } from "@microservices-backend/shared";
import { Note } from "./note.model.js";

/**
 * What this service does when other services publish events. Events can arrive more
 * than once, so every handler must be safe to repeat.
 */
export function registerEventHandlers(broker, logger) {
  broker.subscribe(EVENTS.USER_REGISTERED, async ({ userId, name }) => {
    // An upsert, not an insert: a second delivery finds the note and changes nothing.
    const result = await Note.updateOne(
      { userId, kind: "welcome" },
      {
        $setOnInsert: {
          title: `Welcome, ${name}!`,
          body: "This note was created by the notes service when you signed up.",
        },
      },
      { upsert: true },
    );
    if (result.upsertedCount) logger.info({ userId }, "Created welcome note");
  });
}
