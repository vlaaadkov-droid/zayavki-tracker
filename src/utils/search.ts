import type { ProcurementRequest } from '../types/procurement';

export interface SearchMatch {
  request: ProcurementRequest;
  matchedItemsCount: number;
}

export function searchRequests(requests: ProcurementRequest[], rawQuery: string): SearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return requests.map((request) => ({ request, matchedItemsCount: 0 }));
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const matches: SearchMatch[] = [];

  for (const request of requests) {
    const invoicesText = (request.invoices ?? []).flatMap((inv) => [
      inv.number,
      inv.supplier,
      inv.fileName ?? '',
    ]);
    const headerText = [
      request.id,
      request.title,
      request.invoiceNumber ?? '',
      request.notes,
      ...invoicesText,
    ]
      .join(' ')
      .toLowerCase();

    const headerMatches = tokens.every((t) => headerText.includes(t));

    let matchedItemsCount = 0;
    for (const item of request.items) {
      const itemText = [
        item.name,
        item.article,
        item.model,
        item.specs,
        item.manufacturer,
        item.section,
      ]
        .join(' ')
        .toLowerCase();
      if (tokens.every((t) => itemText.includes(t))) {
        matchedItemsCount += 1;
      }
    }

    if (headerMatches || matchedItemsCount > 0) {
      matches.push({ request, matchedItemsCount });
    }
  }

  return matches;
}
