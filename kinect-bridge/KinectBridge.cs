// Before the Answer · Kinect v2 bridge
//
// Reads body frames from a Kinect v2 (Kinect for Windows SDK 2.0) and streams them as JSON over a
// WebSocket on ws://127.0.0.1:8181, so the exhibition web page can read the skeleton and hand states.
// No third-party packages: build it with build.bat, which uses the C# compiler that ships with Windows.
//
// Message sent to the page about 30 times a second:
// {"type":"bodies","t":123456,"bodies":[{"id":"72057594037931000",
//   "handLeft":"Open","handLeftConfidence":"High","handRight":"Closed","handRightConfidence":"High",
//   "joints":{"SpineBase":[x,y,z,state], ... all 25 joints ...}}]}
// x, y, z are metres in Kinect camera space (x to the sensor's left = the visitor's right, y up,
// z away from the sensor). state: 0 not tracked, 1 inferred, 2 tracked.
// Plus {"type":"status","available":true|false} when the sensor comes or goes.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Kinect;

class KinectBridge
{
    static readonly List<Client> clients = new List<Client>();
    static readonly object gate = new object();
    static bool available;
    static int frames;

    static void Main(string[] args)
    {
        int port = 8181;
        if (args.Length > 0) int.TryParse(args[0], out port);

        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        try { listener.Start(); }
        catch (SocketException)
        {
            Console.WriteLine("Port " + port + " is already in use. Is another bridge window open? Close it, or run: KinectBridge.exe 8282");
            Console.ReadLine();
            return;
        }
        Thread accept = new Thread(() => AcceptLoop(listener));
        accept.IsBackground = true;
        accept.Start();

        KinectSensor sensor = KinectSensor.GetDefault();
        sensor.IsAvailableChanged += (s, e) =>
        {
            available = e.IsAvailable;
            Console.WriteLine(available ? "[Kinect] connected" : "[Kinect] NOT available - check power, adapter, USB 3.0 port");
            Broadcast(StatusJson());
        };
        sensor.Open();

        BodyFrameReader reader = sensor.BodyFrameSource.OpenReader();
        Body[] bodies = null;
        reader.FrameArrived += (s, e) =>
        {
            using (BodyFrame frame = e.FrameReference.AcquireFrame())
            {
                if (frame == null) return;
                if (bodies == null) bodies = new Body[frame.BodyCount];
                frame.GetAndRefreshBodyData(bodies);
                Broadcast(BodiesJson(bodies));
                frames++;
            }
        };

        Console.WriteLine("Before the Answer - Kinect v2 bridge");
        Console.WriteLine("WebSocket: ws://127.0.0.1:" + port + "   (open the exhibition with ?input=kinect)");
        Console.WriteLine("Keep this window open. Press Enter to quit.");
        Timer report = new Timer(_ =>
        {
            int count;
            lock (gate) count = clients.Count;
            Console.WriteLine("[status] Kinect " + (available ? "ok" : "missing") + " | " + frames + " frames in last 5 s | pages connected: " + count);
            frames = 0;
        }, null, 5000, 5000);
        Console.ReadLine();
        report.Dispose();
        reader.Dispose();
        sensor.Close();
        listener.Stop();
    }

    // ---------- JSON ----------

    static string F(float v) { return v.ToString("0.####", CultureInfo.InvariantCulture); }

    static string StatusJson()
    {
        return "{\"type\":\"status\",\"available\":" + (available ? "true" : "false") + "}";
    }

    static string BodiesJson(Body[] bodies)
    {
        StringBuilder sb = new StringBuilder(4096);
        sb.Append("{\"type\":\"bodies\",\"t\":").Append(Environment.TickCount).Append(",\"bodies\":[");
        bool firstBody = true;
        foreach (Body body in bodies)
        {
            if (body == null || !body.IsTracked) continue;
            if (!firstBody) sb.Append(',');
            firstBody = false;
            sb.Append("{\"id\":\"").Append(body.TrackingId).Append('"');
            sb.Append(",\"handLeft\":\"").Append(body.HandLeftState).Append('"');
            sb.Append(",\"handLeftConfidence\":\"").Append(body.HandLeftConfidence).Append('"');
            sb.Append(",\"handRight\":\"").Append(body.HandRightState).Append('"');
            sb.Append(",\"handRightConfidence\":\"").Append(body.HandRightConfidence).Append('"');
            sb.Append(",\"joints\":{");
            bool firstJoint = true;
            foreach (KeyValuePair<JointType, Joint> pair in body.Joints)
            {
                if (!firstJoint) sb.Append(',');
                firstJoint = false;
                CameraSpacePoint p = pair.Value.Position;
                sb.Append('"').Append(pair.Key).Append("\":[")
                  .Append(F(p.X)).Append(',').Append(F(p.Y)).Append(',').Append(F(p.Z)).Append(',')
                  .Append((int)pair.Value.TrackingState).Append(']');
            }
            sb.Append("}}");
        }
        sb.Append("]}");
        return sb.ToString();
    }

