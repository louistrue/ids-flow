// Import and re-export every .ids file below a folder and report which ones keep their meaning.
//   tsx scripts/check-ids-corpus.ts <folder> [output folder]
// Exits with 1 if a file fails or changes. With an output folder, the exports are
// written there, for validation against ids.xsd.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { compareIdsMeaning } from "../lib/ids-semantics"
import { convertGraphToIdsXml } from "../lib/ids-xml-converter"
import { convertIdsXmlToGraph } from "../lib/ids-xml-parser"

const [folder, output] = process.argv.slice(2)
if (!folder) throw new Error("Usage: tsx scripts/check-ids-corpus.ts <folder> [output folder]")
if (output) mkdirSync(output, { recursive: true })

// The editor writes entity names in upper case, which corrects a deliberately invalid sample.
const upperCaseEntity = (xml: string) => xml.replace(/>IfcWall</g, ">IFCWALL<")

// The layout code logs every node it places.
const report = console.log
console.log = () => {}

const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".ids")).sort()
let kept = 0
let corrected = 0

for (const name of files) {
  const xml = readFileSync(join(folder, name), "utf8")
  try {
    const { nodes, edges, metadata } = convertIdsXmlToGraph(xml)
    const exported = convertGraphToIdsXml(nodes, edges, { metadata })
    if (output) writeFileSync(join(output, name.replace(/[\\/]/g, "__")), exported)
    const differences = compareIdsMeaning(xml, exported)
    if (differences.length === 0) kept += 1
    else if (compareIdsMeaning(upperCaseEntity(xml), exported).length === 0) corrected += 1
    else report([`CHANGED ${name}`, ...differences].join("\n  "))
  } catch (error) {
    report(`FAILED ${name}\n  ${error instanceof Error ? error.message : error}`)
  }
}

report(`${kept} of ${files.length} files keep their meaning, ${corrected} corrected on purpose`)
process.exitCode = files.length > 0 && kept + corrected === files.length ? 0 : 1
