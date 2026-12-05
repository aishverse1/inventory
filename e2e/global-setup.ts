// Before any test: make sure the app is actually running, and say how to start it if not.
import type { FullConfig } from '@playwright/test'

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!
  try {
    // Node's fetch ignores the host-resolver rules the browser uses, so only check plain URLs.
    if (!process.env.E2E_HOST_RULES) await fetch(baseURL)
  } catch {
    throw new Error(
      `Nothing is running at ${baseURL}. Start the app first, e.g.\n` +
        `  docker compose up --build            then  E2E_BASE_URL=http://localhost:8080 npx playwright test\n` +
        `  or the API + web dev servers (README)  then  npx playwright test`,
    )
  }
}
