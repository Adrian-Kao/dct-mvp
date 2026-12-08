// Fake Leap Motion bridge for testing the page without the device:  node scripts/leap-sim.mjs [port]
// Speaks the same WebSocket protocol as leap-bridge/LeapBridge.exe and sends one pretend right hand that
// drifts around, slashes top-to-bottom every few seconds, and makes a fist now and then.
// Tests can take the hand over: each line on stdin like {"x":0,"y":230,"grab":1} places it (mm above the
// device); {"auto":true} hands it back to the drift; {"gone":true} takes the hand away.
import { createServer } from "node:net";
import { createHash } from "node:crypto";

const port = Number(process.argv[2] ?? 8282);
const clients = new Set();

function frame(text) {
  const payload = Buffer.from(text, "utf8");
  const header = payload.length < 126 ? Buffer.from([0x81, payload.length])
    : payload.length < 65536 ? Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255])
      : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(payload.length)); return b; })()]);
  return Buffer.concat([header, payload]);
}

createServer((socket) => {
  let buffer = "";
  let open = false;
  socket.on("data", (chunk) => {
    if (open) { if ((chunk[0] & 0x0f) === 8) socket.end(); return; }
    buffer += chunk.toString("latin1");
    if (!buffer.includes("\r\n\r\n")) return;
    const key = /Sec-WebSocket-Key:\s*(.+)\r\n/i.exec(buffer)?.[1]?.trim();
    if (!key) { socket.end("HTTP/1.1 200 OK\r\n\r\nLeap simulator is running.\r\n"); return; }
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    open = true;
    clients.add(socket);
    socket.write(frame(JSON.stringify({ type: "status", service: true, available: true })));
    console.log("[page] connected");
  });
  const drop = () => { if (clients.delete(socket)) console.log("[page] disconnected"); };
  socket.on("close", drop);
  socket.on("error", drop);
}).listen(port, "127.0.0.1", () => console.log(`Leap simulator on ws://127.0.0.1:${port} — open the exhibition with ?input=leap`));

const start = Date.now();
let last = { x: 0, y: 0, at: Date.now() };
let manual = null;
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
  const lines = input.split("\n");
  input = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.trim()) continue;
    try { const command = JSON.parse(line); manual = command.auto ? null : command; } catch { /* ignore */ }
  }
});
setInterval(() => {
  const now = Date.now();
  const t = (now - start) / 1000;
  const cycle = t % 6;
  let x = Math.sin(t * 0.9) * 70;
  let y = 230 + Math.cos(t * 0.7) * 40;
  // 2.0–2.2 s of every cycle: a fast slash from high above the device straight down.
  if (cycle >= 2 && cycle < 2.2) { const k = (cycle - 2) / 0.2; x = -10 + k * 20; y = 340 - k * 240; }
  let grab = cycle >= 3.5 && cycle < 5 ? 1 : 0.05;
  if (manual?.gone) {
    for (const socket of clients) socket.write(frame(JSON.stringify({ type: "hands", t: now, fps: 110, hands: [] })));
    return;
  }
  if (manual) { x = manual.x ?? 0; y = manual.y ?? 230; grab = manual.grab ?? 0; }
  const dt = Math.max(1, now - last.at) / 1000;
  const velocity = [(x - last.x) / dt, (y - last.y) / dt, 0].map((v) => Number(v.toFixed(1)));
  last = { x, y, at: now };
  const hand = {
    id: 7, side: "right", confidence: 1,
    palm: [Number(x.toFixed(1)), Number(y.toFixed(1)), 20], velocity, normal: [0, -1, 0],
    grab, pinch: 0, visibleMs: Math.round(t * 1000),
  };
  const data = frame(JSON.stringify({ type: "hands", t: now, fps: 110, hands: [hand] }));
  for (const socket of clients) socket.write(data);
}, 16);
