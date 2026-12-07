import { describe, expect, it } from 'vitest';
import {
  getPipelineStageKey,
  getStatusProgressStep,
  PIPELINE_STAGES,
  STATUS_ORDER,
} from '../constants/statuses';

describe('Тихий хрусталь и Конвейер этапов: прогресс и группировка статусов', () => {
  it('getStatusProgressStep возвращает корректный шаг цепочки 0..5 для каждого статуса', () => {
    expect(getStatusProgressStep('draft')).toBe(1);
    expect(getStatusProgressStep('waiting_invoice')).toBe(2);
    expect(getStatusProgressStep('waiting_approval')).toBe(3);
    expect(getStatusProgressStep('in_delivery')).toBe(4);
    expect(getStatusProgressStep('partial')).toBe(4);
    expect(getStatusProgressStep('completed')).toBe(5);
    expect(getStatusProgressStep('rejected')).toBe(0);

    for (const status of STATUS_ORDER) {
      const step = getStatusProgressStep(status);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(5);
    }
  });

  it('PIPELINE_STAGES содержит ровно 4 колонки и каждый статус попадает ровно в одну из них', () => {
    expect(PIPELINE_STAGES).toHaveLength(4);
    const validKeys = new Set(PIPELINE_STAGES.map((stage) => stage.key));

    expect(getPipelineStageKey('draft')).toBe('initiator');
    expect(getPipelineStageKey('waiting_invoice')).toBe('supply');
    expect(getPipelineStageKey('waiting_approval')).toBe('director');
    expect(getPipelineStageKey('in_delivery')).toBe('receiving');
    expect(getPipelineStageKey('partial')).toBe('receiving');
    expect(getPipelineStageKey('completed')).toBe('receiving');
    expect(getPipelineStageKey('rejected')).toBe('receiving');

    for (const status of STATUS_ORDER) {
      const key = getPipelineStageKey(status);
      expect(validKeys.has(key)).toBe(true);
    }
  });
});
