import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectEmberTable, tableSeat } from "./table-seats.js";

declare global {
  interface Window {
    mediaProbe: {
      peers: RTCPeerConnection[];
      tracks: MediaStreamTrack[];
      requests: number;
      devices: number;
      screens: number;
    };
  }
}

// Keep the real WebRTC transport, receivers, decoders and getUserMedia. The
// browser gets only fake inputs and a hand-painted canvas instead of a desktop.
async function observe(page: Page) {
  await page.addInitScript(() => {
    const probe: Window["mediaProbe"] = { peers: [], tracks: [], requests: 0, devices: 0, screens: 0 };
    window.mediaProbe = probe;
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(options?: RTCConfiguration) {
        super(options);
        probe.peers.push(this);
      }
    };
    const devices = navigator.mediaDevices;
    const capture = devices.getUserMedia.bind(devices);
    const enumerate = devices.enumerateDevices.bind(devices);
    devices.enumerateDevices = async () => {
      ++probe.devices;
      return enumerate();
    };
    devices.getUserMedia = async (options) => {
      ++probe.requests;
      const stream = await capture(options);
      probe.tracks.push(...stream.getTracks());
      return stream;
    };
    devices.getDisplayMedia = async () => {
      ++probe.screens;
      const sheet = document.createElement("canvas");
      sheet.width = 768;
      sheet.height = 432;
      const ctx = sheet.getContext("2d")!;
      const stream = sheet.captureStream(10);
      const [track] = stream.getVideoTracks();
      probe.tracks.push(track!);
      function draw() {
        ctx.fillStyle = "#194133";
        ctx.fillRect(0, 0, 768, 432);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#f2d3a6";
        ctx.strokeRect(30, 30, 708, 372);
        ctx.fillStyle = "#f2d3a6";
        ctx.font = "bold 40px serif";
        ctx.textAlign = "center";
        ctx.fillText("The lost chart", 384, 172);
        ctx.font = "25px serif";
        ctx.fillText("~  Follow the tide  ~", 384, 225);
        ctx.fillRect(254, 274, 130 + 100 * Math.sin(Date.now() / 1800), 2);
        if (track?.readyState === "live") setTimeout(draw, 100);
      }
      draw();
      return stream;
    };
  });
}

function seat(page: Page) {
  const panel = page.getByRole("complementary", { name: "Table call", exact: true });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const liveTracks = () => page.evaluate(() => window.mediaProbe.tracks.filter((t) => t.readyState === "live").map((t) => t.kind));
  const remote = panel.locator("article[data-connection]");
  const ready = () => expect(remote).toHaveAttribute("data-connection", "connected", { timeout: 25_000 });
  const zeroCapture = async () => expect(await page.evaluate(() => {
    const { requests, screens, devices } = window.mediaProbe;
    return { requests, screens, devices };
  })).toEqual({ requests: 0, screens: 0, devices: 0 });
  return { page, panel, button, remote, ready, liveTracks, zeroCapture };
}

async function showCall(page: Page, role: "gm" | "player") {
  await observe(page);
  await tableSeat(page, role);
  return openCall(page, role);
}

async function openCall(page: Page, role: "gm" | "player") {
  const ui = seat(page);
  if (role === "player") await page.getByRole("button", { name: "Tools", exact: true }).tap();
  const open = page.getByRole("button", { name: "Table call", exact: true });
  await expect(open).toBeVisible({ timeout: 20_000 });
  await open.click();
  await expect(ui.panel).toContainText("network address");
  await ui.zeroCapture();
  expect(await page.evaluate(() => window.mediaProbe.peers.length)).toBe(0);
  return ui;
}

type Seat = ReturnType<typeof seat>;

