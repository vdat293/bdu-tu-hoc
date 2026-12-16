import { createContext, Fragment, useContext, useEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from './BlockCopy.jsx';

export const InlineCopyContext = createContext(null);

const INLINE_TOKEN_PATTERN = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|\*\*[\s\S]+?\*\*)/g;
const LINK_PATTERN = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/;

function CopyInlineCode({ value }) {
  const [state, setState] = useState('idle');
  const timerRef = useRef(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(value);
    setState(ok ? 'done' : 'error');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setState('idle'), 2000);
  };

  const title = state === 'done'
    ? `Đã sao chép ${value}`
    : state === 'error'
      ? `Không thể sao chép ${value}`
      : `Nhấn để sao chép: ${value}`;

  return (
    <button
      type="button"
      className={`guide-inline-copy is-${state}`}
      onClick={handleCopy}
      title={title}
      aria-label={state === 'idle' ? `Sao chép ${value}` : title}
    >
      <code>{value}</code>
      {state === 'error' && <span role="alert">Không thể sao chép</span>}
    </button>
  );
}

function renderSegments(input, { copyCode, insideLink, vars }, keyPrefix) {
  const text = String(input ?? '');
  if (!text) return null;

  const nodes = [];
  let lastIndex = 0;
  let matchIndex = 0;
  const regex = new RegExp(INLINE_TOKEN_PATTERN.source, 'g');
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${matchIndex++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      const code = token.slice(1, -1).replace(/\{\{(\w+)\}\}/g, (raw, name) => vars?.[name] ?? raw);
      if (copyCode && !insideLink) {
        nodes.push(<CopyInlineCode key={key} value={code} />);
      } else {
        nodes.push(<code key={key} className="guide-inline-code">{code}</code>);
      }
    } else if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={key}>
          {renderSegments(inner, { copyCode, insideLink, vars }, `${key}-b`)}
        </strong>
      );
    } else {
      const linkMatch = token.match(LINK_PATTERN);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (insideLink) {
          nodes.push(label);
        } else {
          nodes.push(
            <a
              key={key}
              className="guide-inline-link"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {renderSegments(label, { copyCode: false, insideLink: true }, `${key}-l`)}
            </a>
          );
        }
      } else {
        nodes.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.map((node, index) => (
    typeof node === 'string' ? <Fragment key={`${keyPrefix}-t-${index}`}>{node}</Fragment> : node
  ));
}

export default function RichText({ text, copyCode: override }) {
  const vars = useContext(InlineCopyContext);
  const copyCode = override ?? (vars !== null);
  const content = String(text ?? '');
  if (!content) return null;
  const lines = content.split('\n');
  if (lines.length === 1) {
    return <>{renderSegments(content, { copyCode, insideLink: false, vars }, 'rt')}</>;
  }
  return (
    <>
      {lines.map((line, index) => (
        <Fragment key={`line-${index}`}>
          {index > 0 && <br />}
          {renderSegments(line, { copyCode, insideLink: false, vars }, `rt-${index}`)}
        </Fragment>
      ))}
    </>
  );
}
