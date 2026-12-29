import { resolveBlockText } from './BlockNote.jsx';
import RichText from './RichText.jsx';

export default function BlockTable({ block, vars, workdir }) {
  const headers = Array.isArray(block?.headers) ? block.headers : [];
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const copyCode = block?.copyCode;
  const resolve = (value) => resolveBlockText(value, { vars, workdir });

  return (
    <div className="guide-block-table-card">
      {block?.title && (
        <p className="guide-block-table-title">
          <RichText text={resolve(block.title)} copyCode={copyCode} />
        </p>
      )}
      <div className="guide-block-table-wrap">
        <table className="guide-block-table">
          {headers.length > 0 && (
            <thead>
              <tr>
                {headers.map((header, index) => (
                  <th key={index} scope="col">
                    <RichText text={resolve(header)} copyCode={false} />
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {(Array.isArray(row) ? row : []).map((cell, cellIndex) => (
                  <td key={cellIndex}>
                    <RichText text={resolve(cell)} copyCode={copyCode} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block?.caption && (
        <p className="guide-block-table-caption">
          <RichText text={resolve(block.caption)} copyCode={copyCode} />
        </p>
      )}
    </div>
  );
}
