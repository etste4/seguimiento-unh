// Configuración pública. No colocar tokens ni credenciales en este archivo.
globalThis.UNH_CONFIG = Object.freeze({
  CSV_URL: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSmMBkLiOm4J3d5q7ML-MxqqrP7Jm5VRb2OSrjMd-ZxBMVmu8tC_-oBrrpU91s0KLAAxs2btzsWUAip/pub?gid=674861698&single=true&output=csv',
  REFRESH_MS: 60_000,
  TIMEOUT_MS: 20_000,
  // Dos reintentos por ciclo como máximo; las peticiones siguen siendo secuenciales.
  RETRY_DELAYS_MS: Object.freeze([5_000, 10_000])
});
