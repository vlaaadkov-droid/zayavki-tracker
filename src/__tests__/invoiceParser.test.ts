import { describe, expect, it } from 'vitest';
import {
  extractInvoiceAmount,
  extractInvoiceNumber,
  parseInvoiceFile,
  parseInvoiceText,
} from '../services/invoiceParser';

describe('invoiceParser', () => {
  it('распознаёт стандартный счёт 1С с номером, суммой и отбрасывает ИНН/КПП/НДС', () => {
    const sample1C = `
      ООО "ЭТМ"
      ИНН 7810000001 КПП 781001001 БИК 044030653
      Счет на оплату № УТ-004812 от 15 ноября 2026 г.
      1 Автоматический выключатель 12 шт 1 850,00 22 200,00
      2 Анкер-болт 4 уп 4 750,12 19 000,50
      Итого: 41 200,50
      В том числе НДС (20%): 6 866,75
      Всего к оплате: 41 200,50
    `;

    const parsed = parseInvoiceText(sample1C, 'Счет_ЭТМ.pdf');
    expect(parsed.hasTextLayer).toBe(true);
    expect(parsed.invoiceNumber).toBe('УТ-004812');
    expect(parsed.invoiceAmount).toBe(41200.5);
  });

  it('распознаёт строку "Всего наименований N, на сумму ..." и дробный номер счёта', () => {
    const text = `
      Поставщик: ООО ВсеИнструменты.ру
      Счёт № 912/2 от 01.11.2026
      Всего наименований 5, на сумму 128 950,00 руб.
    `;

    expect(extractInvoiceNumber(text)).toBe('912/2');
    expect(extractInvoiceAmount(text)).toBe(128950);
  });

  it('распознаёт Счет-договор и Итого с НДС', () => {
    const text = `
      Счет-договор № СЧ-77 от 20.10.2026
      Сумма без налога: 12 500.00
      Сумма НДС 20%: 2 500.00
      Итого с НДС 15 000.00
    `;

    expect(extractInvoiceNumber(text)).toBe('СЧ-77');
    expect(extractInvoiceAmount(text)).toBe(15000);
  });

  it('при пустом текстовом слое (скан PDF) берёт номер счёта из имени файла и ставит hasTextLayer=false', () => {
    const parsed = parseInvoiceText('   ', 'Счет_на_оплату_4812_от_12.11.2026.pdf');
    expect(parsed.hasTextLayer).toBe(false);
    expect(parsed.invoiceNumber).toBe('4812');
    expect(parsed.invoiceAmount).toBeUndefined();
  });

  it('игнорирует строку "В том числе НДС" при отсутствии "Всего к оплате"', () => {
    const text = `
      Счёт № 105-А от 10.11.2026
      Итого: 24 000,00
      В т.ч. НДС 4 000,00
    `;

    expect(extractInvoiceNumber(text)).toBe('105-А');
    expect(extractInvoiceAmount(text)).toBe(24000);
  });

  it('распознаёт номер из имени файла и текста для «Заказ клиента номер УТ-1415» и кириллических префиксов', () => {
    expect(extractInvoiceNumber('', 'Заказ клиента номер УТ-1415.pdf')).toBe('УТ-1415');
    expect(extractInvoiceNumber('', 'Заказ клиента № УТ-1415 от 01.12.2026.pdf')).toBe('УТ-1415');
    expect(extractInvoiceNumber('', 'Заказ_клиента_УТ-1415.pdf')).toBe('УТ-1415');
    expect(extractInvoiceNumber('', 'Счет_на_оплату_СЧ-0092_от_01.12.2026.pdf')).toBe('СЧ-0092');
    expect(extractInvoiceNumber('Заказ клиента № УТ-1415 от 01 декабря 2026 г.')).toBe('УТ-1415');
  });

  it('не падает на повреждённом PDF, возвращает номер из имени файла и parseError', async () => {
    const brokenPdf = new File(['not a valid pdf'], 'Счет_УТ-1582.pdf', {
      type: 'application/pdf',
    });
    const parsed = await parseInvoiceFile(brokenPdf);

    expect(parsed.hasTextLayer).toBe(false);
    expect(parsed.invoiceNumber).toBe('УТ-1582');
    expect(parsed.invoiceAmount).toBeUndefined();
    expect(parsed.parseError).toBeTruthy();
  });
});
