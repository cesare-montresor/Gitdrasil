import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FolderOpen,
  Moon,
  Plus,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { UserSettings } from '../lib/settings';
import {
  AppearanceTemplate,
  BUILT_IN_TEMPLATES,
  HEX_COLOR_RE,
  ThemePaletteTokens,
  exportThemeTemplateJson,
  getContrastRatio,
  getWcagRating,
  normalizeHex,
  parseThemeTemplateJson,
  resolveActiveTemplate,
  resolveEffectivePalette,
} from '../lib/themeTemplates';

interface ThemeStudioProps {
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onNotify: (message: string, ok?: boolean) => void;
}

type ScalarTokenKey = Exclude<keyof ThemePaletteTokens, 'graphLanes'>;

interface TokenFieldMeta {
  key: ScalarTokenKey;
  label: string;
  hint: string;
}

const SURFACE_FIELDS: TokenFieldMeta[] = [
  { key: 'canvas', label: 'Canvas', hint: 'Commit graph & main viewport' },
  { key: 'sidebar', label: 'Sidebar & Chrome', hint: 'Left nav, inspector & top bar' },
  { key: 'panel', label: 'Panel / Action Bar', hint: 'Cards, toolbar & composer' },
  { key: 'elevated', label: 'Elevated / Hover', hint: 'Hover rows & inputs' },
  { key: 'border', label: 'Border Hairline', hint: 'Dividers & frame outlines' },
];

const ACCENT_AND_TEXT_FIELDS: TokenFieldMeta[] = [
  { key: 'textPrimary', label: 'Primary Text', hint: 'Headings & commit summaries' },
  { key: 'textMuted', label: 'Muted Text', hint: 'Metadata, dates & SHAs' },
  { key: 'accent', label: 'Primary Accent', hint: 'Active links, buttons & focus' },
  { key: 'accentHover', label: 'Accent Hover', hint: 'Button hover & pressed states' },
  { key: 'diffAdd', label: 'Diff Additions', hint: 'Added lines & gutters' },
  { key: 'diffDel', label: 'Diff Deletions', hint: 'Removed lines & gutters' },
];

const LANE_LABELS = [
  'Lane 1 (Main)',
  'Lane 2 (Feature)',
  'Lane 3 (Release)',
  'Lane 4 (Hotfix)',
  'Lane 5 (Infra)',
  'Lane 6 (Review)',
];

