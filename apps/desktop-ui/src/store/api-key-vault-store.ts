import { create } from "zustand"

export type ApiKeyEnv = "development" | "staging" | "production"

export interface ApiKeyEntry {
    id: string
    name: string
    apiKey: string
    secret: string
    env: ApiKeyEnv
    notes: string
    createdAt: number
    updatedAt: number
}

interface ApiKeyVaultStore {
    entries: ApiKeyEntry[]
    /** Starts true so the list shows nothing, not the empty state, before the first load. */
    isLoading: boolean
    /** Stored entries that could not be decrypted on the last load (hidden, left untouched). */
    unreadable: number

    setEntries: (entries: ApiKeyEntry[], unreadable?: number) => void
    addEntry: (entry: ApiKeyEntry) => void
    updateEntry: (entry: ApiKeyEntry) => void
    deleteEntry: (id: string) => void
    setLoading: (loading: boolean) => void
    clearEntries: () => void
}

export const useApiKeyVaultStore = create<ApiKeyVaultStore>((set) => ({
    entries: [],
    isLoading: true,
    unreadable: 0,

    setEntries: (entries, unreadable = 0) => set({ entries, unreadable }),
    addEntry: (entry) => set((state) => ({ entries: [entry, ...state.entries] })),
    updateEntry: (entry) =>
        set((state) => ({
            entries: state.entries.map((e) => (e.id === entry.id ? entry : e)),
        })),
    deleteEntry: (id) =>
        set((state) => ({
            entries: state.entries.filter((e) => e.id !== id),
        })),
    setLoading: (loading) => set({ isLoading: loading }),
    clearEntries: () => set({ entries: [], unreadable: 0 }),
}))
