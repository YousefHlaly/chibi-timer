import { render } from "./noise.js";

onmessage = ({ data: name }) => {
  const channels = render(name);
  postMessage({ name, channels }, channels.map((c) => c.buffer));
};
