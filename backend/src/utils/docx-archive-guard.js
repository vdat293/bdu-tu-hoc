import zlib from 'node:zlib';

export const DEFAULT_MAX_DOCX_ENTRIES = 1000;
export const DEFAULT_MAX_DOCX_TOTAL_BYTES = 80 * 1024 * 1024;
export const DEFAULT_MAX_DOCX_XML_BYTES = 20 * 1024 * 1024;
export const DEFAULT_MAX_COMPRESSION_RATIO = 100;
const MIN_RATIO_CHECK_BYTES = 1 * 1024 * 1024;

function limitError(message, status = 413, code = 'DOCX_LIMIT_EXCEEDED') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Đọc nội dung một entry trong AdmZip với giới hạn dung lượng giải nén cứng
 * ở tầng zlib C++ (maxOutputLength) để chặn zip bomb kể cả khi header giả mạo.
 */
export function readDocxEntryBufferBounded(entry, maxBytes) {
  if (!entry) return null;
  const declaredSize = Number(entry.header?.size);
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    throw limitError('Thành phần trong file Word vượt quá giới hạn giải nén an toàn.');
  }

  const method = entry.header?.method ?? 0;
  if (method === 0) {
    const data = entry.getData();
    if (data.length > maxBytes) {
      throw limitError('Thành phần trong file Word vượt quá giới hạn giải nén an toàn.');
    }
    return data;
  }

  if (method === 8) {
    const compressed = typeof entry.getCompressedData === 'function' ? entry.getCompressedData() : null;
    if (!compressed || compressed.length === 0) {
      const data = entry.getData();
      if (data.length > maxBytes) {
        throw limitError('Thành phần trong file Word vượt quá giới hạn giải nén an toàn.');
      }
      return data;
    }
    try {
      const inflated = zlib.inflateRawSync(compressed, { maxOutputLength: maxBytes });
      if (inflated.length > maxBytes) {
        throw limitError('Thành phần trong file Word vượt quá giới hạn giải nén an toàn.');
      }
      return inflated;
    } catch (err) {
      if (err?.code === 'DOCX_LIMIT_EXCEEDED') throw err;
      if (err?.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) {
        throw limitError('File Word vượt quá giới hạn dung lượng giải nén an toàn (nghi ngờ zip bomb).');
      }
      throw err;
    }
  }

  throw limitError('Phương thức nén trong file Word không được hỗ trợ.', 400, 'DOCX_UNSUPPORTED_METHOD');
}

/**
 * Kiểm tra an toàn toàn bộ archive DOCX trước khi phân tích XML/render preview:
 * - Giới hạn số lượng entry
 * - Chặn path traversal trong tên entry
 * - Giới hạn tổng dung lượng giải nén khai báo & thực tế
 * - Chặn tỷ lệ nén bất thường (zip bomb)
 * - Giải nén có chặn cứng maxOutputLength cho mọi entry XML/rels
 */
export function assertSafeDocxArchive(archive, options = {}) {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_DOCX_ENTRIES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_DOCX_TOTAL_BYTES;
  const maxXmlBytes = options.maxXmlBytes ?? DEFAULT_MAX_DOCX_XML_BYTES;
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO;

  const entries = archive.getEntries();
  if (entries.length > maxEntries) {
    throw limitError(`File Word chứa quá nhiều thành phần nén (tối đa ${maxEntries}).`);
  }

  let declaredTotalBytes = 0;
  let actualTotalBytes = 0;

  for (const entry of entries) {
    const name = String(entry.entryName || '');
    if (name.includes('\0') || name.startsWith('/') || name.startsWith('\\') || /(^|[\\/])\.\.([\\/]|$)/.test(name)) {
      throw limitError('File Word chứa đường dẫn nén không hợp lệ.', 400, 'DOCX_INVALID_PATH');
    }
    if (entry.isDirectory) continue;

    const declaredSize = Math.max(0, Number(entry.header?.size) || 0);
    const compressedSize = Math.max(0, Number(entry.header?.compressedSize) || 0);
    const isXmlOrRels = /\.(xml|rels)$/i.test(name);

    if (isXmlOrRels && declaredSize > maxXmlBytes) {
      throw limitError('Nội dung XML trong file Word vượt quá giới hạn dung lượng an toàn.');
    }
    declaredTotalBytes += declaredSize;
    if (declaredTotalBytes > maxTotalBytes) {
      throw limitError('Dung lượng giải nén của file Word vượt quá giới hạn an toàn.');
    }
    if (declaredSize >= MIN_RATIO_CHECK_BYTES && compressedSize > 0 && declaredSize / compressedSize > maxCompressionRatio) {
      throw limitError('File Word có tỷ lệ nén bất thường (nghi ngờ zip bomb).');
    }

    if (isXmlOrRels) {
      const remainingTotal = maxTotalBytes - actualTotalBytes;
      const entryCap = Math.min(maxXmlBytes, Math.max(0, remainingTotal));
      const inflated = readDocxEntryBufferBounded(entry, entryCap);
      const actualSize = inflated ? inflated.length : 0;
      if (actualSize >= MIN_RATIO_CHECK_BYTES && compressedSize > 0 && actualSize / compressedSize > maxCompressionRatio) {
        throw limitError('File Word có tỷ lệ nén bất thường (nghi ngờ zip bomb).');
      }
      actualTotalBytes += actualSize;
      if (actualTotalBytes > maxTotalBytes) {
        throw limitError('Dung lượng giải nén của file Word vượt quá giới hạn an toàn.');
      }
    } else {
      actualTotalBytes += declaredSize;
      if (actualTotalBytes > maxTotalBytes) {
        throw limitError('Dung lượng giải nén của file Word vượt quá giới hạn an toàn.');
      }
    }
  }

  return true;
}
