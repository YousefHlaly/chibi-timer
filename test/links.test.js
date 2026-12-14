import assert from "node:assert/strict";
import test from "node:test";
import { embedUrl, nameOf, parseLink } from "../src/ui/links.js";

const video = "5yx6BWlEVcY", list = "PLOzDu-MXXLliO9fBNZOQTBDddoA3FzZUo";

test("every shape of YouTube link", () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${video}`, `youtu.be/${video}?si=abc`, `https://m.youtube.com/watch?v=${video}&t=10`,
    `https://www.youtube.com/live/${video}`, `https://youtube.com/shorts/${video}`, `https://music.youtube.com/watch?v=${video}`,
  ]) assert.deepEqual(parseLink(url), { type: "yt", video }, url);
  assert.deepEqual(parseLink(`https://www.youtube.com/playlist?list=${list}`), { type: "yt", list });
  assert.deepEqual(parseLink(`https://www.youtube.com/watch?v=${video}&list=${list}`), { type: "yt", video, list });
});

test("channels are looked up when played", () => {
  assert.equal(parseLink("https://www.youtube.com/@LofiGirl").live, "https://www.youtube.com/@LofiGirl/live");
  assert.equal(parseLink("youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow").live, "https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow/live");
});

test("other links", () => {
  assert.deepEqual(parseLink("https://example.com/a.mp3"), { type: "stream", src: "https://example.com/a.mp3" });
  assert.equal(parseLink("https://open.spotify.com/track/x").type, "web");
});

test("things that aren't web links", () => {
  for (const t of ["", "hello", "lofi beats", "javascript:alert(1)", "file:///C:/x.mp3", "https://www.youtube.com/feed/library"]) assert.equal(parseLink(t), null, t);
});

test("embeds and names", () => {
  assert.match(embedUrl({ video }), /\/embed\/5yx6BWlEVcY\?.*enablejsapi=1/);
  assert.match(embedUrl({ list }), /\/embed\/videoseries\?.*list=PLOz/);
  assert.equal(nameOf("file:///C:/Music/Rainy%20day_mix.mp3"), "Rainy day mix");
});
