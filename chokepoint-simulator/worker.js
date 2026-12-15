"use strict";
/* Background worker: loads the sea-lane graph and the engine, then answers network solve requests. */
const V = new URL(self.location.href).searchParams.get('v') || '1';
const ready = (async () => {
  const r = await fetch('data/graph.json?v=' + V); if (!r.ok) throw new Error('graph.json ' + r.status);
  self.G_DATA = await r.json(); importScripts('engine.js?v=' + V);
})();
onmessage = async e => {
  try { await ready; } catch (err) { postMessage({type:'fatal', id:e.data.id, error:String(err)}); return; }
  handleEngine(e.data, m => postMessage(m));
};
