import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';

async function initRepo(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: /^Create$/i }));
  const nameInput = screen.getByPlaceholderText('e.g. photon-router');
  await user.clear(nameInput);
  await user.type(nameInput, name);
  await user.click(screen.getByRole('button', { name: /Create Repository/i }));
  expect(await screen.findByRole('tab', { name: new RegExp(name, 'i') })).toBeInTheDocument();
}

async function createFile(user: ReturnType<typeof userEvent.setup>, filePath: string) {
  await user.click(screen.getByRole('button', { name: /New File/i }));
  const input = screen.getByPlaceholderText('src/utils/helper.ts');
  await user.clear(input);
  await user.type(input, filePath);
  const form = input.closest('form')!;
  await user.click(within(form).getByRole('button', { name: /^Create$/i }));
}

describe('Diff Viewer, File History & 3-Way Merge Conflict UI', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens Diff Viewer, edits file inline, toggles Unified/Split modes, stages file, and opens File History', async () => {
    const user = userEvent.setup();
    render(<App />);

    await initRepo(user, 'diff-ui-repo');
    await createFile(user, 'src/greeter.ts');

    // Click unstaged file in Working Directory to open DiffViewer
    await user.click(screen.getByTitle('src/greeter.ts'));
    expect(screen.getByRole('button', { name: /^Unified$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Split$/i })).toBeInTheDocument();

    // Switch to Split view and then Edit File view
    await user.click(screen.getByRole('button', { name: /^Split$/i }));
    await user.click(screen.getByRole('button', { name: /^Edit File$/i }));

    const editor = screen.getByRole('textbox', { name: /Edit src\/greeter\.ts/i });
    await user.clear(editor);
    await user.type(editor, 'export const greet = () => "hello gitdrasil";');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    // Unified diff view shows the saved added line
    expect(screen.getByText(/hello gitdrasil/i)).toBeInTheDocument();

    // Stage file directly from DiffViewer header
    await user.click(screen.getByRole('button', { name: /^Stage File$/i }));
    expect(screen.getByText('Staged Files')).toHaveTextContent('Staged Files (1)');

    // Commit staged file — app returns automatically to Commit Graph
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'feat: add greeter helper');
    await user.click(screen.getByRole('button', { name: /Commit 1 staged file/i }));
    expect(screen.getByText('feat: add greeter helper')).toBeInTheDocument();

    // Browse all files and open summarized File History for src/greeter.ts
    await user.click(screen.getByTitle('Browse & edit any file in repo'));
    await user.click(screen.getByTitle('View summarized history of src/greeter.ts'));
    expect(await screen.findByText(/File History/i)).toBeInTheDocument();
    expect(screen.getAllByText(/feat: add greeter helper/i).length).toBeGreaterThan(0);
  });

  it('resolves a real branch merge conflict via the 3-Way Conflict Resolver UI', async () => {
    const user = userEvent.setup();
    render(<App />);

    await initRepo(user, 'merge-conflict-repo');

    // Create base file on main and commit
    await createFile(user, 'shared.txt');
    await user.click(screen.getByTitle('shared.txt'));
    await user.click(screen.getByRole('button', { name: /^Edit File$/i }));
    const baseEditor = screen.getByRole('textbox', { name: /Edit shared\.txt/i });
    await user.clear(baseEditor);
    await user.type(baseEditor, 'line-one\nbase-value\nline-three');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await user.click(screen.getByRole('button', { name: /^Graph$/i }));
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'chore: add base shared.txt');
    await user.click(screen.getByRole('button', { name: /Stage all & commit/i }));

    // Create branch feat/incoming and modify shared.txt
    await user.click(screen.getByTitle('Create new branch at HEAD'));
    await user.type(screen.getByPlaceholderText('feat/my-new-feature'), 'feat/incoming');
    await user.click(screen.getByRole('button', { name: /Create & Checkout/i }));

    await user.click(screen.getByTitle('Browse & edit any file in repo'));
    await user.click(screen.getByText('shared.txt'));
    await user.click(screen.getByRole('button', { name: /^Edit File$/i }));
    const incomingEditor = screen.getByRole('textbox', { name: /Edit shared\.txt/i });
    await user.clear(incomingEditor);
    await user.type(incomingEditor, 'line-one\nincoming-branch-change\nline-three');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await user.click(screen.getByRole('button', { name: /^Graph$/i }));
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'feat: incoming edit');
    await user.click(screen.getByRole('button', { name: /Stage all & commit/i }));

    // Switch back to main via terminal and make a conflicting edit on shared.txt
    await user.click(screen.getByTitle(/Toggle Integrated Git Terminal/i));
    const termInput = screen.getByPlaceholderText('git status');
    await user.type(termInput, 'git checkout main{enter}');

    const browseToggle = screen.queryByTitle('Browse & edit any file in repo');
    if (browseToggle) {
      await user.click(browseToggle);
    }
    await user.click(screen.getByText('shared.txt'));
    await user.click(screen.getByRole('button', { name: /^Edit File$/i }));
    const mainEditor = screen.getByRole('textbox', { name: /Edit shared\.txt/i });
    await user.clear(mainEditor);
    await user.type(mainEditor, 'line-one\nmain-branch-change\nline-three');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await user.click(screen.getByRole('button', { name: /^Graph$/i }));
    await user.type(screen.getByPlaceholderText('Summary (required)'), 'feat: main edit');
    await user.click(screen.getByRole('button', { name: /Stage all & commit/i }));

    // Trigger conflicting merge via terminal
    await user.type(termInput, 'git merge feat/incoming{enter}');

    // Switch back from All Files view to Changed Files view if needed
    const showChangedBtn = screen.queryByTitle('Show changed files');
    if (showChangedBtn) {
      await user.click(showChangedBtn);
    }

    // Conflicted Files section appears in RightInspector — open ConflictResolver
    expect(await screen.findByText(/Conflicted Files/i)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /shared\.txt/i })[0]);

    // Verify 3-Way Conflict Resolver renders with toggle + bulk resolution buttons
    expect(await screen.findByRole('button', { name: /3-Way \(Base On\)|2-Way/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Keep Both/i }));
    await user.click(screen.getByRole('button', { name: /Mark Resolved/i }));

    // Complete merge commit
    const commitMergeBtn = await screen.findByRole('button', { name: /Commit Merge/i });
    expect(commitMergeBtn).not.toBeDisabled();
    await user.click(commitMergeBtn);

    // Merge commit appears in graph
    expect(
      await screen.findByText(/^Merge branch 'feat\/incoming' into main$/i)
    ).toBeInTheDocument();
  });
});
