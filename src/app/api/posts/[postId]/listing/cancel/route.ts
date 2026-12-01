import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { isUsingLocalDb } from '@/lib/db';
import { getAuthenticatedUser } from '@/lib/api-auth';
import { deleteCache, deleteCacheByPrefix, CACHE_KEYS } from '@/lib/cache';
import { createNotification } from '@/lib/notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID_REASONS = new Set(['cancelled', 'expired']);

export async function POST(
  request: NextRequest,
  { params }: { params: { postId: string } }
) {
  try {
    const currentUser = await getAuthenticatedUser(request);

    if (!currentUser) {
      return NextResponse.json(
        { error: 'Unauthorized - Invalid token' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { listing_id, cancel_tx_hash = null, reason = null } = body;

    if (!listing_id || typeof listing_id !== 'string') {
      return NextResponse.json(
        { error: 'listing_id is required' },
        { status: 400 }
      );
    }

    if (cancel_tx_hash !== null && typeof cancel_tx_hash !== 'string') {
      return NextResponse.json(
        { error: 'cancel_tx_hash must be a string when provided' },
        { status: 400 }
      );
    }

    const normalizedReason = typeof reason === 'string' && VALID_REASONS.has(reason)
      ? reason
      : null;

    const useLocalDb = isUsingLocalDb();

    if (useLocalDb) {
      const { query } = await import('@/lib/db');

      const ownershipResult = await query(
        'SELECT user_id, nft_listing_id, nft_status FROM posts WHERE id = $1 LIMIT 1',
        [params.postId]
      );

      if (ownershipResult.rows.length === 0) {
        return NextResponse.json(
          { error: 'Post not found' },
          { status: 404 }
        );
      }

      const currentPost = ownershipResult.rows[0];
      if (currentPost.user_id !== currentUser.id && currentUser.role !== 'admin') {
        return NextResponse.json(
          { error: 'Forbidden - You can only cancel your own listings' },
          { status: 403 }
        );
      }

      if (currentPost.nft_listing_id && String(currentPost.nft_listing_id) !== listing_id) {
        return NextResponse.json(
          { error: 'listing_id does not match post listing' },
          { status: 409 }
        );
      }

      const updateResult = await query(
        `UPDATE posts
         SET nft_status = 'minted',
             nft_price = NULL,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [params.postId]
      );

      if (updateResult.rows.length === 0) {
        return NextResponse.json(
          { error: 'Failed to update post listing data' },
          { status: 500 }
        );
      }

      const postData = updateResult.rows[0];
      const userResult = await query(
        `SELECT id, username, display_name, avatar_url, wallet_address
         FROM users WHERE id = $1`,
        [postData.user_id]
      );

      const post = {
        ...postData,
        user: userResult.rows[0] || null,
      };

      if (normalizedReason === 'expired') {
        try {
          await createNotification({
            userId: currentUser.id,
            actorId: null,
            type: 'message',
            title: 'Listing expired',
            message: 'Your NFT listing expired and the NFT was returned to your wallet.',
            referenceType: 'post',
            referenceId: params.postId,
          });
        } catch (notifyError) {
          console.error('Failed to create listing expired notification:', notifyError);
        }
      }

      deleteCacheByPrefix(CACHE_KEYS.POSTS_FEED);
      deleteCacheByPrefix(`posts:user:${post.user_id}`);
      deleteCache(`post:${params.postId}`);

      return NextResponse.json({
        post,
        cancel_tx_hash,
        listing_id,
      });
    }

    const supabase = createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const { data: existingPost, error: existingPostError } = await supabase
      .from('posts')
      .select('id, user_id, nft_listing_id, nft_status')
      .eq('id', params.postId)
      .single();

    if (existingPostError || !existingPost) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    if (existingPost.user_id !== currentUser.id && currentUser.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden - You can only cancel your own listings' },
        { status: 403 }
      );
    }

    if (existingPost.nft_listing_id && String(existingPost.nft_listing_id) !== listing_id) {
      return NextResponse.json(
        { error: 'listing_id does not match post listing' },
        { status: 409 }
      );
    }

    const { data: updatedPost, error: updateError } = await supabase
      .from('posts')
      .update({
        nft_status: 'minted',
        nft_price: null,
      })
      .eq('id', params.postId)
      .select(
        `
          *,
          user:users!posts_user_id_fkey (
            id,
            username,
            display_name,
            avatar_url,
            wallet_address
          )
        `
      )
      .single();

    if (updateError || !updatedPost) {
      return NextResponse.json(
        { error: 'Failed to update post listing data' },
        { status: 500 }
      );
    }

    if (normalizedReason === 'expired') {
      try {
        await createNotification({
          userId: currentUser.id,
          actorId: null,
          type: 'message',
          title: 'Listing expired',
          message: 'Your NFT listing expired and the NFT was returned to your wallet.',
          referenceType: 'post',
          referenceId: params.postId,
        });
      } catch (notifyError) {
        console.error('Failed to create listing expired notification:', notifyError);
      }
    }

    deleteCacheByPrefix(CACHE_KEYS.POSTS_FEED);
    deleteCacheByPrefix(`posts:user:${updatedPost.user_id}`);
    deleteCache(`post:${params.postId}`);

    return NextResponse.json({
      post: updatedPost,
      cancel_tx_hash,
      listing_id,
    });
  } catch (error) {
    console.error('Error in POST /api/posts/[postId]/listing/cancel:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
