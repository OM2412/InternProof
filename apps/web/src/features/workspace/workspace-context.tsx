import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createIndexedDbRepository } from './indexed-db'
import type { WorkspaceRecords, WorkspaceRepository } from './repository'

type Resource = { phase: 'loading' } | { phase: 'error' } | { phase: 'ready'; records: WorkspaceRecords }
type WorkspaceState = {
  resource: Resource
  repository: WorkspaceRepository
  refresh: (showLoading?: boolean) => Promise<void>
  write: <T>(action: (repository: WorkspaceRepository) => Promise<T>) => Promise<T>
}

const Workspace = createContext<WorkspaceState | null>(null)
const localRepository = createIndexedDbRepository()

export function WorkspaceProvider({ children, repository = localRepository }: { children: ReactNode; repository?: WorkspaceRepository }) {
  const [resource, setResource] = useState<Resource>({ phase: 'loading' })
  const generation = useRef(0)
  const refresh = useCallback(async (showLoading = false) => {
    const request = ++generation.current
    if (showLoading) setResource({ phase: 'loading' })
    try {
      const records = await repository.load()
      if (request === generation.current) setResource({ phase: 'ready', records })
    } catch {
      if (request === generation.current) setResource({ phase: 'error' })
    }
  }, [repository])

  useEffect(() => {
    void refresh(true)
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => {
      ++generation.current
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  async function write<T>(action: (repo: WorkspaceRepository) => Promise<T>): Promise<T> {
    const result = await action(repository)
    await refresh()
    return result
  }

  return <Workspace.Provider value={{ resource, repository, refresh, write }}>{children}</Workspace.Provider>
}

export function useWorkspace() {
  const workspace = useContext(Workspace)
  if (!workspace) throw new Error('Missing workspace provider')
  return workspace
}
