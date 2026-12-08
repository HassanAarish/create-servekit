/**
 * Where each public path goes. To add a service, add a line here (and its URL in env.js,
 * .env.example and docker-compose.yml).
 *
 * auth: "required" means the gateway rejects requests without a valid login token;
 * "optional" passes them on (the service decides, e.g. signup and login are public).
 */
export const routesFor = (env) => [
  { name: "auth", path: "/api/v1/auth", target: env.AUTH_URL, auth: "optional" },
  { name: "notes", path: "/api/v1/notes", target: env.NOTES_URL, auth: "required" },
];
