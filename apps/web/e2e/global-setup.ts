import { execFileSync } from 'node:child_process';
import { REPO_ROOT } from './paths';

export default function globalSetup() {
  // TC-WEB-08 drives the real MCP server, so make sure its bundle is current.
  // (The database is reset by reset-db.mjs, which runs before the web server starts.)
  execFileSync('npm', ['run', 'build', '-w', '@certihelp/mcp'], { cwd: REPO_ROOT, stdio: 'inherit' });
}