    // ---------- Minimal WebSocket server (text frames out, close frames in) ----------

    class Client
    {
        public TcpClient Tcp;
        public NetworkStream Stream;
        public readonly object WriteLock = new object();
    }

    static void AcceptLoop(TcpListener listener)
    {
        while (true)
        {
            TcpClient tcp;
            try { tcp = listener.AcceptTcpClient(); }
            catch (Exception) { return; }
            Thread t = new Thread(() => Serve(tcp));
            t.IsBackground = true;
            t.Start();
        }
    }

    static void Serve(TcpClient tcp)
    {
        Client client = new Client();
        client.Tcp = tcp;
        tcp.NoDelay = true;
        client.Stream = tcp.GetStream();
        try
        {
            string request = ReadHeaders(client.Stream);
            string key = null;
            foreach (string line in request.Split(new[] { "\r\n" }, StringSplitOptions.None))
            {
                int colon = line.IndexOf(':');
                if (colon > 0 && line.Substring(0, colon).Trim().Equals("Sec-WebSocket-Key", StringComparison.OrdinalIgnoreCase))
                    key = line.Substring(colon + 1).Trim();
            }
            if (key == null)
            {
                byte[] plain = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nKinect bridge is running. Connect with a WebSocket.\r\n");
                client.Stream.Write(plain, 0, plain.Length);
                tcp.Close();
                return;
            }
            string accept;
            using (SHA1 sha = SHA1.Create())
                accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
            byte[] response = Encoding.ASCII.GetBytes(
                "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
            client.Stream.Write(response, 0, response.Length);
            lock (gate) clients.Add(client);
            Console.WriteLine("[page] connected");
            Send(client, StatusJson());

            // The page never sends data; read only to notice a close frame or a dropped connection.
            byte[] buffer = new byte[1024];
            while (true)
            {
                int n = client.Stream.Read(buffer, 0, buffer.Length);
                if (n <= 0 || (buffer[0] & 0x0F) == 0x8) break;
            }
        }
        catch (Exception) { }
        Drop(client);
    }

    static string ReadHeaders(NetworkStream stream)
    {
        StringBuilder sb = new StringBuilder();
        int b;
        while ((b = stream.ReadByte()) != -1)
        {
            sb.Append((char)b);
            if (sb.Length >= 4 && sb.ToString(sb.Length - 4, 4) == "\r\n\r\n") break;
            if (sb.Length > 16384) break;
        }
        return sb.ToString();
    }

    static void Drop(Client client)
    {
        bool removed;
        lock (gate) removed = clients.Remove(client);
        try { client.Tcp.Close(); } catch (Exception) { }
        if (removed) Console.WriteLine("[page] disconnected");
    }

    static byte[] Frame(string text)
    {
        byte[] payload = Encoding.UTF8.GetBytes(text);
        int header = payload.Length < 126 ? 2 : payload.Length < 65536 ? 4 : 10;
        byte[] frame = new byte[header + payload.Length];
        frame[0] = 0x81; // FIN + text
        if (header == 2) frame[1] = (byte)payload.Length;
        else if (header == 4)
        {
            frame[1] = 126;
            frame[2] = (byte)(payload.Length >> 8);
            frame[3] = (byte)payload.Length;
        }
        else
        {
            frame[1] = 127;
            long len = payload.Length;
            for (int i = 0; i < 8; i++) frame[9 - i] = (byte)(len >> (8 * i));
        }
        Buffer.BlockCopy(payload, 0, frame, header, payload.Length);
        return frame;
    }

    static void Send(Client client, string text)
    {
        byte[] frame = Frame(text);
        try { lock (client.WriteLock) client.Stream.Write(frame, 0, frame.Length); }
        catch (Exception) { Drop(client); }
    }

    static void Broadcast(string text)
    {
        Client[] targets;
        lock (gate) targets = clients.ToArray();
        if (targets.Length == 0) return;
        byte[] frame = Frame(text);
        foreach (Client client in targets)
        {
            try { lock (client.WriteLock) client.Stream.Write(frame, 0, frame.Length); }
            catch (Exception) { Drop(client); }
        }
    }
}
