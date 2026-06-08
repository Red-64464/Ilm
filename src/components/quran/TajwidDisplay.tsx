'use client';

import { useMemo } from 'react';

const API_CLASS_COLORS: Record<string, string> = {
  ham_wasl: '#94a3b8',
  laam_shamsiyah: '#f59e0b',
  madda_normal: '#ef4444',
  madda_permissible: '#f97316',
  madda_necessary: '#dc2626',
  madda_obligatory: '#b91c1c',
  qalaqah: '#ec4899',
  ikhafa: '#22c55e',
  ikhafa_shafawi: '#16a34a',
  idgham_ghunnah: '#0ea5e9',
  idgham_wo_ghunnah: '#2563eb',
  idgham_shafawi: '#06b6d4',
  idgham_mutajanisayn: '#38bdf8',
  idgham_mutaqaribayn: '#60a5fa',
  iqlab: '#a855f7',
  ghunnah: '#10b981',
  slnt: '#64748b',
};

interface TajwidDisplayProps {
  text: string;
  fontSize?: number;
  enabled?: boolean;
}

interface TajwidSegment {
  text: string;
  apiClass: string | null;
}

function decodeHtmlEntity(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripHtml(value: string): string {
  return decodeHtmlEntity(value.replace(/<[^>]+>/g, ''));
}

function parseQuranComTajwid(text: string): TajwidSegment[] {
  const segments: TajwidSegment[] = [];
  const tagRe = /<(tajweed|span)\s+class=(?:"([^"]+)"|'([^']+)'|([^\s>]+))>(.*?)<\/\1>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: stripHtml(text.slice(lastIndex, match.index)), apiClass: null });
    }

    const tag = match[1];
    const apiClass = match[2] || match[3] || match[4] || null;
    const content = stripHtml(match[5] || '');

    if (tag === 'tajweed' && apiClass && content) {
      segments.push({ text: content, apiClass });
    } else if (tag === 'span' && apiClass !== 'end' && content) {
      segments.push({ text: content, apiClass });
    }

    lastIndex = tagRe.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ text: stripHtml(text.slice(lastIndex)), apiClass: null });
  }

  return segments.filter((segment) => segment.text.length > 0);
}

export default function TajwidDisplay({
  text,
  fontSize = 1.75,
  enabled = true,
}: TajwidDisplayProps) {
  const segments = useMemo(
    () => (enabled ? parseQuranComTajwid(text) : [{ text: stripHtml(text), apiClass: null }]),
    [text, enabled],
  );

  return (
    <p
      dir="rtl"
      lang="ar"
      style={{
        fontFamily: 'var(--font-arabic)',
        fontSize: `${fontSize}rem`,
        lineHeight: 2.2,
        color: 'var(--text-primary)',
        margin: 0,
      }}
    >
      {segments.map((segment, index) => {
        if (!segment.apiClass) return <span key={index}>{segment.text}</span>;

        const color = API_CLASS_COLORS[segment.apiClass] || 'var(--accent)';
        return (
          <span
            key={index}
            style={{
              color,
              textShadow: `0 0 8px ${color === 'var(--accent)' ? 'rgba(46,158,140,0.2)' : `${color}33`}`,
            }}
            title={`Classe API Quran.com : ${segment.apiClass}`}
          >
            {segment.text}
          </span>
        );
      })}
    </p>
  );
}
