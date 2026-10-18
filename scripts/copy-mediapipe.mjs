// Copies the MediaPipe WASM runtime next to the app so the background-removal step never calls a third-party CDN
// (kids' photos are processed on their own phone and nothing is fetched from elsewhere). Runs on postinstall.
import { cpSync, existsSync, mkdirSync } from "node:fs";
const from = "node_modules/@mediapipe/tasks-vision/wasm";
const to = "public/mediapipe/wasm";
if (existsSync(from)) {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log("mediapipe wasm copied to", to);
}
