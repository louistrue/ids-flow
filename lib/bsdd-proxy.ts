import { NextResponse } from "next/server"

// bSDD sends no CORS headers, so the browser cannot ask it directly.
const BSDD = "https://api.bsdd.buildingsmart.org/api"

/** Ask bSDD and answer with what `read` makes of it. Answers are cached for `seconds`. */
export async function proxyBsdd<T>(path: string, params: Record<string, string>, read: (answer: unknown) => T, seconds: number) {
  try {
    const response = await fetch(`${BSDD}/${path}?${new URLSearchParams(params)}`, {
      headers: { Accept: "application/json", "User-Agent": "IDSedit" },
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: seconds },
    })
    if (!response.ok) throw new Error(`bSDD answered ${response.status}`)
    return NextResponse.json(read(await response.json()), {
      headers: { "Cache-Control": `public, s-maxage=${seconds}` },
    })
  } catch (error) {
    console.error("bSDD request failed:", error)
    return NextResponse.json({ error: "bSDD is not available" }, { status: 502 })
  }
}
