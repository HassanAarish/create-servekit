/**
 * Every event that services publish, in one place, with the shape of its payload.
 * Events are facts about the past ("user.registered"), named <entity>.<past-tense verb>.
 *
 * Add new events here so publishers and subscribers agree on the name and payload.
 */
export const EVENTS = {
  /** Published by auth after signup. Payload: { userId, email, name } */
  USER_REGISTERED: "user.registered",
};
