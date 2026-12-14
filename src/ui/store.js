// What the widget remembers between runs. Window position lives in main.js.

const KEY = "chibi-timer";

export function load(defaults) {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { ...defaults };
  }
}

export const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
