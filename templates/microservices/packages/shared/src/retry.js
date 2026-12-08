/** How failed event handlers are retried, whichever broker is used. */
export const MAX_ATTEMPTS = 3;
export const RETRY_DELAY_MS = 5_000;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
