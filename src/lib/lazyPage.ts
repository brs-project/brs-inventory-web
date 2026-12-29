import { lazy, type ComponentType } from 'react'

const RELOADED_AT = 'brs-page-reload'

/** Notes the reload and says whether one is allowed. At most one a minute, so a page that is really broken cannot loop. */
function mayReload(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < 60_000) return false
    sessionStorage.setItem(RELOADED_AT, String(Date.now()))
    return true
  } catch {
    return false
  }
}

/**
 * Loads a page file. Each release renames these files and removes the old ones, so a browser tab opened before a
 * release asks for a file that is gone. Reloading fetches the new release at the same address.
 */
export async function loadPage<T>(load: () => Promise<T>, reload: () => void = () => window.location.reload()): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (!navigator.onLine || !mayReload()) throw error
    reload()
    return new Promise<T>(() => {}) // keep the loading screen up until the reload happens
  }
}

export const lazyPage = (load: () => Promise<{ default: ComponentType }>) => lazy(() => loadPage(load))
