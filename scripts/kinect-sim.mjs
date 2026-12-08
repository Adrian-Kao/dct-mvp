// Fake Kinect bridge for testing the page without the sensor:  node scripts/kinect-sim.mjs [port]
// Speaks the same WebSocket protocol as kinect-bridge/KinectBridge.exe and sends one pretend visitor
// whose right hand drifts around, slashes top-to-bottom every few seconds, and makes a fist now and then.
import { createServer } from "node:net";
import { createHash } from "node:crypto";

const port = Number(process.argv[2] ?? 8181);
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
    if (!key) { socket.end("HTTP/1.1 200 OK\r\n\r\nKinect simulator is running.\r\n"); return; }
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    open = true;
    clients.add(socket);
    socket.write(frame(JSON.stringify({ type: "status", available: true })));
    console.log("[page] connected");
  });
  const drop = () => { if (clients.delete(socket)) console.log("[page] disconnected"); };
  socket.on("close", drop);
  socket.on("error", drop);
}).listen(port, "127.0.0.1", () => console.log(`Kinect simulator on ws://127.0.0.1:${port} — open the exhibition with ?input=kinect`));

const J = (x, y, z) => [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4)), 2];
const start = Date.now();
setInterval(() => {
  const t = (Date.now() - start) / 1000;
  const cycle = t % 6;
  const z = 2.0;
  let hx = 0.18 + Math.sin(t * 0.9) * 0.15;
  let hy = 0.25 + Math.cos(t * 0.7) * 0.08;
  // 2.0–2.35 s of every cycle: a fast slash from above the shoulder straight down.
  if (cycle >= 2 && cycle < 2.35) { const k = (cycle - 2) / 0.35; hx = 0.05 + k * 0.05; hy = 0.6 - k * 0.6; }
  const fist = cycle >= 3.5 && cycle < 5;
  const body = {
    id: "72057594037927936",
    handLeft: "Open", handLeftConfidence: "High",
    handRight: fist ? "Closed" : "Open", handRightConfidence: "High",
    joints: {
      SpineBase: J(0, -0.1, z), SpineMid: J(0, 0.2, z), Neck: J(0, 0.48, z), Head: J(0, 0.6, z),
      SpineShoulder: J(0, 0.42, z), ShoulderLeft: J(-0.18, 0.4, z), ShoulderRight: J(0.18, 0.4, z),
      ElbowLeft: J(-0.25, 0.15, z), WristLeft: J(-0.27, -0.05, z), HandLeft: J(-0.27, -0.1, z), HandTipLeft: J(-0.27, -0.17, z),
      ElbowRight: J((0.18 + hx) / 2 + 0.05, (0.4 + hy) / 2 - 0.05, z - 0.2), WristRight: J(hx, hy - 0.04, z - 0.42),
      HandRight: J(hx, hy, z - 0.45), HandTipRight: J(hx, hy + 0.07, z - 0.47),
      HipLeft: J(-0.1, -0.12, z), KneeLeft: J(-0.11, -0.55, z), AnkleLeft: J(-0.12, -0.95, z),
      HipRight: J(0.1, -0.12, z), KneeRight: J(0.11, -0.55, z), AnkleRight: J(0.12, -0.95, z),
    },
  };
  const data = frame(JSON.stringify({ type: "bodies", t: Date.now(), bodies: [body] }));
  for (const socket of clients) socket.write(data);
}, 33);
