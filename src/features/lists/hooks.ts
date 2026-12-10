import { useLiveQuery } from '@/features/tasks/hooks';

import { listLists, type List } from './repository';

const NONE: List[] = [];

export function useLists(): List[] {
  return useLiveQuery(listLists) ?? NONE;
}
