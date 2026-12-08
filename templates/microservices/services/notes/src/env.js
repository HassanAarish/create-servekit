import { z } from "zod";
import { loadEnvOrExit, required } from "@microservices-backend/shared";

export const notesEnv = {
  NOTES_PORT: z.coerce.number().int().positive().default(3002),
  NOTES_MONGO_URI: required("NOTES_MONGO_URI is required, e.g. mongodb://localhost:27017/microservices-backend-notes"),
  // @feature broker-rabbitmq
  RABBITMQ_URL: required("RABBITMQ_URL is required, e.g. amqp://guest:guest@localhost:5672"),
  // @end
  // @feature broker-kafka
  // Comma-separated, e.g. localhost:9094 or kafka-1:9092,kafka-2:9092
  KAFKA_BROKERS: required("KAFKA_BROKERS is required, e.g. localhost:9094").transform((value) =>
    value
      .split(",")
      .map((broker) => broker.trim())
      .filter(Boolean),
  ),
  // @end
};

export const loadNotesEnv = () => loadEnvOrExit(notesEnv);
