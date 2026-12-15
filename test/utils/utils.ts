import { randomBytes } from "node:crypto"
import { expect } from "vitest"
import type { Listing, Offer } from "../../src/api/types"
import { getCurrentUnixTimestamp, TimeInSeconds } from "../../src/utils"

export const expectValidOrder = (order: Offer | Listing) => {
  const requiredFields = [
    "orderHash",
    "chain",
    "protocolData",
    "protocolAddress",
    "price",
    "status",
  ]
  for (const field of requiredFields) {
    expect(field in order).toBe(true)
  }
}

/**
 * Generates a random expiration timestamp between 75 minutes and 2 hours from now.
 * The API rejects item offers that last under 1 hour from both their start time
 * and receipt, so the floor leaves room for signing and request latency.
 * Uses cryptographically secure random bytes with rejection sampling to ensure
 * uniform distribution and avoid modulo bias.
 *
 * @returns Unix timestamp in seconds representing a future expiration time
 */
export const getRandomExpiration = (): number => {
  const now = getCurrentUnixTimestamp()
  const minLifetime = TimeInSeconds.MINUTE * 75
  const maxLifetime = TimeInSeconds.HOUR * 2
  const range = maxLifetime - minLifetime + 1

  const maxValue = 0xffffffff // 2^32 - 1
  const rejectionThreshold = maxValue - (maxValue % range)

  let randomValue: number
  do {
    const randomBuffer = randomBytes(4)
    randomValue = randomBuffer.readUInt32BE(0)
  } while (randomValue >= rejectionThreshold)

  const randomSeconds = (randomValue % range) + minLifetime
  return now + randomSeconds
}

export const getRandomSalt = (): bigint => {
  const saltBuffer = randomBytes(32)
  return BigInt(`0x${saltBuffer.toString("hex")}`)
}

/**
 * Process items in batches with controlled concurrency
 * @param items Array of items to process
 * @param batchSize Number of items to process concurrently in each batch
 * @param processor Async function to process each item
 */
export const processInBatches = async <T, R>(
  items: T[],
  batchSize: number,
  processor: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = []

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)

    const promises = batch.map(processor)
    const batchResults = await Promise.all(promises)

    results.push(...batchResults)
  }

  return results
}
