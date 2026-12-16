// Everything SR_Comms needs from npm, as one ES module (www/lib/mx.js). The Rust crypto WASM is loaded by the SDK from
// ./pkg/matrix_sdk_crypto_wasm_bg.wasm next to this file.
export * as sdk from 'matrix-js-sdk';
export * as cryptoApi from 'matrix-js-sdk/lib/crypto-api/index.js';
export { default as jsQR } from 'jsqr';
export { default as qrcode } from 'qrcode-generator';
