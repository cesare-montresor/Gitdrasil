import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { buildAuthenticatedCloneUrl } from '../lib/apiClient';

function mockOfflineBackendWithGitHub(options?: { rejectAuth?: boolean }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    // Simulate standalone desktop / static build where /api/* routes do not exist
    if (url.startsWith('/api/')) {
      return new Response('Not Found', { status: 404 });
    }

    if (url === 'https://api.github.com/user') {
      if (options?.rejectAuth) {
        return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          login: 'octocat',
          name: 'The Octocat',
          email: 'octocat@github.com',
          avatar_url: 'https://avatars.githubusercontent.com/u/583231',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://api.github.com/user/repos')) {
      return new Response(
        JSON.stringify([
          {
            id: 42,
            name: 'secret-engine',
            full_name: 'octocat/secret-engine',
            private: true,
            description: 'Private desktop repo',
            default_branch: 'main',
            clone_url: 'https://github.com/octocat/secret-engine.git',
            html_url: 'https://github.com/octocat/secret-engine',
            updated_at: '2026-12-24T12:00:00Z',
            language: 'Rust',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('{}', { status: 404 });
  });
}

describe('Desktop Settings & Direct GitHub Integration UI', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens Settings, navigates all preference tabs, searches settings, and exits cleanly', async () => {
    mockOfflineBackendWithGitHub();
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Open Preferences and Settings' }));
    expect(screen.getByRole('button', { name: /Exit Preferences/i })).toBeInTheDocument();

    // Navigate through every top-level Settings rail tab without crashing
    await user.click(screen.getByRole('button', { name: /^UI Customization$/i }));
    expect(screen.getByText(/Appearance & UI Customization/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Git Config$/i }));
    expect(screen.getByText(/Git Config & Profile/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^SSH & Signing$/i }));
    expect(screen.getByText(/SSH Keys, Hosts & GPG Signing/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Editor & Terminal$/i }));
    expect(screen.getByText(/Configure the integrated Git CLI terminal/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Desktop App & Releases$/i }));
    expect(screen.getByRole('heading', { name: /Desktop Releases & Downloads/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Linux/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Windows/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /^Keyboard Shortcuts$/i }));
    expect(screen.getByText(/Open Command Palette/i)).toBeInTheDocument();

    // Search settings filters the left rail and jumps to matching tab
    const searchInput = screen.getByLabelText('Search settings');
    await user.type(searchInput, 'ssh');
    expect(screen.getByText(/SSH Keys, Hosts & GPG Signing/i)).toBeInTheDocument();

    // Exit back to workspace
    await user.click(screen.getByRole('button', { name: /Exit Preferences/i }));
    expect(screen.queryByRole('button', { name: /Exit Preferences/i })).not.toBeInTheDocument();
  });

  it('connects and disconnects GitHub via Personal Access Token when /api backend is unavailable', async () => {
    const fetchMock = mockOfflineBackendWithGitHub();
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Open Preferences and Settings' }));
    await user.click(screen.getByRole('button', { name: /^Integrations$/i }));

    expect(screen.getByText('GitHub Account')).toBeInTheDocument();
    const tokenInput = screen.getByLabelText(/Connect with Personal Access Token/i);
    await user.type(tokenInput, 'ghp_test_token_12345');
    await user.click(screen.getByRole('button', { name: /Connect GitHub/i }));

    await waitFor(() => {
      expect(screen.getByText(/Connected as The Octocat \(@octocat\)/i)).toBeInTheDocument();
    });
    expect(await screen.findByText('octocat/secret-engine')).toBeInTheDocument();

    expect(
      buildAuthenticatedCloneUrl('github', 'https://github.com/octocat/secret-engine.git')
    ).toBe('https://x-access-token:ghp_test_token_12345@github.com/octocat/secret-engine.git');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/user',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ghp_test_token_12345' }),
      })
    );

    // Disconnect restores PAT sign-in form
    await user.click(screen.getByRole('button', { name: /^Disconnect$/i }));
    expect(await screen.findByLabelText(/Connect with Personal Access Token/i)).toBeInTheDocument();
  });

  it('shows an error alert on rejected GitHub token and switches across provider sub-tabs', async () => {
    mockOfflineBackendWithGitHub({ rejectAuth: true });
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTitle(/Connect GitHub, GitLab, Bitbucket/i));
    const tokenInput = screen.getByLabelText(/Connect with Personal Access Token/i);
    await user.type(tokenInput, 'ghp_invalid_token');
    await user.click(screen.getByRole('button', { name: /Connect GitHub/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Authentication rejected \(401\)/i);

    // Switch to Self-Hosted / OAuth2 sub-tab and confirm server URL + API flavor controls appear
    await user.click(screen.getByRole('button', { name: /Self-Hosted \/ OAuth2/i }));
    expect(
      screen.getByPlaceholderText(/https:\/\/codeberg\.org or https:\/\/git\.company\.com/i)
    ).toBeInTheDocument();

    // Switch to AI Assistant sub-tab
    await user.click(screen.getByRole('button', { name: /AI Assistant/i }));
    expect(screen.getByText(/AI Commit Message Style/i)).toBeInTheDocument();
  });
});
