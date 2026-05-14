/**
 * face-api-init.js
 * Loads the @vladmandic/face-api ESM bundle and exposes it as window.faceapi
 * so the rest of the app (non-module scripts) can use it.
 */
import * as faceapi from '/face-api.esm.js';
window.faceapi = faceapi;
window.dispatchEvent(new Event('faceapi-ready'));
