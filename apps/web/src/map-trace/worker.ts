import { analyzeMap, type TraceRequest } from "./analysis.js";

self.onmessage = ({ data }: MessageEvent<TraceRequest>) => {
  self.postMessage(analyzeMap(data));
};
