import type { AudioTrack, Scene } from "@open-tabletop/core";

export function hasHeroVoices(scene?: Scene) {
  // Both the illustrated and the simple demo use the same two heroes and scene IDs.
  return scene?.metadata.starterAdventure === "ember-vault" ||
    (scene?.campaignId === "camp_demo" && scene.id === "scn_vault_entry");
}

// Stable paths survive a new web build and don't embed the host or a private table address in a track.
function line(id: string, speaker: string, text: string) {
  return { id, speaker, text, url: "/assets/ember-vault/" + id + ".mp3" };
}

export const heroVoices = [
  line("valen-tripwire", "Valen Ash", "Wait. A tripwire!"),
  line("valen-guard", "Valen Ash", "Stay behind me."),
  line("valen-healing", "Valen Ash", "A little healing, please?"),
  line("valen-gold", "Valen Ash", "Split the gold."),
  line("mira-sleep", "Mira Vale", "Sleep tight."),
  line("mira-storm", "Mira Vale", "Storm, answer me!"),
  line("mira-key", "Mira Vale", "I’ll keep the key."),
  line("mira-touch", "Mira Vale", "What? I barely touched it!"),
] as const;
export type HeroVoice = typeof heroVoices[number];
export const heroCaptionMs = 3500;

export function heroVoice(url: string) {
  return heroVoices.find(voice => voice.url === url);
}

/** An audition is a local one-shot. Only an explicit add creates a real campaign track. */
export function voicePreview(voice: HeroVoice): AudioTrack {
  return {
    name: voice.speaker + " · " + voice.text, url: voice.url, kind: "sfx", loop: false, playing: false, volume: .8,
    id: voice.id, campaignId: "", createdBy: "", createdAt: "", updatedAt: "",
  };
}
