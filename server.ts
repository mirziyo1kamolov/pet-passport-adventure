/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

async function startServer() {
  const app = express();
  app.set("trust proxy", 2);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/generate", async (req, res): Promise<any> => {
    try {
      const { destination, description, subjects, aspectRatio, resolution } = req.body || {};
      if (!destination || !Array.isArray(subjects) || subjects.length === 0) {
        return res.status(400).json({ error: "Destination and at least one subject are required." });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error: "API key is not configured. Please add your GEMINI_API_KEY in Settings > Secrets.",
        });
      }

      const ai = new GoogleGenAI({ apiKey });
      const config = {
        imageConfig: {
          aspectRatio: aspectRatio || "9:16",
          imageSize: resolution || "1K",
        },
        responseModalities: ["IMAGE", "TEXT"],
      };

      const subjectPrompt = subjects
        .map((s: any, idx: number) => {
          const typeLabel = s.type === "character" ? "Pet" : "Object";
          const typeIdx = subjects.filter((sub: any, i: number) => sub.type === s.type && i < idx).length + 1;
          return `${s.name} (${typeLabel} ${typeIdx}) = Image ${idx}`;
        })
        .join(", ");

      const contents = [
        {
          role: "user",
          parts: [
            ...subjects.map((s: any) => ({
              inlineData: {
                data: s.data,
                mimeType: s.mimeType,
              },
            })),
            {
              text: `Place these subjects in a famous global location: ${destination}. 
              Subjects: ${subjectPrompt}. 
              Additional Details: ${description || ""}. 
              Maintain strict subject consistency for characters and objects.
              Adjust the subject composition/pose as appropriate for the scene.
              Use Image Search for an accurate depiction of the landmark.`,
            },
          ],
        },
      ];

      const response = await ai.models.generateContentStream({
        model: "gemini-3.1-flash-image-preview",
        config: config as any,
        contents,
      });

      let finalImageUrl = "";
      for await (const chunk of response) {
        if (chunk.candidates?.[0]?.content?.parts) {
          for (const part of chunk.candidates[0].content.parts) {
            if (part.inlineData) {
              finalImageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
            }
          }
        }
      }

      if (!finalImageUrl) {
        return res.status(500).json({ error: "No image generated." });
      }

      return res.json({ imageUrl: finalImageUrl });
    } catch (error: any) {
      console.error("[Backend] Generation error:", error);
      return res.status(500).json({ error: error.message || "Failed to generate image" });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(["/server.cjs", "/server.cjs.map"], (_req: any, res: any) => res.status(404).end());
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Backend] Server running on http://localhost:${PORT}`);
  });
}

startServer();
