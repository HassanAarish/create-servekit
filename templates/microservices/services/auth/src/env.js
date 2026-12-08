import { z } from "zod";
import { loadEnvOrExit, required } from "@microservices-backend/shared";

export const authEnv = {
  AUTH_PORT: z.coerce.number().int().positive().default(3001),
  AUTH_MONGO_URI: required("AUTH_MONGO_URI is required, e.g. mongodb://localhost:27017/microservices-backend-auth"),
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
  JWT_SECRET: z
    .string({ error: "JWT_SECRET is required (at least 32 characters): openssl rand -base64 48" })
    .min(32, "JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48"),
  JWT_EXPIRES_IN: z.string().default("1d"),
};

export const loadAuthEnv = () => loadEnvOrExit(authEnv);
