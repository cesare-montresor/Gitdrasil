import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '../App';

async function createRepoThroughUi(
  user: ReturnType<typeof userEvent.setup>,
  repoName: string,
  defaultBranch?: string
) {
  const createBtn = screen.queryByRole('button', { name: /^Create$/i });
  if (createBtn) {
    await user.click(createBtn);
  } else {
    await user.click(screen.getByTitle('Open Local Repo, Clone, or Init Sandbox'));
    await user.click(screen.getByRole('button', { name: /^Create$/i }));
  }

  const nameInput = screen.getByPlaceholderText('e.g. photon-router');
  await user.clear(nameInput);
  await user.type(nameInput, repoName);

  if (defaultBranch) {
    const branchInput = screen.getByPlaceholderText('main');
    await user.clear(branchInput);
    await user.type(branchInput, defaultBranch);
  }

  await user.click(screen.getByRole('button', { name: /Create Repository/i }));
  expect(await screen.findByRole('tab', { name: new RegExp(repoName, 'i') })).toBeInTheDocument();
}

async function createNewFileThroughUi(
  user: ReturnType<typeof userEvent.setup>,
  filePath: string
) {
  await user.click(screen.getByRole('button', { name: /New File/i }));
  const input = screen.getByPlaceholderText('src/utils/helper.ts');
  await user.clear(input);
  await user.type(input, filePath);
  const form = input.closest('form')!;
  await user.click(within(form).getByRole('button', { name: /^Create$/i }));
}

function expectFileSectionCount(label: 'Unstaged Files' | 'Staged Files', count: number) {
  const header = screen.getByText(label);
  expect(header).toHaveTextContent(`${label} (${count})`);
}

