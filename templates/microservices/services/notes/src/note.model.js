import mongoose from "mongoose";

const noteSchema = new mongoose.Schema(
  {
    // The owner's ID from the auth service. Services keep their own data and refer to
    // other services' records by ID, never by joining across databases.
    userId: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, default: "", maxlength: 10_000 },
    // "welcome" notes are created from the user.registered event.
    kind: { type: String, enum: ["note", "welcome"], default: "note" },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Listing a user's notes, newest first.
noteSchema.index({ userId: 1, createdAt: -1 }, { name: "user_notes" });
// At most one welcome note per user, so a redelivered event can't create a second one.
noteSchema.index(
  { userId: 1 },
  { name: "one_welcome_note", unique: true, partialFilterExpression: { kind: "welcome" } },
);

export const Note = mongoose.model("Note", noteSchema);
