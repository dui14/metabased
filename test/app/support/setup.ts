import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair } from 'jose';

export const TEST_ENV_ID = 'test-environment-id';
export const TEST_KID = 'metabased-test-key';

const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
const publicJwk = { ...(await exportJWK(publicKey)), kid: TEST_KID, alg: 'RS256', use: 'sig' };
const privateJwk = { ...(await exportJWK(privateKey)), kid: TEST_KID, alg: 'RS256' };

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ keys: [publicJwk] }));
});

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
server.unref();

const { port } = server.address() as AddressInfo;

process.env.DYNAMIC_JWKS_URL = `http://127.0.0.1:${port}/jwks`;
process.env.NEXT_PUBLIC_DYNAMIC_ENV_ID = TEST_ENV_ID;
process.env.TEST_JWT_PRIVATE_JWK = JSON.stringify(privateJwk);
process.env.USE_LOCAL_DB = 'false';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
