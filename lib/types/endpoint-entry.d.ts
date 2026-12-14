import type { ResolvedEndpoint } from './types.js';
/** Shared by the GUI and model tools: offline/missing entries must not become fake URLs. */
export declare function endpointEntry(endpoint: Pick<ResolvedEndpoint, 'online' | 'kind' | 'baseUrl' | 'host' | 'port' | 'proto'>): string | undefined;
