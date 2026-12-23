import { test } from "node:test"
import assert from "node:assert/strict"
import { readClasses, readDictionaries } from "./bsdd"

test("dictionaries: only current public ones, by name", () => {
  const answer = { dictionaries: [
    { uri: "u2", name: "Uniclass", version: "2026", isLatestVersion: true, organizationNameOwner: "NBS" },
    { uri: "u1", name: "Uniclass", version: "2025", isLatestVersion: false },
    { uri: "p", name: "Private", version: "1", isPrivate: true },
    { uri: "o", name: "Old", version: "1", status: "Inactive" },
    { uri: "e", name: "ETIM", version: "10" },
  ] }
  assert.deepEqual(readDictionaries(answer).map(dictionary => dictionary.uri), ["e", "u2"])
})

test("classes of one dictionary take their system from it and need a code", () => {
  const answer = { dictionary: { name: "Uniclass 2015", uri: "d", classes: [
    { uri: "a", name: "Window units", referenceCode: "Pr_30_59_98", code: "ignored" },
    { uri: "b", name: "Doors", code: "D1" },
    { uri: "c", name: "No code" },
  ] } }
  assert.deepEqual(readClasses(answer).map(found => [found.code, found.dictionaryName]), [["Pr_30_59_98", "Uniclass 2015"], ["D1", "Uniclass 2015"]])
})

test("classes of all dictionaries find their dictionary's name", () => {
  const answer = {
    classes: [{ uri: "a", name: "Window", referenceCode: "W", dictionaryUri: "d" }, { uri: "b", name: "Lost", referenceCode: "L", dictionaryUri: "?" }],
    dictionaries: [{ uri: "d", name: "ETIM" }],
  }
  assert.deepEqual(readClasses(answer).map(found => found.dictionaryName), ["ETIM"])
})

test("a class found in several versions of a dictionary is listed once, from the newest", () => {
  const found = (version: string, code: string) => ({
    uri: `https://x/etim/${version}/class/${code}`, name: "Window", code, dictionaryUri: `https://x/etim/${version}`, dictionaryName: "ETIM",
  })
  const answer = { classes: [found("9.0", "W"), found("10.1", "W"), found("10.0", "W"), found("9.0", "D")] }
  assert.deepEqual(readClasses(answer).map(({ dictionaryUri, code }) => [dictionaryUri, code]), [["https://x/etim/10.1", "W"], ["https://x/etim/9.0", "D"]])
})

test("an unexpected answer gives no results", () => {
  for (const answer of [null, {}, { dictionary: null }, { classes: "x" }]) assert.deepEqual(readClasses(answer), [])
})
