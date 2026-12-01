-- MetaBased schema for Supabase (PostgreSQL 15+).
-- Idempotent: safe to run more than once in the SQL editor.
-- First migration for a new Supabase project. Mirror: database/postgresupabase.sql.
--
-- Access model: the app does not use Supabase Auth. All writes go through Next.js
-- route handlers with the service-role key (bypasses RLS). The anon key is only used
-- server-side by postService for public reads, so anon/authenticated get read access
-- to public data only, and users is limited to non-sensitive columns.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.users (
    id uuid primary key default gen_random_uuid(),
    wallet_address varchar(42) unique not null,
    username varchar(50) unique,
    display_name varchar(100),
    avatar_url text,
    bio text,
    email varchar(255),
    role varchar(20) not null default 'user' check (role in ('user', 'admin')),
    status varchar(20) not null default 'active' check (status in ('active', 'suspended')),
    followers_count integer not null default 0,
    following_count integer not null default 0,
    is_profile_complete boolean not null default false,
    message_permission varchar(20) not null default 'everyone' check (message_permission in ('everyone', 'following')),
    is_online boolean not null default false,
    last_seen_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.posts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    image_url text,
    caption text,
    visibility varchar(20) not null default 'public' check (visibility in ('public', 'private', 'followers')),
    likes_count integer not null default 0,
    comments_count integer not null default 0,
    reposts_count integer not null default 0,
    is_nft boolean not null default false,
    nft_token_id varchar(100),
    nft_listing_id varchar(100),
    nft_contract_type varchar(10) check (nft_contract_type in ('ERC721', 'ERC1155')),
    nft_contract_address varchar(42),
    nft_price varchar(50),
    nft_status varchar(20) check (nft_status in ('minted', 'listed', 'sold')),
    nft_mint_expires_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint posts_content_check check (image_url is not null or caption is not null)
);

create table if not exists public.comments (
    id uuid primary key default gen_random_uuid(),
    post_id uuid not null references public.posts(id) on delete cascade,
    user_id uuid not null references public.users(id) on delete cascade,
    parent_id uuid references public.comments(id) on delete cascade,
    content text not null,
    likes_count integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.likes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    post_id uuid not null references public.posts(id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (user_id, post_id)
);

create table if not exists public.reposts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    post_id uuid not null references public.posts(id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (user_id, post_id)
);

create table if not exists public.follows (
    id uuid primary key default gen_random_uuid(),
    follower_id uuid not null references public.users(id) on delete cascade,
    following_id uuid not null references public.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (follower_id, following_id),
    constraint follows_not_self check (follower_id <> following_id)
);

create table if not exists public.notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    actor_id uuid references public.users(id) on delete set null,
    type varchar(50) not null check (type in ('like', 'comment', 'follow', 'repost', 'message', 'mention', 'nft_sold', 'nft_offer', 'system')),
    title varchar(200),
    message text,
    reference_id uuid,
    reference_type varchar(50),
    is_read boolean not null default false,
    created_at timestamptz not null default now()
);

create table if not exists public.chat_groups (
    id uuid primary key default gen_random_uuid(),
    name varchar(100) not null,
    avatar_url text,
    created_by uuid not null references public.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.chat_group_members (
    id uuid primary key default gen_random_uuid(),
    group_id uuid not null references public.chat_groups(id) on delete cascade,
    user_id uuid not null references public.users(id) on delete cascade,
    role varchar(20) not null default 'member' check (role in ('admin', 'member')),
    joined_at timestamptz not null default now(),
    unique (group_id, user_id)
);

create table if not exists public.conversations (
    id uuid primary key default gen_random_uuid(),
    type varchar(20) not null default 'direct' check (type in ('direct', 'group')),
    participant_1_id uuid not null references public.users(id) on delete cascade,
    participant_2_id uuid references public.users(id) on delete cascade,
    group_id uuid references public.chat_groups(id) on delete cascade,
    last_message_id uuid,
    last_message_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint conversations_direct_different_users check (type = 'group' or participant_1_id <> participant_2_id)
);

create table if not exists public.messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    sender_id uuid not null references public.users(id) on delete cascade,
    receiver_id uuid references public.users(id) on delete cascade,
    content text not null,
    message_type varchar(20) not null default 'text' check (message_type in ('text', 'image', 'nft_share')),
    attachment_url text,
    is_read boolean not null default false,
    created_at timestamptz not null default now()
);

