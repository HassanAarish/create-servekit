import { z } from "zod";
import { loadEnvOrExit, required } from "@microservices-backend/shared";

export const notesEnv = {
  NOTES_PORT: z.coerce.number().int().positive().default(3002),
  NOTES_MONGO_URI: required("NOTES_MONGO_URI is required, e.g. mongodb://localhost:27017/microservices-backend-notes"),
  RABBITMQ_URL: required("RABBITMQ_URL is required, e.g. amqp://guest:guest@localhost:5672"),
};

export const loadNotesEnv = () => loadEnvOrExit(notesEnv);
