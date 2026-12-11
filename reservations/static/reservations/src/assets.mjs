import { Asset, Networks } from "@stellar/stellar-sdk";

// Circle: https://developers.circle.com/stablecoins/usdc-contract-addresses
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC = new Asset("USDC", USDC_ISSUER);
export const USDC_CONTRACT = USDC.contractId(Networks.TESTNET);
export const XLM_CONTRACT = Asset.native().contractId(Networks.TESTNET);

export function testnetAsset(contractId) {
  if (contractId === USDC_CONTRACT) return { contractId, symbol: "USDC", issuer: USDC_ISSUER };
  if (contractId === XLM_CONTRACT) return { contractId, symbol: "XLM", issuer: null };
  throw new Error("El activo del contrato no es USDC de Circle ni XLM de Testnet. No podemos mostrar sus montos con seguridad.");
}
