import type { NavItem, NavSection } from '@/infrastructure/config/navigation';

/** Menu items branch-scoped staff never see (gebeya/src/components/admin/protected-layout.tsx). */
const HEAD_OFFICE_ONLY = new Set(['gebeya-districts']);

/** Gebeya's menu rule on top of the permission filter: branch staff manage their branch only. */
export function forBranchScope(
  sections: NavSection[],
  branchCode: string | null | undefined,
): NavSection[] {
  if (!branchCode) return sections;
  const keep = (items: NavItem[]): NavItem[] =>
    items
      .filter((item) => !HEAD_OFFICE_ONLY.has(item.id))
      .map((item) => (item.children ? { ...item, children: keep(item.children) } : item));
  return sections.map((s) => ({ ...s, items: keep(s.items) })).filter((s) => s.items.length > 0);
}
