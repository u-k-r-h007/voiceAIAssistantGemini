import express from "express";
import { WebSocketServer } from "ws";
import { GoogleGenAI, Modality } from "@google/genai";
import cors from "cors";
import http from "http";

const app = express();
app.use(cors());
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// ✅ Gemini setup
const ai = new GoogleGenAI({
  apiKey: "AIzaSyDelCqEhutEKByi5DbycSdOMq7MiVgE3Qg", // Replace with your valid key
});

const modelName = "gemini-2.5-flash-preview-native-audio-dialog";

const config = {
  responseModalities: [Modality.AUDIO, Modality.TEXT],
  systemInstruction:
    "You are a helpful voice assistant. Keep responses very short and conversational, around 1-2 sentences. Respond as if you're having a real-time conversation.",
  generationConfig: {
    temperature: 0.7,
    maxOutputTokens: 100,
  },
};

wss.on("connection", async (ws) => {
  console.log("🧠 New client connected");

  let session = null;
  let setupDone = false;

  try {
    console.log("🔄 Starting Gemini Live session...");
    session = await ai.live.connect({ model: modelName, config });
    console.log("✅ Gemini Live session established");
    console.log("📊 Session object keys:", Object.keys(session));
    console.log("📊 Session methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(session)));

    ws.send(
      JSON.stringify({
        type: "connection",
        status: "connected",
        message: "Connected to Gemini. Awaiting setup...",
      })
    );

    // Add onopen handler
    session.onopen = () => {
      console.log("🎯 Session opened!");
      setupDone = true;
      ws.send(
        JSON.stringify({
          type: "connection",
          status: "ready",
          message: "Gemini is ready! Start speaking...",
        })
      );
    };

    session.onmessage = (msg) => {
      console.log("📨 Gemini message received:", msg.type, msg);

      try {
        if (msg.type === "setupComplete") {
          setupDone = true;
          console.log("🎯 Gemini setup complete");
          ws.send(
            JSON.stringify({
              type: "connection",
              status: "ready",
              message: "Gemini is ready! Start speaking...",
            })
          );
        }

        if (msg.type === "audio" && msg.data) {
          const audioBuffer = msg.data;
          const base64Audio = Buffer.from(audioBuffer).toString("base64");
          console.log("🔈 Received audio response, base64 size:", base64Audio.length);
        //   ws.send(JSON.stringify({ type: "audio", audio: base64Audio }));
          ws.send(JSON.stringify({
          type: "audio",
          audio: base64Audio,
          mimeType: "audio/wav", // or 'audio/pcm;rate=24000' if it's PCM
        }));

        }

        if (msg.type === "text" && msg.data) {
          console.log("📝 Received text response:", msg.data);
          ws.send(JSON.stringify({ type: "text", text: msg.data }));
        }

        if (msg.type === "control") {
          console.log("🎛️ Control signal:", JSON.stringify(msg.data));
          if (msg.data?.turnComplete) {
            console.log("✅ Turn complete");
            ws.send(JSON.stringify({ type: "control", done: true }));
          }
        }

        if (msg.type === "error") {
          console.error("❌ Gemini error:", msg.data);
          ws.send(JSON.stringify({ type: "error", error: msg.data }));
        }
      } catch (err) {
        console.error("❌ Error processing Gemini message:", err);
        ws.send(JSON.stringify({ type: "error", error: err.message }));
      }
    };

    session.onerror = (error) => {
      console.error("❌ Gemini session error:", error);
      ws.send(JSON.stringify({ type: "error", error: "Gemini session error" }));
    };

    // Add a timeout to force ready state if setup doesn't complete
    setTimeout(() => {
      if (!setupDone) {
        console.log("⏰ Setup timeout - forcing ready state");
        setupDone = true;
        ws.send(
          JSON.stringify({
            type: "connection",
            status: "ready",
            message: "Gemini is ready! Start speaking...",
          })
        );
      }
    }, 5000); // 5 second timeout

    ws.on("message", (data) => {
      console.log("📥 Client sent data. Type:", typeof data, "Size:", data.length);

      let base64Data;

      if (data instanceof Buffer) {
        base64Data = data.toString("base64");
        console.log("🎤 Binary audio received, base64 size:", base64Data.length);
      } else if (typeof data === "string") {
        base64Data = data;
        console.log("🎤 Base64 string received, size:", base64Data.length);
      } else {
        console.error("❌ Unsupported data format from client.");
        return;
      }

      if (!setupDone) {
        console.warn("⚠️ Tried sending audio before setupComplete. Ignored.");
        return;
      }

      if (session && base64Data) {
        try {
          console.log("🎯 Attempting to send audio to Gemini...");
          console.log("📊 Available session methods:", Object.getOwnPropertyNames(session));
          
          // Try different method names
          if (typeof session.sendRealtimeInput === 'function') {
            session.sendRealtimeInput({
              audio: {
                data: base64Data,
                mimeType: "audio/pcm;rate=16000",
              },
            });
            console.log("✅ Audio sent to Gemini via sendRealtimeInput.");
          } else if (typeof session.send === 'function') {
            session.send({
              audio: {
                data: base64Data,
                mimeType: "audio/pcm;rate=16000",
              },
            });
            console.log("✅ Audio sent to Gemini via send.");
          } else if (typeof session.addInput === 'function') {
            session.addInput({
              audio: {
                data: base64Data,
                mimeType: "audio/pcm;rate=16000",
              },
            });
            console.log("✅ Audio sent to Gemini via addInput.");
          } else {
            console.error("❌ No valid method found to send audio. Available methods:", Object.getOwnPropertyNames(session));
          }
        } catch (err) {
          console.error("❌ Failed to send audio:", err);
        }
      }
    });

    ws.on("close", () => {
      console.log("❌ Client disconnected");
      if (session) {
        try {
          session.close();
          console.log("🔒 Gemini session closed");
        } catch (err) {
          console.error("Error closing session:", err);
        }
      }
    });

    ws.on("error", (err) => {
      console.error("WebSocket error:", err);
      if (session) {
        try {
          session.close();
        } catch (closeErr) {
          console.error("Error closing Gemini session:", closeErr);
        }
      }
    });
  } catch (err) {
    console.error("❌ Could not start Gemini session:", err);
    ws.send(JSON.stringify({ type: "error", error: "Gemini session failed to start" }));
  }
});

app.get("/ping", (req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    message: "Voice AI server is up",
  });
});

app.get("/status", (req, res) => {
  res.json({
    server: "running",
    websocket: "active",
    connections: wss.clients.size,
    timestamp: new Date().toISOString(),
  });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});

process.on("SIGINT", () => {
  console.log("🛑 Gracefully shutting down...");
  wss.clients.forEach((client) => client.close());
  server.close(() => {
    console.log("✅ Shutdown complete");
    process.exit(0);
  });
});