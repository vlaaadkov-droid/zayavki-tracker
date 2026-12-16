import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  isUsingYandexProxy: () => false,
}));

import {
  ALLOWED_EXCEL_EXTENSIONS,
  MAX_UPLOAD_FILE_BYTES,
  validateUploadedFile,
} from '../services/invoiceFileStore';
import { sanitizeAvatarUrl, sanitizeExternalUrl } from '../utils/urlSecurity';

describe('Stage 4 perimeter security (XSS, URLs, file upload validation)', () => {
  it('sanitizeExternalUrl allows http/https and blocks javascript/data/vbscript XSS schemes', () => {
    expect(sanitizeExternalUrl('https://mail.yandex.ru/u2709/#inbox')).toBe(
      'https://mail.yandex.ru/u2709/#inbox'
    );
    expect(sanitizeExternalUrl('http://example.com/item?id=1')).toBe(
      'http://example.com/item?id=1'
    );
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('  JaVaScRiPt:alert(document.cookie) ')).toBeUndefined();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeExternalUrl('vbscript:msgbox(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('')).toBeUndefined();
  });

  it('sanitizeAvatarUrl allows raster data URLs and https, blocks SVG and javascript', () => {
    expect(sanitizeAvatarUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );
    expect(sanitizeAvatarUrl('https://cdn.example.com/avatar.webp')).toBe(
      'https://cdn.example.com/avatar.webp'
    );
    expect(sanitizeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe('');
    expect(sanitizeAvatarUrl('http://insecure.example.com/a.png')).toBe('');
    expect(sanitizeAvatarUrl('javascript:alert(1)')).toBe('');
  });

  it('validateUploadedFile checks real magic bytes, extension, MIME, and 10 MB limit', async () => {
    const pdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const validPdf = new File([pdfHeader], 'invoice.pdf', { type: 'application/pdf' });
    const resPdf = await validateUploadedFile(validPdf, validPdf.name);
    expect(resPdf).toEqual({ ext: 'pdf', mimeType: 'application/pdf' });

    const xlsxHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const validXlsx = new File([xlsxHeader], 'request.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const resXlsx = await validateUploadedFile(
      validXlsx,
      validXlsx.name,
      ALLOWED_EXCEL_EXTENSIONS
    );
    expect(resXlsx.ext).toBe('xlsx');

    const htmlFile = new File(['<script>alert(1)</script>'], 'xss.html', {
      type: 'text/html',
    });
    await expect(validateUploadedFile(htmlFile, htmlFile.name)).rejects.toThrow(
      /Недопустимый формат файла/
    );

    const spoofedPdf = new File(['<html>not a pdf</html>'], 'fake.pdf', {
      type: 'application/pdf',
    });
    await expect(validateUploadedFile(spoofedPdf, spoofedPdf.name)).rejects.toThrow(
      /Содержимое файла не соответствует/
    );

    const fakeOversizedBlob = {
      size: MAX_UPLOAD_FILE_BYTES + 1,
      type: 'application/pdf',
      slice: () => new Blob([pdfHeader]),
    } as unknown as Blob;
    await expect(validateUploadedFile(fakeOversizedBlob, 'huge.pdf')).rejects.toThrow(/10 МБ/);
  });
});
