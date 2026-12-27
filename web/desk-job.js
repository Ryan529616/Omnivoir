// What is known of an answer on the start page while it is being made. The server keeps one for whoever looks at it later, the page one to draw.
export const begin = (q, at, model) => ({ q, at, model, text: '', steps: [], asks: [], lessons: [], wait: [] });
/** Takes one line of the running answer. */
export function hear(job, j) {
  if (j.job) Object.assign(job, j.job);
  if (j.delta) job.text += j.delta;
  if (j.step?.said) { job.text = ''; job.steps.push(j.step); } // what was written so far was only a remark on the way
  else if (j.step) { const i = job.steps.findIndex(s => s.id && s.id === j.step.id); if (i < 0) job.steps.push(j.step); else job.steps[i] = j.step; }
  if (j.ask) job.asks.push(j.ask);
  if (j.asked) job.asks = job.asks.filter(a => a.id !== j.asked);
  if (j.lessons) job.lessons = j.lessons;
  if (j.wait) job.wait = j.wait;
}