describe('Gitdrasil UI End-to-End Git Workflows', () => {
  it('boots cleanly with no bundled demo repositories and displays the Welcome screen', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: /Repositories/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Clone$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Create$/i })).toBeInTheDocument();
    expect(screen.getByText(/No repositories opened yet/i)).toBeInTheDocument();

    // Ensure legacy demo repositories are completely absent from the release
    expect(screen.queryByText(/gitdrasil-core/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/atlas-ui/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Reset Demos/i)).not.toBeInTheDocument();
  });

  it('initializes a new repository with a custom default branch via the Create modal', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'acme-web', 'trunk');

    expect(screen.getByRole('tab', { name: /acme-web/i })).toBeInTheDocument();
    expect(screen.getByText('Initial commit')).toBeInTheDocument();
    expect(screen.getAllByText('trunk').length).toBeGreaterThan(0);
  });

  it('creates a file, stages it, commits via UI, and updates the commit graph', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'notes-app');

    // Create a new file in Working Directory
    await createNewFileThroughUi(user, 'src/index.ts');
    expect(screen.getAllByText('src/index.ts').length).toBeGreaterThan(0);
    expectFileSectionCount('Unstaged Files', 1);

    // Stage all changes
    await user.click(screen.getByRole('button', { name: /^Stage all$/i }));
    expectFileSectionCount('Staged Files', 1);

    // Commit staged changes
    const summaryInput = screen.getByPlaceholderText('Summary (required)');
    await user.type(summaryInput, 'feat: add entry point module');
    await user.click(screen.getByRole('button', { name: /Commit 1 staged file/i }));

    // New commit renders in the graph and working tree returns clean
    expect(screen.getByText('feat: add entry point module')).toBeInTheDocument();
    expectFileSectionCount('Staged Files', 0);
    expectFileSectionCount('Unstaged Files', 0);
  });

  it('creates a feature branch, commits on it, switches back to main, merges, and creates a tag', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'shop-api');

    // Create and checkout a new branch via toolbar Branch button
    await user.click(screen.getByTitle('Create new branch at HEAD'));
    const branchNameInput = screen.getByPlaceholderText('feat/my-new-feature');
    await user.type(branchNameInput, 'feat/checkout');
    await user.click(screen.getByRole('button', { name: /Create & Checkout/i }));

    expect(screen.getAllByText('feat/checkout').length).toBeGreaterThan(0);

    // Create and commit a file on feat/checkout using Stage all & commit
    await createNewFileThroughUi(user, 'src/checkout.ts');
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'feat: implement checkout handler');
    await user.click(screen.getByRole('button', { name: /Stage all & commit to feat\/checkout/i }));
    expect(screen.getByText('feat: implement checkout handler')).toBeInTheDocument();

    // Open integrated Git terminal and switch back to main, merge feat/checkout, and tag v1.0.0
    await user.click(screen.getByTitle(/Toggle Integrated Git Terminal/i));
    const termInput = screen.getByPlaceholderText('git status');

    await user.type(termInput, 'git checkout main{enter}');
    await user.type(termInput, 'git merge feat/checkout{enter}');
    await user.type(termInput, 'git tag v1.0.0{enter}');

    // Verify tag appears in sidebar & commit remains in main history
    expect(screen.getAllByText('v1.0.0').length).toBeGreaterThan(0);
    expect(screen.getByText('feat: implement checkout handler')).toBeInTheDocument();
  });

  it('stashes uncommitted working changes and pops them back cleanly via toolbar', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'stash-demo');

    // Create an uncommitted file
    await createNewFileThroughUi(user, 'src/draft.ts');
    expectFileSectionCount('Unstaged Files', 1);

    // Click Stash toolbar button and confirm modal
    await user.click(screen.getByTitle('Stash uncommitted changes'));
    const stashInput = screen.getByPlaceholderText('WIP: experiment on parser');
    await user.type(stashInput, 'WIP: draft helper');
    await user.click(screen.getByRole('button', { name: /Stash Changes/i }));

    // Working tree becomes clean and Pop (1) activates
    expectFileSectionCount('Unstaged Files', 0);
    const popBtn = screen.getByTitle('Pop most recent stash');
    expect(popBtn).not.toBeDisabled();
    expect(popBtn).toHaveTextContent('Pop (1)');

    // Pop stash and confirm file returns
    await user.click(popBtn);
    expect(screen.getAllByText('src/draft.ts').length).toBeGreaterThan(0);
    expectFileSectionCount('Unstaged Files', 1);
  });

  it('supports Undo and Redo of Git commits via toolbar controls', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'undo-repo');
    await createNewFileThroughUi(user, 'src/math.ts');
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'feat: add math utils');
    await user.click(screen.getByRole('button', { name: /Stage all & commit/i }));
    expect(screen.getByText('feat: add math utils')).toBeInTheDocument();

    // Undo the commit
    const undoBtn = screen.getByRole('button', { name: /^Undo$/i });
    expect(undoBtn).not.toBeDisabled();
    await user.click(undoBtn);
    expect(screen.queryByText('feat: add math utils')).not.toBeInTheDocument();

    // Redo the commit
    const redoBtn = screen.getByRole('button', { name: /^Redo$/i });
    expect(redoBtn).not.toBeDisabled();
    await user.click(redoBtn);
    expect(screen.getByText('feat: add math utils')).toBeInTheDocument();
  });

  it('browses repository files in the Snapshot Viewer and closes cleanly back to Commit Graph', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'snapshot-repo');
    await createNewFileThroughUi(user, 'src/config.ts');

    // Open Browse snapshot view
    await user.click(screen.getByTitle(/Preview repository files at any branch/i));
    expect(screen.getByPlaceholderText('Filter files at this stage...')).toBeInTheDocument();
    expect(screen.getAllByText('README.md').length).toBeGreaterThan(0);

    // Close Browse snapshot view
    await user.click(screen.getByTitle(/Preview repository files at any branch/i));
    expect(screen.queryByPlaceholderText('Filter files at this stage...')).not.toBeInTheDocument();
  });

  it('manages multiple repository tabs and returns to the Welcome screen when all tabs are closed', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'frontend-app');
    await createRepoThroughUi(user, 'backend-api');

    const frontendTab = screen.getByRole('tab', { name: /frontend-app/i });
    const backendTab = screen.getByRole('tab', { name: /backend-api/i });
    expect(frontendTab).toBeInTheDocument();
    expect(backendTab).toBeInTheDocument();

    // Switch back to frontend-app
    await user.click(frontendTab);
    expect(frontendTab).toHaveAttribute('aria-selected', 'true');

    // Close both tabs
    await user.click(screen.getByRole('button', { name: 'Close frontend-app' }));
    expect(screen.queryByRole('tab', { name: /frontend-app/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close backend-api' }));
    expect(screen.queryByRole('tab', { name: /backend-api/i })).not.toBeInTheDocument();

    // Cleanly returns to the Welcome screen
    expect(screen.getByText(/No repositories opened yet/i)).toBeInTheDocument();
  });

  it('shows Connect CTA for disconnected providers in Clone modal and allows switching to URL clone', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /^Clone$/i }));
    await user.click(screen.getByRole('button', { name: /GitLab\.com/i }));

    expect(await screen.findByText(/GitLab is not connected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect to GitLab/i })).toBeInTheDocument();

    // Switch to direct URL clone
    await user.click(screen.getByRole('button', { name: /Or clone directly with URL/i }));
    expect(screen.getByPlaceholderText(/https:\/\/github\.com\/org\/repo\.git/i)).toBeInTheDocument();
  });

  it('discards an unstaged new file cleanly via Working Directory UI', async () => {
    const user = userEvent.setup();
    render(<App />);

    await createRepoThroughUi(user, 'discard-repo');
    await createNewFileThroughUi(user, 'src/temp.ts');
    expectFileSectionCount('Unstaged Files', 1);

    await user.click(screen.getByTitle('Discard unstaged changes'));
    expectFileSectionCount('Unstaged Files', 0);
  });
});
