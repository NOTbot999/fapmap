// The Web Worker of »Reka«: run.js createTasks on messages ({...msg, seq} -> {seq, answer} | {seq, error}).
import { createTasks } from "./run.js";

const tasks = createTasks();
self.onmessage = ({ data }) => {
  try {
    const { answer, transfer } = tasks.handle(data);
    self.postMessage({ seq: data.seq, answer }, transfer);
  } catch (err) { self.postMessage({ seq: data.seq, error: String(err?.message || err) }); }
};
