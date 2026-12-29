import { lookup } from "node:dns/promises"
import { BlockList, isIP } from "node:net"

// The app runs inside a home network, so links people paste must not be able to
// reach anything in it (other containers, the router, Home Assistant...).
const internal = new BlockList()
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  internal.addSubnet(network, prefix, "ipv4")
}
// Only 2000::/3 is public IPv6.
const publicV6 = new BlockList()
publicV6.addSubnet("2000::", 3, "ipv6")

export function isPublicAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1]
  const ip = mapped ?? address
  if (isIP(ip) === 4) return !internal.check(ip, "ipv4")
  return isIP(ip) === 6 && publicV6.check(ip, "ipv6")
}

// Returns one address of the host, or throws when any of them is internal.
export async function resolvePublicHost(url: string): Promise<string> {
  const { protocol, hostname } = new URL(url)
  if (protocol !== "https:" && protocol !== "http:") throw new Error("Only web links are allowed")
  const addresses = await lookup(hostname.replace(/^\[|\]$/g, ""), { all: true })
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
    throw new Error("This link does not lead to a public website")
  }
  return addresses[0].address
}

export async function fetchPublic(url: string, init: RequestInit): Promise<Response> {
  let target = url
  for (let hop = 0; hop < 6; hop++) {
    await resolvePublicHost(target)
    const response = await fetch(target, { ...init, redirect: "manual" })
    const location = response.headers.get("location")
    if (response.status < 300 || response.status >= 400 || !location) return response
    target = new URL(location, target).href
  }
  throw new Error("Too many redirects")
}
