import { getTransferAssetsPath } from "./apiPaths"
import type { Fetcher } from "./fetcher"
import type { TransferRequest, TransferResponse } from "./types"

/**
 * Asset transfer API operations.
 *
 * Returns ordered unsigned actions for moving one or more NFTs or tokens
 * between wallets. The steps may include approvals as well as transfers.
 */
export class AssetsAPI {
  constructor(private fetcher: Fetcher) {}

  /**
   * Build transfer actions without signing or submitting them.
   */
  async transferAssets(request: TransferRequest): Promise<TransferResponse> {
    return this.fetcher.post<TransferResponse>(getTransferAssetsPath(), request)
  }
}
