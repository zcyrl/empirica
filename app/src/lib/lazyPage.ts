import { lazy, type ComponentType } from 'react'

const KEY = 'empirica-chunk-reload'

/**
 * lazy() that survives a deploy: page files are renamed on every release, so a
 * tab left open across one asks for a file that no longer exists. Reload once
 * to pick up the new release; if that does not help, let the error surface.
 */
export const lazyPage = <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
  lazy(async () => {
    try {
      const page = await load()
      sessionStorage.removeItem(KEY)
      return page
    } catch (err) {
      if (sessionStorage.getItem(KEY)) throw err
      sessionStorage.setItem(KEY, '1')
      window.location.reload()
      return new Promise<never>(() => {})
    }
  })
