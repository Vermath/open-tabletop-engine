import type { TableSound } from "@open-tabletop/api-contracts/audio-cue";
import { renderSound } from "./soundscape.js";

self.onmessage = (event: MessageEvent<TableSound>) => {
  const wave = renderSound(event.data);
  self.postMessage(wave, { transfer: [wave] });
};
