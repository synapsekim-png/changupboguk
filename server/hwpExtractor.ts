import zlib from 'node:zlib';
import AdmZip from 'adm-zip';
import * as CFB from 'cfb';

export interface HwpExtractResult {
  text: string;
  format: 'hwp-v5' | 'hwpx' | 'hwpml';
  fallbackImages: Array<{ name: string; mimeType: string; base64: string }>;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 120000);
}

function extractTextFromHwpXml(xml: string): string {
  const withStructure = xml
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<(?:[a-z0-9_-]+:)?lineBreak\s*\/?>/gi, '\n')
    .replace(/<(?:[a-z0-9_-]+:)?tab\s*\/?>/gi, '\t')
    .replace(/<\/(?:[a-z0-9_-]+:)?(?:tc|CELL)>/gi, '\t')
    .replace(/<\/(?:[a-z0-9_-]+:)?(?:p|P|tr|ROW)>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeXmlEntities(withStructure);
}

function toBuffer(blob: CFB.CFB$Blob): Buffer {
  return Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
}

function tryDecompressHwpStream(raw: Buffer, compressed: boolean): Buffer {
  if (!compressed) return raw;
  try {
    return zlib.inflateRawSync(raw);
  } catch {
    try {
      return zlib.inflateSync(raw);
    } catch {
      return raw;
    }
  }
}

function parseHwpSectionParaText(sectionBuf: Buffer): string {
  const chunks: string[] = [];
  let offset = 0;

  while (offset + 4 <= sectionBuf.length) {
    const header = sectionBuf.readUInt32LE(offset);
    offset += 4;

    const tagId = header & 0x3ff;
    let size = (header >>> 20) & 0xfff;
    if (size === 0xfff) {
      if (offset + 4 > sectionBuf.length) break;
      size = sectionBuf.readUInt32LE(offset);
      offset += 4;
    }

    if (size === 0 || offset + size > sectionBuf.length) {
      if (offset + size > sectionBuf.length) break;
      continue;
    }

    const payload = sectionBuf.subarray(offset, offset + size);
    offset += size;

    // HWPTAG_PARA_TEXT = HWPTAG_BEGIN (16) + 51 = 67
    if (tagId === 67) {
      let line = '';
      for (let i = 0; i + 1 < payload.length; i += 2) {
        const code = payload.readUInt16LE(i);
        if (code === 10 || code === 13) {
          line += '\n';
        } else if (code === 9) {
          line += '\t';
          i += 14; // 8 WCHAR total (current + 7 extra)
        } else if (code === 0 || code === 4) {
          // 1 WCHAR control (unusable / field end)
        } else if (code === 24) {
          line += '-';
        } else if (code === 30 || code === 31) {
          line += ' ';
        } else if (
          (code >= 1 && code <= 3) ||
          (code >= 5 && code <= 8) ||
          code === 11 ||
          code === 12 ||
          (code >= 14 && code <= 23)
        ) {
          // Extended/inline HWP control object (8 WCHAR = 16 bytes)
          i += 14;
        } else if (code >= 32) {
          line += String.fromCharCode(code);
        }
      }
      if (line.trim()) {
        chunks.push(line);
      }
    }
  }

  return chunks.join('\n');
}

function detectMimeFromExt(fileName: string): string | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return null;
}

