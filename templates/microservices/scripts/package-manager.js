/**
 * The package manager the project uses: the one that ran the current script (its user
 * agent), or else the root package.json's "packageManager" field, or else the lock file.
 * Falls back to npm.
 *
 * @param {object} project
 * @param {string} [project.userAgent]           npm_config_user_agent, e.g. "pnpm/10.4.1 npm/? node/v22.15.0 linux x64"
 * @param {string} [project.packageManagerField] package.json's "packageManager", e.g. "yarn@4.6.0"
 * @param {string[]} [project.files]             the file names in the project's root folder
 * @returns {"npm" | "pnpm" | "yarn"}
 */
export function detectPackageManager({ userAgent, packageManagerField, files = [] } = {}) {
  const fromAgent = userAgent?.match(/^(npm|pnpm|yarn)\//)?.[1];
  if (fromAgent) return fromAgent;
  const fromField = packageManagerField?.match(/^(npm|pnpm|yarn)@/)?.[1];
  if (fromField) return fromField;
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  return "npm";
}
