// HadeethEnc API

const HADEETHENC_BASE = 'https://hadeethenc.com/api/v1';

function timedFetch(url: string, ms = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t));
}

export interface HadeethCategory {
  id: string;
  title: string;
  hadeeths_count: string;
  parent_id: string | null;
}

export interface HadeethListItem {
  id: string;
  title: string;
  translations: string[];
}

export interface HadeethDetail {
  id: string;
  title: string;
  hadeeth: string;
  attribution: string;
  grade: string;
  explanation: string;
  hints: string[];
  categories: string[];
  translations: string[];
  words_meanings: { word: string; meaning: string }[];
  reference: string;
}

export async function getRootCategories(language = 'fr'): Promise<HadeethCategory[]> {
  const res = await timedFetch(
    `${HADEETHENC_BASE}/categories/roots/?language=${encodeURIComponent(language)}`,
  );
  if (!res.ok) throw new Error(`HadeethEnc API error: ${res.status}`);
  return res.json();
}

export async function getCategories(language = 'fr'): Promise<HadeethCategory[]> {
  const res = await timedFetch(
    `${HADEETHENC_BASE}/categories/list/?language=${encodeURIComponent(language)}`,
  );
  if (!res.ok) throw new Error(`HadeethEnc API error: ${res.status}`);
  return res.json();
}

export async function getHadithsByCategory(
  categoryId: string,
  language = 'fr',
  page = 1,
  perPage = 20,
): Promise<{ data: HadeethListItem[] }> {
  const res = await timedFetch(
    `${HADEETHENC_BASE}/hadeeths/list/?language=${encodeURIComponent(language)}&category_id=${encodeURIComponent(categoryId)}&page=${page}&per_page=${perPage}`,
  );
  if (!res.ok) throw new Error(`HadeethEnc API error: ${res.status}`);
  const data = await res.json();
  if (Array.isArray(data)) return { data };
  return data;
}

export async function getHadithDetail(
  hadithId: string,
  language = 'fr',
): Promise<HadeethDetail> {
  const res = await timedFetch(
    `${HADEETHENC_BASE}/hadeeths/one/?language=${encodeURIComponent(language)}&id=${encodeURIComponent(hadithId)}`,
  );
  if (!res.ok) throw new Error(`HadeethEnc API error: ${res.status}`);
  return res.json();
}
