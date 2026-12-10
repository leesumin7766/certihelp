import { openIdConfigMetadata } from '@/lib/discovery';
import { preflight } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export const GET = (req: Request) => openIdConfigMetadata(req);
export const OPTIONS = (req: Request) => preflight(req);
