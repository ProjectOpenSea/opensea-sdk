import { getApiKeyInfoPath } from "./apiPaths"
import type { Fetcher } from "./fetcher"
import type { ApiKeyInfoResponse } from "./types"

export class KeyInfoAPI {
  constructor(private fetcher: Fetcher) {}

  /** Get the configured rates and expiration of the current API key. */
  async getApiKeyInfo(): Promise<ApiKeyInfoResponse> {
    return this.fetcher.get<ApiKeyInfoResponse>(getApiKeyInfoPath())
  }
}
