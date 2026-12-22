// A public production build must not probe the visitor's loopback interfaces by default.
export const apiOrigin: string | undefined = import.meta.env.VITE_SYNC_API_ORIGIN?.trim() || (import.meta.env.DEV ? 'http://localhost:8787' : undefined)
