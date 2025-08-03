import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: "AIzaSyDelCqEhutEKByi5DbycSdOMq7MiVgE3Qg" });

async function main() {
  const response = await ai.models.generateContent({
    model: "gemini-2.5-pro",
    contents: "tell me about india as a country",
  });
  console.log(response.text);
}

main();