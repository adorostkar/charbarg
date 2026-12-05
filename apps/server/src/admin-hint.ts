const CREATE_ADMIN = 'create-admin --email you@example.com --name "Your name"';

/**
 * The line for the log of a server that has no admin account yet: the
 * command that makes one. Which command is right depends on how the
 * server was started.
 *
 * - Through npm (`npm start`), as on a developer machine: the npm script
 *   of the README.
 * - Straight with node, as in the container of `docs/deploy.md`: the
 *   command of that guide, and the same without Docker.
 */
export function adminHint(
  env: Record<string, string | undefined> = process.env,
): string {
  const none = "There is no admin account yet. Make one with: ";
  if (env.npm_lifecycle_event !== undefined) {
    return `${none}npm run cli -w @charbarg/server -- ${CREATE_ADMIN}`;
  }
  return (
    `${none}docker compose exec app node src/cli.ts ${CREATE_ADMIN} ` +
    `(without Docker: node src/cli.ts ${CREATE_ADMIN})`
  );
}
