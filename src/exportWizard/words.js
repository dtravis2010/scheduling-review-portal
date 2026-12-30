// words.js — small text helpers shared by the export panel.

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
