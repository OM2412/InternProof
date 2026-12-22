type Listener<T extends unknown[], R = void> = { addListener(callback: (...args: T) => R): void }

export interface MessageSender {
  id?: string
  url?: string
  documentId?: string
  frameId?: number
  tab?: { id?: number }
}

export interface StorageArea {
  get(keys: string[]): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string[]): Promise<void>
}

interface BrowserApi {
  runtime: {
    id: string
    getURL(path: string): string
    sendMessage(message: unknown): Promise<unknown>
    onMessage: Listener<[unknown, MessageSender, (response: unknown) => void], boolean | void>
  }
  tabs: {
    query(query: { active: true; currentWindow: true }): Promise<{ id?: number; url?: string }[]>
    sendMessage(tabId: number, message: unknown, options: { documentId: string }): Promise<unknown>
    create(options: { url: string }): Promise<unknown>
  }
  scripting: {
    executeScript(options: { target: { tabId: number; frameIds: [0] }; files: string[] }): Promise<{ frameId: number; documentId: string }[]>
  }
  storage: { local: StorageArea & { setAccessLevel(options: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void> } }
}

declare const chrome: BrowserApi
export const browser = chrome
