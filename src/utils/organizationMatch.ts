import type { OrganizationSite, OrganizationWorkshop } from '../types/procurement';

function normalizeMatchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[._/\\()[\]-]+/g, ' ')
    .replace(/№/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildWorkshopAliases(workshopName: string): string[] {
  const norm = normalizeMatchText(workshopName);
  if (!norm) return [];
  const aliases = new Set<string>([norm]);

  // Например: «Цех 3» <-> «3 цех», «Цех № 11» <-> «11 цех»
  const mPrefix = norm.match(/^цех\s+(\d+[а-яa-z]*)$/);
  if (mPrefix) {
    aliases.add(`${mPrefix[1]} цех`);
    aliases.add(`цех ${mPrefix[1]}`);
  }
  const mSuffix = norm.match(/^(\d+[а-яa-z]*)\s+цех$/);
  if (mSuffix) {
    aliases.add(`цех ${mSuffix[1]}`);
    aliases.add(`${mSuffix[1]} цех`);
  }
  return Array.from(aliases);
}

export function matchSiteAndWorkshopFromFileName(
  fileName: string,
  sites: OrganizationSite[],
  workshops: OrganizationWorkshop[]
): { siteId: string | null; workshopId: string | null } {
  const normFile = normalizeMatchText(fileName.replace(/\.(xlsx|xls)$/i, ''));
  if (!normFile) {
    return { siteId: null, workshopId: null };
  }

  const activeSites = sites.filter((s) => !s.isArchived);

  // Сначала ищем площадку по полному названию или коду (более длинные названия приоритетнее)
  const sortedSites = activeSites
    .slice()
    .sort((a, b) => b.name.length - a.name.length);

  let matchedSite: OrganizationSite | null = null;
  for (const site of sortedSites) {
    const normSite = normalizeMatchText(site.name);
    const normCode = normalizeMatchText(site.code);
    if (
      (normSite.length >= 3 && normFile.includes(normSite)) ||
      (normCode.length >= 2 && new RegExp(`(^|\\s)${normCode}(\\s|$)`).test(normFile))
    ) {
      matchedSite = site;
      break;
    }
  }

  // Ищем цех (если площадка найдена — приоритетно внутри неё; если нет — среди всех активных площадок)
  const candidateWorkshops = (
    matchedSite
      ? workshops.filter((w) => w.siteId === matchedSite.id)
      : workshops.filter((w) => activeSites.some((s) => s.id === w.siteId))
  )
    .slice()
    .sort((a, b) => b.name.length - a.name.length);

  let matchedWorkshop: OrganizationWorkshop | null = null;
  for (const w of candidateWorkshops) {
    const aliases = buildWorkshopAliases(w.name);
    if (aliases.some((alias) => alias.length >= 2 && normFile.includes(alias))) {
      matchedWorkshop = w;
      break;
    }
  }

  return {
    siteId: matchedSite?.id ?? matchedWorkshop?.siteId ?? null,
    workshopId: matchedWorkshop?.id ?? null,
  };
}
