import { config } from '../../config/env.js';

export interface MediaPath {
  name: string;
  ready: boolean;
}

/** Minimal client for the MediaMTX control API (v3). */
export class MediaMtxClient {
  constructor(private readonly baseUrl: string = config.media.apiUrl) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) throw new Error(`MediaMTX ${path} responded ${res.status}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** All paths known to the media server (follows pagination). */
  async listPaths(): Promise<MediaPath[]> {
    const out: MediaPath[] = [];
    for (let page = 0; ; page++) {
      const data = await this.request<{
        pageCount: number;
        items: { name: string; ready: boolean }[];
      }>(`/v3/paths/list?page=${page}&itemsPerPage=200`);
      out.push(...data.items.map((i) => ({ name: i.name, ready: i.ready })));
      if (page + 1 >= data.pageCount) break;
    }
    return out;
  }

  /** Disconnect whoever is publishing to `path` (RTMP and WebRTC). Best effort. */
  async kickPublisher(path: string): Promise<number> {
    let kicked = 0;
    for (const [list, kick] of [
      ['/v3/rtmpconns/list', '/v3/rtmpconns/kick'],
      ['/v3/webrtcsessions/list', '/v3/webrtcsessions/kick']
    ] as const) {
      try {
        const data = await this.request<{
          items: { id: string; path: string; state?: string }[];
        }>(`${list}?itemsPerPage=1000`);
        for (const item of data.items) {
          if (item.path === path && (item.state === undefined || item.state === 'publish')) {
            await this.request(`${kick}/${item.id}`, { method: 'POST' });
            kicked++;
          }
        }
      } catch {
        // Media server unreachable or endpoint unavailable: nothing to kick.
      }
    }
    return kicked;
  }
}

export const mediaMtx = new MediaMtxClient();
