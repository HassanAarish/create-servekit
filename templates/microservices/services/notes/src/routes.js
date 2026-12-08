import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { ApiError, requireUser, send, validate } from "@microservices-backend/shared";
import { Note } from "./note.model.js";

const noteSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200),
  body: z.string().max(10_000).default(""),
});

/** Finds a note that belongs to the user, or 404 (other people's notes look the same as missing ones). */
async function findOwnNote(req) {
  const note = mongoose.isValidObjectId(req.params.id)
    ? await Note.findOne({ _id: req.params.id, userId: req.user.id })
    : null;
  if (!note) throw ApiError.notFound("Note not found.");
  return note;
}

/** Mounted at /api/v1/notes; every route needs a signed-in user. */
export function notesRoutes() {
  const router = Router();
  router.use(requireUser);

  router.get("/", async (req, res) => {
    const notes = await Note.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(100);
    send(res, { data: { notes } });
  });

  router.post("/", validate(noteSchema), async (req, res) => {
    const note = await Note.create({ ...req.body, userId: req.user.id });
    send(res, { status: 201, message: "Note created.", data: { note } });
  });

  router.get("/:id", async (req, res) => {
    send(res, { data: { note: await findOwnNote(req) } });
  });

  router.delete("/:id", async (req, res) => {
    const note = await findOwnNote(req);
    await note.deleteOne();
    send(res, { message: "Note deleted." });
  });

  return router;
}
