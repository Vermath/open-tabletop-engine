/**
 * WebKit gives a standalone Web Audio graph an ambient output. A media element
 * can instead play the actual mix, including the device and interface gains.
 * The stream is generated locally. It never opens a microphone or a network URL.
 */
export function iosEffectOutput(audio: AudioContext, route: (target: AudioNode) => void) {
  let stream: MediaStreamAudioDestinationNode | undefined;
  try {
    const element = new Audio();
    stream = audio.createMediaStreamDestination();
    const sink = stream;
    const [track] = sink.stream.getAudioTracks();
    if (!track) throw new Error("No effects output");
    element.setAttribute("playsinline", "");
    element.srcObject = sink.stream;
    let closed = false;
    let selected = false;
    let playing = false;
    let activated = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    function direct() {
      if (closed) return;
      activated = false;
      ++attempt;
      playing = false;
      if (selected) route(audio.destination);
      selected = false;
    }

    function rest() {
      const wasActivated = activated;
      direct();
      activated = wasActivated;
      element.pause();
    }

    element.onpause = () => { if (element.paused && playing) direct(); };
    element.onerror = track.onended = direct;

    const start = (gesture: boolean) => {
      if (closed || track.readyState === "ended" || (gesture && activated)) return;
      clearTimeout(timer);
      // Let other media reclaim the output between bursts of effects.
      timer = setTimeout(rest, 3000);
      if (playing && !element.paused && !gesture) return;
      const id = ++attempt;
      try {
        // WebKit only pulls a MediaStreamAudioDestinationNode with an input.
        // Feed a short, silent buffer so play() can settle before the first cue.
        if (!playing || element.paused) {
          const input = audio.createBufferSource();
          input.buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate / 8), audio.sampleRate);
          input.connect(sink);
          input.onended = () => input.disconnect();
          input.start();
        }
        playing = true;
        // Keep the speakers connected until playback succeeds. iOS can reject
        // pointerup and accept touchend during the very same gesture.
        void element.play().then(() => {
          if (closed || id !== attempt) return;
          if (element.paused || track.readyState === "ended") return direct();
          if (!selected) route(sink);
          selected = activated = true;
        }, () => { if (id === attempt) direct(); });
      } catch {
        direct();
      }
    };

    return {
      start,
      close() {
        closed = true;
        clearTimeout(timer);
        element.onpause = element.onerror = track.onended = null;
        element.pause();
        element.srcObject = null;
        track.stop();
      },
    };
  } catch {
    // Some embedded browsers expose only part of the media stream API.
    stream?.stream.getTracks().forEach(track => track.stop());
    return undefined;
  }
}
