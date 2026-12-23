import { NextResponse, type NextRequest } from "next/server"
import { readClasses } from "@/lib/bsdd"
import { proxyBsdd } from "@/lib/bsdd-proxy"

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? ""
  const dictionary = request.nextUrl.searchParams.get("dictionary") ?? ""
  if (query.length < 2 || query.length > 100 || dictionary.length > 500) {
    return NextResponse.json({ error: "Search for 2 to 100 characters" }, { status: 400 })
  }
  return dictionary
    ? proxyBsdd("SearchInDictionary/v1", { DictionaryUri: dictionary, SearchText: query, Limit: "50" }, readClasses, 3_600)
    : proxyBsdd("TextSearch/v2", { SearchText: query, TypeFilter: "Class", Limit: "50" }, readClasses, 3_600)
}
