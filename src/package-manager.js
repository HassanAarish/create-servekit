/**
 * The package manager the generated project uses: the one that ran the CLI
 * (`npm create`, `pnpm create`, `yarn create`), unless --package-manager says otherwise.
 */
export const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn"];

/** Reads npm_config_user_agent, e.g. "pnpm/10.4.1 npm/? node/v22.12.0 linux x64". */
export function detectPackageManager(userAgent = process.env.npm_config_user_agent ?? "") {
  const match = userAgent.match(/^(npm|pnpm|yarn|bun|deno)\/(\S+)/);
  if (!match) return { name: "npm" };
  const [, name, version] = match;
  if (name === "yarn" && version.startsWith("1.")) {
    return {
      name: "npm",
      note: "Yarn 1 is in maintenance mode, so the project uses npm. To use Yarn 4: corepack install -g yarn@stable, then run yarn create servekit again.",
    };
  }
  if (!PACKAGE_MANAGERS.includes(name))
    return { name: "npm", note: `${name} isn't supported yet, so the project uses npm.` };
  return { name, version };
}

/** Commands for each package manager. */
export function commands(pm) {
  return {
    install: `${pm} install`,
    run: (script) => (script === "test" || script === "start" ? `${pm} ${script}` : `${pm} run ${script}`),
  };
}

/**
 * Rewrites npm commands in generated text (README, CI) for another package manager.
 * Package-manager-specific blocks (Dockerfile, CI setup) use @feature pm-<name> markers instead.
 */
export function rewriteCommands(text, pm) {
  if (pm === "npm") return text;
  return text
    .replace(/\bnpm (run|test|start|install)\b/g, (_, command) => `${pm} ${command}`)
    .replace(/^(\s*cache:) npm$/gm, `$1 ${pm}`); // actions/setup-node's dependency cache in CI
}
