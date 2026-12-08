// Before the Answer · Leap Motion bridge (Ultraleap Hyperion / Gemini, LeapC API)
//
// Reads hand frames from the Ultraleap tracking service through LeapC.dll and streams them as JSON over a
// WebSocket on ws://127.0.0.1:8282, so the exhibition web page can follow the hand. Hyperion has no browser
// WebSocket of its own, so this small program stands in for it.
// No third-party packages: build it with build.bat, which uses the C# compiler that ships with Windows.
// LeapC.dll comes with the Ultraleap tracking software; start-bridge.bat finds it.
//
// Message sent to the page up to 60 times a second:
// {"type":"hands","t":123456,"fps":110.2,"hands":[{"id":12,"side":"right","confidence":0.98,
//   "palm":[x,y,z],"velocity":[vx,vy,vz],"normal":[x,y,z],"grab":0.1,"pinch":0.0,"visibleMs":1234}]}
// Millimetres from the centre of the device: x to the right, y up (away from the device), z toward the visitor.
// grab / pinch: 0 = open hand, 1 = fist / pinch.
// Plus {"type":"status","service":true|false,"available":true|false} when the service or the device comes or goes.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

class LeapBridge
{
    // ---------- LeapC (layouts copied from LeapC.h, which uses #pragma pack(1)) ----------

    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct LEAP_VECTOR { public float x, y, z; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct LEAP_QUATERNION { public float x, y, z, w; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct LEAP_BONE { public LEAP_VECTOR prev_joint, next_joint; public float width; public LEAP_QUATERNION rotation; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct LEAP_DIGIT { public int finger_id; public LEAP_BONE metacarpal, proximal, intermediate, distal; public int is_extended; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct LEAP_PALM
    {
        public LEAP_VECTOR position, stabilized_position, velocity, normal;
        public float width;
        public LEAP_VECTOR direction;
        public LEAP_QUATERNION orientation;
    }
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct LEAP_HAND
    {
        public uint id, flags, type; // type: 0 = left, 1 = right
        public float confidence;
        public ulong visible_time;   // microseconds
        public float pinch_distance, grab_angle, pinch_strength, grab_strength;
        public LEAP_PALM palm;
        public LEAP_DIGIT thumb, index, middle, ring, pinky;
        public LEAP_BONE arm;
    }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct LEAP_FRAME_HEADER { public IntPtr reserved; public long frame_id, timestamp; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct LEAP_TRACKING_EVENT
    {
        public LEAP_FRAME_HEADER info;
        public long tracking_frame_id;
        public uint nHands;
        public IntPtr pHands;
        public float framerate;
    }
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct LEAP_CONNECTION_MESSAGE
    {
        public uint size, type;
        public IntPtr pointer;
        public uint device_id;
    }

    const uint EventConnection = 1, EventConnectionLost = 2, EventDevice = 3, EventDeviceFailure = 4, EventTracking = 0x100, EventDeviceLost = 0x104;

    [DllImport("LeapC.dll")] static extern uint LeapCreateConnection(IntPtr config, out IntPtr connection);
    [DllImport("LeapC.dll")] static extern uint LeapOpenConnection(IntPtr connection);
    [DllImport("LeapC.dll")] static extern uint LeapPollConnection(IntPtr connection, uint timeout, ref LEAP_CONNECTION_MESSAGE message);
    [DllImport("LeapC.dll")] static extern void LeapCloseConnection(IntPtr connection);
    [DllImport("LeapC.dll")] static extern void LeapDestroyConnection(IntPtr connection);

    static readonly List<Client> clients = new List<Client>();
    static readonly object gate = new object();
    static volatile bool service;
    static volatile bool available;
    static int frames;
    static int sent;
    static volatile bool quit;

    static void Main(string[] args)
    {
        int port = 8282;
        if (args.Length > 0) int.TryParse(args[0], out port);

        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        try { listener.Start(); }
        catch (SocketException)
        {
            Console.WriteLine("Port " + port + " is already in use. Is another bridge window open? Close it, or run: LeapBridge.exe 8383");
            Console.ReadLine();
            return;
        }
        Thread accept = new Thread(() => AcceptLoop(listener));
        accept.IsBackground = true;
        accept.Start();

        IntPtr connection;
        try
        {
            uint rs = LeapCreateConnection(IntPtr.Zero, out connection);
            if (rs != 0) throw new Exception("LeapCreateConnection failed: 0x" + rs.ToString("X8"));
            rs = LeapOpenConnection(connection);
            if (rs != 0) throw new Exception("LeapOpenConnection failed: 0x" + rs.ToString("X8"));
        }
        catch (DllNotFoundException)
        {
            Console.WriteLine("[X] LeapC.dll not found. Install Ultraleap Hyperion (or Gemini), then run start-bridge.bat");
            Console.WriteLine("    (it looks in C:\\Program Files\\Ultraleap\\LeapSDK\\lib\\x64). Or copy LeapC.dll next to LeapBridge.exe.");
            Console.ReadLine();
            return;
        }
        catch (Exception error)
        {
            Console.WriteLine("[X] " + error.Message);
            Console.ReadLine();
            return;
        }

        Thread poll = new Thread(() => PollLoop(connection));
        poll.IsBackground = true;
        poll.Start();

        Console.WriteLine("Before the Answer - Leap Motion bridge (LeapC, hand size " + Marshal.SizeOf(typeof(LEAP_HAND)) + " bytes)");
        Console.WriteLine("WebSocket: ws://127.0.0.1:" + port + "   (open the exhibition with ?input=leap)");
        Console.WriteLine("Keep this window open. Press Enter to quit.");
        Timer report = new Timer(_ =>
        {
            int count;
            lock (gate) count = clients.Count;
            Console.WriteLine("[status] service " + (service ? "ok" : "NOT connected") + " | device " + (available ? "ok" : "missing")
                + " | " + frames + " frames, " + sent + " sent in last 5 s | pages connected: " + count);
            frames = 0;
            sent = 0;
        }, null, 5000, 5000);
        Console.ReadLine();
        quit = true;
        report.Dispose();
        Thread.Sleep(100);
        try { LeapCloseConnection(connection); LeapDestroyConnection(connection); } catch (Exception) { }
        listener.Stop();
    }

    static void PollLoop(IntPtr connection)
    {
        int handSize = Marshal.SizeOf(typeof(LEAP_HAND));
        int lastSent = 0;
        bool hadHands = false;
        while (!quit)
        {
            LEAP_CONNECTION_MESSAGE message = new LEAP_CONNECTION_MESSAGE();
            uint rs = LeapPollConnection(connection, 500, ref message);
            if (rs != 0) continue; // timeout or not connected yet: keep polling
            switch (message.type)
            {
                case EventConnection:
                    service = true;
                    Console.WriteLine("[Leap] tracking service connected");
                    Broadcast(StatusJson());
                    break;
                case EventConnectionLost:
                    service = false;
                    available = false;
                    Console.WriteLine("[Leap] tracking service lost - is Ultraleap Tracking running?");
                    Broadcast(StatusJson());
                    break;
                case EventDevice:
                    available = true;
                    Console.WriteLine("[Leap] device connected");
                    Broadcast(StatusJson());
                    break;
                case EventDeviceLost:
                case EventDeviceFailure:
                    available = false;
                    Console.WriteLine("[Leap] device NOT available - check the USB cable, then the Ultraleap Control Panel");
                    Broadcast(StatusJson());
                    break;
                case EventTracking:
                    frames++;
                    if (!available) { available = true; service = true; Broadcast(StatusJson()); }
                    LEAP_TRACKING_EVENT tracking = (LEAP_TRACKING_EVENT)Marshal.PtrToStructure(message.pointer, typeof(LEAP_TRACKING_EVENT));
                    int now = Environment.TickCount;
                    bool hasHands = tracking.nHands > 0;
                    // Up to 60 messages a second; always send the frame where the hands appear or disappear.
                    if (now - lastSent < 15 && hasHands == hadHands) break;
                    lastSent = now;
                    hadHands = hasHands;
                    LEAP_HAND[] hands = new LEAP_HAND[tracking.nHands];
                    for (int i = 0; i < hands.Length; i++)
                        hands[i] = (LEAP_HAND)Marshal.PtrToStructure(new IntPtr(tracking.pHands.ToInt64() + (long)i * handSize), typeof(LEAP_HAND));
                    Broadcast(HandsJson(hands, tracking.framerate));
                    sent++;
                    break;
            }
        }
    }

    // ---------- JSON ----------

    static string F(float v) { return v.ToString("0.###", CultureInfo.InvariantCulture); }
    static string V(LEAP_VECTOR v) { return "[" + F(v.x) + "," + F(v.y) + "," + F(v.z) + "]"; }

    static string StatusJson()
    {
        return "{\"type\":\"status\",\"service\":" + (service ? "true" : "false") + ",\"available\":" + (available ? "true" : "false") + "}";
    }

    static string HandsJson(LEAP_HAND[] hands, float fps)
    {
        StringBuilder sb = new StringBuilder(512);
        sb.Append("{\"type\":\"hands\",\"t\":").Append(Environment.TickCount).Append(",\"fps\":").Append(F(fps)).Append(",\"hands\":[");
        for (int i = 0; i < hands.Length; i++)
        {
            LEAP_HAND hand = hands[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"id\":").Append(hand.id)
              .Append(",\"side\":\"").Append(hand.type == 0 ? "left" : "right").Append('"')
              .Append(",\"confidence\":").Append(F(hand.confidence))
              .Append(",\"palm\":").Append(V(hand.palm.position))
              .Append(",\"velocity\":").Append(V(hand.palm.velocity))
              .Append(",\"normal\":").Append(V(hand.palm.normal))
              .Append(",\"grab\":").Append(F(hand.grab_strength))
              .Append(",\"pinch\":").Append(F(hand.pinch_strength))
              .Append(",\"visibleMs\":").Append(hand.visible_time / 1000)
              .Append('}');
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
                byte[] plain = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nLeap bridge is running. Connect with a WebSocket.\r\n");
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
