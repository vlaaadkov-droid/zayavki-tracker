import { afterEach, describe, expect, it, vi } from 'vitest';
import { hardRefreshApp } from '../utils/appUpdate';

describe('appUpdate / hardRefreshApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('очищает все кэши Cache Storage, активирует waiting SW и перезагружает с _refresh', async () => {
    const deleteCache = vi.fn().mockResolvedValue(true);
    const keysCache = vi.fn().mockResolvedValue(['workbox-precache-v1', 'runtime-v1']);
    const postMessage = vi.fn();
    const update = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn();

    vi.stubGlobal('window', {
      caches: { keys: keysCache, delete: deleteCache },
      location: { href: 'https://example.com/app/' },
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistrations: vi.fn().mockResolvedValue([
          {
            update,
            waiting: { postMessage },
          },
        ]),
      },
    });

    await hardRefreshApp({ reload });

    expect(keysCache).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('workbox-precache-v1');
    expect(deleteCache).toHaveBeenCalledWith('runtime-v1');
    expect(update).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload.mock.calls[0]?.[0]).toContain('_refresh=');
  });

  it('безопасно отрабатывает, если caches и serviceWorker недоступны', async () => {
    const reload = vi.fn();
    vi.stubGlobal('window', {
      location: { href: 'https://example.com/' },
    });
    vi.stubGlobal('navigator', {});

    await expect(hardRefreshApp({ reload })).resolves.toBeUndefined();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload.mock.calls[0]?.[0]).toContain('_refresh=');
  });
});
