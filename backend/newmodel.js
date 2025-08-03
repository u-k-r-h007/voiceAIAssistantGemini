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
// const modelName = "gemini-1.5-flash";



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
    session = await ai.live.connect({ model: modelName, config });
    console.log("✅ Gemini Live session established",session);

    ws.send(
      JSON.stringify({
        type: "connection",
        status: "connected",
        message: "Connected to Gemini. Awaiting setup...",
      })
    );

    session.onmessage = (msg) => {
      console.log("📨 Gemini message received:", msg.type);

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
          ws.send(JSON.stringify({ type: "audio", audio: base64Audio }));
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

    ws.on("message", (data) => {
      console.log("📥 Client sent data. Type:", typeof data);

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
          session.sendRealtimeInput({
            audio: {
              data: base64Data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
          console.log("✅ Audio sent to Gemini.");
        } catch (err) {
          console.error("❌ Failed to send audio:", err);
        }
      }
    });

    ws.on("close", () => {
      console.log("❌ Client disconnected");
      if (session) {
        session.close();
        console.log("🔒 Gemini session closed");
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