create table if not exists public.message_read_status (
    id uuid primary key default gen_random_uuid(),
    message_id uuid not null references public.messages(id) on delete cascade,
    user_id uuid not null references public.users(id) on delete cascade,
    read_at timestamptz not null default now(),
    unique (message_id, user_id)
);

-- Reserved for a future on-chain indexer. Not used by the app yet.
create table if not exists public.nfts (
    id uuid primary key default gen_random_uuid(),
    post_id uuid references public.posts(id) on delete set null,
    creator_id uuid not null references public.users(id) on delete cascade,
    owner_id uuid not null references public.users(id) on delete cascade,
    token_id varchar(100) not null,
    contract_address varchar(42) not null,
    contract_type varchar(10) check (contract_type in ('ERC721', 'ERC1155')),
    metadata_uri text,
    image_url text,
    name varchar(200),
    description text,
    attributes jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (contract_address, token_id)
);

create table if not exists public.nft_listings (
    id uuid primary key default gen_random_uuid(),
    nft_id uuid not null references public.nfts(id) on delete cascade,
    seller_id uuid not null references public.users(id) on delete cascade,
    onchain_listing_id varchar(100),
    price_wei numeric(78, 0) not null,
    quantity integer not null default 1,
    status varchar(20) not null default 'active' check (status in ('active', 'sold', 'cancelled', 'expired')),
    expires_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
    id uuid primary key default gen_random_uuid(),
    nft_id uuid references public.nfts(id) on delete set null,
    listing_id uuid references public.nft_listings(id) on delete set null,
    seller_id uuid references public.users(id) on delete set null,
    buyer_id uuid references public.users(id) on delete set null,
    transaction_type varchar(20) not null check (transaction_type in ('mint', 'list', 'buy', 'transfer', 'cancel', 'expire')),
    price_wei numeric(78, 0),
    tx_hash varchar(66) unique,
    block_number bigint,
    status varchar(20) not null default 'pending' check (status in ('pending', 'confirmed', 'failed')),
    created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_users_status on public.users(status);
create index if not exists idx_users_online on public.users(is_online) where is_online = true;
create index if not exists idx_users_email_lower on public.users(lower(email));

create index if not exists idx_posts_user_created on public.posts(user_id, created_at desc);
create index if not exists idx_posts_public_created on public.posts(created_at desc) where visibility = 'public';
create index if not exists idx_posts_nft on public.posts(nft_status) where is_nft = true;
create index if not exists idx_posts_caption_trgm on public.posts using gin (caption extensions.gin_trgm_ops);

create index if not exists idx_comments_post_created on public.comments(post_id, created_at);
create index if not exists idx_comments_user on public.comments(user_id);
create index if not exists idx_comments_parent on public.comments(parent_id);

create index if not exists idx_likes_post on public.likes(post_id);
create index if not exists idx_reposts_post on public.reposts(post_id);
create index if not exists idx_reposts_user_created on public.reposts(user_id, created_at desc);
create index if not exists idx_follows_following on public.follows(following_id);

create index if not exists idx_notif_user_cursor on public.notifications(user_id, created_at desc, id desc);
create index if not exists idx_notif_unread on public.notifications(user_id) where is_read = false;
create index if not exists idx_notif_dedupe on public.notifications(user_id, type, actor_id, reference_id, created_at desc);

create index if not exists idx_group_members_user on public.chat_group_members(user_id);
create index if not exists idx_chat_groups_created_by on public.chat_groups(created_by);

create index if not exists idx_conv_participant1 on public.conversations(participant_1_id);
create index if not exists idx_conv_participant2 on public.conversations(participant_2_id);
create index if not exists idx_conv_last_message on public.conversations(last_message_at desc);
create unique index if not exists idx_conv_direct_unique_pair
    on public.conversations(participant_1_id, participant_2_id)
    where type = 'direct' and participant_2_id is not null;
create unique index if not exists idx_conv_group_unique
    on public.conversations(group_id)
    where type = 'group' and group_id is not null;

create index if not exists idx_msg_conv_created on public.messages(conversation_id, created_at desc);
create index if not exists idx_msg_sender on public.messages(sender_id);
create index if not exists idx_msg_receiver_unread on public.messages(receiver_id) where is_read = false;
create index if not exists idx_msg_read_user on public.message_read_status(user_id);

create index if not exists idx_nfts_owner on public.nfts(owner_id);
create index if not exists idx_listings_status on public.nft_listings(status);
create index if not exists idx_tx_created on public.transactions(created_at desc);

-- ---------------------------------------------------------------------------
-- Functions and triggers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

do $$
declare
    t text;
begin
    foreach t in array array['users', 'posts', 'comments', 'chat_groups', 'conversations', 'nfts', 'nft_listings']
    loop
        execute format('drop trigger if exists trg_%1$s_updated_at on public.%1$I', t);
        execute format('create trigger trg_%1$s_updated_at before update on public.%1$I for each row execute function public.set_updated_at()', t);
    end loop;
end;
$$;

create or replace function public.update_follow_counts()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if tg_op = 'INSERT' then
        update public.users set followers_count = followers_count + 1 where id = new.following_id;
        update public.users set following_count = following_count + 1 where id = new.follower_id;
    elsif tg_op = 'DELETE' then
        update public.users set followers_count = greatest(followers_count - 1, 0) where id = old.following_id;
        update public.users set following_count = greatest(following_count - 1, 0) where id = old.follower_id;
    end if;
    return null;
end;
$$;

drop trigger if exists trg_follows_counts on public.follows;
create trigger trg_follows_counts after insert or delete on public.follows
    for each row execute function public.update_follow_counts();

create or replace function public.update_likes_count()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if tg_op = 'INSERT' then
        update public.posts set likes_count = likes_count + 1 where id = new.post_id;
    elsif tg_op = 'DELETE' then
        update public.posts set likes_count = greatest(likes_count - 1, 0) where id = old.post_id;
    end if;
    return null;
end;
$$;

drop trigger if exists trg_likes_count on public.likes;
create trigger trg_likes_count after insert or delete on public.likes
    for each row execute function public.update_likes_count();

create or replace function public.update_comments_count()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if tg_op = 'INSERT' then
        update public.posts set comments_count = comments_count + 1 where id = new.post_id;
    elsif tg_op = 'DELETE' then
        update public.posts set comments_count = greatest(comments_count - 1, 0) where id = old.post_id;
    end if;
    return null;
end;
$$;

drop trigger if exists trg_comments_count on public.comments;
create trigger trg_comments_count after insert or delete on public.comments
    for each row execute function public.update_comments_count();

create or replace function public.get_total_unread_message_count(target_user_id uuid)
returns integer
language sql
stable
set search_path = public
as $$
    select
        (select count(*)::int
           from public.messages m
           join public.conversations c on c.id = m.conversation_id
          where c.type = 'direct'
            and m.receiver_id = target_user_id
            and m.is_read = false)
      + (select count(*)::int
           from public.messages m
           join public.conversations c on c.id = m.conversation_id
           join public.chat_group_members gm on gm.group_id = c.group_id
          where c.type = 'group'
            and gm.user_id = target_user_id
            and m.sender_id <> target_user_id
            and not exists (
                select 1 from public.message_read_status mrs
                 where mrs.message_id = m.id and mrs.user_id = target_user_id));
$$;

revoke execute on function public.get_total_unread_message_count(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

do $$
declare
    t text;
begin
    foreach t in array array[
        'users', 'posts', 'comments', 'likes', 'reposts', 'follows', 'notifications',
        'chat_groups', 'chat_group_members', 'conversations', 'messages', 'message_read_status',
        'nfts', 'nft_listings', 'transactions'
    ]
    loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from anon, authenticated', t);
    end loop;
end;
$$;

grant select (id, wallet_address, username, display_name, avatar_url, bio, followers_count, following_count, is_online, last_seen_at, created_at)
    on public.users to anon, authenticated;
grant select on public.posts, public.reposts, public.follows to anon, authenticated;

drop policy if exists users_public_read on public.users;
create policy users_public_read on public.users
    for select to anon, authenticated using (true);

drop policy if exists posts_public_read on public.posts;
create policy posts_public_read on public.posts
    for select to anon, authenticated using (visibility = 'public');

drop policy if exists reposts_public_read on public.reposts;
create policy reposts_public_read on public.reposts
    for select to anon, authenticated using (true);

drop policy if exists follows_public_read on public.follows;
create policy follows_public_read on public.follows
    for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- Storage buckets (public read, images only, 10 MB)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
    ('posts', 'posts', true, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
    ('avatars', 'avatars', true, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