export const ThemeStudio: React.FC<ThemeStudioProps> = ({
  settings,
  onUpdateSettings,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pasteDrawerOpen, setPasteDrawerOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [loaderError, setLoaderError] = useState<string | null>(null);

  const [saveDrawerOpen, setSaveDrawerOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');

  const [copiedJson, setCopiedJson] = useState(false);

  const mode = settings.theme;
  const activeTemplate = useMemo(
    () => resolveActiveTemplate(settings.activeTemplateId, settings.customTemplates),
    [settings.activeTemplateId, settings.customTemplates]
  );

  const activeOverrides =
    mode === 'dark' ? settings.darkPaletteOverrides : settings.lightPaletteOverrides;

  const effectiveDark = useMemo(
    () => resolveEffectivePalette(activeTemplate, 'dark', settings.darkPaletteOverrides),
    [activeTemplate, settings.darkPaletteOverrides]
  );

  const effectiveLight = useMemo(
    () => resolveEffectivePalette(activeTemplate, 'light', settings.lightPaletteOverrides),
    [activeTemplate, settings.lightPaletteOverrides]
  );

  const effectivePalette = mode === 'dark' ? effectiveDark : effectiveLight;
  const hasModeOverrides = Object.keys(activeOverrides || {}).length > 0;
  const hasAnyOverrides =
    Object.keys(settings.darkPaletteOverrides || {}).length > 0 ||
    Object.keys(settings.lightPaletteOverrides || {}).length > 0;

  const allTemplates = useMemo(
    () => [...BUILT_IN_TEMPLATES, ...settings.customTemplates],
    [settings.customTemplates]
  );

  // Contrast checks for current mode
  const textCanvasRatio = getContrastRatio(effectivePalette.textPrimary, effectivePalette.canvas);
  const mutedCanvasRatio = getContrastRatio(effectivePalette.textMuted, effectivePalette.canvas);
  const accentPanelRatio = getContrastRatio(effectivePalette.accent, effectivePalette.panel);

  const updateScalarToken = (key: ScalarTokenKey, hexValue: string) => {
    const normalized = normalizeHex(hexValue, effectivePalette[key]);
    if (mode === 'dark') {
      onUpdateSettings({
        darkPaletteOverrides: {
          ...settings.darkPaletteOverrides,
          [key]: normalized,
        },
      });
    } else {
      onUpdateSettings({
        lightPaletteOverrides: {
          ...settings.lightPaletteOverrides,
          [key]: normalized,
        },
      });
    }
  };

  const updateLaneColor = (laneIndex: number, hexValue: string) => {
    const nextLanes = [...effectivePalette.graphLanes] as ThemePaletteTokens['graphLanes'];
    nextLanes[laneIndex] = normalizeHex(hexValue, nextLanes[laneIndex]);
    if (mode === 'dark') {
      onUpdateSettings({
        darkPaletteOverrides: {
          ...settings.darkPaletteOverrides,
          graphLanes: nextLanes,
        },
      });
    } else {
      onUpdateSettings({
        lightPaletteOverrides: {
          ...settings.lightPaletteOverrides,
          graphLanes: nextLanes,
        },
      });
    }
  };

  const handleSelectTemplate = (tpl: AppearanceTemplate) => {
    onUpdateSettings({
      activeTemplateId: tpl.id,
      darkPaletteOverrides: {},
      lightPaletteOverrides: {},
    });
    onNotify(`Applied "${tpl.name}" template.`);
  };

  const handleResetModeOverrides = () => {
    if (mode === 'dark') {
      onUpdateSettings({ darkPaletteOverrides: {} });
    } else {
      onUpdateSettings({ lightPaletteOverrides: {} });
    }
    onNotify(`Reset ${mode} palette overrides to ${activeTemplate.name} defaults.`);
  };

  const buildSnapshotTemplate = (nameOverride?: string, descOverride?: string): AppearanceTemplate => {
    const finalName =
      nameOverride?.trim() ||
      (hasAnyOverrides ? `${activeTemplate.name} Custom` : activeTemplate.name);
    const slug =
      finalName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'custom';
    return {
      id: `custom-${slug}-${Date.now()}`,
      name: finalName,
      description:
        descOverride?.trim() ||
        `Customized appearance template derived from ${activeTemplate.name}.`,
      author: settings.gitUserName || 'Custom',
      builtIn: false,
      dark: effectiveDark,
      light: effectiveLight,
    };
  };

  const handleSaveAsTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = saveName.trim();
    if (!name) return;
    const created = buildSnapshotTemplate(name, saveDesc);
    onUpdateSettings({
      customTemplates: [...settings.customTemplates, created],
      activeTemplateId: created.id,
      darkPaletteOverrides: {},
      lightPaletteOverrides: {},
    });
    setSaveName('');
    setSaveDesc('');
    setSaveDrawerOpen(false);
    onNotify(`Saved custom template "${created.name}".`);
  };

  const handleDeleteCustomTemplate = (tpl: AppearanceTemplate) => {
    const remaining = settings.customTemplates.filter((t) => t.id !== tpl.id);
    const nextActiveId =
      settings.activeTemplateId === tpl.id ? BUILT_IN_TEMPLATES[0].id : settings.activeTemplateId;
    onUpdateSettings({
      customTemplates: remaining,
      activeTemplateId: nextActiveId,
      ...(settings.activeTemplateId === tpl.id
        ? { darkPaletteOverrides: {}, lightPaletteOverrides: {} }
        : {}),
    });
    onNotify(`Deleted custom template "${tpl.name}".`);
  };

  const applyImportedJson = (rawText: string) => {
    setLoaderError(null);
    const parsed = parseThemeTemplateJson(rawText);
    if (!parsed.ok) {
      setLoaderError(parsed.error);
      onNotify(parsed.error, false);
      return;
    }
    onUpdateSettings({
      customTemplates: [...settings.customTemplates, parsed.template],
      activeTemplateId: parsed.template.id,
      darkPaletteOverrides: {},
      lightPaletteOverrides: {},
    });
    setPasteText('');
    setPasteDrawerOpen(false);
    onNotify(`Loaded appearance template "${parsed.template.name}".`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      applyImportedJson(content);
    };
    reader.onerror = () => {
      const msg = 'Failed to read the selected theme file.';
      setLoaderError(msg);
      onNotify(msg, false);
    };
    reader.readAsText(file);
    // Reset input so re-selecting the same file works cleanly
    e.target.value = '';
  };

  const handleExportJson = () => {
    const snap = buildSnapshotTemplate();
    const json = exportThemeTemplateJson(snap);
    const slug =
      snap.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'gitdrasil-theme';
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.gitdrasil-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported "${slug}.gitdrasil-theme.json".`);
  };

  const handleCopyJson = () => {
    const snap = buildSnapshotTemplate();
    const json = exportThemeTemplateJson(snap);
    navigator.clipboard?.writeText(json).catch(() => {});
    setCopiedJson(true);
    window.setTimeout(() => setCopiedJson(false), 1800);
    onNotify('Copied theme template JSON to clipboard.');
  };

  return (
    <div className="space-y-6">
      {/* Hidden JSON File Input for Template Loader */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Load Gitdrasil theme JSON file"
      />

      {/* Header Control Bar: Active Mode + Template Loader & Exporter */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {activeTemplate.name}
              </h3>
              {hasAnyOverrides && (
                <span className="text-[11px] font-mono text-teal-600 dark:text-teal-400">
                  · Customized
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Switch templates or tune Dark and Light palettes independently with live preview.
            </p>
          </div>

          {/* Dark / Light Mode Segmented Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] shrink-0">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`flex items-center gap-1.5 h-7 px-3 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'dark'
                  ? 'bg-teal-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`flex items-center gap-1.5 h-7 px-3 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'light'
                  ? 'bg-teal-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
          </div>
        </div>

        {/* Loader / Save / Export Action Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Load .json Template</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPasteDrawerOpen((v) => !v);
              setSaveDrawerOpen(false);
              setLoaderError(null);
            }}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
              pasteDrawerOpen
                ? 'border-teal-500 bg-teal-600/12 text-teal-700 dark:text-teal-300'
                : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Paste JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSaveDrawerOpen((v) => !v);
              setPasteDrawerOpen(false);
              if (!saveName) {
                setSaveName(`${activeTemplate.name} Custom`);
              }
            }}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
              saveDrawerOpen
                ? 'border-teal-500 bg-teal-600/12 text-teal-700 dark:text-teal-300'
                : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save as Template</span>
          </button>

          <div className="flex-1" />

          <button
            type="button"
            onClick={handleCopyJson}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors whitespace-nowrap"
          >
            {copiedJson ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export .json</span>
          </button>
        </div>

        {/* Inline JSON Template Loader Drawer */}
        {pasteDrawerOpen && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Import Appearance Template JSON
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sample = buildSnapshotTemplate('My Custom Palette', 'Custom Dark & Light theme for Gitdrasil');
                    setPasteText(exportThemeTemplateJson(sample));
                    setLoaderError(null);
                  }}
                  className="text-[11px] font-medium text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Fill Sample JSON
                </button>
                <button
                  type="button"
                  onClick={() => setPasteDrawerOpen(false)}
                  aria-label="Close JSON loader"
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                if (loaderError) setLoaderError(null);
              }}
              placeholder='{"name": "Midnight Forest", "dark": {"canvas": "#111716", ...}, "light": {"canvas": "#F6FAF9", ...}}'
              className="w-full p-2.5 text-[11px] font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
            />
            {loaderError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{loaderError}</p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteDrawerOpen(false)}
                className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!pasteText.trim()}
                onClick={() => applyImportedJson(pasteText)}
                className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Load &amp; Apply Template</span>
              </button>
            </div>
          </div>
        )}

        {/* Inline Save Custom Template Drawer */}
        {saveDrawerOpen && (
          <form
            onSubmit={handleSaveAsTemplate}
            className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Save Current Dark &amp; Light Palettes as Reusable Template
              </span>
              <button
                type="button"
                onClick={() => setSaveDrawerOpen(false)}
                aria-label="Close save form"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Template Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={48}
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. Studio Obsidian"
                  className="w-full h-8 px-2.5 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Short Description
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={saveDesc}
                  onChange={(e) => setSaveDesc(e.target.value)}
                  placeholder="Optional note about this color palette"
                  className="w-full h-8 px-2.5 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveDrawerOpen(false)}
                className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!saveName.trim()}
                className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Template</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Appearance Templates Gallery */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Appearance Templates ({allTemplates.length})
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Previewing {mode === 'dark' ? 'Dark' : 'Light'} variant · Click any card to apply
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {allTemplates.map((tpl) => {
            const isActive = tpl.id === activeTemplate.id;
            const previewPalette = mode === 'dark' ? tpl.dark : tpl.light;

            return (
              <div
                key={tpl.id}
                role="button"
                tabIndex={0}
                onClick={() => handleSelectTemplate(tpl)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectTemplate(tpl);
                  }
                }}
                className={`group rounded-lg border text-left transition-colors overflow-hidden cursor-pointer ${
                  isActive
                    ? 'border-teal-500 ring-1 ring-teal-500/40 bg-[var(--surface-panel)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-teal-500/50'
                }`}
              >
                {/* Live Miniature Workbench Preview */}
                <div
                  className="h-24 p-2 flex flex-col gap-1.5 border-b"
                  style={{
                    backgroundColor: previewPalette.canvas,
                    borderColor: previewPalette.border,
                  }}
                >
                  {/* Mini Toolbar */}
                  <div
                    className="h-3.5 rounded-sm px-1.5 flex items-center justify-between"
                    style={{
                      backgroundColor: previewPalette.sidebar,
                      border: `1px solid ${previewPalette.border}`,
                    }}
                  >
                    <div className="flex items-center gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: previewPalette.accent }}
                      />
                      <span
                        className="w-7 h-1 rounded-xs opacity-70"
                        style={{ backgroundColor: previewPalette.textPrimary }}
                      />
                    </div>
                    <span
                      className="w-6 h-1.5 rounded-xs"
                      style={{ backgroundColor: previewPalette.accent }}
                    />
                  </div>

                  {/* Mini 3-pane body */}
                  <div className="flex-1 flex gap-1.5 min-h-0">
                    {/* Mini Sidebar */}
                    <div
                      className="w-11 rounded-sm p-1 flex flex-col gap-1"
                      style={{
                        backgroundColor: previewPalette.sidebar,
                        border: `1px solid ${previewPalette.border}`,
                      }}
                    >
                      <span
                        className="w-full h-1 rounded-xs opacity-85"
                        style={{ backgroundColor: previewPalette.accent }}
                      />
                      <span
                        className="w-3/4 h-1 rounded-xs opacity-45"
                        style={{ backgroundColor: previewPalette.textMuted }}
                      />
                      <span
                        className="w-4/5 h-1 rounded-xs opacity-45"
                        style={{ backgroundColor: previewPalette.textMuted }}
                      />
                    </div>

                    {/* Mini Commit Graph SVG + Commit Bars */}
                    <div
                      className="flex-1 rounded-sm px-1.5 py-1 flex items-center gap-2"
                      style={{
                        backgroundColor: previewPalette.panel,
                        border: `1px solid ${previewPalette.border}`,
                      }}
                    >
                      <svg
                        viewBox="0 0 38 44"
                        className="w-9 h-full shrink-0"
                        aria-hidden="true"
                      >
                        <line
                          x1="7"
                          y1="4"
                          x2="7"
                          y2="40"
                          stroke={previewPalette.graphLanes[0]}
                          strokeWidth="2"
                        />
                        <path
                          d="M 7 12 C 18 12, 19 18, 19 24 L 19 36"
                          fill="none"
                          stroke={previewPalette.graphLanes[1]}
                          strokeWidth="2"
                        />
                        <path
                          d="M 19 18 C 28 18, 30 24, 30 30"
                          fill="none"
                          stroke={previewPalette.graphLanes[2]}
                          strokeWidth="2"
                        />
                        <circle cx="7" cy="8" r="3" fill={previewPalette.graphLanes[0]} />
                        <circle cx="19" cy="18" r="3" fill={previewPalette.graphLanes[1]} />
                        <circle cx="30" cy="30" r="2.75" fill={previewPalette.graphLanes[2]} />
                        <circle cx="7" cy="36" r="2.75" fill={previewPalette.graphLanes[0]} />
                      </svg>
                      <div className="flex-1 flex flex-col justify-center gap-1.5 min-w-0">
                        <span
                          className="w-5/6 h-1.5 rounded-xs"
                          style={{ backgroundColor: previewPalette.textPrimary }}
                        />
                        <span
                          className="w-3/5 h-1 rounded-xs opacity-70"
                          style={{ backgroundColor: previewPalette.textMuted }}
                        />
                        <div className="flex items-center gap-1">
                          <span
                            className="w-4 h-1 rounded-xs"
                            style={{ backgroundColor: previewPalette.diffAdd }}
                          />
                          <span
                            className="w-3 h-1 rounded-xs"
                            style={{ backgroundColor: previewPalette.diffDel }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Footer */}
                <div className="p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {tpl.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {!tpl.builtIn && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomTemplate(tpl);
                          }}
                          title={`Delete ${tpl.name}`}
                          className="p-1 rounded text-[var(--text-muted)] hover:text-rose-500 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      {isActive && (
                        <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                    {tpl.description}
                  </p>
                  {/* 6-lane swatch strip */}
                  <div className="flex items-center gap-1 pt-1">
                    {previewPalette.graphLanes.map((laneHex, idx) => (
                      <span
                        key={idx}
                        className="h-1.5 flex-1 rounded-xs"
                        style={{ backgroundColor: laneHex }}
                        title={`Lane ${idx + 1}: ${laneHex}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Dark / Light Palette Customizer */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              Customize {mode === 'dark' ? 'Dark' : 'Light'} Palette Tokens
            </h3>
            {/* Clean WCAG Contrast Telemetry */}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
              <span>
                Text/Canvas{' '}
                <strong
                  className={
                    getWcagRating(textCanvasRatio) === 'Low'
                      ? 'text-rose-500'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {textCanvasRatio.toFixed(1)}:1 {getWcagRating(textCanvasRatio)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Muted/Canvas{' '}
                <strong className="text-[var(--text-primary)]">
                  {mutedCanvasRatio.toFixed(1)}:1
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Accent/Panel{' '}
                <strong className="text-[var(--text-primary)]">
                  {accentPanelRatio.toFixed(1)}:1
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: mode === 'dark' ? 'light' : 'dark' })}
              className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors"
            >
              {mode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>Edit {mode === 'dark' ? 'Light' : 'Dark'} Mode</span>
            </button>
            <button
              type="button"
              disabled={!hasModeOverrides}
              onClick={handleResetModeOverrides}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-rose-500 disabled:opacity-40 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset {mode === 'dark' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </div>

        {/* Surfaces & Borders */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Surfaces &amp; Borders
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SURFACE_FIELDS.map((field) => (
              <ColorTokenControl
                key={`${mode}-${field.key}`}
                label={field.label}
                hint={field.hint}
                value={effectivePalette[field.key]}
                onChange={(hex) => updateScalarToken(field.key, hex)}
              />
            ))}
          </div>
        </div>

        {/* Typography, Brand Accent & Diffs */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Typography, Accent &amp; Diff Highlights
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ACCENT_AND_TEXT_FIELDS.map((field) => (
              <ColorTokenControl
                key={`${mode}-${field.key}`}
                label={field.label}
                hint={field.hint}
                value={effectivePalette[field.key]}
                onChange={(hex) => updateScalarToken(field.key, hex)}
              />
            ))}
          </div>
        </div>

        {/* Commit Graph Branch Lane Palette + Live DAG Preview */}
        <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Commit Graph Branch Lanes
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Controls SVG rails, merge arcs, and commit nodes in the commit graph.
              </p>
            </div>
          </div>

          {/* Live 6-Lane Mini Graph Preview */}
          <div
            className="rounded-md border px-3 py-2 flex items-center gap-4 overflow-hidden"
            style={{
              backgroundColor: effectivePalette.canvas,
              borderColor: effectivePalette.border,
            }}
          >
            <svg viewBox="0 0 180 56" className="w-44 h-12 shrink-0" aria-hidden="true">
              {effectivePalette.graphLanes.map((laneColor, i) => {
                const x = 14 + i * 28;
                return (
                  <g key={i}>
                    <line x1={x} y1={6} x2={x} y2={50} stroke={laneColor} strokeWidth="2.2" />
                    {i > 0 && (
                      <path
                        d={`M ${x - 28} 16 C ${x - 14} 16, ${x} 24, ${x} 32`}
                        fill="none"
                        stroke={laneColor}
                        strokeWidth="1.8"
                        strokeOpacity="0.85"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={i % 2 === 0 ? 18 : 34}
                      r="4.2"
                      fill={laneColor}
                      stroke={effectivePalette.canvas}
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>
            <div className="flex-1 min-w-0 space-y-1">
              <div
                className="text-xs font-medium truncate"
                style={{ color: effectivePalette.textPrimary }}
              >
                feat(theme): live multi-lane palette preview
              </div>
              <div
                className="text-[11px] font-mono truncate"
                style={{ color: effectivePalette.textMuted }}
              >
                main · feat/ui · release/v2 · hotfix · infra · review
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {effectivePalette.graphLanes.map((laneHex, idx) => (
              <ColorTokenControl
                key={`${mode}-lane-${idx}`}
                label={LANE_LABELS[idx]}
                value={laneHex}
                compact
                onChange={(hex) => updateLaneColor(idx, hex)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface ColorTokenControlProps {
  label: string;
  hint?: string;
  value: string;
  compact?: boolean;
  onChange: (hex: string) => void;
}

const ColorTokenControl: React.FC<ColorTokenControlProps> = ({
  label,
  hint,
  value,
  compact = false,
  onChange,
}) => {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commitDraft = (raw: string) => {
    const cleaned = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    if (HEX_COLOR_RE.test(cleaned) || /^#[0-9A-Fa-f]{3}$/.test(cleaned)) {
      const normalized = normalizeHex(cleaned, value);
      setDraft(normalized);
      onChange(normalized);
    } else {
      setDraft(value);
    }
  };

  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      }`}
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--text-primary)] truncate">{label}</div>
        {hint && (
          <div className="text-[11px] text-[var(--text-muted)] truncate">{hint}</div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <label className="relative w-6 h-6 rounded border border-[var(--border-subtle)] overflow-hidden cursor-pointer shrink-0">
          <input
            type="color"
            value={normalizeHex(value, '#000000')}
            onChange={(e) => onChange(e.target.value)}
            aria-label={`Pick ${label} color`}
            className="absolute inset-0 w-9 h-9 -left-1.5 -top-1.5 cursor-pointer opacity-0"
          />
          <span
            className="block w-full h-full"
            style={{ backgroundColor: normalizeHex(value, '#000000') }}
          />
        </label>
        <input
          type="text"
          value={draft}
          maxLength={7}
          aria-label={`${label} hex value`}
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            const candidate = v.trim().startsWith('#') ? v.trim() : `#${v.trim()}`;
            if (HEX_COLOR_RE.test(candidate)) {
              onChange(candidate.toUpperCase());
            }
          }}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          className="w-[74px] h-7 px-1.5 text-[11px] font-mono tabular-nums rounded bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500 uppercase"
        />
      </div>
    </div>
  );
};
