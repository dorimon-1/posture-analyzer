import { headers } from 'next/headers';
import { getAuth } from './auth';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export async function getServerSession(hdrs?: Headers): Promise<SessionUser | null> {
  const resolvedHeaders = hdrs ?? (await headers());
  const session = await getAuth().api.getSession({
    headers: resolvedHeaders,
  });

  if (!session?.user) {
    return null;
  }

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  };
}

export async function requireSession(request?: Request): Promise<SessionUser> {
  const user = await getServerSession(request ? request.headers : undefined);
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}
