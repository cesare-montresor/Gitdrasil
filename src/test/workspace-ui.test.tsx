import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';

describe('Workspace Shell UI: Command Palette, Keyboard Shortcuts, Theme & Graph Menu', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('opens Command Palette via Ctrl+K, filters commands, runs an action, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Open Command Palette via keyboard shortcut
    await user.keyboard('{Control>}k{/Control}');
    const paletteInput = screen.getByPlaceholderText(/Run Gitdrasil command/i);
    expect(paletteInput).toBeInTheDocument();

    // Filter to Preferences command and execute it from inside the palette
    await user.type(paletteInput, 'Preferences');
    const paletteDialog = paletteInput.closest('.shadow-2xl') as HTMLElement;
    await user.click(within(paletteDialog).getByRole('button', { name: /Open Preferences/i }));
    expect(screen.getByRole('button', { name: /Exit Preferences/i })).toBeInTheDocument();

    // Escape exits Preferences cleanly
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: /Exit Preferences/i })).not.toBeInTheDocument();
  });

  it('toggles dark and light themes via the toolbar button and updates root class', async () => {
    const user = userEvent.setup();
    render(<App />);

    const initialIsDark = document.documentElement.classList.contains('dark');
    const themeBtn = screen.getByTitle(/Switch to (Light|Dark) Theme/i);
    await user.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(!initialIsDark);

    await user.click(screen.getByTitle(/Switch to (Light|Dark) Theme/i));
    expect(document.documentElement.classList.contains('dark')).toBe(initialIsDark);
  });

  it('opens Settings with Ctrl+, and supports right-click commit context menu in the Commit Graph', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Ctrl+, opens Preferences immediately
    await user.keyboard('{Control>},{/Control}');
    expect(screen.getByRole('button', { name: /Exit Preferences/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Exit Preferences/i }));

    // Create a repo so the Commit Graph is visible
    await user.click(screen.getByRole('button', { name: /^Create$/i }));
    await user.type(screen.getByPlaceholderText('e.g. photon-router'), 'context-menu-repo');
    await user.click(screen.getByRole('button', { name: /Create Repository/i }));

    // Right-click Initial commit row in the commit graph
    const commitRow = await screen.findByText('Initial commit');
    fireEvent.contextMenu(commitRow);

    expect(await screen.findByRole('button', { name: /Create branch here/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create tag here/i })).toBeInTheDocument();
  });
});
