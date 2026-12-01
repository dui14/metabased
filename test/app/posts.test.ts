import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRequest, signTestToken, TEST_WALLET } from './support/auth';
import type { FakeQuery, FakeResolver } from './support/fake-supabase';

const state = vi.hoisted(() => ({
  resolver: null as unknown as FakeResolver,
  calls: [] as FakeQuery[],
  getFeed: null as unknown as (limit: number, offset: number) => Promise<unknown[]>,
}));

vi.mock('@/lib/supabase', async () => {
  const { createFakeSupabase } = await import('./support/fake-supabase');
  const factory = () => {
    const fake = createFakeSupabase((query) => {
      state.calls.push(query);
      return state.resolver(query);
    });
    return fake.client;
  };
  return {
    createServerSupabaseClient: factory,
    createServerSupabaseFallbackClient: factory,
    postService: {
      getFeed: (limit: number, offset: number) => state.getFeed(limit, offset),
    },
  };
});

const { GET, POST } = await import('@/app/api/posts/route');

const dbUser = { id: 'user-1', role: 'user', wallet_address: TEST_WALLET };

beforeEach(() => {
  state.calls = [];
  state.getFeed = async () => [{ id: 'post-1', caption: 'hello', visibility: 'public' }];
  state.resolver = (query) => {
    if (query.table === 'users') {
      return { data: { ...dbUser, username: 'tester' }, error: null };
    }
    if (query.table === 'posts' && query.operation === 'insert') {
      return { data: { id: 'post-new', ...(query.payload as object) }, error: null };
    }
    return { data: null, error: null };
  };
});

describe('POST /api/posts', () => {
  it('returns 401 without a token', async () => {
    const response = await POST(buildRequest('/api/posts', { method: 'POST', body: { caption: 'hi' } }));
    expect(response.status).toBe(401);
  });

  it('returns 400 when caption and image are both missing', async () => {
    const token = await signTestToken();
    const response = await POST(buildRequest('/api/posts', { method: 'POST', token, body: {} }));
    expect(response.status).toBe(400);
  });

  it('returns 400 for an invalid visibility value', async () => {
    const token = await signTestToken();
    const response = await POST(
      buildRequest('/api/posts', { method: 'POST', token, body: { caption: 'hi', visibility: 'everyone' } })
    );
    expect(response.status).toBe(400);
  });

  it('creates the post for the token owner, ignoring user_id in the body', async () => {
    const token = await signTestToken();
    const response = await POST(
      buildRequest('/api/posts', { method: 'POST', token, body: { caption: 'hi', user_id: 'someone-else' } })
    );

    expect(response.status).toBe(201);
    const insert = state.calls.find((call) => call.table === 'posts' && call.operation === 'insert');
    expect((insert?.payload as { user_id: string }).user_id).toBe(dbUser.id);
  });
});

describe('GET /api/posts', () => {
  it('returns the public feed', async () => {
    const response = await GET(buildRequest('/api/posts?limit=5&offset=0&noCache=true'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.posts).toHaveLength(1);
  });
});
