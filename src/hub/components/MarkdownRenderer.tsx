import React from 'react';

interface MarkdownRendererProps {
  content: string;
  onClickSourceId?: (docId: number) => void;
  className?: string;
}

function renderInline(text: string, onClickSourceId?: (docId: number) => void): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  // Match [SOURCE #12], [S12], **bold**, `code`
  const tokenRegex = /(\[SOURCE\s*#(\d+)\]|\[S(\d+)\]|\*\*([^*]+)\*\*|`([^`]+)`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const sourceNum = match[2] || match[3];
    if (sourceNum) {
      const idNum = Number(sourceNum);
      parts.push(
        <button
          key={`src-${keyCounter++}`}
          type="button"
          onClick={() => onClickSourceId?.(idNum)}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-[#EEF2FF] text-[#2F55FA] text-[11px] font-medium hover:bg-[#E0E7FF] transition-colors cursor-pointer align-baseline tabular-nums"
        >
          [{idNum}]
        </button>,
      );
    } else if (match[4]) {
      parts.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-slate-900">
          {match[4]}
        </strong>,
      );
    } else if (match[5]) {
      parts.push(
        <code
          key={`c-${keyCounter++}`}
          className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[12px] break-words"
        >
          {match[5]}
        </code>,
      );
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  const stripped = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  onClickSourceId,
  className = '',
}) => {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="py-2 px-3 font-medium whitespace-nowrap">
                    {renderInline(h, onClickSourceId)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/60">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 align-top leading-relaxed text-slate-700 tabular-nums">
                      {renderInline(r[cIdx] ?? '', onClickSourceId)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'text-base font-semibold text-slate-900 mt-4 mb-1.5 break-words'
          : level === 2
            ? 'text-sm font-semibold text-slate-900 mt-3 mb-1 break-words'
            : 'text-[13px] font-semibold text-slate-800 mt-2.5 mb-1 break-words';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {renderInline(text, onClickSourceId)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-slate-700 my-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed break-words">
              {renderInline(item, onClickSourceId)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-slate-700 my-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed break-words">
              {renderInline(item, onClickSourceId)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="text-slate-700 leading-relaxed break-words my-1.5">
        {renderInline(paraLines.join(' '), onClickSourceId)}
      </p>,
    );
  }

  return <div className={`text-[13px] space-y-1 ${className}`}>{blocks}</div>;
};
