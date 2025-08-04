import React, { useEffect, useRef, useState, useCallback } from "react";
import { Mic, MicOff, Volume2, VolumeX, Activity } from "lucide-react";

export default function Voice() {
  const socketRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const streamRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  
  const [isRecording, setIsRecording] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [statusMessage, setStatusMessage] = useState("Click to start");
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [lastResponse, setLastResponse] = useState("");
  const [userSpeech, setUserSpeech] = useState("");
  const [conversation, setConversation] = useState([]);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);

  // Cleanup function
  const cleanup = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close();
    }
    audioContextRef.current = null;

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.close();
    }
    socketRef.current = null;

    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    setIsRecording(false);
    setAudioLevel(0);
    setIsPlaying(false);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const connectSocket = useCallback(() => {
    if (socketRef.current?.readyState === WebSocket.OPEN) return;

    setConnectionStatus("connecting");
    setStatusMessage("Connecting to server...");

    try {
      socketRef.current = new WebSocket("ws://localhost:4000");

      socketRef.current.onopen = () => {
        console.log("✅ WebSocket connected");
        setConnectionStatus("connected");
        setStatusMessage("Connected! Waiting for Gemini setup...");
        setReconnectAttempts(0);
      };

      socketRef.current.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          console.log("📨 Received message:", msg.type, msg);

          switch (msg.type) {
            case "connection":
              setConnectionStatus(msg.status);
              setStatusMessage(msg.message);
              console.log("🔗 Connection status:", msg.status);
              if (msg.status === "ready") {
                startRecording();
              }
              break;

            case "audio":
              console.log("🔈 Audio response received, length:", msg.audio?.length, "format:", msg.format, "sampleRate:", msg.sampleRate);
              if (msg.audio) {
                playAudioResponse(msg.audio, msg.format, msg.sampleRate);
              }
              break;

            case "text":
              if (msg.text) {
                setLastResponse(msg.text);
                console.log("📝 Text response:", msg.text);
                setConversation(prev => [...prev, { type: 'ai', content: msg.text, timestamp: new Date() }]);
              }
              break;

            case "user_speech":
              if (msg.text) {
                setUserSpeech(msg.text);
                console.log("🎤 User said:", msg.text);
                setConversation(prev => [...prev, { type: 'user', content: msg.text, timestamp: new Date() }]);
              }
              break;

            case "control":
              console.log("🎛️ Control message:", msg);
              if (msg.done) {
                console.log("✅ Turn complete");
              }
              break;

            case "error":
              console.error("❌ Server error:", msg.error);
              setStatusMessage(`Error: ${msg.error}`);
              setConnectionStatus("error");
              break;

            default:
              console.log("❓ Unknown message type:", msg.type, msg);
          }
        } catch (error) {
          console.error("Error parsing message:", error);
        }
      };

      socketRef.current.onerror = (error) => {
        console.error("WebSocket error:", error);
        setConnectionStatus("error");
        setStatusMessage("Connection error");
      };

      socketRef.current.onclose = (event) => {
        console.log("WebSocket closed", event.code, event.reason);
        setConnectionStatus("disconnected");
        setIsRecording(false);
        
        // Auto-reconnect logic
        if (event.code !== 1000 && reconnectAttempts < 3) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 10000);
          setStatusMessage(`Reconnecting in ${delay/1000}s... (${reconnectAttempts + 1}/3)`);
          
          reconnectTimeoutRef.current = setTimeout(() => {
            setReconnectAttempts(prev => prev + 1);
            connectSocket();
          }, delay);
        } else {
          setStatusMessage("Disconnected");
          setReconnectAttempts(0);
        }
      };
    } catch (error) {
      console.error("Failed to create WebSocket:", error);
      setConnectionStatus("error");
      setStatusMessage("Failed to connect");
    }
  }, [reconnectAttempts]);

  const playAudioResponse = async (base64Audio, format = "audio/pcm", sampleRate = 24000) => {
    try {
      console.log("🔈 Starting audio playback...", { format, sampleRate });
      setIsPlaying(true);
      
      // Handle PCM audio from Gemini (16-bit, 24kHz)
      if (format === "audio/pcm") {
        try {
          console.log("🔈 Processing PCM audio...");
          const audioContext = new (window.AudioContext || window.webkitAudioContext)();
          
          // Resume context if suspended
          if (audioContext.state === 'suspended') {
            await audioContext.resume();
          }
          
          // Decode base64 to binary data
          const binaryString = atob(base64Audio);
          const arrayBuffer = new ArrayBuffer(binaryString.length);
          const uint8Array = new Uint8Array(arrayBuffer);
          
          for (let i = 0; i < binaryString.length; i++) {
            uint8Array[i] = binaryString.charCodeAt(i);
          }
          
          // Convert to Int16Array (16-bit PCM)
          const int16Array = new Int16Array(arrayBuffer);
          
          // Create AudioBuffer
          const audioBuffer = audioContext.createBuffer(1, int16Array.length, sampleRate);
          const channelData = audioBuffer.getChannelData(0);
          
          // Convert Int16 to Float32 (AudioBuffer format)
          for (let i = 0; i < int16Array.length; i++) {
            channelData[i] = int16Array[i] / 32768.0; // Convert to -1.0 to 1.0 range
          }
          
          // Play the audio
          const source = audioContext.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(audioContext.destination);
          
          source.onended = () => {
            console.log("🔈 PCM audio playback finished");
            setIsPlaying(false);
            audioContext.close();
          };
          
          source.start(0);
          console.log("🔈 PCM audio playback started successfully");
          return;
          
        } catch (pcmError) {
          console.error("❌ PCM playback failed:", pcmError);
          // Fall through to other methods
        }
      }
      
      // Fallback methods for other formats
      try {
        const binaryString = atob(base64Audio);
        const audioData = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          audioData[i] = binaryString.charCodeAt(i);
        }

        // Try multiple MIME types
        const mimeTypes = [
          format || "audio/wav",
          "audio/wav",
          "audio/mpeg",
          "audio/ogg",
          "audio/webm",
          "audio/mp3"
        ];

        let audio = null;
        let playbackSuccessful = false;

        for (const mimeType of mimeTypes) {
          try {
            const blob = new Blob([audioData], { type: mimeType });
            const url = URL.createObjectURL(blob);
            audio = new Audio(url);
            
            await new Promise((resolve, reject) => {
              const timeout = setTimeout(() => reject(new Error('Timeout')), 2000); // Increased timeout
              audio.oncanplaythrough = () => {
                clearTimeout(timeout);
                resolve();
              };
              audio.onerror = (err) => {
                clearTimeout(timeout);
                reject(err);
              };
              audio.load();
            });
            
            console.log(`🔈 Successfully created audio with MIME type: ${mimeType}`);
            playbackSuccessful = true;
            break;
          } catch (err) {
            console.warn(`Failed to create audio with MIME type ${mimeType}:`, err);
            if (audio) {
              URL.revokeObjectURL(audio.src);
            }
            continue;
          }
        }

        if (audio && playbackSuccessful) {
          audio.onended = () => {
            console.log("🔈 Audio playback finished");
            setIsPlaying(false);
            URL.revokeObjectURL(audio.src);
          };
          
          audio.onerror = (error) => {
            console.error("🔈 Audio playback error:", error);
            setIsPlaying(false);
            URL.revokeObjectURL(audio.src);
          };
          
          await audio.play();
          console.log("🔈 Audio playback started successfully");
        } else {
          throw new Error("No compatible audio format found");
        }

      } catch (error) {
        console.error("❌ All playback methods failed:", error);
        setIsPlaying(false);
        setStatusMessage("Received audio response but playback failed");
      }
      
    } catch (error) {
      console.error("❌ Error in playAudioResponse:", error);
      setIsPlaying(false);
    }
  };

  const startRecording = async () => {
    try {
      // Check for microphone permission
      const permissionStatus = await navigator.permissions.query({ name: 'microphone' });
      if (permissionStatus.state === 'denied') {
        throw new Error('Microphone permission denied');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      
      // Set up audio level monitoring
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      audioContextRef.current = audioContext;
      
      // Resume context if suspended
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }
      
      const analyser = audioContext.createAnalyser();
      const microphone = audioContext.createMediaStreamSource(stream);
      microphone.connect(analyser);
      analyser.fftSize = 256;
      
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      
      const updateAudioLevel = () => {
        if (isRecording && analyser) {
          analyser.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
          setAudioLevel(average);
          requestAnimationFrame(updateAudioLevel);
        }
      };
      updateAudioLevel();

      // Set up MediaRecorder with better format detection
      let mimeType = "audio/webm;codecs=opus";
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = "audio/webm";
        if (!MediaRecorder.isTypeSupported(mimeType)) {
          mimeType = "audio/ogg;codecs=opus";
          if (!MediaRecorder.isTypeSupported(mimeType)) {
            mimeType = "audio/wav";
            if (!MediaRecorder.isTypeSupported(mimeType)) {
              mimeType = ""; // Use default
            }
          }
        }
      }

      console.log("🎤 Using MIME type:", mimeType || "default");
      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0 && socketRef.current?.readyState === WebSocket.OPEN) {
          console.log("🎤 Sending audio chunk, size:", event.data.size);
          
          // Send as binary data instead of base64 for better performance
          socketRef.current.send(event.data);
        }
      };

      mediaRecorder.onerror = (event) => {
        console.error("❌ MediaRecorder error:", event.error);
        setStatusMessage(`Recording error: ${event.error.message}`);
        setConnectionStatus("error");
      };

      mediaRecorder.onstop = () => {
        console.log("🎤 MediaRecorder stopped");
      };

      mediaRecorder.start(250); // Send chunks every 250ms
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setStatusMessage("Recording... Speak now!");
      
      console.log("🎤 Recording started with format:", mimeType || "default");
    } catch (error) {
      console.error("Error starting recording:", error);
      setStatusMessage(`Microphone error: ${error.message}`);
      setConnectionStatus("error");
    }
  };

  const stopRecording = () => {
    setStatusMessage("Stopping...");
    cleanup();
    setConnectionStatus("disconnected");
    setStatusMessage("Click to start");
    setUserSpeech("");
    console.log("🛑 Recording stopped");
  };

  const getStatusColor = () => {
    switch (connectionStatus) {
      case "connected":
      case "ready":
        return "text-green-600";
      case "connecting":
        return "text-yellow-600";
      case "error":
        return "text-red-600";
      default:
        return "text-gray-600";
    }
  };

  const getButtonColor = () => {
    if (isRecording) {
      return "bg-red-500 hover:bg-red-600 text-white";
    }
    if (connectionStatus === "error") {
      return "bg-red-500 hover:bg-red-600 text-white";
    }
    return "bg-blue-500 hover:bg-blue-600 text-white";
  };

  return (
    <div className="max-w-md mx-auto p-6 bg-white rounded-lg shadow-lg">
      <div className="text-center mb-6">
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Voice AI Assistant</h2>
        <p className={`text-sm font-medium ${getStatusColor()}`}>
          {statusMessage}
        </p>
      </div>

      {/* Current Speech Display */}
      {isRecording && userSpeech && (
        <div className="mb-4 p-3 bg-blue-50 border-l-4 border-blue-400 rounded">
          <h3 className="text-sm font-semibold text-blue-700 mb-1">You're saying:</h3>
          <p className="text-sm text-blue-600">{userSpeech}</p>
        </div>
      )}

      {/* Audio Level Visualizer */}
      {isRecording && (
        <div className="mb-6">
          <div className="flex items-center justify-center space-x-1 h-12">
            {[...Array(20)].map((_, i) => (
              <div
                key={i}
                className={`w-1 bg-blue-400 transition-all duration-75 ${
                  audioLevel > (i * 12) ? 'opacity-100' : 'opacity-20'
                }`}
                style={{
                  height: `${Math.min(48, Math.max(4, (audioLevel / 255) * 48))}px`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Main Control Button */}
      <div className="flex justify-center mb-6">
        <button
          onClick={isRecording ? stopRecording : connectSocket}
          disabled={connectionStatus === "connecting"}
          className={`${getButtonColor()} px-8 py-4 rounded-full text-lg font-semibold transition-all duration-200 transform hover:scale-105 active:scale-95 disabled:opacity-50 disabled:transform-none flex items-center space-x-2`}
        >
          {isRecording ? (
            <>
              <MicOff size={24} />
              <span>Stop</span>
            </>
          ) : connectionStatus === "connecting" ? (
            <>
              <Activity size={24} className="animate-pulse" />
              <span>Connecting...</span>
            </>
          ) : (
            <>
              <Mic size={24} />
              <span>Start Talking</span>
            </>
          )}
        </button>
      </div>

      {/* Status Indicators */}
      <div className="flex justify-center space-x-6 text-sm text-gray-600">
        <div className="flex items-center space-x-1">
          {isRecording ? (
            <Mic size={16} className="text-red-500" />
          ) : (
            <MicOff size={16} className="text-gray-400" />
          )}
          <span>Mic</span>
        </div>
        
        <div className="flex items-center space-x-1">
          {isPlaying ? (
            <Volume2 size={16} className="text-blue-500" />
          ) : (
            <VolumeX size={16} className="text-gray-400" />
          )}
          <span>Audio</span>
        </div>
        
        <div className="flex items-center space-x-1">
          <div
            className={`w-2 h-2 rounded-full ${
              connectionStatus === "ready"
                ? "bg-green-500"
                : connectionStatus === "connected" || connectionStatus === "connecting"
                ? "bg-yellow-500"
                : connectionStatus === "error"
                ? "bg-red-500"
                : "bg-gray-400"
            }`}
          />
          <span>Server</span>
        </div>
      </div>

      {/* Conversation History */}
      {conversation.length > 0 && (
        <div className="mt-6 max-h-60 overflow-y-auto">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Conversation:</h3>
          <div className="space-y-3">
            {conversation.slice(-6).map((msg, index) => (
              <div
                key={index}
                className={`p-3 rounded-lg ${
                  msg.type === 'user'
                    ? 'bg-blue-50 border-l-4 border-blue-400 ml-4'
                    : 'bg-gray-50 border-l-4 border-gray-400 mr-4'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-semibold ${
                    msg.type === 'user' ? 'text-blue-600' : 'text-gray-600'
                  }`}>
                    {msg.type === 'user' ? '🎤 You' : '🤖 AI'}
                  </span>
                  <span className="text-xs text-gray-400">
                    {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className={`text-sm ${
                  msg.type === 'user' ? 'text-blue-700' : 'text-gray-700'
                }`}>
                  {msg.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Last Response Display */}
      {lastResponse && !conversation.length && (
        <div className="mt-6 p-4 bg-gray-50 rounded-lg">
          <h3 className="text-sm font-semibold text-gray-700 mb-2">Last Response:</h3>
          <p className="text-sm text-gray-600">{lastResponse}</p>
        </div>
      )}

      {/* Debug Info */}
      <div className="mt-6 p-3 bg-yellow-50 border border-yellow-200 rounded text-xs">
        <h4 className="font-semibold text-yellow-800 mb-1">Debug Info:</h4>
        <div className="text-yellow-700 space-y-1">
          <div>Recording: {isRecording ? 'Yes' : 'No'}</div>
          <div>Playing: {isPlaying ? 'Yes' : 'No'}</div>
          <div>Connection: {connectionStatus}</div>
          <div>Audio Level: {Math.round(audioLevel)}</div>
          <div>Reconnect Attempts: {reconnectAttempts}/3</div>
        </div>
      </div>

      {/* Instructions */}
      <div className="mt-6 text-xs text-gray-500 text-center">
        <p>Click "Start Talking" to begin a voice conversation.</p>
        <p>Your speech and AI responses will appear above.</p>
        <p>The connection will auto-reconnect if interrupted.</p>
      </div>
    </div>
  );
}