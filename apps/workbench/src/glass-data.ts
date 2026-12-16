import { api } from './api';
import type { ResourceItem } from './types';
import { journal, type Entry } from './components/Journal';

export type Card = {
  column: string;
  title: string;
  code: string;
  id: string;
  note: string;
  file?: ResourceItem;
};
export const columns = ['知识专题', '客户', '资料', '产品规格', '试验'];
export const openingCards: Card[] = columns.map((column) => ({
  column,
  id: 'system',
  code: 'OS-001',
  title: 'APEX',
  note: '',
}));
type Dossier = { id: string; label: string; total: number };
export async function loadCards(query: string) {
  const [docs, memories, ...dossiers] = await Promise.all([
    api.list({ view: 'all', limit: 500, search: query }),
    journal<Entry[]>('list', { query }),
    ...['customers', 'specs', 'experiments'].map(
      (kind) => window.desk!.assistant('network', { kind, query }) as Promise<Dossier[]>,
    ),
  ]);
  const topics = [...new Set(memories.map((m) => m.topic))];
  const lanes: Card[][] = columns.map(() => []);
  const code = (prefix: string, n: number) => prefix + '-' + String(n).padStart(3, '0');
  topics.forEach((title, i) =>
    lanes[0].push({
      column: columns[0],
      id: title,
      title,
      code: code('K', i + 1),
      note: memories
        .filter((m) => m.topic === title)
        .slice(0, 3)
        .map((m) => m.kind + ' · ' + m.quote)
        .join('\n'),
    }),
  );
  docs.items
    .filter((d) => !d.deletedAt)
    .forEach((file) =>
      lanes[2].push({
        column: columns[2],
        id: file.id,
        code: code('D', file.archiveNo),
        title: file.title,
        note: [file.ext, ...file.tags].filter(Boolean).join(' · '),
        file,
      }),
    );
  dossiers.forEach((items, k) => {
    const lane = [1, 3, 4][k];
    items
      .filter((d) => d.total > 0)
      .forEach((d, i) =>
        lanes[lane].push({
          column: columns[lane],
          id: d.id,
          title: d.label,
          code: code(['C', 'S', 'E'][k], i + 1),
          note: d.total + ' 份关联资料 · 含待核对来源',
        }),
      );
  });
  return lanes.map((lane, i) =>
    lane.length
      ? lane
      : [
          {
            column: columns[i],
            id: '',
            title: query ? '没有匹配结果' : '暂无' + columns[i],
            note: '可切换其他列',
            code: '—',
          },
        ],
  );
}
