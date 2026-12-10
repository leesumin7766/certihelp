import { authServerMetadata } from '@/lib/discovery';
import { preflight } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export const GET = (req: Request) => authServerMetadata(req);
export const OPTIONS = (req: Request) => preflight(req);
