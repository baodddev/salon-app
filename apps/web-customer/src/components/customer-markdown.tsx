import { Fragment, ReactNode } from 'react';
import { Link } from 'react-router-dom';

function isSafeInternalPath(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !href.includes('\\');
}

function isSafeExternalUrl(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Render Markdown an toàn 100% bằng React node (KHÔNG dùng dangerouslySetInnerHTML).
 * Chịu được partial syntax khi đang streaming (**bold** hoặc [link](url) chưa đóng ngoặc).
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Fragment key={`${keyPrefix}-t-${idx++}`}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={`${keyPrefix}-c-${idx++}`} className="cc-code">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m) {
        const [, label, href] = m;
        if (isSafeInternalPath(href)) {
          nodes.push(
            <Link key={`${keyPrefix}-l-${idx++}`} to={href} className="cc-inline-link">
              {label}
            </Link>,
          );
        } else if (isSafeExternalUrl(href)) {
          nodes.push(
            <a
              key={`${keyPrefix}-a-${idx++}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="cc-inline-link"
            >
              {label}
            </a>,
          );
        } else {
          nodes.push(<Fragment key={`${keyPrefix}-u-${idx++}`}>{label}</Fragment>);
        }
      } else {
        nodes.push(<Fragment key={`${keyPrefix}-r-${idx++}`}>{token}</Fragment>);
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`${keyPrefix}-end`}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

export function SafeMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyIdx: number) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={`ul-${keyIdx}`} className="cc-list">
        {listItems.map((item, i) => (
          <li key={`li-${keyIdx}-${i}`}>{renderInline(item, `li-${keyIdx}-${i}`)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, i) => {
    const line = rawLine.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(i);
    if (!line.trim()) return;
    blocks.push(
      <p key={`p-${i}`} className="cc-paragraph">
        {renderInline(line, `p-${i}`)}
      </p>,
    );
  });
  flushList(lines.length);

  return <div className="cc-markdown">{blocks}</div>;
}
