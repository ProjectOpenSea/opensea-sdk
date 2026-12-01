import type { AccountResolveResponse } from "@opensea/api-types"
import {
  type Camelize,
  Chain,
  OpenSeaSDK,
  type ResolveAccountResponse,
} from "@opensea/sdk/viem"
import { createPublicClient, http } from "viem"
import { mainnet } from "viem/chains"

// The API uses snake_case; the SDK converts response keys to camelCase.
// @opensea/api-types describes the wire format, so its types are snake_case.
async function main(): Promise<void> {
  const publicClient = createPublicClient({
    chain: mainnet,
    transport: http(),
  })
  const sdk = new OpenSeaSDK(
    { publicClient },
    {
      chain: Chain.Mainnet,
      apiKey: "YOUR_API_KEY",
    },
  )

  // Wrong. This compiles, because AccountResolveResponse's only required
  // property (`address`) has no underscore, but every snake_case field reads
  // undefined at runtime: the runtime key is `ensName`.
  const wrong: AccountResolveResponse =
    await sdk.api.accounts.resolveAccount("vitalik.eth")
  console.log(wrong.ens_name)

  // Right: the SDK's own response type, already camelCase.
  const account: ResolveAccountResponse =
    await sdk.api.accounts.resolveAccount("vitalik.eth")
  console.log(account.ensName)

  // Right: for a response with no SDK alias, wrap the wire type in Camelize.
  const camelized: Camelize<AccountResolveResponse> =
    await sdk.api.accounts.resolveAccount("vitalik.eth")
  console.log(camelized.ensName)

  // camelizeResponse: false skips the conversion for one call, for responses
  // whose keys are data rather than field names (getTraits, for example, is
  // keyed by trait names). Write it as the literal `false` inline, or the
  // declared type stays Camelize<T>.
  type UploadPolicy = { upload_url: string; success_action_status: string }

  const policy = await sdk.api.get<UploadPolicy>(
    "/api/v2/some/path",
    undefined,
    { camelizeResponse: false },
  )
  console.log(policy.success_action_status)
  // @ts-expect-error the rewrite did not run, so there is no successActionStatus
  console.log(policy.successActionStatus)

  // These still skip the conversion at runtime, but the declared type is
  // Camelize<T>, which claims camelCase properties the response lacks.
  const skipRewrite = Math.random() > 0.5
  await sdk.api.get<UploadPolicy>("/api/v2/some/path", undefined, {
    camelizeResponse: skipRewrite,
  })
  // A const declaration widens `false` to `boolean`; `as const` keeps it.
  const options = { camelizeResponse: false }
  await sdk.api.get<UploadPolicy>("/api/v2/some/path", undefined, options)
}

main().catch(console.error)
