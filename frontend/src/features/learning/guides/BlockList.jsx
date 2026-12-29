import { resolveBlockText } from './BlockNote.jsx';
import RichText from './RichText.jsx';

export default function BlockList({ block, vars, workdir }) {
  const items = Array.isArray(block?.items) ? block.items : [];
  const copyCode = block?.copyCode;
  const ListTag = block?.ordered ? 'ol' : 'ul';
  const resolve = (value) => resolveBlockText(value, { vars, workdir });

  return (
    <div className="guide-block-list">
      {block?.title && (
        <p className="guide-block-list-title">
          <RichText text={resolve(block.title)} copyCode={copyCode} />
        </p>
      )}
      {block?.intro && (
        <p className="guide-block-list-intro">
          <RichText text={resolve(block.intro)} copyCode={copyCode} />
        </p>
      )}
      {items.length > 0 && (
        <ListTag className="guide-block-list-items" start={block.ordered ? block.start : undefined}>
          {items.map((item, index) => {
            const isObject = item && typeof item === 'object' && !Array.isArray(item);
            const text = isObject ? item.text : item;
            const subitems = isObject && Array.isArray(item.subitems) ? item.subitems : [];
            return (
              <li key={index}>
                <RichText text={resolve(text)} copyCode={copyCode} />
                {subitems.length > 0 && (
                  <ul className="guide-block-list-sub">
                    {subitems.map((sub, subIndex) => (
                      <li key={subIndex}>
                        <RichText text={resolve(sub)} copyCode={copyCode} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ListTag>
      )}
    </div>
  );
}
