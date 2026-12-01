import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRequest, signTestToken, TEST_WALLET } from './support/auth';
import type { FakeResolver } from './support/fake-supabase';

const state = vi.hoisted(() => ({ resolver: null as unknown as FakeResolver }));

vi.mock('@/lib/supabase', async () => {
  const { createFakeSupabase } = await import('./support/fake-supabase');
  const factory = () => createFakeSupabase((query) => state.resolver(query)).client;
  return {
    createServerSupabaseClient: factory,
    createServerSupabaseFallbackClient: factory,
  };
});

const { getAuthenticatedUser } = await import('@/lib/api-auth');

const dbUser = { id: 'user-1', role: 'user', wallet_address: TEST_WALLET };

beforeEach(() => {
  state.resolver = (query) => {
    const wallet = query.filters.find((filter) => filter.column === 'wallet_address')?.value;
    if (query.table === 'users' && wallet === TEST_WALLET) {
      return { data: dbUser, error: null };
    }
    return { data: null, error: { code: 'PGRST116' } };
  };
});

describe('getAuthenticatedUser', () => {
  it('returns the user for a valid bearer token', async () => {
    const token = await signTestToken();
    const user = await getAuthenticatedUser(buildRequest('/api/posts', { token }));
    expect(user).toEqual(dbUser);
  });

  it('returns null without a token', async () => {
    const user = await getAuthenticatedUser(buildRequest('/api/posts'));
    expect(user).toBeNull();
  });

  it('returns null when environment_id does not match', async () => {
    const token = await signTestToken({ environmentId: 'another-environment' });
    const user = await getAuthenticatedUser(buildRequest('/api/posts', { token }));
    expect(user).toBeNull();
  });

  it('returns null for an expired token', async () => {
    const twoHoursAgo = Math.floor(Date.now() / 1000) - 7200;
    const token = await signTestToken({ issuedAt: twoHoursAgo, expiresIn: twoHoursAgo + 60 });
    const user = await getAuthenticatedUser(buildRequest('/api/posts', { token }));
    expect(user).toBeNull();
  });

  it('returns null when the token has no wallet credential', async () => {
    const token = await signTestToken({ wallet: null });
    const user = await getAuthenticatedUser(buildRequest('/api/posts', { token }));
    expect(user).toBeNull();
  });

  it('returns null when the wallet has no user row', async () => {
    const token = await signTestToken({ wallet: '0x00000000000000000000000000000000000000bb' });
    const user = await getAuthenticatedUser(buildRequest('/api/posts', { token }));
    expect(user).toBeNull();
  });
});
