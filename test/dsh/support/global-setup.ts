/**
 * Validate the dedicated real-DSH test environment before Playwright starts
 * its workers. Artifact builds happen in `scripts/dsh-test/run.ts`, so a direct
 * Playwright run never rewrites built files; a missing or unsafe dedicated
 * installation or data directory fails here with provisioning instructions.
 */

import { resolveDshTestConfig } from '../../../scripts/dsh-test/config.ts'

export default function globalSetup(): void {
  resolveDshTestConfig()
}
