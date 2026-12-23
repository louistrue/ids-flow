import { readDictionaries } from "@/lib/bsdd"
import { proxyBsdd } from "@/lib/bsdd-proxy"

export function GET() {
  return proxyBsdd("Dictionary/v1", { Limit: "1000" }, readDictionaries, 86_400)
}
