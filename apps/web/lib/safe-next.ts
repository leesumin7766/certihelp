/** Where to go after signing in: only same-site paths. Anything else (absolute URLs, protocol-relative) goes to /. */
export function safeNext(raw: string | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw;
}