function extractHwpx(buffer: Buffer): HwpExtractResult {
  const zip = new AdmZip(buffer);
  const entries = zip.getEntries();

  const sectionEntries = entries
    .filter((entry) => !entry.isDirectory && /^Contents\/section\d+\.xml$/i.test(entry.entryName))
    .sort((a, b) => {
      const na = parseInt(a.entryName.replace(/\D+/g, ''), 10) || 0;
      const nb = parseInt(b.entryName.replace(/\D+/g, ''), 10) || 0;
      return na - nb;
    });

  const sectionTexts = sectionEntries.map((entry) =>
    extractTextFromHwpXml(entry.getData().toString('utf8')),
  );
  let text = normalizeExtractedText(sectionTexts.join('\n\n'));

  if (text.length < 20) {
    const previewEntry = entries.find(
      (entry) => !entry.isDirectory && entry.entryName.toLowerCase() === 'preview/prvtext.txt',
    );
    if (previewEntry) {
      const prvText = normalizeExtractedText(previewEntry.getData().toString('utf8'));
      if (prvText.length > text.length) {
        text = prvText;
      }
    }
  }

  const fallbackImages: HwpExtractResult['fallbackImages'] = [];
  if (text.length < 250) {
    for (const entry of entries) {
      if (fallbackImages.length >= 2) break;
      if (entry.isDirectory || !/^BinData\//i.test(entry.entryName)) continue;
      const mimeType = detectMimeFromExt(entry.entryName);
      if (!mimeType) continue;
      const data = entry.getData();
      if (data.length < 1500 || data.length > 6 * 1024 * 1024) continue;
      fallbackImages.push({
        name: entry.entryName.split('/').pop() || 'hwpx-image.jpg',
        mimeType,
        base64: data.toString('base64'),
      });
    }
  }

  return { text, format: 'hwpx', fallbackImages };
}

function extractHwpV5(buffer: Buffer): HwpExtractResult {
  const container = CFB.read(buffer, { type: 'buffer' });
  const headerEntry = CFB.find(container, '/FileHeader') || CFB.find(container, 'FileHeader');

  let isCompressed = true;
  let isEncrypted = false;

  if (headerEntry?.content) {
    const hdrBuf = toBuffer(headerEntry.content);
    if (hdrBuf.length >= 40) {
      const flags = hdrBuf.readUInt32LE(36);
      isCompressed = (flags & 0x01) !== 0;
      isEncrypted = (flags & 0x02) !== 0;
    }
  }

  if (isEncrypted) {
    throw new Error('암호가 설정된 HWP 문서는 읽을 수 없습니다. 암호를 해제한 뒤 다시 첨부해 주세요.');
  }

  const sectionEntries: Array<{ idx: number; entry: CFB.CFB$Entry }> = [];
  for (let i = 0; i < container.FullPaths.length; i++) {
    const fullPath = container.FullPaths[i] || '';
    const match = /BodyText\/Section(\d+)$/i.exec(fullPath);
    if (match) {
      const entry = container.FileIndex[i];
      if (entry && entry.content) {
        sectionEntries.push({ idx: parseInt(match[1], 10) || 0, entry });
      }
    }
  }

  sectionEntries.sort((a, b) => a.idx - b.idx);

  const sectionTexts = sectionEntries.map(({ entry }) => {
    const decompressed = tryDecompressHwpStream(toBuffer(entry.content), isCompressed);
    return parseHwpSectionParaText(decompressed);
  });

  let text = normalizeExtractedText(sectionTexts.join('\n\n'));

  if (text.length < 20) {
    const prvEntry = CFB.find(container, '/PrvText') || CFB.find(container, 'PrvText');
    if (prvEntry?.content) {
      const prvRaw = toBuffer(prvEntry.content);
      const prvText = normalizeExtractedText(prvRaw.toString('utf16le'));
      if (prvText.length > text.length) {
        text = prvText;
      }
    }
  }

  const fallbackImages: HwpExtractResult['fallbackImages'] = [];
  if (text.length < 250) {
    for (let i = 0; i < container.FullPaths.length; i++) {
      if (fallbackImages.length >= 2) break;
      const fullPath = container.FullPaths[i] || '';
      if (!/BinData\//i.test(fullPath)) continue;
      const mimeType = detectMimeFromExt(fullPath);
      if (!mimeType) continue;
      const entry = container.FileIndex[i];
      if (!entry?.content) continue;
      const data = tryDecompressHwpStream(toBuffer(entry.content), isCompressed);
      if (data.length < 1500 || data.length > 6 * 1024 * 1024) continue;
      fallbackImages.push({
        name: fullPath.split('/').pop() || 'hwp-image.jpg',
        mimeType,
        base64: data.toString('base64'),
      });
    }
  }

  return { text, format: 'hwp-v5', fallbackImages };
}

export function isHwpFileNameOrMime(fileName = '', mimeType = ''): boolean {
  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  return (
    lowerName.endsWith('.hwp') ||
    lowerName.endsWith('.hwpx') ||
    lowerMime.includes('hwp') ||
    lowerMime.includes('haansoft') ||
    lowerMime.includes('hancom')
  );
}

export function extractTextFromHwpBuffer(buffer: Buffer, fileName = 'document.hwp'): HwpExtractResult {
  if (!buffer || buffer.length < 16) {
    throw new Error(`${fileName}: 유효한 한글(HWP/HWPX) 파일 데이터가 아닙니다.`);
  }

  const isZipMagic = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  const isCfbMagic =
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1;

  if (isZipMagic || (fileName.toLowerCase().endsWith('.hwpx') && !isCfbMagic)) {
    try {
      return extractHwpx(buffer);
    } catch (err) {
      if (isCfbMagic) {
        return extractHwpV5(buffer);
      }
      throw new Error(
        `${fileName}: HWPX 문서 분석에 실패했습니다 (${err instanceof Error ? err.message : '알 수 없는 오류'}).`,
      );
    }
  }

  if (isCfbMagic) {
    return extractHwpV5(buffer);
  }

  const headUtf8 = buffer.subarray(0, 400).toString('utf8').trimStart();
  if (headUtf8.startsWith('<?xml') || /<HWPML[\s>]/i.test(headUtf8)) {
    return {
      text: normalizeExtractedText(extractTextFromHwpXml(buffer.toString('utf8'))),
      format: 'hwpml',
      fallbackImages: [],
    };
  }

  throw new Error(
    `${fileName}: 지원되는 한글 문서 형식(.hwp 5.0 / .hwpx / HWPML)이 아닙니다. 파일이 손상되었거나 구버전(HWP 3.0)일 수 있습니다.`,
  );
}
