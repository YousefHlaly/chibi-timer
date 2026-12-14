// Works out what a pasted link is. Nothing is fetched here: channel links are
// marked `live` and looked up when they're played, because a channel's live
// stream gets a new video id every time it restarts.

const YT_HOST = /^(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com$/;
const VIDEO = /^[\w-]{11}$/;
const LIST = /^[\w-]{10,64}$/;

/** `{ type: "yt" | "stream", ... }`, or null if it isn't a web link. */
export function parseLink(text) {
  let url;
  try {
    const t = text.trim();
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;

  const host = url.hostname.toLowerCase();
  const path = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be" || YT_HOST.test(host)) {
    const list = url.searchParams.get("list");
    const video = host === "youtu.be" ? path[0] : ["embed", "live", "shorts", "v"].includes(path[0]) ? path[1] : url.searchParams.get("v");
    const out = { type: "yt" };
    if (video && VIDEO.test(video)) out.video = video;
    if (list && LIST.test(list)) out.list = list;
    if (out.video || out.list) return out;
    const channel = path[0]?.startsWith("@") ? path[0] : ["channel", "c", "user"].includes(path[0]) && path[1] ? `${path[0]}/${path[1]}` : null;
    return channel && /^[@\w./%-]+$/.test(channel) ? { type: "yt", live: `https://www.youtube.com/${channel}/live` } : null;
  }
  if (/(^|\.)(spotify|soundcloud|apple|deezer|tidal)\.com$/.test(host)) return { type: "web", src: url.href, site: host.split(".").at(-2) };
  return { type: "stream", src: url.href };
}

/** The player page for a YouTube item. */
export function embedUrl({ video, list }) {
  const q = new URLSearchParams({ enablejsapi: "1", autoplay: "1", playsinline: "1", rel: "0" });
  if (list) q.set("list", list);
  return `https://www.youtube.com/embed/${video ?? "videoseries"}?${q}`;
}

/** A name for a link or a file until something better is known. */
export function nameOf(src) {
  const last = decodeURIComponent(src.split(/[?#]/)[0]).split(/[\\/]/).filter(Boolean).at(-1) ?? src;
  return last.replace(/\.(mp3|m4a|aac|ogg|opus|flac|wav|webm|mp4)$/i, "").replace(/_/g, " ") || src;
}
