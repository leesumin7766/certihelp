/**
 * Origin rules as pure functions of the environment. No server-only or auth imports: proxy.ts (the Edge-side gate)
 * and lib/auth.ts both use this module.
 */

type Env = Record<string, string | undefined>;

/** Strips the scheme and trailing slashes from a host or URL that Vercel (or an operator) wrote. */
function bareHost(value: string): string {
  return value.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

/**
 * Public origin of the web app, without a trailing slash. It is the issuer and the MCP resource base, so a deployment
 * must not fall back to localhost. Order: BETTER_AUTH_URL, then Vercel's production domain
 * (VERCEL_PROJECT_PRODUCTION_URL, set by Vercel at build and run time), then localhost outside Vercel.
 */
export function publicOriginFrom(env: Env): string {
  const configured = env.BETTER_AUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const vercelProduction = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProduction) return `https://${bareHost(vercelProduction)}`;
  if (env.VERCEL === '1') {
    throw new Error('BETTER_AUTH_URL is not set. Set it to the deployed address, for example https://certihelp.example.com.');
  }
  return 'http://localhost:3000';
}

/**
 * Origins Better Auth accepts for the Origin header of state-changing requests, on top of publicOrigin(). Vercel gives
 * each deployment two more hosts (VERCEL_URL: the deployment, VERCEL_BRANCH_URL: the branch), so sign-up and sign-in
 * also work on preview deployments. Exact origins only, no wildcards. OAuth issuer and MCP resource stay on
 * publicOrigin(): the proxy redirects those extra hosts to the canonical one in production anyway.
 */
export function trustedOriginsFrom(env: Env): string[] {
  const origins = [publicOriginFrom(env)];
  for (const host of [env.VERCEL_URL, env.VERCEL_BRANCH_URL]) {
    const value = host?.trim();
    if (value) origins.push(`https://${bareHost(value)}`);
  }
  return [...new Set(origins)];
}

/** What the proxy does with a request whose Host differs from the canonical host in production. */
export type CanonicalDecision =
  | { kind: 'pass' }
  /** Permanent redirect to the same path and query on the canonical origin (pages and GET requests). */
  | { kind: 'redirect'; location: string }
  /** Wrong host for a state-changing request: a redirect would fail the origin check again, so answer 421. */
  | { kind: 'misdirected' };

/**
 * Decides the canonical-host response. Only production is redirected: local runs, E2E (VERCEL_ENV unset) and preview
 * deployments keep serving their own host. `host` is the request's Host header (host name and port).
 */
export function canonicalDecision(input: {
  vercelEnv: string | undefined;
  canonicalOrigin: string;
  host: string;
  method: string;
  path: string;
}): CanonicalDecision {
  if (input.vercelEnv !== 'production') return { kind: 'pass' };
  const canonicalHost = new URL(input.canonicalOrigin).host;
  if (input.host.toLowerCase() === canonicalHost.toLowerCase()) return { kind: 'pass' };
  const method = input.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return { kind: 'redirect', location: `${input.canonicalOrigin}${input.path}` };
  }
  return { kind: 'misdirected' };
}
