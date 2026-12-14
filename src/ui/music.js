// Plays the music list. Radio streams and your own files go through one
// <audio>; YouTube plays in its own player, created when it's needed and
// removed when it isn't, because it's by far the heaviest thing here.

import { embedUrl, nameOf } from "./links.js";

const YT = "https://www.youtube.com";
/** still nothing after this long: it isn't going to play */
const PATIENCE_MS = 20_000;
const YT_ERRORS = { 2: "That link doesn't work", 5: "YouTube couldn't play that", 100: "That video is gone", 101: "YouTube won't let me play that one", 150: "YouTube won't let me play that one", 153: "YouTube refused the player" };

/** Lofi to start with. Remove any of them, or add your own. */
export const STATIONS = [
  { type: "stream", title: "Lofi radio", src: "https://lofi.stream.laut.fm/lofi" },
  { type: "stream", title: "Chillhop FM", src: "https://streams.fluxfm.de/Chillhop/mp3-128/" },
  { type: "stream", title: "Chillsynth", src: "https://stream.nightride.fm/chillsynth.mp3" },
  { type: "yt", title: "Lofi Girl", live: "https://www.youtube.com/@LofiGirl/live" },
  { type: "yt", title: "Chillhop Music", live: "https://www.youtube.com/@ChillhopMusic/live" },
];

export class Music {
  list = [];
  current = null;
  /** "off" | "loading" | "playing" | "paused" */
  state = "off";
  #volume = 0.6;
  #run = 0;

  constructor({ tv, onChange, onError }) {
    Object.assign(this, { tv, onChange, onError });
    addEventListener("message", (e) => this.#heard(e));
  }

  #set(state) {
    this.state = state;
    clearTimeout(this.giveUp);
    if (state === "loading") this.giveUp = setTimeout(() => this.#fail("That's taking too long to load"), PATIENCE_MS);
    this.onChange();
  }
  get playing() {
    return this.state === "playing";
  }
  get busy() {
    return this.state === "playing" || this.state === "loading";
  }
  get volume() {
    return this.#volume;
  }
  set volume(v) {
    this.#volume = v;
    if (this.audio) this.audio.volume = v ** 2;
    this.#tell("setVolume", Math.round(v * 100));
  }

  // ---------------------------------------------------------- the controls

  async play(item) {
    const run = ++this.#run;
    this.#clear();
    this.current = item;
    this.#set("loading");
    if (item.type !== "yt") return this.#sound(item);
    let { video, list } = item;
    if (item.live) {
      video = await desktop.findLive(item.live);
      if (run !== this.#run) return;
      if (!video) return this.#fail("They're not live right now");
    }
    this.#film({ video, list });
  }

  toggle() {
    const it = this.current ?? this.list[0];
    if (!it) return;
    if (this.busy) {
      if (this.frame && this.state === "playing") this.#tell("pauseVideo");
      else if (it.type === "file" && this.audio) this.audio.pause();
      else {
        // pausing a live stream would leave it downloading: hang up instead
        this.#run++;
        this.#clear();
      }
      this.#set("paused");
    } else if (this.state === "paused" && this.frame) this.#tell("playVideo");
    else if (this.state === "paused" && it.type === "file" && this.audio?.src) void this.audio.play();
    else void this.play(it);
  }

  step(by) {
    if (!this.list.length) return;
    const at = this.list.indexOf(this.current);
    void this.play(this.list[(at + by + this.list.length) % this.list.length]);
  }

  remove(item) {
    this.list = this.list.filter((i) => i !== item);
    if (this.current === item) {
      this.#run++;
      this.#clear();
      this.current = null;
      this.#set("off");
    } else this.onChange();
  }

  #fail(why) {
    this.#run++;
    this.#clear();
    this.#set("off");
    this.onError(why, this.current);
  }

  #clear() {
    if (this.audio) {
      this.audio.removeAttribute("src");
      this.audio.load(); // drops the connection
    }
    clearInterval(this.knock);
    this.frame?.remove();
    this.frame = null;
  }

  // ---------------------------------------------------------- streams and files

  #sound(item) {
    if (!this.audio) {
      const a = (this.audio = new Audio());
      a.volume = this.#volume ** 2;
      a.addEventListener("playing", () => this.#set("playing"));
      a.addEventListener("waiting", () => this.#set("loading"));
      a.addEventListener("pause", () => a.src && !a.ended && this.#set("paused"));
      a.addEventListener("ended", () => this.step(1));
      a.addEventListener("error", () => {
        if (a.getAttribute("src")) this.#fail(this.current?.type === "file" ? "I can't find that file" : "That link won't play");
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => this.step(1));
      navigator.mediaSession.setActionHandler("previoustrack", () => this.step(-1));
    }
    this.audio.src = item.src;
    navigator.mediaSession.metadata = new MediaMetadata({ title: item.title ?? nameOf(item.src), artist: "Chibi Timer" });
    this.audio.play().catch(() => {}); // the error event has the story
  }

  // ---------------------------------------------------------- YouTube

  #film(what) {
    const f = (this.frame = document.createElement("iframe"));
    f.src = embedUrl(what);
    f.allow = "autoplay; encrypted-media";
    f.title = "YouTube player";
    // it answers once it has been spoken to, so keep knocking until it does
    f.addEventListener("load", () => {
      this.knock = setInterval(() => this.#post({ event: "listening", id: 1, channel: "widget" }), 250);
    });
    this.tv.replaceChildren(f);
  }

  #post(msg) {
    this.frame?.contentWindow?.postMessage(JSON.stringify(msg), YT);
  }
  #tell(func, ...args) {
    this.#post({ event: "command", func, args });
  }

  #heard(e) {
    if (e.origin !== YT || e.source !== this.frame?.contentWindow) return;
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (this.knock) {
      clearInterval(this.knock);
      this.knock = null;
      this.#tell("setVolume", Math.round(this.#volume * 100));
    }
    if (msg.event === "onError") return this.#fail(YT_ERRORS[msg.info] ?? "YouTube couldn't play that");
    const info = msg.info;
    if (!info || typeof info !== "object") return;
    const title = info.videoData?.title;
    if (title && this.current && !this.current.title) {
      this.current.title = String(title).slice(0, 120);
      this.onChange();
    }
    if (info.playerState === 1 && this.state !== "playing") this.#set("playing");
    else if (info.playerState === 3 && this.state !== "loading") this.#set("loading");
    else if (info.playerState === 2 && this.state !== "paused") this.#set("paused");
    else if (info.playerState === 0 && !this.current?.list) this.step(1);
  }
}
