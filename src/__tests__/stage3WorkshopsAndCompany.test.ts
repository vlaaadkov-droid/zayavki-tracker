import { describe, expect, it } from 'vitest';
import type { OrganizationSite, OrganizationWorkshop } from '../types/procurement';
import { matchSiteAndWorkshopFromFileName } from '../utils/organizationMatch';

const SITES: OrganizationSite[] = [
  {
    id: 'site-gnil',
    orgId: 'org-1',
    name: 'Гнилуша',
    code: 'ГНЛ',
    isArchived: false,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'site-dub',
    orgId: 'org-1',
    name: 'Новое Дубовое',
    code: 'НДБ',
    isArchived: false,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'site-arch',
    orgId: 'org-1',
    name: 'Старая площадка',
    code: 'СТР',
    isArchived: true,
    sortOrder: 3,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const WORKSHOPS: OrganizationWorkshop[] = [
  {
    id: 'ws-3',
    orgId: 'org-1',
    siteId: 'site-gnil',
    name: 'Цех 3',
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'ws-11',
    orgId: 'org-1',
    siteId: 'site-dub',
    name: 'Цех 11',
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

describe('Этап 3: автоподбор площадки и цеха из имени Excel-файла', () => {
  it('определяет площадку и цех даже при обратном порядке слов («3 цех»)', () => {
    const res = matchSiteAndWorkshopFromFileName(
      'Заявка_Гнилуша_3 цех_электрика.xlsx',
      SITES,
      WORKSHOPS
    );
    expect(res.siteId).toBe('site-gnil');
    expect(res.workshopId).toBe('ws-3');
  });

  it('определяет площадку по коду и цех по «Цех №11»', () => {
    const res = matchSiteAndWorkshopFromFileName(
      'НДБ Цех №11 вентиляция.xls',
      SITES,
      WORKSHOPS
    );
    expect(res.siteId).toBe('site-dub');
    expect(res.workshopId).toBe('ws-11');
  });

  it('игнорирует архивные площадки и возвращает null при отсутствии совпадений', () => {
    const res = matchSiteAndWorkshopFromFileName(
      'Старая площадка заявка.xlsx',
      SITES,
      WORKSHOPS
    );
    expect(res.siteId).toBeNull();
    expect(res.workshopId).toBeNull();
  });
});
