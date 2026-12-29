import CopyButton from './BlockCopy.jsx';
import { resolveBlockText } from './BlockNote.jsx';
import RichText from './RichText.jsx';

// Prefix only local blocks; remote Linux and CloudShell never use this path.
function withLocalDirectoryPrefix(text, block, workdir) {
  if (!block?.localDirectory || !workdir) return text;
  if (block.lang === 'zsh') {
    const quoted = `'${String(workdir).replaceAll("'", "'\\''")}'`;
    return `cd -- ${quoted} &&\n${text}`;
  }
  const target = String(workdir).replace(/"/g, '');
  if (!target) return text;
  const joiner = block?.lang === 'cmd' ? ' && ^' : ' &&';
  return `cd /d "${target}"${joiner}\n${text}`;
}

export default function BlockCode({ block, workdir, vars }) {
  const resolvedVars = { ...vars, SITE_ORIGIN: window.location.origin };
  const text = withLocalDirectoryPrefix(resolveBlockText(block?.text, {
    vars: resolvedVars, workdir
  }), block, workdir);
  const label = block?.label ? resolveBlockText(block.label, { vars: resolvedVars, workdir }) : '';
  const caption = block?.caption ? resolveBlockText(block.caption, { vars: resolvedVars, workdir }) : '';
  const error = block?.errorVar && vars?.[block.errorVar];
  if (error) return <p className="guide-block-note is-warn" role="status">{label} · {error}</p>;
  const copyLabel = block?.copyLabel || 'Sao chép lệnh';
  const code = <pre className="guide-block-code-pre" tabIndex={0}><code>{text}</code></pre>;
  return (
    <div className="guide-block-code">
      {(label || block?.lang) && (
        <div className="guide-block-code-head">
          {label && <span className="guide-block-code-label">{label}</span>}
          {block?.lang && <span className="guide-block-code-lang">{block.lang}</span>}
          <span className="guide-block-code-spacer" />
          <CopyButton text={text} label={copyLabel} />
        </div>
      )}
      {block?.collapseCode ? <details><summary>Xem lệnh trước khi chạy</summary>{code}</details> : code}
      {!label && !block?.lang && (
        <div className="guide-block-code-foot">
          <CopyButton text={text} label={copyLabel} />
        </div>
      )}
      {caption && (
        <p className="guide-block-code-caption">
          <RichText text={caption} copyCode={block?.copyCode} />
        </p>
      )}
    </div>
  );
}
