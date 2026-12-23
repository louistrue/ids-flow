/** Search in the buildingSMART Data Dictionary (bSDD), through this app's own API routes. */

export interface BsddDictionary {
  uri: string
  name: string
  version: string
  owner: string
}

export interface BsddClass {
  uri: string
  code: string
  name: string
  dictionaryUri: string
  /** What IDS calls the classification system. */
  dictionaryName: string
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value : [])

/** Dictionaries in use: public, the latest version of each, by name. */
export function readDictionaries(answer: any): BsddDictionary[] {
  return list(answer?.dictionaries)
    .filter(dictionary => dictionary.isLatestVersion !== false && dictionary.isPrivate !== true && dictionary.status !== "Inactive")
    .map(dictionary => ({
      uri: text(dictionary.uri),
      name: text(dictionary.name),
      version: text(dictionary.version),
      owner: text(dictionary.organizationNameOwner),
    }))
    .filter(dictionary => dictionary.uri && dictionary.name)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The search over all dictionaries finds a class once per version of its dictionary. Keep the newest. */
function newestVersions(classes: BsddClass[]): BsddClass[] {
  const newest = new Map<string, BsddClass>()
  for (const found of classes) {
    // ".../uri/etim/etim/10.1": the version comes last
    const key = JSON.stringify([found.dictionaryUri.replace(/\/[^/]*$/, ""), found.code])
    const known = newest.get(key)
    if (!known || known.dictionaryUri.localeCompare(found.dictionaryUri, "en", { numeric: true }) < 0) newest.set(key, found)
  }
  return [...newest.values()]
}

/**
 * Classes from a search in one dictionary or in all of them. Classes without a code
 * are left out: there is nothing an element in a model could refer to.
 */
export function readClasses(answer: any): BsddClass[] {
  const single = answer?.dictionary
  const names = new Map(list(answer?.dictionaries).map(dictionary => [text(dictionary.uri), text(dictionary.name)]))
  const classes = list(single ? single.classes : answer?.classes)
    .map(found => {
      const dictionaryUri = single ? text(single.uri) : text(found.dictionaryUri)
      return {
        uri: text(found.uri),
        code: text(found.referenceCode) || text(found.code),
        name: text(found.name),
        dictionaryUri,
        dictionaryName: single ? text(single.name) : text(found.dictionaryName) || names.get(dictionaryUri) || "",
      }
    })
    .filter(found => found.code && found.dictionaryName)
  return single ? classes : newestVersions(classes)
}

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error("bSDD does not answer right now. Try again in a moment.")
  return response.json()
}

export function loadDictionaries(signal?: AbortSignal): Promise<BsddDictionary[]> {
  return get("/api/bsdd/dictionaries", signal)
}

export function searchClasses(query: string, dictionaryUri: string, signal?: AbortSignal): Promise<BsddClass[]> {
  const params = new URLSearchParams({ q: query, ...(dictionaryUri && { dictionary: dictionaryUri }) })
  return get(`/api/bsdd/classes?${params}`, signal)
}