async function proof(ui: Seat, info: TestInfo, name: string) {
  await ui.page.bringToFront();
  expect(await ui.panel.evaluate((panel) => {
    const rect = panel.getBoundingClientRect();
    return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      && [panel, ...panel.querySelectorAll(".call-capture,.call-buttons,.call-scroll")].every((el) => el.scrollWidth <= el.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await ui.page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function receiving(page: Page) {
  return page.evaluate(async () => {
    const stats = await window.mediaProbe.peers.at(-1)?.getStats();
    const result: string[] = [];
    stats?.forEach((entry) => {
      if (entry.type === "inbound-rtp" && entry.bytesReceived > 0) result.push(entry.kind);
    });
    return result.sort();
  });
}

// Validate the pixels presented to the guest, including scaling, video layout
// and decoding. The first frame after replacing a track may still be blank.
async function chartIsVisible(guest: Seat) {
  const frame = await guest.remote.locator("video").screenshot({ timeout: 3_000 });
  return guest.page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 144;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(50, 32, 156, 65).data;
    let green = 0;
    let lettering = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const red = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
      if (g > 42 && g > red + 14 && g > b + 4) green++;
      if (red > 140 && g > 120 && b < red - 12) lettering++;
    }
    return green > 6_000 && lettering > 50;
  }, frame.toString("base64"));
}

async function inviteAside(gm: Seat) {
  await gm.button("Private conversation").click();
  await gm.panel.getByRole("checkbox").check();
  await gm.button("Invite and move").click();
  await expect(gm.panel).toHaveAttribute("data-private", "true");
  await expect(gm.remote).toHaveCount(0);
}

test("two real peers join muted, share media, step aside privately and return with capture stopped", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(175_000);
  const mobile = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const player = await mobile.newPage();
  const errors: string[] = [];
  for (const p of [page, player]) {
    p.on("pageerror", (error) => errors.push(error.message));
    p.on("console", (line) => { if (line.type() === "error" && line.text().includes("same key")) errors.push(line.text()); });
  }
  try {
    await page.setViewportSize({ width: 1366, height: 842 });
    const gm = await showCall(page, "gm");
    await proof(gm, info, "table-call-lobby");
    await gm.button("Join muted").click();
    await expect(gm.panel).toContainText("Your seat is open");
    const guest = await showCall(player, "player");
    await expect(guest.panel).toContainText("1 at the table");
    await guest.button("Join muted").click();
    await Promise.all([guest.ready(), gm.ready()]);
    await guest.zeroCapture();
    await gm.zeroCapture();
    await gm.button("Unmute microphone").click();
    await expect(gm.button("Mute microphone")).toBeEnabled();
    await gm.button("Start camera").click();
    await expect.poll(gm.liveTracks).toEqual(["audio", "video"]);
    await expect.poll(() => receiving(player), { timeout: 25_000 }).toEqual(["audio", "video"]);
    await expect.poll(() => guest.remote.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
    await guest.remote.getByRole("slider").fill("40");
    expect(await guest.remote.locator("audio").evaluate((a: HTMLAudioElement) => a.volume)).toBeCloseTo(.4);
    await guest.remote.getByRole("button", { name: /^Silence .* on this device$/ }).click();
    await expect(guest.remote.locator("audio")).toHaveJSProperty("muted", true);
    await guest.remote.getByRole("button", { name: /^Hear .* on this device$/ }).click();
    await gm.button("Share screen").click();
    await expect(guest.remote).toHaveAttribute("data-video", "screen");
    await expect.poll(() => guest.remote.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBe(768);
    expect(await gm.liveTracks()).toEqual(["audio", "video"]);
    await player.bringToFront();
    // The dimensions can update a frame before Chromium paints the captured
    // surface. Confirm a decoded green chart, allowing for codec conversions.
    await expect.poll(() => guest.remote.locator("video").evaluate((video: HTMLVideoElement) => {
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.paused) return false;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0);
      const [r, g, b] = ctx.getImageData(100, 100, 1, 1).data;
      return g! > 42 && g! > r! && g! > b!;
    }), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => chartIsVisible(guest), { timeout: 20_000 }).toBe(true);
    await proof(guest, info, "table-call-shared-phone");
    await proof(gm, info, "table-call-share");
    await gm.button("Minimize table call").click();
    await expect(gm.button("Leave table call")).toBeVisible();
    await expect(gm.button("Silence your microphone")).toBeVisible();
    await page.getByRole("button", { name: "Table call", exact: true }).click();
    await gm.button("Stop sharing").click();
    await expect.poll(gm.liveTracks).toEqual(["audio"]);
    await guest.remote.getByRole("button", { name: /^Silence .* on this device$/ }).click();
    await guest.button("Minimize table call").click();
    await inviteAside(gm);
    await expect.poll(gm.liveTracks).toEqual([]);
    await expect(guest.button("Join privately")).toBeVisible();
    await guest.button("Decline").click();
    await expect(gm.panel).toContainText("You’re alone");
    await gm.button("Return muted to table").click();
    await Promise.all([guest.ready(), gm.ready()]);
    // New peer IDs after a change of audience must not reset the listener's mix.
    await expect(guest.remote.locator("audio")).toHaveJSProperty("muted", true);
    await expect(guest.remote.getByRole("slider")).toHaveValue("40");
    await expect(gm.remote.getByRole("slider")).toHaveValue("100");
    await guest.button("Unmute microphone").click();
    await expect.poll(guest.liveTracks).toEqual(["audio"]);
    await inviteAside(gm);
    await guest.button("Join privately").click();
    await Promise.all([guest.ready(), gm.ready()]);
    await expect(guest.panel).toHaveAttribute("data-private", "true");
    expect(await guest.liveTracks()).toEqual([]);
    await gm.button("Device settings").click();
    await gm.panel.getByLabel("Push to talk").check();
    await gm.button("Device settings").click();
    await gm.button("Enable push to talk").click();
    const talk = gm.button("Hold to talk");
    await expect(talk).toBeVisible();
    await talk.focus();
    await page.keyboard.down("Space");
    await expect(guest.remote.getByRole("img", { name: /Mic on|Speaking/ })).toBeVisible();
    await page.keyboard.up("Space");
    await expect(guest.remote.getByRole("img", { name: "Muted" })).toBeVisible();
    await proof(gm, info, "table-call-private");
    await gm.button("Return muted to table").click();
    await expect(guest.panel).toContainText("You’re alone");
    expect(await gm.liveTracks()).toEqual([]);
    await guest.button("Return muted to table").click();
    await Promise.all([guest.ready(), gm.ready()]);
    await guest.button("Start camera").click();
    await expect.poll(guest.liveTracks).toEqual(["video"]);
    await guest.button("Leave table call").click();
    await expect(guest.panel).toHaveCount(0);
    expect(await guest.liveTracks()).toEqual([]);
    await expect(gm.remote).toHaveCount(0);
    await gm.button("Leave table call").click();
    for (const p of [page, player]) {
      expect(await p.evaluate(() => window.mediaProbe.peers.every((pc) => pc.connectionState === "closed"))).toBe(true);
      await p.goto("/");
      await expectEmberTable(p);
      await p.getByRole("button", { name: "Live Table", exact: true }).click();
    }
    await openCall(page, "gm");
    await gm.button("Join muted").click();
    await openCall(player, "player");
    await guest.button("Join muted").click();
    await Promise.all([guest.ready(), gm.ready()]);
    await gm.zeroCapture();
    await guest.zeroCapture();
    await expect(gm.button("Enable push to talk")).toHaveAttribute("aria-pressed", "false");
    await expect(guest.button("Unmute microphone")).toBeVisible();
    await expect(guest.remote.locator("audio")).toHaveJSProperty("muted", true);
    await expect(guest.remote.locator("audio")).toHaveJSProperty("volume", 0.4);
    await guest.remote.getByRole("button", { name: /^Hear .* on this device$/ }).click();
    await expect(guest.remote.getByRole("slider")).toBeEnabled();
    await guest.button("Leave table call").click();
    await gm.button("Leave table call").click();
    for (const p of [page, player]) {
      expect(await p.evaluate(() => window.mediaProbe.peers.every((pc) => pc.connectionState === "closed"))).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally {
    await mobile.close();
  }
});

test("denied devices and cancelled sharing keep the seat muted and allow an explicit retry", async ({ page }) => {
  test.setTimeout(60_000);
  const gm = await showCall(page, "gm");
  await gm.button("Join muted").click();
  await expect(gm.panel).toContainText("Your seat is open");
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async () => {
      devices.getUserMedia = original;
      throw new DOMException("Denied in the fixture", "NotAllowedError");
    };
    devices.getDisplayMedia = async () => { throw new DOMException("Cancelled in the fixture", "AbortError"); };
  });
  await gm.button("Unmute microphone").click();
  await expect(gm.panel).toContainText("Access to your microphone was blocked");
  await expect(gm.button("Unmute microphone")).toBeEnabled();
  await gm.button("Share screen").click();
  await expect(gm.panel).toContainText("Screen sharing was cancelled or blocked");
  expect(await gm.liveTracks()).toEqual([]);
  await gm.button("Unmute microphone").click();
  await expect.poll(gm.liveTracks).toEqual(["audio"]);
  await expect(gm.button("Mute microphone")).toBeEnabled();
  await expect(gm.panel).not.toContainText("was blocked");
  await gm.button("Leave table call").click();
  await expect.poll(gm.liveTracks).toEqual([]);
});
