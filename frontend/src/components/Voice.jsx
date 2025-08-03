import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX, Activity } from "lucide-react";

export default function Voice() {
  const socketRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const streamRef = useRef(null);
  
  const [isRecording, setIsRecording] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [statusMessage, setStatusMessage] = useState("Click to start");
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [lastResponse, setLastResponse] = useState("");

  const connectSocket = () => {
    if (socketRef.current?.readyState === WebSocket.OPEN) return;

    setConnectionStatus("connecting");
    setStatusMessage("Connecting to server...");

    socketRef.current = new WebSocket("ws://localhost:4000");

    socketRef.current.onopen = () => {
      console.log("✅ WebSocket connected");
      setConnectionStatus("connected");
      setStatusMessage("Connected! Waiting for Gemini setup...");
    };

    socketRef.current.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        console.log("📨 Received message:", msg);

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
            console.log("🔈 Audio response received, length:", msg.audio?.length);
            if (msg.audio) {
              playAudioResponse(msg.audio);
            }
            break;

          case "text":
            if (msg.text) {
              setLastResponse(msg.text);
              console.log("📝 Text response:", msg.text);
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

    socketRef.current.onclose = () => {
      console.log("WebSocket closed");
      setConnectionStatus("disconnected");
      setStatusMessage("Disconnected");
      setIsRecording(false);
    };
  };

  const playAudioResponse = async (base64Audio) => {
    try {
      setIsPlaying(true);
      
      // Decode base64 to audio buffer
      const binaryString = atob(base64Audio);
      const audioData = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        audioData[i] = binaryString.charCodeAt(i);
      }

      // Create blob and play
      const blob = new Blob([audioData], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      
      audio.onended = () => {
        setIsPlaying(false);
        URL.revokeObjectURL(url);
      };
      
      await audio.play();
      console.log("🔈 Playing audio response");
      
    } catch (error) {
      console.error("Error playing audio:", error);
      setIsPlaying(false);
    }
  };

  const startRecording = async () => {
    try {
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
      const analyser = audioContext.createAnalyser();
      const microphone = audioContext.createMediaStreamSource(stream);
      microphone.connect(analyser);
      analyser.fftSize = 256;
      
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      
      const updateAudioLevel = () => {
        if (isRecording) {
          analyser.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
          setAudioLevel(average);
          requestAnimationFrame(updateAudioLevel);
        }
      };
      updateAudioLevel();

      // Set up MediaRecorder
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: "audio/webm;codecs=opus",
      });

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0 && socketRef.current?.readyState === WebSocket.OPEN) {
          // Convert to base64 to match backend expectation
          event.data.arrayBuffer().then(buffer => {
            const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
            socketRef.current.send(base64);
            console.log("🎤 Sent audio chunk as base64, size:", base64.length);
          });
        }
      };

      mediaRecorder.start(250); // Send chunks every 250ms
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setStatusMessage("Recording... Speak now!");
      
      console.log("🎤 Recording started");
    } catch (error) {
      console.error("Error starting recording:", error);
      setStatusMessage(`Microphone error: ${error.message}`);
      setConnectionStatus("error");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    setIsRecording(false);
    setAudioLevel(0);
    
    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }
    
    setConnectionStatus("disconnected");
    setStatusMessage("Click to start");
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

      {/* Last Response Display */}
      {lastResponse && (
        <div className="mt-6 p-4 bg-gray-50 rounded-lg">
          <h3 className="text-sm font-semibold text-gray-700 mb-2">Last Response:</h3>
          <p className="text-sm text-gray-600">{lastResponse}</p>
        </div>
      )}

      {/* Instructions */}
      <div className="mt-6 text-xs text-gray-500 text-center">
        <p>Click "Start Talking" to begin a voice conversation.</p>
        <p>The AI will respond with both voice and text.</p>
      </div>
    </div>
  );
}

// utkarsh



