// GET /api/social/thumb-proxy?url=<encoded>&platform=<p>&postId=<id>
// Proxies thumbnail images via our origin (CORS + Referer fix).
// On first successful fetch, persists the image to Supabase Storage and updates the DB
// so subsequent requests are served from our own infrastructure (never expires).
// If the CDN URL is expired (403/404/410), re-resolves from the original platform URL.
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { resolveSocialMedia } from '@/lib/social/resolvers';
import { parseSocialUrl } from '@/lib/social/platforms';
import { checkRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const maxDuration = 30;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const ALLOWED_HOSTS = [
  'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com',
  'muscdn.com', 'byteoversea.com', 'byteimg.com',
  'cdninstagram.com', 'fbcdn.net',
  'twimg.com',
  'ytimg.com', 'googlevideo.com',
  'tikwm.com',
];

const EXPIRED_STATUSES = new Set([400, 403, 404, 410]);

// Supabase Storage bucket + path for persisted thumbnails
const BUCKET = 'social-thumbnails';
const SUPABASE_HOST = process.env.NEXT_PUBLIC_SUPABASE_URL!;

// Blocks loopback, link-local, and RFC1918 private ranges to prevent SSRF
function isPrivateHost(hostname: string): boolean {
  if (hostname === 'localhost') return true;
  // IPv6 loopback
  if (hostname === '::1' || hostname === '[::1]') return true;
  const parts = hostname.split('.').map(Number);
  if (parts.length !== 4 || parts.some(isNaN)) return false;
  const [a, b] = parts;
  return (
    a === 127 ||                       // 127.0.0.0/8 loopback
    a === 10 ||                        // 10.0.0.0/8
    a === 0 ||                         // 0.0.0.0/8
    (a === 172 && b >= 16 && b <= 31) || // 172.16-31.0.0/12
    (a === 192 && b === 168) ||        // 192.168.0.0/16
    (a === 169 && b === 254)           // 169.254.0.0/16 link-local (cloud metadata)
  );
}

// SSRF fix: exact match or proper subdomain check (prevents evil-tiktokcdn.com bypass)
function isAllowedHost(url: string): boolean {
  try {
    const { hostname, protocol } = new URL(url);
    if (protocol !== 'https:') return false;
    if (isPrivateHost(hostname)) return false;
    return ALLOWED_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h));
  } catch {
    return false;
  }
}

// SSRF fix: parse URL and compare hostname exactly (prevents startsWith bypass)
function isSupabaseUrl(url: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(SUPABASE_HOST);
    return target.protocol === 'https:' && target.hostname === base.hostname;
  } catch {
    return false;
  }
}

function refererFor(platform: string): string {
  switch (platform) {
    case 'tiktok': return 'https://www.tiktok.com/';
    case 'instagram': return 'https://www.instagram.com/';
    case 'twitter': return 'https://twitter.com/';
    case 'youtube': return 'https://www.youtube.com/';
    default: return '';
  }
}

function extFromContentType(ct: string): string {
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  return 'jpg';
}

async function fetchCdnImage(url: string, platform: string): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  if (!isAllowedHost(url)) return null;
  const headers: Record<string, string> = { 'User-Agent': UA, Accept: 'image/*,*/*' };
  const ref = refererFor(platform);
  if (ref) headers.Referer = ref;

  try {
    const upstream = await fetch(url, { headers, redirect: 'manual' });
    // Follow redirects only if Location stays on an allowed host
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      if (!location || !isAllowedHost(location)) return null;
      return fetchCdnImage(location, platform);
    }
    if (EXPIRED_STATUSES.has(upstream.status)) return null;
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const body = await upstream.arrayBuffer();
    return { body, contentType };
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ensureBucket(supabase: any): Promise<void> {
  const { error } = await supabase.storage.createBucket(BUCKET, { public: true });
  if (error && !error.message.includes('already exists')) {
    console.warn('thumb-proxy: bucket create error', error.message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function persistToStorage(
  supabase: any,
  postId: string,
  body: ArrayBuffer,
  contentType: string,
): Promise<string | null> {
  await ensureBucket(supabase);
  const ext = extFromContentType(contentType);
  const path = `${postId}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType, upsert: true });

  if (error) return null;

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl ?? null;
}

function imageResponse(body: ArrayBuffer, contentType: string): Response {
  const headers = new Headers({
    'Content-Type': contentType,
    'Content-Length': String(body.byteLength),
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Origin': '*',
  });
  return new Response(body, { status: 200, headers });
}

export async function GET(req: NextRequest): Promise<Response> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const rl = checkRateLimit(`thumb-proxy:${ip}`, { max: 120, windowMs: 60_000 });
  if (!rl.allowed) return new Response(null, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } });

  const { searchParams } = new URL(req.url);
  const target = searchParams.get('url');
  const platform = searchParams.get('platform') || '';
  const postId = searchParams.get('postId') || '';

  if (!target) return NextResponse.json({ error: 'url manquant' }, { status: 400 });

  const supabase = postId
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { db: { schema: 'ilmify' } },
      )
    : null;

  // 1. If already a Supabase URL, proxy it directly (shouldn't need Referer tricks)
  if (isSupabaseUrl(target)) {
    try {
      const res = await fetch(target, { redirect: 'manual' });
      if (res.ok) {
        const ct = res.headers.get('content-type') || 'image/jpeg';
        const buf = await res.arrayBuffer();
        return imageResponse(buf, ct);
      }
    } catch { /* fall through */ }
  }

  // 2. Try the CDN URL with proper Referer
  const fetched = await fetchCdnImage(target, platform);

  if (fetched) {
    // Persist to Supabase Storage in background so the URL never expires again
    if (supabase && postId) {
      void (async () => {
        const publicUrl = await persistToStorage(supabase, postId, fetched.body, fetched.contentType);
        if (publicUrl) {
          await supabase
            .from('social_posts')
            .update({ thumbnail_url: publicUrl, updated_at: new Date().toISOString() })
            .eq('id', postId);
        }
      })();
    }
    return imageResponse(fetched.body, fetched.contentType);
  }

  // 3. CDN URL expired — re-resolve from platform if postId available
  if (!supabase || !postId) return new Response(null, { status: 404 });

  const { data: post } = await supabase
    .from('social_posts')
    .select('url, platform, external_id')
    .eq('id', postId)
    .single();

  if (!post) return new Response(null, { status: 404 });

  const parsed = parseSocialUrl(post.url);
  const resolved = await resolveSocialMedia(
    post.platform as Parameters<typeof resolveSocialMedia>[0],
    parsed?.canonicalUrl ?? post.url,
    post.external_id ?? undefined,
  );

  if (!resolved?.thumbnailUrl) return new Response(null, { status: 404 });

  const freshFetch = await fetchCdnImage(resolved.thumbnailUrl, platform);
  if (!freshFetch) return new Response(null, { status: 404 });

  // Persist fresh thumbnail to Supabase Storage
  void (async () => {
    const publicUrl = await persistToStorage(supabase, postId, freshFetch.body, freshFetch.contentType);
    await supabase
      .from('social_posts')
      .update({
        thumbnail_url: publicUrl ?? resolved.thumbnailUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', postId);
  })();

  return imageResponse(freshFetch.body, freshFetch.contentType);
}
