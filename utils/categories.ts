const STORAGE_CUSTOM_KEY = 'gts_custom_categories_v1';
const STORAGE_RENAMES_KEY = 'gts_category_renames_v1';

export function loadLocalCustomCategories(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((c) => String(c || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function loadLocalCategoryRenames(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_RENAMES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalCategoryPrefs(
  customCategories: string[],
  categoryRenames: Record<string, string>
): void {
  try {
    localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(customCategories));
    localStorage.setItem(STORAGE_RENAMES_KEY, JSON.stringify(categoryRenames));
  } catch {
    // ignore storage errors
  }
}

export function getDisplayCategoryName(
  category: string,
  renames?: Record<string, string>
): string {
  if (!category) return '';
  if (renames && renames[category]) return renames[category];
  return category;
}

/**
 * Merges base default categories, saved custom categories, renamed labels,
 * and any extra values (like categories already saved on existing transactions).
 */
export function buildCategoryList(
  baseCategories: string[],
  customCategories?: string[],
  renames?: Record<string, string>,
  extraValues?: string[]
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (val: string) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  baseCategories.forEach((cat) => {
    const mapped = getDisplayCategoryName(cat, renames);
    pushUnique(mapped);
  });

  (customCategories || []).forEach(pushUnique);
  (extraValues || []).forEach(pushUnique);

  return result;
}
