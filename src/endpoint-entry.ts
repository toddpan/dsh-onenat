import type { ResolvedEndpoint } from './types.js'

/** Shared by the GUI and model tools: offline/missing entries must not become fake URLs. */
export function endpointEntry(endpoint: Pick<ResolvedEndpoint, 'online' | 'kind' | 'baseUrl' | 'host' | 'port' | 'proto'>): string | undefined {
  if (!endpoint.online) return undefined
  if (endpoint.baseUrl) return endpoint.baseUrl
  if (!endpoint.host) return undefined
  if (endpoint.kind === 'ssh') return endpoint.port ? `ssh -p ${endpoint.port} ${endpoint.host}` : undefined
  if (endpoint.proto === 'http' || endpoint.proto === 'https') {
    return `${endpoint.proto}://${endpoint.host}${endpoint.port ? `:${endpoint.port}` : ''}`
  }
  return endpoint.port ? `${endpoint.proto}://${endpoint.host}:${endpoint.port}` : undefined
}
