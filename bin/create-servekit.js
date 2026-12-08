#!/usr/bin/env node
import { main } from "../src/cli.js";

main(process.argv.slice(2)).catch((error) => {
  if (error.cancelled) process.exit(0);
  console.error(`\n${error.message}`);
  process.exit(1);
});
