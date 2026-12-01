import { NextRequest } from 'next/server';
import { SignJWT, importJWK } from 'jose';

export const TEST_WALLET = '0x00000000000000000000000000000000000000aa';

interface TokenOptions {
  wallet?: string | null;
  environmentId?: string;
  expiresIn?: string | number;
  issuedAt?: number;
}

export async function signTestToken(options: TokenOptions = {}): Promise<string> {
  const privateJwk = JSON.parse(process.env.TEST_JWT_PRIVATE_JWK || '{}');
  const key = await importJWK(privateJwk, 'RS256');
  const wallet = options.wallet === undefined ? TEST_WALLET : options.wallet;
  const credentials = wallet ? [{ format: 'blockchain', address: wallet }] : [];

  const jwt = new SignJWT({
    sid: 'test-session',
    environment_id: options.environmentId ?? process.env.NEXT_PUBLIC_DYNAMIC_ENV_ID,
    verified_credentials: credentials,
  })
    .setProtectedHeader({ alg: 'RS256', kid: privateJwk.kid })
    .setSubject('test-user')
    .setIssuedAt(options.issuedAt)
    .setExpirationTime(options.expiresIn ?? '5m');

  return jwt.sign(key);
}

export function buildRequest(
  url: string,
  init: { method?: string; token?: string | null; body?: unknown } = {}
): NextRequest {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (init.token) {
    headers.set('Authorization', `Bearer ${init.token}`);
  }

  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
