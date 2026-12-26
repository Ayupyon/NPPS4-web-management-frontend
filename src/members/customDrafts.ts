import type { CustomMember } from './custom'

export interface CustomDraft { member: CustomMember; revision?: number | null; original?: string }

// Art can exceed the localStorage quota. Resolve only after the IndexedDB transaction commits.
export function customDraft(id?: number, write?: CustomDraft | null): Promise<CustomDraft | undefined> {
  const key = id ?? 'new'
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('npps4.custom-members.59.4', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('drafts')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('drafts', write === undefined ? 'readonly' : 'readwrite')
        const store = tx.objectStore('drafts')
        const read = write === undefined ? store.get(key) : undefined
        if (write === null) store.delete(key)
        else if (write) store.put(write, key)
        tx.oncomplete = () => resolve(read?.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}
