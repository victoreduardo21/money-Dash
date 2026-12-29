import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Check, X } from 'lucide-react';
import { Language } from '../types';
import { buildCategoryList } from '../utils/categories';

interface CategorySelectProps {
  value: string;
  onChange: (value: string) => void;
  baseCategories: string[];
  customCategories?: string[];
  categoryRenames?: Record<string, string>;
  onAddCustomCategory?: (newName: string) => Promise<void> | void;
  onRenameCategory?: (oldName: string, newName: string) => Promise<void> | void;
  language: Language;
  className?: string;
  compact?: boolean;
  required?: boolean;
}

export const CategorySelect: React.FC<CategorySelectProps> = ({
  value,
  onChange,
  baseCategories,
  customCategories = [],
  categoryRenames = {},
  onAddCustomCategory,
  onRenameCategory,
  language,
  className = '',
  compact = false,
  required = false,
}) => {
  const isPT = language === 'pt-BR';
  const [mode, setMode] = useState<'select' | 'add' | 'rename'>('select');
  const [draft, setDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const options = useMemo(
    () =>
      buildCategoryList(baseCategories, customCategories, categoryRenames, [
        value,
      ]),
    [baseCategories, customCategories, categoryRenames, value]
  );

  const canManage = Boolean(onAddCustomCategory || onRenameCategory);

  const openAddMode = () => {
    setDraft('');
    setMode('add');
  };

  const openRenameMode = () => {
    setDraft(value || '');
    setMode('rename');
  };

  const handleConfirm = async () => {
    const clean = draft.trim().slice(0, 60);
    if (!clean) {
      setMode('select');
      return;
    }

    setIsSaving(true);
    try {
      if (mode === 'add' && onAddCustomCategory) {
        await onAddCustomCategory(clean);
      } else if (mode === 'rename' && onRenameCategory && value && value !== clean) {
        await onRenameCategory(value, clean);
      }
      onChange(clean);
      setMode('select');
      setDraft('');
    } finally {
      setIsSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleConfirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMode('select');
      setDraft('');
    }
  };

  const NEW_SENTINEL = '__ADD_CUSTOM_CATEGORY__';

  return (
    <div className="space-y-1.5">
      {mode === 'select' ? (
        <div className="space-y-1">
          <select
            value={value}
            onChange={(e) => {
              if (e.target.value === NEW_SENTINEL) {
                openAddMode();
              } else {
                onChange(e.target.value);
              }
            }}
            required={required}
            className={
              className ||
              'w-full p-2.5 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-700 dark:text-white font-bold'
            }
          >
            {options.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
            {canManage && onAddCustomCategory && (
              <option value={NEW_SENTINEL}>
                {isPT ? '+ Criar nova categoria...' : '+ Create new category...'}
              </option>
            )}
          </select>

          {canManage && !compact && (
            <div className="flex items-center justify-end gap-2 pt-0.5">
              {onAddCustomCategory && (
                <button
                  type="button"
                  onClick={openAddMode}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  {isPT ? 'Nova categoria' : 'New category'}
                </button>
              )}
              {onRenameCategory && value && (
                <button
                  type="button"
                  onClick={openRenameMode}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer"
                  title={isPT ? 'Renomear categoria selecionada' : 'Rename selected category'}
                >
                  <Pencil className="w-3 h-3" />
                  {isPT ? 'Renomear' : 'Rename'}
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            maxLength={60}
            placeholder={
              mode === 'add'
                ? isPT
                  ? 'Ex: Viagem, Pets...'
                  : 'Ex: Travel, Pets...'
                : isPT
                  ? 'Novo nome...'
                  : 'New name...'
            }
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-blue-500 bg-white dark:bg-slate-900 text-gray-900 dark:text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="button"
            disabled={isSaving || !draft.trim()}
            onClick={handleConfirm}
            className="p-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white shrink-0 cursor-pointer"
            title={isPT ? 'Confirmar' : 'Confirm'}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('select');
              setDraft('');
            }}
            className="p-2 rounded-lg bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-600 dark:text-gray-300 shrink-0 cursor-pointer"
            title={isPT ? 'Cancelar' : 'Cancel'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default CategorySelect;
