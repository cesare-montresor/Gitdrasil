export interface DesktopRuntimeInfo {
  isTauri: boolean;
  platform: string;
  arch: string;
  version: string;
  homeDir: string;
  gitUserName: string;
  gitUserEmail: string;
}

interface TauriGlobal {
  core?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getTauriInvoke(): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { __TAURI__?: TauriGlobal; __TAURI_INTERNALS__?: unknown };
  if (win.__TAURI__?.core?.invoke) {
    return win.__TAURI__.core.invoke;
  }
  return null;
}

export function isRunningInTauri(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const nativeInfo = await invoke<Omit<DesktopRuntimeInfo, 'isTauri'>>(
        'get_desktop_runtime_info'
      );
      return { ...nativeInfo, isTauri: true };
    } catch {
      // Fallback if running in dev browser
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = /Mac/i.test(ua)
    ? 'macos'
    : /Win/i.test(ua)
      ? 'windows'
      : /Linux/i.test(ua)
        ? 'linux'
        : 'web';

  return {
    isTauri: false,
    platform,
    arch: 'web-preview',
    version: '0.2.0',
    homeDir: '~',
    gitUserName: '',
    gitUserEmail: '',
  };
}

export interface NativeLocalSshKey {
  name: string;
  publicKeyPath: string;
  privateKeyPath: string;
  publicKey: string;
  keyType: string;
  comment: string;
}

export interface NativeSshTestResult {
  host: string;
  ok: boolean;
  message: string;
}

export async function listNativeSshKeys(): Promise<NativeLocalSshKey[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<NativeLocalSshKey[]>('list_local_ssh_keys');
}

export async function generateNativeSshKey(
  algorithm: 'ed25519' | 'rsa',
  keyName: string,
  comment: string
): Promise<NativeLocalSshKey | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<NativeLocalSshKey>('generate_local_ssh_key', {
    algorithm,
    keyName,
    comment,
  });
}

export async function testNativeSshHost(
  host: string,
  user: string,
  port: number
): Promise<NativeSshTestResult | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<NativeSshTestResult>('test_ssh_host', { host, user, port });
}
