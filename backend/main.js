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

const modelName = "gemini-2.0-flash-exp";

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
    
    // Debug: Let's see what methods are available on the session object
    console.log("📊 Session object keys:", Object.keys(session));
    console.log("📊 Session prototype methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(session)));
    console.log("📊 Session constructor name:", session.constructor.name);

    ws.send(
      JSON.stringify({
        type: "connection",
        status: "connected",
        message: "Connected to Gemini. Awaiting setup...",
      })
    );

    // The session is an async iterator that yields messages
    (async () => {
      try {
        for await (const message of session) {
          console.log("📨 Received message from Gemini:", message.type || 'unknown');
          console.log("📨 Full message:", JSON.stringify(message, null, 2));
          
          // Handle setup complete
          if (message.setupComplete) {
            console.log("🎯 Setup complete!");
            setupDone = true;
            ws.send(
              JSON.stringify({
                type: "connection",
                status: "ready",
                message: "Gemini is ready! Start speaking...",
              })
            );
          }

          // Handle server content (AI responses)
          if (message.serverContent) {
            console.log("📝 Server content received");
            
            if (message.serverContent.modelTurn) {
              const parts = message.serverContent.modelTurn.parts || [];
              console.log("📝 Model turn parts:", parts.length);
              
              // Handle text parts
              const textParts = parts.filter(part => part.text);
              if (textParts.length > 0) {
                const aiText = textParts.map(part => part.text).join(' ');
                console.log("📝 AI text response:", aiText);
                ws.send(JSON.stringify({ type: "text", text: aiText }));
              }
              
              // Handle audio parts
              const audioParts = parts.filter(part => part.audio);
              if (audioParts.length > 0) {
                console.log("🔈 AI audio response received, parts:", audioParts.length);
                audioParts.forEach((audioPart, index) => {
                  if (audioPart.audio?.data) {
                    console.log(`🔈 Processing audio part ${index + 1}`);
                    const audioData = audioPart.audio.data;
                    
                    // The audio data should already be base64 encoded
                    let base64Audio;
                    if (typeof audioData === 'string') {
                      base64Audio = audioData;
                    } else if (audioData instanceof ArrayBuffer || audioData instanceof Uint8Array) {
                      const uint8Array = audioData instanceof ArrayBuffer ? new Uint8Array(audioData) : audioData;
                      base64Audio = btoa(String.fromCharCode.apply(null, uint8Array));
                    } else {
                      console.error("Unknown audio data format:", typeof audioData);
                      return;
                    }
                    
                    ws.send(JSON.stringify({ 
                      type: "audio", 
                      audio: base64Audio,
                      format: "audio/pcm",
                      sampleRate: 24000
                    }));
                  }
                });
              }
            }

            // Handle output transcription (user speech recognition)
            if (message.serverContent.outputTranscription) {
              const transcription = message.serverContent.outputTranscription.text;
              if (transcription) {
                console.log("🎤 User transcription:", transcription);
                ws.send(JSON.stringify({ type: "user_speech", text: transcription }));
              }
            }

            // Handle turn completion
            if (message.serverContent.turnComplete) {
              console.log("✅ Turn complete");
              ws.send(JSON.stringify({ type: "control", turnComplete: true }));
            }

            // Handle interruption
            if (message.serverContent.interrupted) {
              console.log("🔄 Response interrupted");
              ws.send(JSON.stringify({ type: "control", interrupted: true }));
            }
          }

          // Handle tool calls if any
          if (message.toolCall) {
            console.log("🔧 Tool call received:", message.toolCall);
            ws.send(JSON.stringify({ type: "tool_call", data: message.toolCall }));
          }
        }
      } catch (error) {
        console.error("❌ Error in message loop:", error);
        ws.send(JSON.stringify({ type: "error", error: error.message }));
      }
    })();

    // Force ready state if setup doesn't complete in time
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
    }, 5000);

    // Handle incoming audio from client
    ws.on("message", async (data) => {
      if (!setupDone) {
        console.warn("⚠️ Audio received before setup complete. Ignored.");
        return;
      }

      try {
        console.log("📥 Audio data received, size:", data.length);
        
        if (session && data) {
          // Convert the audio data to base64
          const audioData = data instanceof Buffer ? data : Buffer.from(data);
          const base64Audio = audioData.toString('base64');
          
          console.log("🎯 Attempting to send realtime audio to Gemini...");
          console.log("📊 Available session methods for sending:");
          
          // Try different possible method names based on the API docs
          const possibleMethods = [
            'send',
            'sendRealtimeInput', 
            'send_realtime_input',
            'addRealtimeInput',
            'sendInput',
            'input'
          ];
          
          let methodFound = false;
          for (const methodName of possibleMethods) {
            if (typeof session[methodName] === 'function') {
              console.log(`✅ Found method: ${methodName}`);
              methodFound = true;
              
              try {
                if (methodName === 'send') {
                  await session[methodName]({
                    realtimeInput: {
                      mediaChunks: [{
                        mimeType: "audio/webm;codecs=opus",
                        data: base64Audio
                      }]
                    }
                  });
                } else {
                  // Try direct realtime input format
                  await session[methodName]({
                    mediaChunks: [{
                      mimeType: "audio/webm;codecs=opus",
                      data: base64Audio
                    }]
                  });
                }
                
                console.log(`✅ Audio sent successfully using ${methodName}`);
                break;
              } catch (sendError) {
                console.warn(`❌ Failed to send with ${methodName}:`, sendError.message);
                continue;
              }
            }
          }
          
          if (!methodFound) {
            console.error("❌ No valid send method found. Available methods:");
            console.log(Object.getOwnPropertyNames(session));
            console.log("Session prototype:", Object.getOwnPropertyNames(Object.getPrototypeOf(session)));
          }
        }
      } catch (error) {
        console.error("❌ Error processing audio:", error);
        ws.send(JSON.stringify({ type: "error", error: error.message }));
      }
    });

    ws.on("close", () => {
      console.log("❌ Client disconnected");
      if (session) {
        try {
          // Try different close methods
          if (typeof session.close === 'function') {
            session.close();
          } else if (typeof session.disconnect === 'function') {
            session.disconnect();
          } else if (typeof session.end === 'function') {
            session.end();
          }
          console.log("🔒 Gemini session closed");
        } catch (err) {
          console.error("Error closing session:", err);
        }
      }
    });

    ws.on("error", (err) => {
      console.error("❌ WebSocket error:", err);
      if (session) {
        try {
          if (typeof session.close === 'function') {
            session.close();
          } else if (typeof session.disconnect === 'function') {
            session.disconnect();
          }
        } catch (closeErr) {
          console.error("Error closing Gemini session:", closeErr);
        }
      }
    });

  } catch (err) {
    console.error("❌ Could not start Gemini session:", err);
    ws.send(JSON.stringify({ 
      type: "error", 
      error: `Gemini session failed to start: ${err.message}` 
    }));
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