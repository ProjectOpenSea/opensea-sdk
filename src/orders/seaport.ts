/**
 * The boundary between the SDK's JSON order shapes and seaport-js's bigint types.
 *
 * The SDK takes and returns orders the way the OpenSea API carries them (numbers as decimal
 * strings). seaport-js 6 takes and returns bigints. Everything handed to seaport-js goes through
 * the `to*` helpers here, and every order seaport-js produces goes through `orderToJson` before the
 * SDK posts or returns it.
 */
import {
  orderComponentsFromJson,
  orderFromJson,
  type OrderComponents as SeaportOrderComponents,
  type OrderWithCounter as SeaportOrderWithCounter,
  orderComponentsToJson as seaportOrderComponentsToJson,
  orderToJson as seaportOrderToJson,
  type TransactionOverrides,
} from "@opensea/seaport-js"
import { type Address, numberToHex } from "viem"
import type { OrderComponents, OrderWithCounter } from "./types"

// `orderFromJson` and `orderComponentsFromJson` validate what they read and
// throw SeaportError("INVALID_ORDER_JSON") on a malformed address, byte string
// or number, so a bad order fails here rather than onchain.

/** An order from the API (or any JSON order) as the bigint order seaport-js takes. */
export const toSeaportOrder = (
  order: OrderWithCounter,
): SeaportOrderWithCounter => orderFromJson(order)

/** JSON order components as the bigint components seaport-js takes. */
export const toSeaportOrderComponents = (
  components: OrderComponents,
): SeaportOrderComponents => orderComponentsFromJson(components)

// seaport-js writes the salt as a decimal string. The SDK keeps posting it the
// way 5.x did, as a 0x-prefixed 32 byte hex string, so orders reach the API in
// the same format as every order created before.
const withHexSalt = <T extends { salt: string }>(
  components: T,
  salt: bigint,
): T => ({ ...components, salt: numberToHex(salt, { size: 32 }) })

/** A signed order from seaport-js in the JSON shape the SDK posts and returns. */
export const orderToJson = (
  order: SeaportOrderWithCounter,
): OrderWithCounter => {
  const json = seaportOrderToJson(order)
  return {
    ...json,
    parameters: withHexSalt(json.parameters, order.parameters.salt),
  }
}

/** Order components from seaport-js in the JSON shape the SDK returns. */
export const orderComponentsToJson = (
  components: SeaportOrderComponents,
): OrderComponents =>
  withHexSalt(seaportOrderComponentsToJson(components), components.salt)

/** An SDK address string as the viem `Address` type seaport-js takes. */
export const toAddress = (address: string): Address => address as Address

const OVERRIDE_BIGINT_FIELDS = [
  "gas",
  "gasPrice",
  "maxFeePerGas",
  "maxPriorityFeePerGas",
  "value",
] as const

/** Override keys the SDK passes on to seaport-js. Anything else is dropped. */
export const SUPPORTED_OVERRIDE_KEYS = [
  "gas",
  "gasLimit",
  "gasPrice",
  "maxFeePerGas",
  "maxPriorityFeePerGas",
  "nonce",
  "value",
  "authorizationList",
] as const

/**
 * Transaction overrides as the SDK has always taken them (ethers-style, `gasLimit`, numbers or
 * strings accepted) in the form seaport-js 6 takes (`gas`, bigints). seaport-js has no field for
 * the other ethers keys (`accessList`, `type`, `chainId`, `customData`, ...), so they are dropped,
 * and named through `logger` when one is given.
 */
export const toSeaportOverrides = (
  overrides?: Record<string, unknown>,
  logger?: (message: string) => void,
): TransactionOverrides | undefined => {
  if (!overrides) return undefined
  const source: Record<string, unknown> = { ...overrides }
  if (source.gas == null && source.gasLimit != null) {
    source.gas = source.gasLimit
  }
  const result: TransactionOverrides = {}
  for (const field of OVERRIDE_BIGINT_FIELDS) {
    const value = source[field]
    if (value !== undefined && value !== null) {
      result[field] = BigInt(value as string | number | bigint)
    }
  }
  if (source.nonce !== undefined && source.nonce !== null) {
    result.nonce = Number(source.nonce)
  }
  if (source.authorizationList !== undefined) {
    result.authorizationList =
      source.authorizationList as TransactionOverrides["authorizationList"]
  }
  const dropped = Object.keys(overrides).filter(
    key =>
      !(SUPPORTED_OVERRIDE_KEYS as readonly string[]).includes(key) &&
      overrides[key] !== undefined,
  )
  if (dropped.length > 0) {
    logger?.(
      `Ignoring transaction overrides seaport-js does not take: ${dropped.join(", ")}. Supported: ${SUPPORTED_OVERRIDE_KEYS.join(", ")}.`,
    )
  }
  return result
}
