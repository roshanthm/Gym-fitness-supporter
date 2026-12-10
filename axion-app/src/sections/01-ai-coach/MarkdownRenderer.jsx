import React from 'react';

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInline(text, keyPrefix = 'in') {
  if (!text) return null;
  const nodes = [];
  let remaining = String(text);
  let idx = 0;

  // Tokenize inline code, links, bold, and italic safely without HTML injection
  const tokenRegex =
    /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_)/;

  while (remaining.length > 0) {
    const match = tokenRegex.exec(remaining);
    if (!match) {
      nodes.push(remaining);
      break;
    }

    if (match.index > 0) {
      nodes.push(remaining.slice(0, match.index));
    }

    const tok = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-white/10 text-[#FFB380] font-mono text-[0.9em]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (linkMatch && isSafeHttpUrl(linkMatch[2].trim())) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#FF8547] underline underline-offset-2 hover:text-white transition-colors"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(linkMatch ? linkMatch[1] : tok);
      }
    } else if (
      (tok.startsWith('**') && tok.endsWith('**')) ||
      (tok.startsWith('__') && tok.endsWith('__'))
    ) {
      nodes.push(
        <strong key={key} className="font-bold text-white">
          {renderInline(tok.slice(2, -2), `${key}-b`)}
        </strong>
      );
    } else if (
      (tok.startsWith('*') && tok.endsWith('*')) ||
      (tok.startsWith('_') && tok.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic text-white/90">
          {renderInline(tok.slice(1, -1), `${key}-i`)}
        </em>
      );
    } else {
      nodes.push(tok);
    }

    remaining = remaining.slice(match.index + tok.length);
  }

  return nodes;
}

function parseListBlock(lines, startIdx) {
  const items = [];
  let i = startIdx;
  const firstLine = lines[i];
  const baseIndent = firstLine.match(/^(\s*)/)[1].length;
  const isOrdered = /^\s*\d+\.\s+/.test(firstLine);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) break;
    const indent = line.match(/^(\s*)/)[1].length;
    const bulletMatch = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numMatch = /^\s*\d+\.\s+(.*)$/.exec(line);

    if (!bulletMatch && !numMatch) break;

    if (indent > baseIndent) {
      const nested = parseListBlock(lines, i);
      if (items.length > 0) {
        items[items.length - 1].children.push(nested.node);
      }
      i = nested.nextIdx;
      continue;
    }

    if (indent < baseIndent) break;

    const currentOrdered = Boolean(numMatch);
    if (currentOrdered !== isOrdered && items.length > 0) break;

    items.push({
      text: (numMatch ? numMatch[1] : bulletMatch[1]).trim(),
      children: [],
    });
    i += 1;
  }

  const ListTag = isOrdered ? 'ol' : 'ul';
  const listClass = isOrdered
    ? 'list-decimal pl-5 space-y-1.5 text-[13.5px] leading-[1.6] text-white/88'
    : 'list-disc pl-5 space-y-1.5 text-[13.5px] leading-[1.6] text-white/88 marker:text-[#FF6A1A]';

  const node = (
    <ListTag key={`list-${startIdx}`} className={listClass}>
      {items.map((item, idx) => (
        <li key={idx} className="break-words">
          <span>{renderInline(item.text, `li-${startIdx}-${idx}`)}</span>
          {item.children.length > 0 && <div className="mt-1.5">{item.children}</div>}
        </li>
      ))}
    </ListTag>
  );

  return { node, nextIdx: i };
}

function isTableDivider(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\||\|$/g, '').split('|');
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());
}

export default function MarkdownRenderer({ content }) {
  if (!content) return null;
  const lines = String(content).replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <div
          key={`code-${i}`}
          className="rounded-xl bg-[#070f18] border border-white/10 overflow-x-auto my-2"
        >
          {lang && (
            <div className="px-3 py-1 border-b border-white/[0.08] text-[10px] font-mono uppercase tracking-wider text-white/50">
              {lang}
            </div>
          )}
          <pre className="p-3 text-[12px] font-mono text-white/90 leading-relaxed whitespace-pre">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'text-[17px] font-extrabold text-white tracking-tight mt-2 mb-1'
          : level === 2
          ? 'text-[15.5px] font-extrabold text-white tracking-tight mt-3 mb-1'
          : level === 3
          ? 'text-[14px] font-bold text-[#FFB380] mt-2.5 mb-1'
          : 'text-[13px] font-bold text-white/95 mt-2 mb-0.5';
      const Tag = `h${Math.min(4, level)}`;
      blocks.push(
        <Tag key={`h-${i}`} className={cls}>
          {renderInline(text, `h-${i}`)}
        </Tag>
      );
      i += 1;
      continue;
    }

    // Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableDivider(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="w-full overflow-x-auto rounded-xl border border-white/12 bg-[#070f18]/70 my-2"
        >
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-white/12 bg-white/[0.04]">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2 font-bold text-white/95 whitespace-nowrap"
                  >
                    {renderInline(h, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="border-b border-white/[0.06] last:border-b-0"
                >
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-white/82 align-top">
                      {renderInline(row[cIdx] || '', `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="border-l-2 border-[#FF6A1A] pl-3 py-0.5 text-[13px] text-white/80 italic my-1.5"
        >
          {renderInline(quoteLines.join(' '), `bq-${i}`)}
        </blockquote>
      );
      continue;
    }

    // Bullet or Numbered List
    if (/^\s*([-*•]|\d+\.)\s+/.test(line)) {
      const { node, nextIdx } = parseListBlock(lines, i);
      blocks.push(node);
      i = nextIdx;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="border-white/10 my-2.5" />);
      i += 1;
      continue;
    }

    // Paragraph (consume consecutive non-special lines)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const cTrim = cur.trim();
      if (
        !cTrim ||
        cTrim.startsWith('```') ||
        /^(#{1,4})\s+/.test(cTrim) ||
        /^\s*([-*•]|\d+\.)\s+/.test(cur) ||
        cTrim.startsWith('>') ||
        (cTrim.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cTrim);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${i}`} className="text-[13.5px] leading-[1.65] text-white/88 break-words">
          {renderInline(paraLines.join(' '), `p-${i}`)}
        </p>
      );
    }
  }

  return <div className="space-y-2.5 min-w-0">{blocks}</div>;
}
