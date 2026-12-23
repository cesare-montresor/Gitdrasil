import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// Mock browser APIs unavailable in jsdom
if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
}

if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  localStorage.clear();
  // Default mock for backend API calls (e.g., /api/auth/status in Clone modal)
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        callbackUrl: 'http://localhost:3000/api/auth/callback',
        providers: [
          { id: 'github', label: 'GitHub', configured: false, connected: false, user: null },
          { id: 'gitlab', label: 'GitLab', configured: false, connected: false, user: null },
          { id: 'bitbucket', label: 'Bitbucket', configured: false, connected: false, user: null },
          { id: 'custom', label: 'Self-Hosted', configured: false, connected: false, user: null },
        ],
      }),
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
